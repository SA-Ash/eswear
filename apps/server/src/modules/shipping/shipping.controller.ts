import { timingSafeEqual } from "node:crypto";
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiExcludeEndpoint, ApiTags } from "@nestjs/swagger";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { ErrorCode, PinQuerySchema, ServiceabilitySchema } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { QueueName } from "../../infra/queue/queue-names";
import { AlertsService } from "../../infra/observability/alerts.service";
import { WebhookIntakeService } from "../../infra/webhooks/webhook-intake.service";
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

interface ShiprocketWebhook {
  awb?: string | number;
  current_status?: string;
  current_status_id?: number;
  shipment_status?: string;
  current_timestamp?: string;
  order_id?: string;
}

/**
 * Shiprocket tracking webhook. Shiprocket sends the token configured in its
 * dashboard as `x-api-key`. Its dashboard rejects URLs containing
 * "shiprocket" (per their docs), so the same handler is also at
 * `/v1/webhooks/courier-updates`; register that one.
 */
@Controller("webhooks")
export class ShippingWebhookController {
  constructor(
    private readonly intake: WebhookIntakeService,
    private readonly alerts: AlertsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  @Post(["shiprocket", "courier-updates"])
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  async shiprocket(
    @Headers("x-api-key") token: string | undefined,
    @Body() body: ShiprocketWebhook,
  ): Promise<{ ok: true }> {
    const expected = this.cfg.SHIPROCKET_WEBHOOK_TOKEN;
    if (
      !expected ||
      !token ||
      token.length !== expected.length ||
      !timingSafeEqual(Buffer.from(token), Buffer.from(expected))
    ) {
      await this.alerts.webhookSignatureFailed("shiprocket");
      throw new AppException(
        ErrorCode.WEBHOOK_SIGNATURE_INVALID,
        HttpStatus.UNAUTHORIZED,
        "Invalid webhook token",
      );
    }
    if (!body?.awb) return { ok: true }; // test pings from the dashboard
    const awb = String(body.awb);
    await this.intake.intake(QueueName.WebhooksShiprocket, {
      provider: "shiprocket",
      eventId:
        `${awb}__${body.current_status_id ?? body.current_status ?? "x"}__${body.current_timestamp ?? ""}`.replace(
          /[:\s]/g,
          "_",
        ),
      type: (body.shipment_status ?? body.current_status ?? "update").toString(),
      payload: body as Record<string, unknown>,
    });
    return { ok: true };
  }
}
