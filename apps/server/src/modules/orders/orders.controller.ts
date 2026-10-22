import { Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from "@nestjs/common";
import { ApiCookieAuth, ApiTags } from "@nestjs/swagger";
import { createZodDto, ZodResponse } from "nestjs-zod";
import { z } from "zod";
import {
  CartSchema,
  OrderDetailSchema,
  OrderListQuerySchema,
  OrderSummarySchema,
  pageSchema,
} from "@eswear/shared";
import { type AuthUser, CurrentUser } from "../auth/current-user.decorator";
import { SessionGuard } from "../auth/session.guard";
import { OrderViewsService } from "./order-views.service";

class OrderListQueryDto extends createZodDto(OrderListQuerySchema) {}
class OrderPageDto extends createZodDto(pageSchema(OrderSummarySchema)) {}
class OrderDetailDto extends createZodDto(OrderDetailSchema) {}
class InvoiceLinkDto extends createZodDto(z.object({ url: z.string(), number: z.string() })) {}
class ReorderDto extends createZodDto(
  z.object({
    added: z.array(z.string()),
    skipped: z.array(z.object({ lineId: z.string(), reason: z.string() })),
    cart: CartSchema,
  }),
) {}

/** Order history (06c), order detail (04c, 06c), invoice, reorder. */
@ApiTags("orders")
@ApiCookieAuth("es_at")
@Controller("me/orders")
@UseGuards(SessionGuard)
export class OrdersController {
  constructor(private readonly views: OrderViewsService) {}

  @Get()
  @ZodResponse({ type: OrderPageDto })
  list(@CurrentUser() user: AuthUser, @Query() q: OrderListQueryDto) {
    return this.views.list(user.id, q.type, q.page, q.pageSize);
  }

  @Get(":id")
  @ZodResponse({ type: OrderDetailDto })
  detail(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.views.detail(user.id, id);
  }

  /** Signed link (10 minutes) to the GST invoice PDF. */
  @Get(":id/invoice")
  @ZodResponse({ type: InvoiceLinkDto })
  invoice(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.views.invoiceUrl(user.id, id);
  }

  /** Puts the order's items back in the cart at today's prices. */
  @Post(":id/reorder")
  @HttpCode(HttpStatus.OK)
  @ZodResponse({ type: ReorderDto })
  reorder(@CurrentUser() user: AuthUser, @Param("id") id: string) {
    return this.views.reorder(user.id, id);
  }
}
