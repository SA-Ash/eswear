import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { createZodDto, ZodResponse } from "nestjs-zod";
import {
  formatINR,
  paise,
  PricingPreviewQuerySchema,
  PricingPreviewSchema,
  QuoteRequestSchema,
  QuoteSchema,
  StoreCreditSchema,
} from "@eswear/shared";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";
import { type AuthUser, CurrentUser } from "../auth/current-user.decorator";
import { OptionalSessionGuard, SessionGuard } from "../auth/session.guard";
import { PricingService } from "./pricing.service";
import { StoreCreditService } from "./store-credit.service";

class PricingPreviewQueryDto extends createZodDto(PricingPreviewQuerySchema) {}
class PricingPreviewDto extends createZodDto(PricingPreviewSchema) {}
class StoreCreditDto extends createZodDto(StoreCreditSchema) {}
class QuoteRequestDto extends createZodDto(QuoteRequestSchema) {}
class QuoteDto extends createZodDto(QuoteSchema) {}

@ApiTags("pricing")
@Controller()
export class PricingController {
  constructor(
    private readonly pricing: PricingService,
    private readonly storeCredit: StoreCreditService,
  ) {}

  /** Product page price box (one-time, 3-pack, Refill 1 pair / 3-pack box) for a SKU. */
  @Get("pricing/preview")
  @ZodResponse({ type: PricingPreviewDto })
  preview(@Query() q: PricingPreviewQueryDto) {
    return this.pricing.preview(q.sku);
  }

  /**
   * Prices any lines (guest carts before login, reorder previews). Signed-in
   * users get their coupons and store credit. A bad coupon is reported in
   * `couponError`, not as an error.
   */
  @Post("pricing/quote")
  @HttpCode(HttpStatus.OK)
  @UseGuards(OptionalSessionGuard)
  @RateLimit({ key: "ip", limit: 120, windowSec: 60, name: "quote" })
  @ZodResponse({ type: QuoteDto })
  quote(@CurrentUser() user: AuthUser | undefined, @Body() body: QuoteRequestDto) {
    return this.pricing.quote({ ...body, userId: user?.id, useStoreCredit: !!user && body.useStoreCredit });
  }

  /** Balance and the latest 50 ledger entries. */
  @Get("me/store-credit")
  @ApiCookieAuth("es_at")
  @UseGuards(SessionGuard)
  @ZodResponse({ type: StoreCreditDto })
  async storeCreditBalance(@CurrentUser() user: AuthUser) {
    const [balance, entries] = await Promise.all([
      this.storeCredit.balance(user.id),
      this.storeCredit.history(user.id),
    ]);
    return {
      balance,
      formatted: formatINR(paise(balance)),
      entries: entries.map((e) => ({
        id: e._id.toString(),
        delta: e.deltaPaise,
        reason: e.reason,
        orderId: e.orderId ?? null,
        note: e.note ?? null,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }
}
