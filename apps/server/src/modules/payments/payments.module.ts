import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { MockPaymentProvider } from "./mock.provider";
import { PAYMENT_PROVIDER } from "./payment-provider";
import { PaymentDoc, PaymentDocSchema } from "./payment.schema";
import { PaymentsService } from "./payments.service";
import { RazorpayProvider } from "./razorpay.provider";

/** Payments (global, in CoreModule): provider from PAYMENTS_PROVIDER. */
@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: PaymentDoc.name, schema: PaymentDocSchema }])],
  providers: [
    PaymentsService,
    {
      provide: PAYMENT_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (cfg: AppConfig) =>
        cfg.PAYMENTS_PROVIDER === "razorpay"
          ? new RazorpayProvider({
              baseUrl: cfg.RAZORPAY_BASE_URL,
              keyId: cfg.RAZORPAY_KEY_ID!,
              keySecret: cfg.RAZORPAY_KEY_SECRET!,
              webhookSecret: cfg.RAZORPAY_WEBHOOK_SECRET!,
            })
          : new MockPaymentProvider(),
    },
  ],
  exports: [PaymentsService, PAYMENT_PROVIDER],
})
export class PaymentsModule {}
