import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import {
  Coupon,
  CouponGrant,
  CouponGrantSchema,
  CouponRedemption,
  CouponRedemptionSchema,
  CouponSchema,
} from "./coupon.schema";
import { CouponsService } from "./coupons.service";
import { PricingController } from "./pricing.controller";
import { PricingJobs } from "./pricing.jobs";
import { PricingService } from "./pricing.service";
import { StoreCreditEntry, StoreCreditEntrySchema } from "./store-credit.schema";
import { StoreCreditService } from "./store-credit.service";

/** Pricing, coupons and store credit (global, in CoreModule). */
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Coupon.name, schema: CouponSchema },
      { name: CouponRedemption.name, schema: CouponRedemptionSchema },
      { name: CouponGrant.name, schema: CouponGrantSchema },
      { name: StoreCreditEntry.name, schema: StoreCreditEntrySchema },
    ]),
  ],
  providers: [PricingService, CouponsService, StoreCreditService],
  exports: [PricingService, CouponsService, StoreCreditService],
})
export class PricingModule {}

/** API: `/v1/pricing/preview`, `/v1/me/store-credit`. */
@Module({ controllers: [PricingController] })
export class PricingHttpModule {}

/** Worker: WELCOME10 on sign-up. */
@Module({ providers: [PricingJobs] })
export class PricingWorkerModule {}
