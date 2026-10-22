import { Controller, Get, HttpStatus, Res } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import type { Connection } from "mongoose";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { type Health, HealthSchema } from "@eswear/shared";
import { checkReadiness } from "../../infra/observability/readiness";
import { RedisService } from "../../infra/redis/redis.module";

class HealthDto extends createZodDto(HealthSchema) {}

/** Liveness (`/health`) and readiness (`/ready`: Mongo + Redis reachable). Not under /v1. */
@ApiTags("health")
@Controller()
export class HealthController {
  constructor(
    @InjectConnection() private readonly mongo: Connection,
    private readonly redis: RedisService,
  ) {}

  @Get("health")
  @ZodResponse({ type: HealthDto })
  health(): Health {
    return { status: "ok" };
  }

  @Get("ready")
  @ZodResponse({ type: HealthDto })
  async ready(@Res({ passthrough: true }) res: Response): Promise<Health> {
    const { ok, checks } = await checkReadiness(this.mongo, this.redis);
    if (!ok) res.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { status: ok ? "ok" : "error", checks };
  }
}
