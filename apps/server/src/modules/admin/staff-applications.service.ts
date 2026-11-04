import { randomUUID } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { type Model, Types } from "mongoose";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { RateLimiterService } from "../../common/rate-limit/rate-limiter.service";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { StorageService } from "../../infra/storage/storage.types";
import { hashPassword } from "../auth/password";
import { NotificationsService } from "../notifications/notifications.service";
import {
  APPLICATION_ROLE,
  type ApplicationStatus,
  type DocumentType,
  StaffApplication,
  type StaffApplicationRecord,
} from "./staff-application.schema";
import { Staff } from "./staff.schema";
import { StaffLinksService } from "./staff-links.service";
import { ADMIN_ISSUER, MIN_PASSWORD, type StaffUser, StaffService } from "./staff.service";

/** After the email link: this browser may upload documents and submit (2 hours). */
export const APPLY_COOKIE = "es_adm_apply";
const APPLY_TTL_SEC = 2 * 3600;
export const DOC_TYPES_ALLOWED = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const DOC_MAX_BYTES = 10 * 1024 * 1024;
export const MAX_DOCUMENTS = 6;
const EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};
const OPEN: ApplicationStatus[] = ["unverified", "documents", "pending"];

type ApplyClaims = { typ: "admin-apply"; sub: string };

const applicantView = (a: StaffApplicationRecord) => ({
  id: a._id.toString(),
  name: a.name,
  email: a.email,
  status: a.status,
  documents: a.documents.map((d) => ({
    id: d._id.toString(),
    type: d.type,
    fileName: d.fileName,
    size: d.size,
  })),
  submittedAt: a.submittedAt ?? null,
});

/**
 * Self-registration for Sales accounts: apply → verify the email (link) →
 * upload documents → submit → an admin or super admin approves (the account
 * is created then) or declines. Admin / super admin can never be applied for.
 */
@Injectable()
export class StaffApplicationsService {
  constructor(
    @InjectModel(StaffApplication.name) private readonly apps: Model<StaffApplication>,
    @InjectModel(Staff.name) private readonly staffModel: Model<Staff>,
    private readonly accounts: StaffService,
    private readonly links: StaffLinksService,
    private readonly storage: StorageService,
    private readonly limiter: RateLimiterService,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  // ── Applicant (public) ──

  /**
   * Step 1. Same reply whatever the email (no enumeration): an existing staff
   * email gets nothing; an open application gets a fresh verification link.
   */
  async apply(input: { name: string; email: string; phone: string; about?: string; password: string }) {
    const email = input.email.trim().toLowerCase();
    if (input.password.length < MIN_PASSWORD) {
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        HttpStatus.BAD_REQUEST,
        `Use at least ${MIN_PASSWORD} characters`,
        {
          password: `At least ${MIN_PASSWORD} characters`,
        },
      );
    }
    const limit = await this.limiter.hit(`admin-apply:${email}`, 3, 3600);
    if (!limit.allowed) return;
    if (await this.staffModel.exists({ email })) return;
    let app = await this.apps.findOne({ email, status: { $in: OPEN } }).lean<StaffApplicationRecord>();
    if (!app) {
      app = (
        await this.apps.create({
          email,
          name: input.name.trim(),
          phone: input.phone.trim(),
          about: input.about?.trim() ?? "",
          passwordHash: await hashPassword(input.password),
          status: "unverified",
        })
      ).toObject() as StaffApplicationRecord;
    } else if (app.status === "unverified") {
      // Applying again before verifying: the latest details and password win.
      await this.apps.updateOne(
        { _id: app._id },
        {
          $set: {
            name: input.name.trim(),
            phone: input.phone.trim(),
            about: input.about?.trim() ?? "",
            passwordHash: await hashPassword(input.password),
          },
        },
      );
    }
    if (app.status === "pending") return; // already with the reviewers
    await this.links.send(
      { purpose: "apply", staffId: app._id.toString(), email, v: 0 },
      input.name.trim().split(" ")[0] ?? input.name,
    );
  }

  /** Step 2: the emailed link. Verifies the email and lets this browser continue (cookie). */
  async openWithLink(token: string, res: Response) {
    const link = await this.links.consume(token, ["apply"]);
    const app = await this.apps.findById(link.staffId).lean<StaffApplicationRecord>();
    if (!app || app.email !== link.email || !OPEN.includes(app.status)) {
      throw new AppException(
        ErrorCode.TOKEN_INVALID,
        HttpStatus.BAD_REQUEST,
        "This application is closed. Apply again.",
      );
    }
    const updated =
      app.status === "unverified"
        ? await this.apps
            .findByIdAndUpdate(
              app._id,
              { $set: { status: "documents", emailVerifiedAt: new Date() } },
              { returnDocument: "after" },
            )
            .lean<StaffApplicationRecord>()
        : app;
    this.setCookie(res, app._id.toString());
    return applicantView(updated!);
  }

  async mine(req: Request) {
    return applicantView(await this.fromCookie(req));
  }

  async presignDocument(req: Request, contentType: string, size: number) {
    const app = await this.editable(req);
    if (!(DOC_TYPES_ALLOWED as readonly string[]).includes(contentType)) {
      throw this.bad("Use a PDF, JPEG, PNG or WebP file");
    }
    if (size > DOC_MAX_BYTES) throw this.bad(`Max ${DOC_MAX_BYTES / (1024 * 1024)} MB per file`);
    if (app.documents.length >= MAX_DOCUMENTS) throw this.bad(`At most ${MAX_DOCUMENTS} documents`);
    const key = `${this.prefix(app._id.toString())}${randomUUID()}.${EXT[contentType]}`;
    const upload = await this.storage.presignPut(key, contentType, size);
    return { key, uploadUrl: upload.url, method: upload.method, headers: upload.headers };
  }

  async addDocument(req: Request, input: { key: string; type: DocumentType; fileName: string }) {
    const app = await this.editable(req);
    if (!input.key.startsWith(this.prefix(app._id.toString())) || input.key.includes("..")) {
      throw this.bad("Upload the file first");
    }
    if (app.documents.some((d) => d.key === input.key)) throw this.bad("Already added");
    if (app.documents.length >= MAX_DOCUMENTS) throw this.bad(`At most ${MAX_DOCUMENTS} documents`);
    const head = await this.storage.head(input.key);
    if (!head || head.size === 0 || head.size > DOC_MAX_BYTES) throw this.bad("Upload the file first");
    const ext = input.key.split(".").pop()!;
    const contentType = Object.entries(EXT).find(([, e]) => e === ext)?.[0] ?? "application/octet-stream";
    const updated = await this.apps
      .findByIdAndUpdate(
        app._id,
        {
          $push: {
            documents: {
              type: input.type,
              key: input.key,
              fileName: input.fileName.replace(/[^\w .()-]/g, "_").slice(0, 120) || `document.${ext}`,
              contentType,
              size: head.size,
              uploadedAt: new Date(),
            },
          },
        },
        { returnDocument: "after" },
      )
      .lean<StaffApplicationRecord>();
    return applicantView(updated!);
  }

  async removeDocument(req: Request, docId: string) {
    const app = await this.editable(req);
    const doc = app.documents.find((d) => d._id.toString() === docId);
    if (!doc) throw this.bad("Unknown document");
    const updated = await this.apps
      .findByIdAndUpdate(app._id, { $pull: { documents: { _id: doc._id } } }, { returnDocument: "after" })
      .lean<StaffApplicationRecord>();
    await this.storage.delete(doc.key).catch(() => {});
    return applicantView(updated!);
  }

  /** Step 3: send for review (an ID proof is required). Admins and super admins are emailed. */
  async submit(req: Request) {
    const app = await this.editable(req);
    if (!app.documents.some((d) => d.type === "id_proof")) {
      throw this.bad("Add an ID proof (Aadhaar, PAN, passport or driving licence) first");
    }
    const updated = await this.apps
      .findOneAndUpdate(
        { _id: app._id, status: "documents" },
        { $set: { status: "pending", submittedAt: new Date() } },
        { returnDocument: "after" },
      )
      .lean<StaffApplicationRecord>();
    const reviewers = await this.staffModel
      .find({ role: { $in: ["admin", "super_admin"] }, active: true }, { email: 1 })
      .lean();
    const reviewUrl = `${this.cfg.WEB_URL.replace(/\/$/, "")}/admin/applications`;
    for (const r of reviewers) {
      await this.notifications.send({
        to: { email: r.email },
        template: "staff.application_received",
        channels: ["email"],
        data: {
          name: app.name,
          email: app.email,
          phone: app.phone,
          documents: app.documents.length,
          reviewUrl,
        },
      });
    }
    return applicantView(updated!);
  }

  // ── Reviewers (admin and super admin) ──

  async list(status: ApplicationStatus | "open" = "pending") {
    const filter = status === "open" ? { status: { $in: OPEN } } : { status };
    const rows = await this.apps
      .find(filter)
      .sort({ submittedAt: -1, createdAt: -1 })
      .limit(200)
      .lean<StaffApplicationRecord[]>();
    return { items: rows.map((a) => this.reviewView(a)) };
  }

  async get(id: string) {
    return this.reviewView(await this.find(id));
  }

  pendingCount() {
    return this.apps.countDocuments({ status: "pending" });
  }

  /** Streams one document to a reviewer (never public). */
  async sendDocument(id: string, docId: string, res: Response) {
    const app = await this.find(id);
    const doc = app.documents.find((d) => d._id.toString() === docId);
    if (!doc) throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Document not found");
    res.setHeader("Content-Type", doc.contentType);
    res.setHeader("Content-Disposition", `inline; filename="${doc.fileName.replace(/"/g, "")}"`);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    );
    res.send(await this.storage.get(doc.key));
  }

  async approve(by: StaffUser, id: string) {
    const app = await this.find(id);
    if (app.status !== "pending") throw this.conflict(app.status);
    const staff = await this.accounts.createFromApplication(
      { email: app.email, name: app.name, passwordHash: app.passwordHash, role: APPLICATION_ROLE },
      by.id,
    );
    await this.apps.updateOne(
      { _id: app._id },
      {
        $set: {
          status: "approved",
          decidedBy: new Types.ObjectId(by.id),
          decidedByEmail: by.email,
          decidedAt: new Date(),
          staffId: staff._id,
        },
      },
    );
    await this.tellApplicant(app, true, null);
    return this.get(id);
  }

  async decline(by: StaffUser, id: string, reason: string) {
    const app = await this.find(id);
    if (app.status !== "pending") throw this.conflict(app.status);
    await this.apps.updateOne(
      { _id: app._id },
      {
        $set: {
          status: "declined",
          declineReason: reason.trim(),
          decidedBy: new Types.ObjectId(by.id),
          decidedByEmail: by.email,
          decidedAt: new Date(),
        },
      },
    );
    await this.tellApplicant(app, false, reason.trim());
    return this.get(id);
  }

  // ── Helpers ──

  private reviewView(a: StaffApplicationRecord) {
    return {
      id: a._id.toString(),
      name: a.name,
      email: a.email,
      phone: a.phone,
      about: a.about,
      role: APPLICATION_ROLE,
      status: a.status,
      emailVerified: !!a.emailVerifiedAt,
      documents: a.documents.map((d) => ({
        id: d._id.toString(),
        type: d.type,
        fileName: d.fileName,
        contentType: d.contentType,
        size: d.size,
        uploadedAt: d.uploadedAt,
      })),
      submittedAt: a.submittedAt ?? null,
      decidedByEmail: a.decidedByEmail ?? null,
      decidedAt: a.decidedAt ?? null,
      declineReason: a.declineReason ?? null,
      createdAt: a.createdAt,
    };
  }

  private async tellApplicant(app: StaffApplicationRecord, approved: boolean, reason: string | null) {
    await this.notifications.send({
      to: { email: app.email },
      template: "staff.application_decided",
      channels: ["email"],
      data: {
        name: app.name.split(" ")[0] ?? app.name,
        approved,
        reason,
        loginUrl: `${this.cfg.WEB_URL.replace(/\/$/, "")}/admin/login`,
      },
    });
  }

  private prefix(appId: string) {
    return `staff-applications/${appId}/`;
  }

  private setCookie(res: Response, appId: string) {
    const claims: ApplyClaims = { typ: "admin-apply", sub: appId };
    const token = jwt.sign(claims, this.cfg.JWT_ACCESS_SECRET, {
      algorithm: "HS256",
      expiresIn: APPLY_TTL_SEC,
      issuer: ADMIN_ISSUER,
    });
    res.cookie(APPLY_COOKIE, token, { ...this.accounts.cookieBase(), maxAge: APPLY_TTL_SEC * 1000 });
  }

  private async fromCookie(req: Request): Promise<StaffApplicationRecord> {
    const token = (req.cookies as Record<string, unknown> | undefined)?.[APPLY_COOKIE];
    const expired = () =>
      new AppException(
        ErrorCode.UNAUTHORIZED,
        HttpStatus.UNAUTHORIZED,
        "Open the link from your email again to continue your application.",
      );
    if (typeof token !== "string" || !token) throw expired();
    let claims: ApplyClaims;
    try {
      claims = jwt.verify(token, this.cfg.JWT_ACCESS_SECRET, {
        algorithms: ["HS256"],
        issuer: ADMIN_ISSUER,
      }) as ApplyClaims;
    } catch {
      throw expired();
    }
    if (claims.typ !== "admin-apply" || !Types.ObjectId.isValid(claims.sub)) throw expired();
    const app = await this.apps.findById(claims.sub).lean<StaffApplicationRecord>();
    if (!app) throw expired();
    return app;
  }

  /** Documents can change only before submitting. */
  private async editable(req: Request) {
    const app = await this.fromCookie(req);
    if (app.status !== "documents") {
      throw new AppException(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        app.status === "pending" ? "Your application is with the reviewers" : "This application is closed",
      );
    }
    return app;
  }

  private async find(id: string) {
    if (!Types.ObjectId.isValid(id)) throw this.notFound();
    const a = await this.apps.findById(id).lean<StaffApplicationRecord>();
    if (!a) throw this.notFound();
    return a;
  }

  private notFound() {
    return new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Application not found");
  }

  private conflict(status: ApplicationStatus) {
    return new AppException(
      ErrorCode.CONFLICT,
      HttpStatus.CONFLICT,
      status === "approved" || status === "declined"
        ? `This application was already ${status}`
        : "This application hasn't been submitted yet",
    );
  }

  private bad(message: string) {
    return new AppException(ErrorCode.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message);
  }
}
