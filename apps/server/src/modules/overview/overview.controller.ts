import { Controller, Get, UseGuards } from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { OverviewSchema } from "@eswear/shared";
import { type AuthUser, CurrentUser } from "../auth/current-user.decorator";
import { SessionGuard } from "../auth/session.guard";
import { OverviewService } from "./overview.service";

class OverviewDto extends createZodDto(OverviewSchema) {}

/** Customer portal home (06). */
@ApiTags("me")
@ApiCookieAuth("es_at")
@Controller("me/overview")
@UseGuards(SessionGuard)
export class OverviewController {
  constructor(private readonly overview: OverviewService) {}

  @Get()
  @ZodResponse({ type: OverviewDto })
  get(@CurrentUser() user: AuthUser) {
    return this.overview.get(user.id);
  }
}
