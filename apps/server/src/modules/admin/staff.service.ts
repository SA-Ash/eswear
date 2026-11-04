import { randomBytes } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { CookieOptions, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { type Model, Types } from "mongoose";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { hashPassword, verifyPassword } from "../auth/password";
import { NotificationsService } from "../notifications/notifications.service";
import { StaffLinksService } from "./staff-links.service";
import {
  type AccessRequestStatus,
  AdminAudit,
  Staff,
  StaffAccessRequest,
  type StaffAccessRequestRecord,
  type StaffRecord,
  type StaffRole,
} from "./staff.schema";

export const ADMIN_COOKIE = "es_adm";
const SESSION_TTL_SEC = 8 * 60 * 60;
export const ADMIN_ISSUER = "eswear-admin";
const ISSUER = ADMIN_ISSUER;

type AdminClaims = { typ: "admin"; sub: string; role: StaffRole; v: number };

/** The signed-in staff member on admin requests (set by StaffGuard). */
export interface StaffUser {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
}

export const staffView = (s: StaffRecord) => ({
  id: s._id.toString(),
  email: s.email,
  name: s.name,
  role: s.role,
  active: s.active,
  lastLoginAt: s.lastLoginAt ?? null,
  createdAt: s.createdAt,
});

/** A readable temporary password: 4 groups of 4 (≈ 80 bits). */
export const generatePassword = () =>
  (randomBytes(16).toString("base64url").replace(/[-_]/g, "x").slice(0, 16).match(/.{4}/g) ?? []).join("-");

export const MIN_PASSWORD = 10;

/** Staff accounts, portal sessions (8 h, httpOnly cookie) and the audit log. */
@Injectable()
export class StaffService {
  constructor(
    @InjectModel(Staff.name) private readonly staff: Model<Staff>,
    @InjectModel(AdminAudit.name) private readonly audits: Model<AdminAudit>,
    @InjectModel(StaffAccessRequest.name) private readonly requests: Model<StaffAccessRequest>,
    private readonly notifications: NotificationsService,
    private readonly links: StaffLinksService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  // ── Accounts ──

  /**
   * New account with a TEMPORARY password (generated unless given), shown once
   * to whoever created it. Signing in with it emails a link to verify the email
   * and set a new password (StaffAuthService.login → setPasswordWithLink).
   * `temporary: false` is for tests only.
   */
  async create(
    input: { email: string; name: string; role: StaffRole; password?: string; temporary?: boolean },
    by?: string,
  ) {
    const email = input.email.trim().toLowerCase();
    if (await this.staff.exists({ email })) {
      throw new AppException(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        "A staff account with that email exists",
        {
          email: "Already in use",
        },
      );
    }
    const password = input.password ?? generatePassword();
    this.checkStrength(password);
    const doc = await this.staff.create({
      email,
      name: input.name.trim(),
      role: input.role,
      passwordHash: await hashPassword(password),
      passwordTemporary: input.temporary ?? true,
      ...(by ? { createdBy: new Types.ObjectId(by) } : {}),
    });
    const s = doc.toObject() as StaffRecord;
    return { staff: staffView(s), temporaryPassword: password };
  }

  /**
   * An approved application: the account gets the password the applicant
   * chose (already hashed) and their verified email, so they sign in directly.
   */
  async createFromApplication(
    input: { email: string; name: string; passwordHash: string; role: StaffRole },
    by: string,
  ) {
    if (await this.staff.exists({ email: input.email })) {
      throw new AppException(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        "A staff account with that email exists",
      );
    }
    const doc = await this.staff.create({
      email: input.email,
      name: input.name,
      role: input.role,
      passwordHash: input.passwordHash,
      passwordTemporary: false,
      emailVerifiedAt: new Date(),
      createdBy: new Types.ObjectId(by),
    });
    return doc.toObject() as StaffRecord;
  }

  /** Emails a one-time link of `purpose` to the account's address. */
  sendLink(s: StaffRecord, purpose: "invite" | "activate" | "reset") {
    return this.links.send(
      { purpose, staffId: s._id.toString(), email: s.email, v: s.sessionVersion ?? 0 },
      s.name,
    );
  }

  /** Public "forgot password": a reset link if the account exists and is active. Same reply either way. */
  async requestPasswordReset(emailRaw: string) {
    const s = await this.staff.findOne({ email: emailRaw.trim().toLowerCase() }).lean<StaffRecord>();
    if (s?.active) await this.sendLink(s, "reset");
  }

  /**
   * Set-password link (after signing in with a temporary password, forgot
   * password, or an invite) → the new password replaces the old / temporary
   * one. Confirms the email, ends every other session, and returns the account
   * (the caller signs this browser in).
   */
  async setPasswordWithLink(token: string, password: string): Promise<StaffRecord> {
    this.checkStrength(password);
    const link = await this.links.consume(token, ["invite", "activate", "reset"]);
    const s = await this.staff.findById(link.staffId).lean<StaffRecord>();
    if (!s || !s.active || s.email !== link.email || (s.sessionVersion ?? 0) !== link.v) {
      throw new AppException(
        ErrorCode.TOKEN_INVALID,
        HttpStatus.BAD_REQUEST,
        "This link is no longer valid. Ask for a new one.",
      );
    }
    if (await verifyPassword(password, s.passwordHash)) {
      // The link is used up: ask for a new one rather than reusing the old password.
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        HttpStatus.BAD_REQUEST,
        "Choose a new password, not the temporary / old one. Sign in again to get a new link.",
        { password: "Same as the old password" },
      );
    }
    const now = new Date();
    return (await this.staff
      .findByIdAndUpdate(
        s._id,
        {
          $set: {
            passwordHash: await hashPassword(password),
            passwordTemporary: false,
            emailVerifiedAt: s.emailVerifiedAt ?? now,
          },
          $inc: { sessionVersion: 1 },
        },
        { new: true },
      )
      .lean<StaffRecord>())!;
  }

  list() {
    return this.staff
      .find()
      .sort({ createdAt: 1 })
      .lean<StaffRecord[]>()
      .then((r) => r.map(staffView));
  }

  async update(id: string, patch: { name?: string; role?: StaffRole; active?: boolean }, by: StaffUser) {
    const target = await this.get(id);
    if (
      target._id.toString() === by.id &&
      ((patch.role !== undefined && patch.role !== "super_admin") || patch.active === false)
    ) {
      throw new AppException(
        ErrorCode.FORBIDDEN,
        HttpStatus.FORBIDDEN,
        "You can't demote or deactivate yourself",
      );
    }
    if (
      target.role === "super_admin" &&
      ((patch.role !== undefined && patch.role !== "super_admin") || patch.active === false)
    ) {
      await this.keepOneSuperAdmin(target._id);
    }
    const set: Partial<Staff> = {};
    if (patch.name !== undefined) set.name = patch.name.trim();
    if (patch.role !== undefined) set.role = patch.role;
    if (patch.active !== undefined) set.active = patch.active;
    const roleOrAccess = (patch.role && patch.role !== target.role) || patch.active === false;
    const doc = await this.staff
      .findByIdAndUpdate(
        id,
        { $set: set, ...(roleOrAccess ? { $inc: { sessionVersion: 1 } } : {}) },
        { new: true },
      )
      .lean<StaffRecord>();
    return staffView(doc!);
  }

  /**
   * Super admin resets someone's password: a new TEMPORARY password (shown
   * once to the super admin); the old one and their sessions stop working at
   * once. Signing in with it emails them a link to set their own.
   */
  async resetPassword(id: string, password = generatePassword()) {
    await this.get(id);
    this.checkStrength(password);
    const s = (await this.staff
      .findByIdAndUpdate(
        id,
        {
          $set: { passwordHash: await hashPassword(password), passwordTemporary: true },
          $inc: { sessionVersion: 1 },
        },
        { new: true },
      )
      .lean<StaffRecord>())!;
    return { email: s.email, temporaryPassword: password };
  }

  async changeOwnPassword(id: string, current: string, next: string) {
    const s = await this.get(id);
    if (!(await verifyPassword(current, s.passwordHash))) {
      throw new AppException(
        ErrorCode.INVALID_CREDENTIALS,
        HttpStatus.BAD_REQUEST,
        "Current password is wrong",
        {
          currentPassword: "Wrong password",
        },
      );
    }
    this.checkStrength(next);
    await this.staff.updateOne(
      { _id: id },
      {
        $set: { passwordHash: await hashPassword(next), passwordTemporary: false },
        $inc: { sessionVersion: 1 },
      },
    );
  }

  // ── Access requests ──

  /**
   * Public: someone asks for an account. The reply is the same whether or not
   * the email already has an account or a pending request (no enumeration).
   */
  async requestAccess(input: { email: string; name: string; reason?: string }) {
    const email = input.email.trim().toLowerCase();
    const known =
      (await this.staff.exists({ email })) || (await this.requests.exists({ email, status: "pending" }));
    if (known) return;
    await this.requests.create({ email, name: input.name.trim(), reason: input.reason?.trim() ?? "" });
    const supers = await this.staff.find({ role: "super_admin", active: true }, { email: 1 }).lean();
    const reviewUrl = `${this.cfg.WEB_URL.replace(/\/$/, "")}/admin/staff`;
    for (const s of supers) {
      await this.notifications.send({
        to: { email: s.email },
        template: "staff.access_request",
        channels: ["email"],
        data: { name: input.name.trim(), email, reason: input.reason?.trim() ?? "", reviewUrl },
      });
    }
  }

  async listRequests(status: AccessRequestStatus = "pending") {
    const rows = await this.requests
      .find({ status })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean<StaffAccessRequestRecord[]>();
    return rows.map((r) => ({
      id: r._id.toString(),
      email: r.email,
      name: r.name,
      reason: r.reason,
      status: r.status,
      role: r.role ?? null,
      decidedByEmail: r.decidedByEmail ?? null,
      decidedAt: r.decidedAt ?? null,
      createdAt: r.createdAt,
    }));
  }

  pendingRequestCount() {
    return this.requests.countDocuments({ status: "pending" });
  }

  /** Approve: creates the account with `role` and a temporary password (returned once). */
  async approveRequest(id: string, role: StaffRole, by: StaffUser) {
    const r = await this.pendingRequest(id);
    const created = await this.create({ email: r.email, name: r.name, role }, by.id);
    await this.requests.updateOne(
      { _id: r._id },
      {
        $set: {
          status: "approved",
          role,
          decidedBy: new Types.ObjectId(by.id),
          decidedByEmail: by.email,
          decidedAt: new Date(),
        },
      },
    );
    return created;
  }

  async declineRequest(id: string, by: StaffUser) {
    const r = await this.pendingRequest(id);
    await this.requests.updateOne(
      { _id: r._id },
      {
        $set: {
          status: "declined",
          decidedBy: new Types.ObjectId(by.id),
          decidedByEmail: by.email,
          decidedAt: new Date(),
        },
      },
    );
    return r;
  }

  private async pendingRequest(id: string) {
    if (!Types.ObjectId.isValid(id)) throw this.requestNotFound();
    const r = await this.requests.findById(id).lean<StaffAccessRequestRecord>();
    if (!r) throw this.requestNotFound();
    if (r.status !== "pending") {
      throw new AppException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, `This request was already ${r.status}`);
    }
    return r;
  }

  private requestNotFound() {
    return new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Access request not found");
  }

  // ── Sessions ──

  setSession(res: Response, s: StaffRecord) {
    const claims: AdminClaims = {
      typ: "admin",
      sub: s._id.toString(),
      role: s.role,
      v: s.sessionVersion ?? 0,
    };
    const token = jwt.sign(claims, this.cfg.JWT_ACCESS_SECRET, {
      algorithm: "HS256",
      expiresIn: SESSION_TTL_SEC,
      issuer: ISSUER,
    });
    res.cookie(ADMIN_COOKIE, token, { ...this.cookieBase(), maxAge: SESSION_TTL_SEC * 1000 });
  }

  clearSession(res: Response) {
    res.clearCookie(ADMIN_COOKIE, this.cookieBase());
  }

  /** Verifies the cookie and re-reads the account, so role changes and deactivation apply at once. */
  async fromRequest(req: Request): Promise<StaffUser> {
    const token = (req.cookies as Record<string, unknown> | undefined)?.[ADMIN_COOKIE];
    const unauthorized = () =>
      new AppException(ErrorCode.UNAUTHORIZED, HttpStatus.UNAUTHORIZED, "Please sign in to the admin portal");
    if (typeof token !== "string" || !token) throw unauthorized();
    let claims: AdminClaims;
    try {
      claims = jwt.verify(token, this.cfg.JWT_ACCESS_SECRET, {
        algorithms: ["HS256"],
        issuer: ISSUER,
      }) as AdminClaims;
    } catch {
      throw unauthorized();
    }
    if (claims.typ !== "admin" || !Types.ObjectId.isValid(claims.sub)) throw unauthorized();
    const s = await this.staff.findById(claims.sub).lean<StaffRecord>();
    if (!s || !s.active || (s.sessionVersion ?? 0) !== claims.v) throw unauthorized();
    return { id: s._id.toString(), email: s.email, name: s.name, role: s.role };
  }

  // ── Audit ──

  audit(by: StaffUser, action: string, target = "", detail: object = {}) {
    return this.audits.create({
      staffId: new Types.ObjectId(by.id),
      staffEmail: by.email,
      action,
      target,
      detail,
    });
  }

  async auditLog(page: number, pageSize: number) {
    const [items, total] = await Promise.all([
      this.audits
        .find()
        .sort({ at: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .lean(),
      this.audits.countDocuments(),
    ]);
    return {
      items: items.map((a) => ({
        id: a._id.toString(),
        staffEmail: a.staffEmail,
        action: a.action,
        target: a.target,
        detail: a.detail,
        at: a.at,
      })),
      page,
      pageSize,
      total,
    };
  }

  // ── Helpers ──

  async get(id: string) {
    if (!Types.ObjectId.isValid(id)) throw this.notFound();
    const s = await this.staff.findById(id).lean<StaffRecord>();
    if (!s) throw this.notFound();
    return s;
  }

  private notFound() {
    return new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Staff account not found");
  }

  private async keepOneSuperAdmin(except: Types.ObjectId) {
    const others = await this.staff.countDocuments({
      role: "super_admin",
      active: true,
      _id: { $ne: except },
    });
    if (others === 0) {
      throw new AppException(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        "There must always be one active super admin",
      );
    }
  }

  private checkStrength(password: string) {
    if (password.length < MIN_PASSWORD) {
      throw new AppException(
        ErrorCode.VALIDATION_FAILED,
        HttpStatus.BAD_REQUEST,
        `Use at least ${MIN_PASSWORD} characters`,
        { password: `At least ${MIN_PASSWORD} characters` },
      );
    }
  }

  cookieBase(): CookieOptions {
    // Strict: the portal is same-site only; never sent on links from other sites.
    return { httpOnly: true, sameSite: "strict", secure: this.cfg.isProduction, path: "/" };
  }
}
