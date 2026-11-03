import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { PinQuerySchema, ServiceabilitySchema } from "@eswear/shared";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";
import { type AuthUser, CurrentUser } from "../auth/current-user.decorator";
import { SessionGuard } from "../auth/session.guard";
import { ShippingService } from "./shipping.service";

class PinQueryDto extends createZodDto(PinQuerySchema) {}
class ServiceabilityDto extends createZodDto(ServiceabilitySchema) {}

@ApiTags("shipping")
@Controller()
export class ShippingController {
  constructor(private readonly shipping: ShippingService) {}

  /** "Check delivery" for a PIN: options with dates (base fees), COD availability. */
  @Get("shipping/serviceability")
  @RateLimit({ key: "ip", limit: 60, windowSec: 60, name: "serviceability" })
  @ZodResponse({ type: ServiceabilityDto })
  serviceability(@Query() q: PinQueryDto) {
    return this.shipping.serviceability(q.pin);
  }

  /** Checkout 04b: Standard / Express with dates and this cart's fees. */
  @Get("checkout/delivery-options")
  @ApiCookieAuth("es_at")
  @UseGuards(SessionGuard)
  @RateLimit({ key: "user", limit: 60, windowSec: 60, name: "delivery-options" })
  @ZodResponse({ type: ServiceabilityDto })
  deliveryOptions(@CurrentUser() user: AuthUser, @Query() q: PinQueryDto) {
    return this.shipping.deliveryOptions(user.id, q.pin);
  }
}
