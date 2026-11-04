import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type Model, Types } from "mongoose";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { ContactMessageDoc, type ContactStatus } from "../content/content.schema";
import { NotificationsService } from "../notifications/notifications.service";
import type { StaffUser } from "./staff.service";

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type MessageRecord = ContactMessageDoc & { _id: Types.ObjectId };

const view = (m: MessageRecord) => ({
  id: m._id.toString(),
  name: `${m.firstName} ${m.lastName ?? ""}`.trim(),
  email: m.email,
  phone: m.phone ?? null,
  message: m.message,
  status: m.status,
  customer: !!m.userId,
  replies: (m.replies ?? []).map((r) => ({ message: r.message, by: r.byName, at: r.at })),
  createdAt: m.createdAt,
});

/** Customer queries (the contact form): sales and up read, answer by email, close or mark spam. */
@Injectable()
export class QueriesService {
  constructor(
    @InjectModel(ContactMessageDoc.name) private readonly messages: Model<ContactMessageDoc>,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  async list(q: { status?: ContactStatus | "open"; q?: string; page: number; pageSize: number }) {
    const filter: Record<string, unknown> = {};
    if (q.status === "open") filter.status = { $in: ["new", "replied"] };
    else if (q.status) filter.status = q.status;
    const term = q.q?.trim();
    if (term) {
      const re = new RegExp(escapeRe(term), "i");
      filter.$or = [{ firstName: re }, { lastName: re }, { email: re }, { phone: re }, { message: re }];
    }
    const [items, total, counts] = await Promise.all([
      this.messages
        .find(filter)
        .sort({ createdAt: -1 })
        .skip((q.page - 1) * q.pageSize)
        .limit(q.pageSize)
        .lean<MessageRecord[]>(),
      this.messages.countDocuments(filter),
      this.messages.aggregate<{ _id: ContactStatus; n: number }>([
        { $group: { _id: "$status", n: { $sum: 1 } } },
      ]),
    ]);
    return {
      items: items.map(view),
      page: q.page,
      pageSize: q.pageSize,
      total,
      counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) as Partial<Record<ContactStatus, number>>,
    };
  }

  async get(id: string) {
    return view(await this.find(id));
  }

  /** Emails the answer to the customer (their reply comes back to CONTACT_INBOX) and records it. */
  async reply(by: StaffUser, id: string, message: string) {
    const m = await this.find(id);
    if (m.status === "spam") {
      throw new AppException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, "This message is marked as spam");
    }
    await this.notifications.send({
      to: { email: m.email },
      template: "contact.reply",
      channels: ["email"],
      data: {
        firstName: m.firstName,
        reply: message.trim(),
        original: m.message,
        staffName: by.name.split(" ")[0] ?? by.name,
        replyTo: this.cfg.CONTACT_INBOX,
      },
    });
    const updated = await this.messages
      .findByIdAndUpdate(
        m._id,
        {
          $push: { replies: { message: message.trim(), byEmail: by.email, byName: by.name, at: new Date() } },
          $set: { status: "replied" },
        },
        { returnDocument: "after" },
      )
      .lean<MessageRecord>();
    return view(updated!);
  }

  async setStatus(id: string, status: ContactStatus) {
    const m = await this.find(id);
    const updated = await this.messages
      .findByIdAndUpdate(m._id, { $set: { status } }, { returnDocument: "after" })
      .lean<MessageRecord>();
    return view(updated!);
  }

  openCount() {
    return this.messages.countDocuments({ status: "new" });
  }

  private async find(id: string) {
    const notFound = () => new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Query not found");
    if (!Types.ObjectId.isValid(id)) throw notFound();
    const m = await this.messages.findById(id).lean<MessageRecord>();
    if (!m) throw notFound();
    return m;
  }
}
