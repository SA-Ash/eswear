import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { z } from "zod";
import {
  ContactSchema,
  FaqQuerySchema,
  FaqSchema,
  LabReportSchema,
  LabResultSchema,
  NewsletterSchema,
  NewsletterTokenSchema,
  SearchQuerySchema,
  SearchResultSchema,
  TipQuerySchema,
  TipSchema,
} from "@eswear/shared";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";
import { type AuthUser, CurrentUser } from "../auth/current-user.decorator";
import { OptionalSessionGuard, SessionGuard } from "../auth/session.guard";
import { ContentService } from "./content.service";
import { SupportService } from "./support.service";

class TipQueryDto extends createZodDto(TipQuerySchema) {}
class TipDto extends createZodDto(TipSchema) {}
class TipListDto extends createZodDto(z.object({ items: z.array(TipSchema) })) {}
class FaqQueryDto extends createZodDto(FaqQuerySchema) {}
class FaqListDto extends createZodDto(z.object({ items: z.array(FaqSchema) })) {}
class LabResultsDto extends createZodDto(z.object({ items: z.array(LabResultSchema) })) {}
class LabReportsDto extends createZodDto(z.object({ items: z.array(LabReportSchema) })) {}
class LinkDto extends createZodDto(z.object({ url: z.string(), title: z.string() })) {}
class ContactDto extends createZodDto(ContactSchema) {}
class ReceivedDto extends createZodDto(z.object({ received: z.literal(true) })) {}
class NewsletterDto extends createZodDto(NewsletterSchema) {}
class PendingDto extends createZodDto(z.object({ pending: z.literal(true) })) {}
class TokenDto extends createZodDto(NewsletterTokenSchema) {}
class SubscriptionDto extends createZodDto(z.object({ email: z.string(), subscribed: z.boolean() })) {}
class SearchQueryDto extends createZodDto(SearchQuerySchema) {}
class SearchResultDto extends createZodDto(SearchResultSchema) {}

/** Tips (06d), FAQs, lab data (05 Science), contact (05c/05d), newsletter, search. */
@ApiTags("content")
@Controller()
export class ContentController {
  constructor(
    private readonly content: ContentService,
    private readonly support: SupportService,
  ) {}

  /** Featured first. Signed in: `saved` flags, and `?saved=true` for "My tips". */
  @Get("tips")
  @UseGuards(OptionalSessionGuard)
  @ZodResponse({ type: TipListDto })
  async tips(@CurrentUser() user: AuthUser | undefined, @Query() q: TipQueryDto) {
    return { items: await this.content.listTips(user?.id, q) };
  }

  @Get("tips/:slug")
  @UseGuards(OptionalSessionGuard)
  @ZodResponse({ type: TipDto })
  tip(@CurrentUser() user: AuthUser | undefined, @Param("slug") slug: string) {
    return this.content.tip(slug, user?.id);
  }

  @Post("me/tips/:id/save")
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth("es_at")
  @UseGuards(SessionGuard)
  @ZodResponse({ type: TipDto })
  @RateLimit({ key: "user", limit: 120, windowSec: 60, name: "tips-save" })
  save(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.content.saveTip(user.id, id, true);
  }

  @Delete("me/tips/:id/save")
  @ApiCookieAuth("es_at")
  @UseGuards(SessionGuard)
  @ZodResponse({ type: TipDto })
  @RateLimit({ key: "user", limit: 120, windowSec: 60, name: "tips-save" })
  unsave(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.content.saveTip(user.id, id, false);
  }

  @Get("faqs")
  @ZodResponse({ type: FaqListDto })
  async faqs(@Query() q: FaqQueryDto) {
    return { items: await this.content.listFaqs(q.page) };
  }

  @Get("lab-results")
  @ZodResponse({ type: LabResultsDto })
  async labResults() {
    return { items: await this.content.labResults() };
  }

  @Get("lab-reports")
  @ZodResponse({ type: LabReportsDto })
  async labReports() {
    return { items: await this.content.labReports() };
  }

  /** Signed link (10 minutes) to the report PDF. */
  @Get("lab-reports/:id")
  @ZodResponse({ type: LinkDto })
  @RateLimit({ key: "ip", limit: 60, windowSec: 3600, name: "lab-report" })
  labReport(@Param("id") id: string) {
    return this.content.labReportUrl(id);
  }

  @Post("contact")
  @HttpCode(HttpStatus.OK)
  @UseGuards(OptionalSessionGuard)
  @RateLimit({ key: "ip", limit: 5, windowSec: 3600, name: "contact" })
  @ZodResponse({ type: ReceivedDto })
  contact(@CurrentUser() user: AuthUser | undefined, @Body() body: ContactDto) {
    return this.support.contact(body, user?.id);
  }

  /** Sends a confirmation email (double opt-in). Same answer either way. */
  @Post("newsletter")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 10, windowSec: 3600, name: "newsletter" })
  @ZodResponse({ type: PendingDto })
  subscribe(@Body() body: NewsletterDto) {
    return this.support.subscribe(body.email, body.source);
  }

  @Post("newsletter/confirm")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: SubscriptionDto })
  @RateLimit({ key: "ip", limit: 30, windowSec: 3600, name: "newsletter-token" })
  confirm(@Body() body: TokenDto) {
    return this.support.confirm(body.token);
  }

  @Post("newsletter/unsubscribe")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: SubscriptionDto })
  @RateLimit({ key: "ip", limit: 30, windowSec: 3600, name: "newsletter-token" })
  unsubscribe(@Body() body: TokenDto) {
    return this.support.unsubscribe(body.token);
  }

  /** Header search: products, tips and FAQs. */
  @Get("search")
  @RateLimit({ key: "ip", limit: 120, windowSec: 60, name: "search" })
  @ZodResponse({ type: SearchResultDto })
  search(@Query() q: SearchQueryDto) {
    return this.content.search(q.q);
  }
}
