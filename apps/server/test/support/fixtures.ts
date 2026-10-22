/** Test-only controllers and providers that exercise platform features. */
import { Body, Controller, Get, HttpCode, Injectable, Post } from "@nestjs/common";
import type { Job } from "bullmq";
import { createZodDto } from "nestjs-zod";
import { z } from "zod";
import { ErrorCode, type OutboxEventMap } from "@eswear/shared";
import { AppException, HttpStatus } from "../../src/common/errors/app.exception";
import { RawBody, verifyHmacSha256 } from "../../src/common/http/raw-body";
import { Idempotent } from "../../src/common/idempotency/idempotent.decorator";
import { RateLimit } from "../../src/common/rate-limit/rate-limit.decorator";
import { OutboxHandler } from "../../src/infra/outbox/outbox-handler.decorator";
import { QueueProcessor, Schedule } from "../../src/infra/queue/queue.decorators";
import { QueueName } from "../../src/infra/queue/queue-names";

class EchoDto extends createZodDto(
  z.object({ pin: z.string().regex(/^[1-9]\d{5}$/, "6-digit PIN"), qty: z.number().int().min(1) }),
) {}

class ChargeDto extends createZodDto(z.object({ amount: z.number().int().positive() })) {}

/** Counts how many times idempotent handlers actually ran. */
export const counters = { charge: 0 };

@Controller("test")
export class TestController {
  @Post("echo")
  @HttpCode(200)
  echo(@Body() body: EchoDto) {
    return body;
  }

  @Get("app-error")
  appError() {
    throw new AppException(ErrorCode.CONFLICT, HttpStatus.CONFLICT, "Already exists", { email: "taken" });
  }

  @Get("crash")
  crash() {
    throw new Error("secret internals");
  }

  @Post("charge")
  @Idempotent()
  charge(@Body() body: ChargeDto) {
    counters.charge += 1;
    return { chargeId: `ch_${counters.charge}`, amount: body.amount };
  }

  @Post("limited")
  @HttpCode(200)
  @RateLimit({ key: "ip", limit: 2, windowSec: 60 })
  limited() {
    return { ok: true };
  }

  @Post("otp")
  @HttpCode(200)
  @RateLimit({ key: "body.phone", limit: 1, windowSec: 60 })
  otp(@Body() body: { phone: string }) {
    return { sentTo: body.phone };
  }

  @Post("webhooks/signed")
  @HttpCode(200)
  signed(@RawBody() raw: Buffer, @Body() _body: unknown) {
    return { valid: verifyHmacSha256(raw, process.env.TEST_WEBHOOK_SIGNATURE, "whsec_test") };
  }
}

/** Records every System.Ping it handles; can be told to fail N times first. */
@Injectable()
export class PingHandler {
  static handled: string[] = [];
  static failuresLeft = 0;

  @OutboxHandler("System.Ping")
  async onPing(payload: OutboxEventMap["System.Ping"]) {
    if (PingHandler.failuresLeft > 0) {
      PingHandler.failuresLeft -= 1;
      throw new Error("transient handler failure");
    }
    PingHandler.handled.push(payload.note);
  }
}

/** A processor that always fails (dead-letter test) and a schedule. */
@Injectable()
export class FlakyJobs {
  static attempts = 0;

  @QueueProcessor(QueueName.ImagesProcess, "always-fails")
  async alwaysFails(_job: Job) {
    FlakyJobs.attempts += 1;
    throw new Error("boom");
  }

  @Schedule("test.tick", "*/5 * * * *", { tz: "Asia/Kolkata" })
  async tick() {}
}
