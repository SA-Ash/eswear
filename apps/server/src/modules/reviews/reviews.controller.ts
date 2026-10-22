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
import { ApiCookieAuth, ApiNoContentResponse, ApiTags } from "@nestjs/swagger";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { z } from "zod";
import {
  pageSchema,
  ReviewInputSchema,
  ReviewListQuerySchema,
  ReviewReportSchema,
  ReviewSummarySchema,
  ReviewViewSchema,
} from "@eswear/shared";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";
import { type AuthUser, CurrentUser } from "../auth/current-user.decorator";
import { SessionGuard } from "../auth/session.guard";
import { ReviewsService } from "./reviews.service";

class ReviewInputDto extends createZodDto(ReviewInputSchema) {}
class ReviewListQueryDto extends createZodDto(ReviewListQuerySchema) {}
class ReviewPageDto extends createZodDto(pageSchema(ReviewViewSchema)) {}
class ReviewDto extends createZodDto(ReviewViewSchema) {}
class ReviewListDto extends createZodDto(z.object({ items: z.array(ReviewViewSchema) })) {}
class SummaryDto extends createZodDto(ReviewSummarySchema) {}
class SummaryQueryDto extends createZodDto(z.object({ product: z.string().optional() })) {}
class ReportDto extends createZodDto(ReviewReportSchema) {}
class HelpfulDto extends createZodDto(z.object({ helpfulCount: z.number().int() })) {}
class ReportedDto extends createZodDto(z.object({ reported: z.literal(true) })) {}

/** Reviews (01c, 01c-2, 01d, 05r). Lists show approved reviews only. */
@ApiTags("reviews")
@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get("reviews")
  @ZodResponse({ type: ReviewPageDto })
  list(@Query() q: ReviewListQueryDto) {
    return this.reviews.list(q);
  }

  @Get("reviews/summary")
  @ZodResponse({ type: SummaryDto })
  summary(@Query() q: SummaryQueryDto) {
    return this.reviews.summary(q.product);
  }

  /** Home carousel: 6 approved reviews, highest rated then newest. */
  @Get("reviews/top")
  @ZodResponse({ type: ReviewListDto })
  async top() {
    return { items: await this.reviews.top() };
  }

  /** Creates or replaces your review of the product; it shows once approved. */
  @Post("reviews")
  @ApiCookieAuth("es_at")
  @UseGuards(SessionGuard)
  @RateLimit({ key: "user", limit: 10, windowSec: 3600, name: "reviews" })
  @ZodResponse({ status: HttpStatus.CREATED, type: ReviewDto })
  submit(@CurrentUser() user: AuthUser, @Body() body: ReviewInputDto) {
    return this.reviews.submit(user.id, body);
  }

  @Post("reviews/:id/helpful")
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth("es_at")
  @UseGuards(SessionGuard)
  @ZodResponse({ type: HelpfulDto })
  @RateLimit({ key: "user", limit: 120, windowSec: 3600, name: "review-votes" })
  helpful(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.reviews.helpful(user.id, id);
  }

  @Post("reviews/:id/report")
  @HttpCode(HttpStatus.OK)
  @ApiCookieAuth("es_at")
  @UseGuards(SessionGuard)
  @ZodResponse({ type: ReportedDto })
  @RateLimit({ key: "user", limit: 20, windowSec: 3600, name: "review-reports" })
  report(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: ReportDto) {
    return this.reviews.report(user.id, id, body.reason);
  }

  /** Your reviews, including pending ones. */
  @Get("me/reviews")
  @ApiCookieAuth("es_at")
  @UseGuards(SessionGuard)
  @ZodResponse({ type: ReviewListDto })
  async mine(@CurrentUser() user: AuthUser) {
    return { items: await this.reviews.mine(user.id) };
  }

  @Delete("me/reviews/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiNoContentResponse()
  @ApiCookieAuth("es_at")
  @UseGuards(SessionGuard)
  @RateLimit({ key: "user", limit: 30, windowSec: 3600, name: "review-delete" })
  remove(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.reviews.remove(user.id, id);
  }
}
