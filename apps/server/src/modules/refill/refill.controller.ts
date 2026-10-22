import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { z } from "zod";
import {
  PaymentSessionSchema,
  RefillAddressSchema,
  RefillCancelSchema,
  RefillDelaySchema,
  RefillFrequencyUpdateSchema,
  RefillNextBoxSchema,
  RefillPauseSchema,
  RefillPlanViewSchema,
  RefillSkipSchema,
} from "@eswear/shared";
import { type AuthUser, CurrentUser } from "../auth/current-user.decorator";
import { SessionGuard } from "../auth/session.guard";
import { Idempotent } from "../../common/idempotency/idempotent.decorator";
import { RefillEngine } from "./refill.engine";
import { RefillService } from "./refill.service";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";

class PlanDto extends createZodDto(RefillPlanViewSchema) {}
class NextBoxDto extends createZodDto(RefillNextBoxSchema) {}
class FrequencyDto extends createZodDto(RefillFrequencyUpdateSchema) {}
class SkipDto extends createZodDto(RefillSkipSchema) {}
class DelayDto extends createZodDto(RefillDelaySchema) {}
class PauseDto extends createZodDto(RefillPauseSchema) {}
class CancelDto extends createZodDto(RefillCancelSchema) {}
class AddressDto extends createZodDto(RefillAddressSchema) {}
class SessionDto extends createZodDto(PaymentSessionSchema) {}
class CancelledDto extends createZodDto(z.object({ cancelled: z.literal(true) })) {}

/** Refill Plan (06r, 06j, 06k, Refill card on 06). Every change returns the whole plan. */
@ApiTags("refill")
@ApiCookieAuth("es_at")
@Controller("me/refill")
@UseGuards(SessionGuard)
export class RefillController {
  constructor(
    private readonly refill: RefillService,
    private readonly engine: RefillEngine,
  ) {}

  /** Plan, next box (with lock date), upcoming and past boxes, box price, savings. 404 without a plan. */
  @Get()
  @ZodResponse({ type: PlanDto })
  get(@CurrentUser() user: AuthUser) {
    return this.refill.view(user.id);
  }

  /** The pairs for the next box onwards (1–6). Refused once the next box locks. */
  @Put("next-box")
  @ZodResponse({ type: PlanDto })
  @RateLimit({ key: "user", limit: 60, windowSec: 3600, name: "refill-edit" })
  nextBox(@CurrentUser() user: AuthUser, @Body() body: NextBoxDto) {
    return this.refill.editNextBox(user.id, body.pairs);
  }

  @Patch("frequency")
  @ZodResponse({ type: PlanDto })
  @RateLimit({ key: "user", limit: 60, windowSec: 3600, name: "refill-edit" })
  frequency(@CurrentUser() user: AuthUser, @Body() body: FrequencyDto) {
    return this.refill.setFrequency(user.id, body.frequencyMonths);
  }

  @Post("boxes/:id/skip")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: PlanDto })
  @RateLimit({ key: "user", limit: 60, windowSec: 3600, name: "refill-edit" })
  skip(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: SkipDto) {
    return this.refill.skip(user.id, id, body.reason);
  }

  /** Up to 8 weeks from the box's original date; later boxes move with it. */
  @Post("boxes/:id/delay")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: PlanDto })
  @RateLimit({ key: "user", limit: 60, windowSec: 3600, name: "refill-edit" })
  delay(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: DelayDto) {
    return this.refill.delay(user.id, id, body.weeks);
  }

  @Post("boxes/:id/undo")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: PlanDto })
  @RateLimit({ key: "user", limit: 60, windowSec: 3600, name: "refill-edit" })
  undo(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.refill.undo(user.id, id);
  }

  @Post("pause")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: PlanDto })
  @RateLimit({ key: "user", limit: 60, windowSec: 3600, name: "refill-edit" })
  pause(@CurrentUser() user: AuthUser, @Body() body: PauseDto) {
    return this.refill.pause(user.id, body.months);
  }

  @Post("resume")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: PlanDto })
  @RateLimit({ key: "user", limit: 60, windowSec: 3600, name: "refill-edit" })
  resume(@CurrentUser() user: AuthUser) {
    return this.refill.resume(user.id);
  }

  @Post("cancel")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: CancelledDto })
  @RateLimit({ key: "user", limit: 60, windowSec: 3600, name: "refill-edit" })
  cancel(@CurrentUser() user: AuthUser, @Body() body: CancelDto) {
    return this.refill.cancel(user.id, body.reason, body.comment);
  }

  @Patch("address")
  @ZodResponse({ type: PlanDto })
  @RateLimit({ key: "user", limit: 60, windowSec: 3600, name: "refill-edit" })
  address(@CurrentUser() user: AuthUser, @Body() body: AddressDto) {
    return this.refill.setAddress(user.id, body.addressId);
  }

  /** Opens Razorpay for a ₹1 payment that registers the new card / UPI AutoPay (refunded). */
  /** Charges the next box today and restarts the cycle from today (06h). Not while a box is on its way. */
  @Post("ship-now")
  @HttpCode(HttpStatus.OK)
  @Idempotent()
  @ZodResponse({ type: PlanDto })
  @RateLimit({ key: "user", limit: 5, windowSec: 3600, name: "refill-ship-now" })
  shipNow(@CurrentUser() user: AuthUser) {
    return this.engine.shipNow(user.id);
  }

  @Patch("payment")
  @ZodResponse({ type: SessionDto })
  @RateLimit({ key: "user", limit: 10, windowSec: 3600, name: "refill-payment" })
  payment(@CurrentUser() user: AuthUser) {
    return this.refill.startPaymentUpdate(user.id);
  }
}
