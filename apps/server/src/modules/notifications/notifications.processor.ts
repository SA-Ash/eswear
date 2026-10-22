import { Inject, Injectable, Logger } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type Job, UnrecoverableError } from "bullmq";
import type { Model } from "mongoose";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { QueueProcessor } from "../../infra/queue/queue.decorators";
import { QueueName } from "../../infra/queue/queue-names";
import type { Channel, ProviderResult } from "./notification.types";
import { NotificationLogDoc } from "./notification-log.schema";
import type { NotificationJob } from "./notifications.service";
import {
  EMAIL_PROVIDER,
  type EmailProvider,
  ProviderError,
  SMS_PROVIDER,
  type SmsProvider,
  WHATSAPP_PROVIDER,
  type WhatsAppProvider,
} from "./providers/providers";
import { TEMPLATES } from "./templates";
import type { NotificationTemplate } from "./templates/template.types";

/** Worker-only: renders and delivers queued notifications. */
@Injectable()
export class NotificationsProcessor {
  private readonly logger = new Logger("Notifications");

  constructor(
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
    @Inject(SMS_PROVIDER) private readonly sms: SmsProvider,
    @Inject(WHATSAPP_PROVIDER) private readonly whatsapp: WhatsAppProvider,
    @InjectModel(NotificationLogDoc.name) private readonly log: Model<NotificationLogDoc>,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  @QueueProcessor(QueueName.Notifications)
  async handle(job: Job<NotificationJob>): Promise<void> {
    const { template: key, channel, to, data } = job.data;
    const template = TEMPLATES[key] as NotificationTemplate<unknown>;
    const attempt = job.attemptsMade + 1;

    if (channel === "email") {
      const content = template.email!(data);
      await this.deliver(job, "email", to.email!, attempt, this.email.name, () =>
        this.email.send({ to: to.email!, ...content }),
      );
      return;
    }

    if (channel === "whatsapp") {
      await this.sendWhatsApp(job, attempt);
      return;
    }

    // SMS, falling back to WhatsApp immediately for OTPs (they expire fast).
    const sms = template.sms!;
    try {
      await this.deliver(job, "sms", to.phone!, attempt, this.sms.name, () =>
        this.sms.send({
          to: to.phone!,
          text: sms.text(data),
          templateId: sms.templateId(this.cfg),
          vars: sms.vars(data),
        }),
      );
    } catch (smsError) {
      if (template.smsFallback !== "whatsapp" || !template.whatsapp) throw smsError;
      this.logger.warn(`SMS failed for ${key}, trying WhatsApp: ${(smsError as Error).message}`);
      await this.sendWhatsApp(job, attempt);
    }
  }

  private sendWhatsApp(job: Job<NotificationJob>, attempt: number) {
    const { template: key, to, data } = job.data;
    const wa = (TEMPLATES[key] as NotificationTemplate<unknown>).whatsapp!;
    return this.deliver(job, "whatsapp", to.phone!, attempt, this.whatsapp.name, () =>
      this.whatsapp.send({
        to: to.phone!,
        text: wa.text(data),
        template: wa.template,
        language: wa.language,
        params: wa.params(data),
      }),
    );
  }

  /** Runs one provider call and logs the attempt either way. */
  private async deliver(
    job: Job<NotificationJob>,
    channel: Channel,
    to: string,
    attempt: number,
    provider: string,
    send: () => Promise<ProviderResult>,
  ): Promise<void> {
    const base = { userId: job.data.userId, channel, template: job.data.template, to, provider, attempt };
    try {
      const result = await send();
      await this.log.create({ ...base, status: "sent", providerRef: result.providerRef });
    } catch (err) {
      const message = (err as Error).message;
      await this.log.create({ ...base, status: "failed", error: message });
      // Permanent provider errors (bad number, unverified sender) skip retries.
      if (err instanceof ProviderError && !err.retryable) throw new UnrecoverableError(message);
      throw err;
    }
  }
}
