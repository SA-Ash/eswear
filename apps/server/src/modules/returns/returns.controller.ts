import { Body, Controller, Get, HttpStatus, Param, Post, UseGuards } from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { z } from "zod";
import { ReturnRequestSchema, ReturnViewSchema } from "@eswear/shared";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";
import { type AuthUser, CurrentUser } from "../auth/current-user.decorator";
import { SessionGuard } from "../auth/session.guard";
import { ReturnsService } from "./returns.service";

class ReturnRequestDto extends createZodDto(ReturnRequestSchema) {}
class ReturnViewDto extends createZodDto(ReturnViewSchema) {}
class ReturnListDto extends createZodDto(z.object({ items: z.array(ReturnViewSchema) })) {}

/** 60-night wear trial (06c "Returns"). */
@ApiTags("returns")
@ApiCookieAuth("es_at")
@Controller()
@UseGuards(SessionGuard)
export class ReturnsController {
  constructor(private readonly returns: ReturnsService) {}

  /** Returnable items and the window come from GET /me/orders/:id (`returnable`, `returnableUntil`). */
  @Post("me/orders/:id/returns")
  @RateLimit({ key: "user", limit: 10, windowSec: 3600, name: "returns" })
  @ZodResponse({ status: HttpStatus.CREATED, type: ReturnViewDto })
  request(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: ReturnRequestDto) {
    return this.returns.request(user.id, id, body);
  }

  @Get("me/returns")
  @ZodResponse({ type: ReturnListDto })
  async list(@CurrentUser() user: AuthUser) {
    return { items: await this.returns.listForUser(user.id) };
  }
}
