import { Inject, Injectable } from "@nestjs/common";
import { QueueName } from "../../infra/queue/queue-names";
import { QueueService } from "../../infra/queue/queue.service";
import type { Channel, Recipient } from "./notification.types";
import { NOTIFICATION_PREFERENCES, type NotificationPreferences } from "./notification-preferences";
import { TEMPLATES, type TemplateData, type TemplateKey } from "./templates";

export interface SendRequest<K extends TemplateKey> {
  userId?: string;
  to: Recipient;
  template: K;
  channels: Channel[];
  data: TemplateData[K];
  /** OTPs, order confirmations: ignore preferences, retry fast. */
  critical?: boolean;
}

export interface NotificationJob {
  userId?: string;
  to: Recipient;
  template: TemplateKey;
  channel: Channel;
  data: unknown;
}

/**
 * The only way to send email, SMS or WhatsApp:
 *
 *   await notifications.send({ to: { phone }, template: "otp.signup", channels: ["sms"], data, critical: true });
 *
 * Enqueues one job per channel on the `notifications` queue; the worker
 * renders and delivers it (with retries, SMS→WhatsApp fallback for OTPs and
 * a `notification_log` entry per attempt).
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly queues: QueueService,
    @Inject(NOTIFICATION_PREFERENCES) private readonly prefs: NotificationPreferences,
  ) {}

  async send<K extends TemplateKey>(req: SendRequest<K>): Promise<void> {
    const template = TEMPLATES[req.template];
    for (const channel of req.channels) {
      if (!template[channel]) throw new Error(`Template "${req.template}" has no ${channel} version`);
      const address = channel === "email" ? req.to.email : req.to.phone;
      if (!address)
        throw new Error(`No ${channel === "email" ? "email" : "phone"} to send "${req.template}" to`);

      if (
        !req.critical &&
        template.preference &&
        req.userId &&
        !(await this.prefs.allows(req.userId, req.template, channel))
      ) {
        continue;
      }

      const job: NotificationJob = {
        userId: req.userId,
        to: req.to,
        template: req.template,
        channel,
        data: req.data,
      };
      await this.queues.add(QueueName.Notifications, `${req.template}.${channel}`, job, {
        // OTPs are useless after a few minutes: retry quickly, then give up.
        ...(req.critical ? { attempts: 3, backoff: { type: "exponential", delay: 1000 } } : {}),
      });
    }
  }
}
