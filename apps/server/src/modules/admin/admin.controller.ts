import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import type { Request, Response } from "express";
import { createZodDto } from "nestjs-zod";
import { z } from "zod";
import { COLOR_IDS, INSEAMS, ORDER_STATUSES, SIZES } from "@eswear/shared";
import { RateLimit } from "../../common/rate-limit/rate-limit.decorator";
import { FulfilmentService } from "../orders/fulfilment.service";
import { PrivacyService } from "../users/privacy.service";
import { AdminService } from "./admin.service";
import { APPLICATION_STATUSES, DOCUMENT_TYPES } from "./staff-application.schema";
import { StaffApplicationsService } from "./staff-applications.service";
import { StaffAuthService } from "./staff-auth.service";
import { OrderRecordsService } from "./order-records.service";
import { ProductsAdminService } from "./products-admin.service";
import { QueriesService } from "./queries.service";
import { CONTACT_STATUSES } from "../content/content.schema";
import { STAFF_ROLES } from "./staff.schema";
import { CurrentStaff, MinRole, StaffGuard, SuperAdminOnly } from "./staff.guard";
import { MIN_PASSWORD, type StaffUser, StaffService } from "./staff.service";

const page = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(5).max(100).default(25),
};
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

class AccessRequestDto extends createZodDto(
  z.object({ email: z.email(), name: z.string().min(2).max(80), reason: z.string().max(500).optional() }),
) {}
class ApproveDto extends createZodDto(z.object({ role: z.enum(STAFF_ROLES) })) {}
class RequestsQueryDto extends createZodDto(
  z.object({ status: z.enum(["pending", "approved", "declined"]).default("pending") }),
) {}
class LoginDto extends createZodDto(z.object({ email: z.email(), password: z.string().min(1).max(200) })) {}
const linkToken = z.string().regex(/^[A-Za-z0-9_-]{30,100}$/, "Invalid link");
class LinkDto extends createZodDto(z.object({ token: linkToken })) {}
class ForgotDto extends createZodDto(z.object({ email: z.email().max(200) })) {}
class SetPasswordDto extends createZodDto(
  z
    .object({
      token: linkToken,
      password: z.string().min(MIN_PASSWORD, `At least ${MIN_PASSWORD} characters`).max(200),
      confirmPassword: z.string().max(200),
    })
    .refine((b) => b.password === b.confirmPassword, {
      path: ["confirmPassword"],
      message: "The passwords don't match",
    }),
) {}
class ApplyDto extends createZodDto(
  z
    .object({
      name: z.string().trim().min(2).max(80),
      email: z.email().max(200),
      phone: z
        .string()
        .trim()
        .regex(/^\+?[0-9 ]{10,15}$/, "A 10-digit mobile number"),
      about: z.string().trim().max(1000).optional(),
      password: z.string().min(MIN_PASSWORD, `At least ${MIN_PASSWORD} characters`).max(200),
      confirmPassword: z.string().max(200),
    })
    .refine((b) => b.password === b.confirmPassword, {
      path: ["confirmPassword"],
      message: "The passwords don't match",
    }),
) {}
class DocPresignDto extends createZodDto(
  z.object({ contentType: z.string().max(60), size: z.number().int().positive() }),
) {}
class DocAddDto extends createZodDto(
  z.object({
    key: z.string().max(300),
    type: z.enum(DOCUMENT_TYPES),
    fileName: z.string().max(200).default(""),
  }),
) {}
class EmailChangeDto extends createZodDto(
  z.object({ newEmail: z.email().max(200), password: z.string().min(1).max(200) }),
) {}
class PasswordDto extends createZodDto(
  z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(MIN_PASSWORD).max(200) }),
) {}
class OrdersQueryDto extends createZodDto(
  z.object({
    status: z.union([z.enum(ORDER_STATUSES), z.enum(["to_ship", "in_transit"])]).optional(),
    q: z.string().max(80).optional(),
    ...page,
  }),
) {}
class SearchQueryDto extends createZodDto(z.object({ q: z.string().max(80).optional(), ...page })) {}
class ReviewsQueryDto extends createZodDto(
  z.object({ status: z.enum(["pending", "approved", "rejected"]).optional(), ...page }),
) {}
class StockDto extends createZodDto(
  z.object({
    delta: z
      .number()
      .int()
      .min(-10_000)
      .max(10_000)
      .refine((n) => n !== 0, "Not zero"),
    note: z.string().min(2).max(200),
  }),
) {}
class EtaDto extends createZodDto(z.object({ eta: day.nullable() })) {}
class ReviewStatusDto extends createZodDto(
  z.object({ status: z.enum(["approved", "rejected"]), reason: z.string().max(200).optional() }),
) {}
class RefundDto extends createZodDto(
  z.object({ amountPaise: z.number().int().min(100), reason: z.string().min(3).max(200) }),
) {}
class OrderStatusDto extends createZodDto(
  z.object({
    status: z.enum(["shipped", "out_for_delivery", "delivered"]),
    note: z.string().max(200).optional(),
  }),
) {}
class ImportDto extends createZodDto(
  z.object({
    source: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .regex(/^[\w .-]+$/, "Letters, numbers, spaces, . _ -"),
    csv: z.string().min(1).max(95_000),
  }),
) {}
class ArchiveQueryDto extends createZodDto(z.object({ source: z.string().max(40).optional(), ...page })) {}
class QueriesQueryDto extends createZodDto(
  z.object({
    status: z.enum([...CONTACT_STATUSES, "open"]).optional(),
    q: z.string().max(80).optional(),
    ...page,
  }),
) {}
class ReplyDto extends createZodDto(z.object({ message: z.string().trim().min(2).max(5000) })) {}
class QueryStatusDto extends createZodDto(z.object({ status: z.enum(CONTACT_STATUSES) })) {}
const color = z.enum(COLOR_IDS);
class ApplicationsQueryDto extends createZodDto(
  z.object({ status: z.enum([...APPLICATION_STATUSES, "open"]).default("pending") }),
) {}
class DeclineDto extends createZodDto(z.object({ reason: z.string().trim().min(3).max(500) })) {}
class ProductPatchDto extends createZodDto(
  z.object({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(2000).optional(),
    accordions: z
      .array(z.object({ title: z.string().trim().min(1).max(80), body: z.string().trim().min(1).max(3000) }))
      .max(10)
      .optional(),
    mrpPaise: z.number().int().min(100).max(10_000_000).optional(),
    hsn: z
      .string()
      .regex(/^\d{4,8}$/, "4–8 digits")
      .optional(),
    popularity: z.number().int().min(0).max(1000).optional(),
    keywords: z.string().max(500).optional(),
    sellsInPacks: z.boolean().optional(),
    active: z.boolean().optional(),
  }),
) {}
class VariantsDto extends createZodDto(
  z.object({
    variants: z
      .array(z.object({ sku: z.string().max(40), active: z.boolean() }))
      .min(1)
      .max(200),
  }),
) {}
class AddVariantsDto extends createZodDto(
  z.object({ colors: z.array(color).min(1), sizes: z.array(z.enum(SIZES)).min(1) }),
) {}
class NewProductDto extends createZodDto(
  z.object({
    name: z.string().trim().min(2).max(80),
    slug: z
      .string()
      .regex(/^[a-z0-9-]{2,60}$/, "Lowercase letters, numbers and dashes")
      .optional(),
    styleCode: z.string().regex(/^[A-Za-z]{2,5}$/, "2–5 letters"),
    inseam: z.union([z.literal(INSEAMS[0]), z.literal(INSEAMS[1]), z.literal(INSEAMS[2])]),
    description: z.string().trim().max(2000).default(""),
    mrpPaise: z.number().int().min(100).max(10_000_000),
    hsn: z
      .string()
      .regex(/^\d{4,8}$/)
      .optional(),
    colors: z.array(color).min(1),
    sizes: z.array(z.enum(SIZES)).min(1),
    sellsInPacks: z.boolean().optional(),
  }),
) {}
class InSaleDto extends createZodDto(z.object({ inSale: z.boolean() })) {}
class PresignImageDto extends createZodDto(
  z.object({ contentType: z.string().max(40), size: z.number().int().positive() }),
) {}
const imageMeta = { alt: z.string().max(160).default(""), color: color.nullable().optional() };
class AddImageDto extends createZodDto(z.object({ key: z.string().max(300), ...imageMeta })) {}
class ImagesDto extends createZodDto(
  z.object({ images: z.array(z.object({ key: z.string().max(300), ...imageMeta })).max(40) }),
) {}
class CancelDto extends createZodDto(z.object({ reason: z.string().min(3).max(200) })) {}
class SaleDto extends createZodDto(
  z.object({
    percentOff: z.number().int().min(0).max(90).optional(),
    amountOffPaise: z.number().int().min(0).nullable().optional(),
    endsAt: day.optional(),
    active: z.boolean().optional(),
  }),
) {}
class CouponDto extends createZodDto(
  z.object({
    code: z.string().regex(/^[A-Za-z0-9]{3,20}$/, "3–20 letters or digits"),
    type: z.enum(["percent", "flat"]),
    value: z.number().int().min(1),
    minOrderPaise: z.number().int().min(0).optional(),
    firstOrderOnly: z.boolean().default(false),
    perUserLimit: z.number().int().min(1).max(100).default(1),
    usageLimit: z.number().int().min(1).optional(),
    endsAt: day.optional(),
    label: z.string().max(80).optional(),
  }),
) {}
class CouponActiveDto extends createZodDto(z.object({ active: z.boolean() })) {}
class StaffCreateDto extends createZodDto(
  z.object({ email: z.email(), name: z.string().min(2).max(80), role: z.enum(STAFF_ROLES) }),
) {}
class StaffPatchDto extends createZodDto(
  z.object({
    name: z.string().min(2).max(80).optional(),
    role: z.enum(STAFF_ROLES).optional(),
    active: z.boolean().optional(),
  }),
) {}

/** Admin portal sign-in (email + password, 8 h cookie). */
@ApiExcludeController()
@Controller("admin/auth")
@MinRole("sales") // me / email / password: every portal account
export class AdminAuthController {
  constructor(
    private readonly staff: StaffService,
    private readonly staffAuth: StaffAuthService,
    private readonly queries: QueriesService,
    private readonly applications: StaffApplicationsService,
  ) {}

  /**
   * Email + password. Verified email → signed in now. First sign-in (email not
   * verified yet) → a one-time link is emailed and the session starts when it's opened.
   */
  @Post("login")
  @HttpCode(HttpStatus.OK)
  @RateLimit(
    { key: "body.email", limit: 8, windowSec: 15 * 60, name: "admin-login" },
    { key: "ip", limit: 20, windowSec: 15 * 60, name: "admin-login-ip" },
    { key: "ip", limit: 60, windowSec: 24 * 3600, name: "admin-login-ip-day" },
  )
  async login(@Body() body: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const r = await this.staffAuth.login(body.email, body.password, res);
    if (!r.signedIn) return { linkSent: true, email: r.email, setPassword: r.setPassword };
    const me = { id: r.staff._id.toString(), email: r.staff.email, name: r.staff.name, role: r.staff.role };
    await this.staff.audit(me, "auth.login", "", { ip: req.ip });
    return { signedIn: true, ...me };
  }

  @Post("login/resend")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 5, windowSec: 15 * 60, name: "admin-login-resend" })
  resendLoginLink(@Req() req: Request) {
    return this.staffAuth.resendLoginLink(req).then(({ email }) => ({ linkSent: true, email }));
  }

  /** Opens an emailed sign-in / email-change link (the /admin/verify page posts the token). */
  @Post("link")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 30, windowSec: 15 * 60, name: "admin-link" })
  async useLink(@Body() body: LinkDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const r = await this.staffAuth.useLink(body.token, res);
    const who = { id: r.staff._id.toString(), email: r.staff.email, name: r.staff.name, role: r.staff.role };
    if (r.kind === "login") {
      await this.staff.audit(who, "auth.login", "", { ip: req.ip });
      return { kind: "login" as const, ...who };
    }
    if (r.done) await this.staff.audit(who, "auth.email_changed", r.email);
    return { kind: "email_change" as const, done: r.done, email: r.email };
  }

  /** Public "forgot password": same reply whether or not the account exists. */
  @Post("password/forgot")
  @HttpCode(HttpStatus.ACCEPTED)
  @RateLimit(
    { key: "body.email", limit: 3, windowSec: 3600, name: "admin-forgot" },
    { key: "ip", limit: 10, windowSec: 3600, name: "admin-forgot-ip" },
  )
  async forgot(@Body() body: ForgotDto) {
    await this.staff.requestPasswordReset(body.email);
    return { received: true };
  }

  /** Invite / reset link → new password (+ confirmation). Signs this browser in. */
  @Post("password/set")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 10, windowSec: 15 * 60, name: "admin-set-password" })
  async setPassword(
    @Body() body: SetPasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const s = await this.staff.setPasswordWithLink(body.token, body.password);
    this.staff.setSession(res, s);
    const me = { id: s._id.toString(), email: s.email, name: s.name, role: s.role };
    await this.staff.audit(me, "auth.password_set", "", { ip: req.ip });
    return me;
  }

  @Post("logout")
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(@Res({ passthrough: true }) res: Response) {
    this.staff.clearSession(res);
  }

  // ── Applying for a Sales account (public) ──

  /** Step 1: details + password (twice). Same reply whatever the email; a verification link is emailed. */
  @Post("apply")
  @HttpCode(HttpStatus.ACCEPTED)
  @RateLimit(
    { key: "ip", limit: 5, windowSec: 3600, name: "admin-apply" },
    { key: "body.email", limit: 3, windowSec: 3600, name: "admin-apply-email" },
  )
  async apply(@Body() body: ApplyDto) {
    await this.applications.apply(body);
    return { received: true };
  }

  /** Step 2: the emailed link (posted by /admin/apply/continue) → this browser can add documents. */
  @Post("apply/link")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 20, windowSec: 15 * 60, name: "admin-apply-link" })
  applyLink(@Body() body: LinkDto, @Res({ passthrough: true }) res: Response) {
    return this.applications.openWithLink(body.token, res);
  }

  @Get("apply/me")
  applyMe(@Req() req: Request) {
    return this.applications.mine(req);
  }

  @Post("apply/documents/presign")
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 30, windowSec: 3600, name: "admin-apply-upload" })
  applyPresign(@Req() req: Request, @Body() body: DocPresignDto) {
    return this.applications.presignDocument(req, body.contentType, body.size);
  }

  @Post("apply/documents")
  @HttpCode(HttpStatus.OK)
  applyAddDocument(@Req() req: Request, @Body() body: DocAddDto) {
    return this.applications.addDocument(req, body);
  }

  @Delete("apply/documents/:docId")
  applyRemoveDocument(@Req() req: Request, @Param("docId") docId: string) {
    return this.applications.removeDocument(req, docId);
  }

  /** Step 3: send it for review (needs an ID proof). */
  @Post("apply/submit")
  @HttpCode(HttpStatus.OK)
  applySubmit(@Req() req: Request) {
    return this.applications.submit(req);
  }

  /** Public: ask for a portal account. Same reply whatever the email (no enumeration). */
  @Post("request-access")
  @HttpCode(HttpStatus.ACCEPTED)
  @RateLimit(
    { key: "ip", limit: 5, windowSec: 3600, name: "admin-request-access" },
    { key: "body.email", limit: 3, windowSec: 24 * 3600, name: "admin-request-access-email" },
  )
  async requestAccess(@Body() body: AccessRequestDto) {
    await this.staff.requestAccess(body);
    return { received: true };
  }

  @Get("me")
  @UseGuards(StaffGuard)
  async me(@CurrentStaff() me: StaffUser) {
    // Sidebar badges: new customer queries (everyone), applications (admins+), access requests (super admins).
    const newQueries = await this.queries.openCount();
    if (me.role === "sales") return { ...me, newQueries };
    const pendingApplications = await this.applications.pendingCount();
    return me.role === "super_admin"
      ? { ...me, newQueries, pendingApplications, pendingRequests: await this.staff.pendingRequestCount() }
      : { ...me, newQueries, pendingApplications };
  }

  /** Change your email: password + new address; a link goes to each address and both must be opened. */
  @Post("email")
  @UseGuards(StaffGuard)
  @HttpCode(HttpStatus.OK)
  @RateLimit({ key: "ip", limit: 5, windowSec: 3600, name: "admin-email-change" })
  async startEmailChange(@CurrentStaff() me: StaffUser, @Body() body: EmailChangeDto) {
    const r = await this.staffAuth.startEmailChange(me, body.newEmail, body.password);
    await this.staff.audit(me, "auth.email_change_started", r.next);
    return r;
  }

  @Post("password")
  @UseGuards(StaffGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @RateLimit({ key: "ip", limit: 10, windowSec: 3600, name: "admin-password" })
  async password(
    @CurrentStaff() me: StaffUser,
    @Body() body: PasswordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.staff.changeOwnPassword(me.id, body.currentPassword, body.newPassword);
    await this.staff.audit(me, "auth.password_changed");
    this.staff.clearSession(res);
  }
}

/**
 * Sales (`@MinRole("sales")`: dashboard, orders + status, customers, queries),
 * admin and up (default: catalog, stock, reviews…), super admin (money, staff).
 */
@ApiExcludeController()
@Controller("admin")
@UseGuards(StaffGuard)
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly fulfilment: FulfilmentService,
    private readonly records: OrderRecordsService,
    private readonly queries: QueriesService,
    private readonly productsAdmin: ProductsAdminService,
    private readonly applications: StaffApplicationsService,
    private readonly staff: StaffService,
    private readonly privacy: PrivacyService,
  ) {}

  @Get("dashboard")
  @MinRole("sales")
  dashboard(@CurrentStaff() me: StaffUser) {
    return this.admin.dashboard(me);
  }

  // ── Orders ──

  @Get("orders")
  @MinRole("sales")
  orders(@CurrentStaff() me: StaffUser, @Query() q: OrdersQueryDto) {
    return this.admin.listOrders(me, q);
  }

  /** CSV of the orders on the current tab / search (all pages). */
  @Get("orders/export")
  @MinRole("sales")
  async exportOrders(
    @CurrentStaff() me: StaffUser,
    @Query() q: OrdersQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const csv = await this.records.exportCsv(me, this.admin.orderFilter(q));
    await this.staff.audit(me, "orders.export", q.status ?? "all", { q: q.q ?? null });
    sendCsv(res, `eswear-orders-${today()}.csv`);
    return csv;
  }

  /** Import order history (CSV text, ≤ 500 rows per call; the portal batches bigger files). */
  @Post("orders/import")
  @SuperAdminOnly()
  @HttpCode(HttpStatus.OK)
  async importOrders(@CurrentStaff() me: StaffUser, @Body() body: ImportDto) {
    const result = await this.records.importCsv(me, body.source, body.csv);
    await this.staff.audit(me, "orders.import", body.source, {
      rows: result.rows,
      matched: result.matched.length,
      archived: result.archived.length,
    });
    return result;
  }

  @Get("orders/archive")
  @MinRole("sales")
  archive(@Query() q: ArchiveQueryDto) {
    return this.records.listArchive(q);
  }

  @Get("orders/archive/export")
  @MinRole("sales")
  async exportArchive(@Query() q: ArchiveQueryDto, @Res({ passthrough: true }) res: Response) {
    const csv = await this.records.archiveCsv(q.source);
    sendCsv(res, `eswear-imported-orders-${today()}.csv`);
    return csv;
  }

  @Get("orders/:id")
  @MinRole("sales")
  order(@CurrentStaff() me: StaffUser, @Param("id") id: string) {
    return this.admin.orderDetail(me, id);
  }

  @Post("orders/:id/retry-shipment")
  @HttpCode(HttpStatus.NO_CONTENT)
  async retryShipment(@CurrentStaff() me: StaffUser, @Param("id") id: string) {
    const o = await this.admin.retryShipment(id);
    await this.staff.audit(me, "order.retry_shipment", o.number);
  }

  /** We deliver ourselves: staff move the order along; the customer gets the matching message. */
  @Post("orders/:id/status")
  @MinRole("sales")
  @HttpCode(HttpStatus.NO_CONTENT)
  async orderStatus(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: OrderStatusDto) {
    const o = await this.fulfilment.markStatus(id, body.status, body.note);
    await this.staff.audit(me, `order.${body.status}`, o.number);
  }

  /** Cancel a paid order that hasn't shipped: restock, full refund, `order.cancelled` message. */
  @Post("orders/:id/cancel")
  @SuperAdminOnly()
  @HttpCode(HttpStatus.OK)
  async cancelOrder(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: CancelDto) {
    const { order, refundedPaise } = await this.fulfilment.cancel(id, body.reason);
    await this.staff.audit(me, "order.cancel", order.number, { reason: body.reason, refundedPaise });
    return { refundedPaise };
  }

  @Post("orders/:id/refund")
  @SuperAdminOnly()
  @HttpCode(HttpStatus.NO_CONTENT)
  async refund(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: RefundDto) {
    const o = await this.admin.refund(id, body.amountPaise, body.reason);
    await this.staff.audit(me, "order.refund", o.number, {
      amountPaise: body.amountPaise,
      reason: body.reason,
    });
  }

  // ── Customers ──

  // ── Customer queries (sales and up) ──

  @Get("queries")
  @MinRole("sales")
  listQueries(@Query() q: QueriesQueryDto) {
    return this.queries.list(q);
  }

  @Get("queries/:id")
  @MinRole("sales")
  query(@Param("id") id: string) {
    return this.queries.get(id);
  }

  /** Emails the answer to the customer; their reply comes back to the team inbox. */
  @Post("queries/:id/reply")
  @MinRole("sales")
  @HttpCode(HttpStatus.OK)
  async replyQuery(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: ReplyDto) {
    const r = await this.queries.reply(me, id, body.message);
    await this.staff.audit(me, "query.reply", r.email);
    return r;
  }

  @Patch("queries/:id")
  @MinRole("sales")
  async queryStatus(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: QueryStatusDto) {
    const r = await this.queries.setStatus(id, body.status);
    await this.staff.audit(me, `query.${body.status}`, r.email);
    return r;
  }

  // ── Sales account applications (admins and super admins review) ──

  @Get("applications")
  listApplications(@Query() q: ApplicationsQueryDto) {
    return this.applications.list(q.status);
  }

  @Get("applications/:id")
  application(@Param("id") id: string) {
    return this.applications.get(id);
  }

  @Get("applications/:id/documents/:docId")
  async applicationDocument(
    @CurrentStaff() me: StaffUser,
    @Param("id") id: string,
    @Param("docId") docId: string,
    @Res() res: Response,
  ) {
    await this.staff.audit(me, "application.document_viewed", id, { docId });
    await this.applications.sendDocument(id, docId, res);
  }

  @Post("applications/:id/approve")
  @HttpCode(HttpStatus.OK)
  async approveApplication(@CurrentStaff() me: StaffUser, @Param("id") id: string) {
    const a = await this.applications.approve(me, id);
    await this.staff.audit(me, "application.approved", a.email, { role: a.role });
    return a;
  }

  @Post("applications/:id/decline")
  @HttpCode(HttpStatus.OK)
  async declineApplication(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: DeclineDto) {
    const a = await this.applications.decline(me, id, body.reason);
    await this.staff.audit(me, "application.declined", a.email, { reason: body.reason });
    return a;
  }

  // ── Products (admins and super admins) ──

  @Get("products")
  productList() {
    return this.productsAdmin.list();
  }

  @Post("products")
  async createProduct(@CurrentStaff() me: StaffUser, @Body() body: NewProductDto) {
    const p = await this.productsAdmin.create(body);
    await this.staff.audit(me, "product.create", p.slug, { styleCode: body.styleCode.toUpperCase() });
    return p;
  }

  /** Before `:id` routes. */
  @Post("products/images/presign")
  presignProductImage(@CurrentStaff() me: StaffUser, @Body() body: PresignImageDto) {
    return this.productsAdmin.presignImage(me, body.contentType, body.size);
  }

  @Get("products/:id")
  product(@Param("id") id: string) {
    return this.productsAdmin.detail(id);
  }

  @Patch("products/:id")
  async updateProduct(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: ProductPatchDto) {
    const p = await this.productsAdmin.update(id, body);
    await this.staff.audit(me, "product.update", p.slug, body);
    return p;
  }

  @Put("products/:id/variants")
  async productVariants(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: VariantsDto) {
    const p = await this.productsAdmin.setVariants(id, body.variants);
    await this.staff.audit(me, "product.variants", p.slug, { changes: body.variants.length });
    return p;
  }

  @Post("products/:id/variants")
  async addProductVariants(
    @CurrentStaff() me: StaffUser,
    @Param("id") id: string,
    @Body() body: AddVariantsDto,
  ) {
    const p = await this.productsAdmin.addVariants(id, body);
    await this.staff.audit(me, "product.variants_added", p.slug, body);
    return p;
  }

  @Put("products/:id/sale")
  @SuperAdminOnly()
  async productSale(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: InSaleDto) {
    const p = await this.productsAdmin.setInSale(id, body.inSale);
    await this.staff.audit(me, body.inSale ? "product.sale_added" : "product.sale_removed", p.slug);
    return p;
  }

  @Post("products/:id/images")
  async addProductImage(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: AddImageDto) {
    const p = await this.productsAdmin.addImage(me, id, body);
    await this.staff.audit(me, "product.image_added", p.slug);
    return p;
  }

  @Put("products/:id/images")
  async productImages(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: ImagesDto) {
    const p = await this.productsAdmin.setImages(id, body.images);
    await this.staff.audit(me, "product.images", p.slug, { count: body.images.length });
    return p;
  }

  @Get("customers")
  @MinRole("sales")
  customers(@CurrentStaff() me: StaffUser, @Query() q: SearchQueryDto) {
    return this.admin.listCustomers(me, q);
  }

  @Get("customers/:id")
  @MinRole("sales")
  customer(@CurrentStaff() me: StaffUser, @Param("id") id: string) {
    return this.admin.customerDetail(me, id);
  }

  /** Erases the customer's personal data (same as their own "Delete account"); orders stay for tax. */
  @Delete("customers/:id")
  @SuperAdminOnly()
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteCustomer(@CurrentStaff() me: StaffUser, @Param("id") id: string) {
    const c = await this.admin.customerDetail(me, id);
    await this.privacy.delete(c.id, undefined, true);
    await this.staff.audit(me, "customer.deleted", c.id, { phone: c.phone, email: c.email, name: c.name });
  }

  // ── Inventory ──

  @Get("inventory")
  inventory() {
    return this.admin.listInventory();
  }

  @Post("inventory/:sku/adjust")
  @HttpCode(HttpStatus.NO_CONTENT)
  async adjust(@CurrentStaff() me: StaffUser, @Param("sku") sku: string, @Body() body: StockDto) {
    await this.admin.adjustStock(sku, body.delta, `admin:${me.email}: ${body.note}`);
    await this.staff.audit(me, "inventory.adjust", sku, { delta: body.delta, note: body.note });
  }

  @Put("inventory/:sku/restock-eta")
  @HttpCode(HttpStatus.NO_CONTENT)
  async eta(@CurrentStaff() me: StaffUser, @Param("sku") sku: string, @Body() body: EtaDto) {
    await this.admin.setRestockEta(sku, body.eta);
    await this.staff.audit(me, "inventory.restock_eta", sku, { eta: body.eta });
  }

  // ── Reviews ──

  @Get("reviews")
  reviews(@Query() q: ReviewsQueryDto) {
    return this.admin.listReviews(q);
  }

  @Patch("reviews/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async reviewStatus(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: ReviewStatusDto) {
    await this.admin.setReviewStatus(id, body.status, body.reason);
    await this.staff.audit(me, `review.${body.status === "approved" ? "show" : "hide"}`, id, {
      reason: body.reason,
    });
  }

  @Delete("reviews/:id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteReview(@CurrentStaff() me: StaffUser, @Param("id") id: string) {
    const r = await this.admin.deleteReview(id);
    await this.staff.audit(me, "review.delete", id, { title: r.title, author: r.author?.displayName });
  }

  // ── Money (super admin) ──

  @Get("finance")
  @SuperAdminOnly()
  finance(@Query("days") days?: string) {
    const n = Math.min(Math.max(Number(days) || 30, 7), 90);
    return this.admin.revenue(n);
  }

  @Get("pricing/sale")
  @SuperAdminOnly()
  sale() {
    return this.admin.getSale();
  }

  @Patch("pricing/sale")
  @SuperAdminOnly()
  async updateSale(@CurrentStaff() me: StaffUser, @Body() body: SaleDto) {
    const sale = await this.admin.updateSale(body);
    await this.staff.audit(me, "pricing.sale", "Launch sale", body);
    return sale;
  }

  @Get("pricing/coupons")
  @SuperAdminOnly()
  coupons() {
    return this.admin.listCoupons();
  }

  @Post("pricing/coupons")
  @SuperAdminOnly()
  @HttpCode(HttpStatus.NO_CONTENT)
  async createCoupon(@CurrentStaff() me: StaffUser, @Body() body: CouponDto) {
    const code = await this.admin.createCoupon(body);
    await this.staff.audit(me, "pricing.coupon_create", code, body);
  }

  @Patch("pricing/coupons/:id")
  @SuperAdminOnly()
  @HttpCode(HttpStatus.NO_CONTENT)
  async couponActive(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: CouponActiveDto) {
    const code = await this.admin.setCouponActive(id, body.active);
    await this.staff.audit(me, body.active ? "pricing.coupon_on" : "pricing.coupon_off", code);
  }

  // ── Staff & audit (super admin) ──

  @Get("staff")
  @SuperAdminOnly()
  staffList() {
    return this.staff.list().then((items) => ({ items }));
  }

  @Post("staff")
  @SuperAdminOnly()
  async createStaff(@CurrentStaff() me: StaffUser, @Body() body: StaffCreateDto) {
    const r = await this.staff.create(body, me.id);
    await this.staff.audit(me, "staff.create", body.email, { role: body.role });
    // Shown once to the super admin; signing in with it emails a set-password link.
    return { staff: r.staff, temporaryPassword: r.temporaryPassword };
  }

  @Patch("staff/:id")
  @SuperAdminOnly()
  async updateStaff(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: StaffPatchDto) {
    const s = await this.staff.update(id, body, me);
    await this.staff.audit(me, "staff.update", s.email, body);
    return s;
  }

  @Post("staff/:id/reset-password")
  @SuperAdminOnly()
  async resetPassword(@CurrentStaff() me: StaffUser, @Param("id") id: string) {
    const r = await this.staff.resetPassword(id);
    await this.staff.audit(me, "staff.reset_password", id);
    return r;
  }

  @Get("staff/requests")
  @SuperAdminOnly()
  requests(@Query() q: RequestsQueryDto) {
    return this.staff.listRequests(q.status).then((items) => ({ items }));
  }

  @Post("staff/requests/:id/approve")
  @SuperAdminOnly()
  async approve(@CurrentStaff() me: StaffUser, @Param("id") id: string, @Body() body: ApproveDto) {
    const r = await this.staff.approveRequest(id, body.role, me);
    await this.staff.audit(me, "staff.request_approved", r.staff.email, { role: body.role });
    return { staff: r.staff, temporaryPassword: r.temporaryPassword };
  }

  @Post("staff/requests/:id/decline")
  @SuperAdminOnly()
  @HttpCode(HttpStatus.NO_CONTENT)
  async decline(@CurrentStaff() me: StaffUser, @Param("id") id: string) {
    const r = await this.staff.declineRequest(id, me);
    await this.staff.audit(me, "staff.request_declined", r.email);
  }

  @Get("audit")
  @SuperAdminOnly()
  auditLog(@Query() q: SearchQueryDto) {
    return this.staff.auditLog(q.page, q.pageSize);
  }
}

const today = () => new Date().toISOString().slice(0, 10);

function sendCsv(res: Response, filename: string) {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-store");
}
