import { Injectable, Logger } from "@nestjs/common";
import type { OutboxEventMap } from "@eswear/shared";
import { OutboxHandler } from "../../infra/outbox/outbox-handler.decorator";
import { CouponsService, WELCOME_COUPON } from "./coupons.service";

@Injectable()
export class PricingJobs {
  private readonly logger = new Logger(PricingJobs.name);

  constructor(private readonly coupons: CouponsService) {}

  /** Every new account gets WELCOME10 (first order only, once). */
  @OutboxHandler("UserRegistered")
  async grantWelcomeCoupon(payload: OutboxEventMap["UserRegistered"]): Promise<void> {
    if (!(await this.coupons.grant(WELCOME_COUPON, payload.userId, "signup"))) {
      this.logger.warn(`${WELCOME_COUPON} doesn't exist (run the seed); not granted to ${payload.userId}`);
    }
  }
}
