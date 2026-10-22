import { Body, Controller, HttpCode, HttpStatus, Inject, Param, Post, UseGuards } from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { QueueName } from "../../infra/queue/queue-names";
import { WebhookIntakeService } from "../../infra/webhooks/webhook-intake.service";
import { SessionGuard } from "../auth/session.guard";

/**
 * Development only (SHIPPING_PROVIDER=mock): pretend Shiprocket sent a
 * tracking update, e.g. POST /v1/dev/shipments/MOCKAWB1234/DELIVERED.
 * Goes through the real webhook pipeline.
 */
@ApiTags("dev")
@ApiCookieAuth("es_at")
@Controller("dev/shipments")
@UseGuards(SessionGuard)
export class DevShipmentsController {
  constructor(
    private readonly intake: WebhookIntakeService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  @Post(":awb/:status")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "user", limit: 60, windowSec: 600, name: "dev-sim" })
  async simulate(@Param("awb") awb: string, @Param("status") status: string, @Body() _body: unknown) {
    // Never in production, except a staging build that opted into the mock.
    if (this.cfg.SHIPPING_PROVIDER !== "mock" || (this.cfg.isProduction && !this.cfg.SHIPPING_ALLOW_MOCK))
      throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Not found");
    const current = status.replace(/[_-]/g, " ").toUpperCase();
    await this.intake.intake(QueueName.WebhooksShiprocket, {
      provider: "shiprocket",
      eventId: `${awb}__${current.replace(/\s/g, "_")}__${Date.now()}`,
      type: current,
      payload: { awb, current_status: current, shipment_status: current },
    });
    return { ok: true, awb, status: current };
  }
}
