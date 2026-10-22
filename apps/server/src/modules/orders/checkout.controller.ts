import { createHash } from "node:crypto";
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiExcludeEndpoint, ApiNoContentResponse, ApiTags } from "@nestjs/swagger";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { z } from "zod";
import {
  CheckoutRequestSchema,
  CheckoutResponseSchema,
  CheckoutStatusSchema,
  ErrorCode,
  PaymentVerifySchema,
  SavedPaymentMethodSchema,
} from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { RawBody } from "../../common/http/raw-body";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { Idempotent, IDEMPOTENCY_HEADER } from "../../common/idempotency/idempotent.decorator";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";
import { QueueName } from "../../infra/queue/queue-names";
import { AlertsService } from "../../infra/observability/alerts.service";
import { WebhookIntakeService } from "../../infra/webhooks/webhook-intake.service";
import { type AuthUser, CurrentUser } from "../auth/current-user.decorator";
import { SessionGuard } from "../auth/session.guard";
import { PaymentsService } from "../payments/payments.service";
import { CheckoutService } from "./checkout.service";
import { OrdersService } from "./orders.service";

class CheckoutRequestDto extends createZodDto(CheckoutRequestSchema) {}
class PaymentVerifyDto extends createZodDto(PaymentVerifySchema) {}
class CheckoutResponseDto extends createZodDto(CheckoutResponseSchema) {}
class CheckoutStatusDto extends createZodDto(CheckoutStatusSchema) {}
class SavedPaymentMethodsDto extends createZodDto(z.object({ items: z.array(SavedPaymentMethodSchema) })) {}

@ApiTags("checkout")
@ApiCookieAuth("es_at")
@Controller()
@UseGuards(SessionGuard)
export class CheckoutController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly payments: PaymentsService,
    private readonly intake: WebhookIntakeService,
  ) {}

  /**
   * Places the order from the cart (04b). Needs an `Idempotency-Key` (one per
   * click of "Pay"): a repeat returns the same order. Prepaid orders come
   * back `pending_payment` with a Razorpay session; COD comes back `paid`.
   */
  @Post("checkout")
  @HttpCode(HttpStatus.CREATED)
  @Idempotent()
  @RateLimit({ key: "user", limit: 10, windowSec: 600, name: "checkout" })
  @ZodResponse({ status: HttpStatus.CREATED, type: CheckoutResponseDto })
  create(
    @CurrentUser() user: AuthUser,
    @Body() body: CheckoutRequestDto,
    @Headers(IDEMPOTENCY_HEADER) key: string,
  ) {
    return this.checkout.checkout(user.id, body, key);
  }

  /**
   * Razorpay Checkout's success handler posts its signed result here. A valid
   * signature confirms the payment at once, through the same worker path as
   * the `payment.captured` webhook (which stays as a backup; both are idempotent).
   * Works for orders and for Refill payment-method updates.
   */
  @Post("payments/verify")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "user", limit: 30, windowSec: 600, name: "payment-verify" })
  async verify(
    @CurrentUser() user: AuthUser,
    @Body() body: PaymentVerifyDto,
  ): Promise<{ verified: boolean }> {
    const entity = await this.payments.verifyCheckout(user.id, body);
    if (!entity) return { verified: false };
    await this.intake.intake(QueueName.WebhooksRazorpay, {
      provider: "razorpay",
      eventId: `checkout.verify__${entity.id}`,
      type: "payment.captured",
      payload: { event: "payment.captured", payload: { payment: { entity } } },
    });
    return { verified: true };
  }

  /** Poll after Razorpay closes; `payment` is set while the order can still be paid (retry). */
  @Get("checkout/:orderId/status")
  @ZodResponse({ type: CheckoutStatusDto })
  @RateLimit({ key: "user", limit: 240, windowSec: 600, name: "checkout-status" })
  status(@CurrentUser() user: AuthUser, @Param("orderId") orderId: string) {
    return this.checkout.status(user.id, orderId);
  }

  /** Cards / UPI saved at Razorpay (06f). Nothing is stored here. */
  @Get("me/payment-methods")
  @ZodResponse({ type: SavedPaymentMethodsDto })
  async methods(@CurrentUser() user: AuthUser) {
    return { items: await this.payments.savedMethods(user.id) };
  }

  @Delete("me/payment-methods/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @RateLimit({ key: "user", limit: 20, windowSec: 3600, name: "payment-methods" })
  removeMethod(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.payments.deleteMethod(user.id, id);
  }
}

interface RazorpayWebhook {
  event: string;
  payload?: Record<string, { entity?: Record<string, unknown> }>;
}

/** Razorpay → us. Verified, stored once (event id) and handled by the worker. */
@Controller("webhooks")
export class RazorpayWebhookController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly intake: WebhookIntakeService,
    private readonly alerts: AlertsService,
  ) {}

  @Post("razorpay")
  @HttpCode(HttpStatus.OK)
  @ApiExcludeEndpoint()
  async razorpay(
    @RawBody() raw: Buffer,
    @Headers("x-razorpay-signature") signature: string | undefined,
    @Headers("x-razorpay-event-id") eventId: string | undefined,
    @Body() body: RazorpayWebhook,
  ): Promise<{ ok: true }> {
    if (!this.payments.verifyWebhook(raw, signature)) {
      await this.alerts.webhookSignatureFailed("razorpay");
      throw new AppException(
        ErrorCode.WEBHOOK_SIGNATURE_INVALID,
        HttpStatus.BAD_REQUEST,
        "Invalid signature",
      );
    }
    await this.intake.intake(QueueName.WebhooksRazorpay, {
      provider: "razorpay",
      eventId: eventId ?? createHash("sha256").update(raw).digest("hex"),
      type: body.event,
      payload: body as unknown as Record<string, unknown>,
    });
    return { ok: true };
  }
}

/**
 * Development only (mock provider, or a "Test payment" at checkout): pretend Razorpay sent
 * `payment.captured` / `payment.failed` for one of your orders. Goes through
 * the real webhook pipeline (signature, dedupe, worker).
 */
@ApiTags("dev")
@ApiCookieAuth("es_at")
@Controller("dev/payments")
@UseGuards(SessionGuard)
export class DevPaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly orders: OrdersService,
    @Inject(WebhookIntakeService) private readonly intake: WebhookIntakeService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  @Post(":razorpayOrderId/:outcome")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "user", limit: 60, windowSec: 600, name: "dev-sim" })
  async simulate(
    @CurrentUser() user: AuthUser,
    @Param("razorpayOrderId") razorpayOrderId: string,
    @Param("outcome") outcome: string,
    @Body() body: { method?: string; vpa?: string },
  ) {
    // Never in production, except a staging build that opted into the mock.
    if (!this.payments.testPaymentsAllowed || !["capture", "fail"].includes(outcome)) {
      throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Not found");
    }
    // Orders, and Refill ₹1 mandate registrations (no order). Only simulator
    // payments: a real Razorpay order can never be marked paid from here.
    const payment = await this.payments.findByRazorpayOrder(razorpayOrderId);
    if (!payment || payment.userId.toString() !== user.id || payment.provider !== "mock") {
      throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, "Order not found");
    }
    const method = body?.method ?? "upi";
    const entity = {
      id: `pay_mock${Date.now().toString(36)}`,
      order_id: razorpayOrderId,
      amount: payment.amountPaise,
      method,
      status: outcome === "capture" ? "captured" : "failed",
      vpa: method === "upi" ? (body?.vpa ?? "test@okhdfc") : null,
      card: method === "card" ? { last4: "4821", network: "Visa" } : null,
      bank: method === "netbanking" ? "HDFC" : null,
      wallet: method === "wallet" ? "paytm" : null,
      error_code: outcome === "fail" ? "BAD_REQUEST_ERROR" : null,
      error_description: outcome === "fail" ? "Payment was declined by the bank (simulated)" : null,
      token_id: payment.recurring && outcome === "capture" ? `token_mock${Date.now().toString(36)}` : null,
    };
    const event = outcome === "capture" ? "payment.captured" : "payment.failed";
    await this.intake.intake(QueueName.WebhooksRazorpay, {
      provider: "razorpay",
      eventId: `${event}__${entity.id}`,
      type: event,
      payload: { event, payload: { payment: { entity } } },
    });
    return { ok: true, event, paymentId: entity.id };
  }
}
