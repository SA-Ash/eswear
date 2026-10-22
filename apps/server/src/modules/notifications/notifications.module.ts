import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { NotificationLogDoc, NotificationLogSchema } from "./notification-log.schema";
import { NotificationsProcessor } from "./notifications.processor";
import { NotificationsService } from "./notifications.service";
import {
  ConsoleSmsProvider,
  ConsoleWhatsAppProvider,
  MemoryEmailProvider,
  MemorySmsProvider,
  MemoryWhatsAppProvider,
} from "./providers/dev.providers";
import { Msg91SmsProvider, Msg91WhatsAppProvider } from "./providers/msg91.providers";
import { EMAIL_PROVIDER, SMS_PROVIDER, WHATSAPP_PROVIDER } from "./providers/providers";
import { ResendEmailProvider } from "./providers/resend-email.provider";
import { SmtpEmailProvider } from "./providers/smtp-email.provider";

/**
 * Providers are chosen by EMAIL_PROVIDER / SMS_PROVIDER / WHATSAPP_PROVIDER
 * (validated in config). NOTIFICATION_PREFERENCES comes from the global UsersModule.
 */
@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: NotificationLogDoc.name, schema: NotificationLogSchema }])],
  providers: [
    NotificationsService,
    NotificationsProcessor,
    {
      provide: EMAIL_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (cfg: AppConfig) => {
        switch (cfg.EMAIL_PROVIDER) {
          case "resend":
            return new ResendEmailProvider(cfg.RESEND_API_KEY!, cfg.EMAIL_FROM);
          case "memory":
            return new MemoryEmailProvider();
          default:
            return new SmtpEmailProvider(cfg.SMTP_URL, cfg.EMAIL_FROM);
        }
      },
    },
    {
      provide: SMS_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (cfg: AppConfig) =>
        cfg.SMS_PROVIDER === "msg91"
          ? new Msg91SmsProvider(cfg.MSG91_AUTH_KEY!)
          : cfg.SMS_PROVIDER === "memory"
            ? new MemorySmsProvider()
            : new ConsoleSmsProvider(),
    },
    {
      provide: WHATSAPP_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (cfg: AppConfig) =>
        cfg.WHATSAPP_PROVIDER === "msg91"
          ? new Msg91WhatsAppProvider(cfg.MSG91_AUTH_KEY!, cfg.MSG91_WHATSAPP_NUMBER!)
          : cfg.WHATSAPP_PROVIDER === "memory"
            ? new MemoryWhatsAppProvider()
            : new ConsoleWhatsAppProvider(),
    },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
