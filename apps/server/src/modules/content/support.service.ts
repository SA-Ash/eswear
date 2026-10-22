import { randomBytes } from "node:crypto";
import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type Model, Types } from "mongoose";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { NotificationsService } from "../notifications/notifications.service";
import {
  ContactMessageDoc,
  NewsletterSubscriberDoc,
  type NewsletterSubscriberRecord,
} from "./content.schema";

/** Contact form (05c/05d) and newsletter (footer). */
@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    @InjectModel(ContactMessageDoc.name) private readonly messages: Model<ContactMessageDoc>,
    @InjectModel(NewsletterSubscriberDoc.name) private readonly subscribers: Model<NewsletterSubscriberDoc>,
    private readonly notifications: NotificationsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /**
   * Stores the message, emails the sender a copy and the team inbox. A filled
   * honeypot (`website`) is accepted silently and dropped.
   */
  async contact(
    input: {
      firstName: string;
      lastName: string;
      email: string;
      phone?: string;
      message: string;
      website?: string;
    },
    userId?: string,
  ): Promise<{ received: true }> {
    if (input.website) {
      this.logger.warn({ email: input.email }, "Contact honeypot filled: dropped");
      return { received: true };
    }
    const email = input.email.toLowerCase();
    await this.messages.create({
      ...(userId ? { userId: new Types.ObjectId(userId) } : {}),
      firstName: input.firstName,
      lastName: input.lastName,
      email,
      phone: input.phone,
      message: input.message,
    });
    const name = `${input.firstName} ${input.lastName}`.trim();
    await this.notifications.send({
      to: { email },
      template: "contact.received",
      channels: ["email"],
      data: { firstName: input.firstName, message: input.message },
    });
    await this.notifications.send({
      to: { email: this.cfg.CONTACT_INBOX },
      template: "contact.internal",
      channels: ["email"],
      data: { name, email, phone: input.phone ?? null, message: input.message, signedIn: !!userId },
    });
    return { received: true };
  }

  /**
   * Double opt-in: sends a confirmation link. The answer is the same whether
   * or not the address is already subscribed (no account enumeration).
   */
  async subscribe(email: string, source: string): Promise<{ pending: true }> {
    const normalized = email.toLowerCase();
    const sub = await this.subscribers
      .findOneAndUpdate(
        { email: normalized },
        {
          $setOnInsert: { email: normalized, source, token: randomBytes(24).toString("base64url") },
          $unset: { unsubscribedAt: 1 },
        },
        { upsert: true, returnDocument: "after" },
      )
      .lean<NewsletterSubscriberRecord>();
    if (!sub!.consentAt || sub!.unsubscribedAt) {
      const base = this.cfg.WEB_URL.replace(/\/$/, "");
      await this.notifications.send({
        to: { email: normalized },
        template: "newsletter.confirm",
        channels: ["email"],
        data: {
          confirmUrl: `${base}/newsletter?confirm=${sub!.token}`,
          unsubscribeUrl: `${base}/newsletter?unsubscribe=${sub!.token}`,
        },
      });
    }
    return { pending: true };
  }

  /** The confirmation link: records consent. */
  async confirm(token: string): Promise<{ email: string; subscribed: true }> {
    const sub = await this.subscribers
      .findOneAndUpdate(
        { token },
        { $set: { consentAt: new Date() }, $unset: { unsubscribedAt: 1 } },
        { returnDocument: "after" },
      )
      .lean<NewsletterSubscriberRecord>();
    if (!sub) throw invalidLink();
    return { email: sub.email, subscribed: true };
  }

  async unsubscribe(token: string): Promise<{ email: string; subscribed: false }> {
    const sub = await this.subscribers
      .findOneAndUpdate({ token }, { $set: { unsubscribedAt: new Date() } }, { returnDocument: "after" })
      .lean<NewsletterSubscriberRecord>();
    if (!sub) throw invalidLink();
    return { email: sub.email, subscribed: false };
  }
}

const invalidLink = () =>
  new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "This link is no longer valid");
