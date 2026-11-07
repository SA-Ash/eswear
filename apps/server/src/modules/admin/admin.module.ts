import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { InventoryItem, InventoryItemSchema } from "../catalog/inventory.schema";
import { Product, ProductSchema } from "../catalog/product.schema";
import { SaleEvent, SaleEventSchema } from "../catalog/sale-event.schema";
import { OrderDoc, OrderDocSchema } from "../orders/order.schema";
import { PaymentDoc, PaymentDocSchema } from "../payments/payment.schema";
import { Coupon, CouponSchema } from "../pricing/coupon.schema";
import { ReviewDoc, ReviewDocSchema } from "../reviews/review.schema";
import { MeModule } from "../users/me.module";
import { User, UserSchema } from "../users/user.schema";
import { AdminAuthController, AdminController } from "./admin.controller";
import { AdminService } from "./admin.service";
import {
  AdminAudit,
  AdminAuditSchema,
  Staff,
  StaffAccessRequest,
  StaffAccessRequestSchema,
  StaffSchema,
} from "./staff.schema";
import { OrderArchive, OrderArchiveSchema } from "./order-archive.schema";
import { OrderRecordsService } from "./order-records.service";
import { ProductsAdminService } from "./products-admin.service";
import { QueriesService } from "./queries.service";
import { ContactMessageDoc, ContactMessageDocSchema } from "../content/content.schema";
import { StaffApplication, StaffApplicationSchema } from "./staff-application.schema";
import { StaffApplicationsService } from "./staff-applications.service";
import { StaffAuthService } from "./staff-auth.service";
import { StaffLinksService } from "./staff-links.service";
import { StaffGuard } from "./staff.guard";
import { StaffService } from "./staff.service";

/** Staff accounts (global: the create-staff script uses StaffService too). */
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Staff.name, schema: StaffSchema },
      { name: AdminAudit.name, schema: AdminAuditSchema },
      { name: StaffAccessRequest.name, schema: StaffAccessRequestSchema },
    ]),
  ],
  providers: [StaffService, StaffLinksService],
  exports: [StaffService, StaffLinksService],
})
export class StaffModule {}

/** API: `/v1/admin/*` (the admin portal at /admin on the website). */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: OrderDoc.name, schema: OrderDocSchema },
      { name: User.name, schema: UserSchema },
      { name: InventoryItem.name, schema: InventoryItemSchema },
      { name: Product.name, schema: ProductSchema },
      { name: ReviewDoc.name, schema: ReviewDocSchema },
      { name: PaymentDoc.name, schema: PaymentDocSchema },
      { name: SaleEvent.name, schema: SaleEventSchema },
      { name: Coupon.name, schema: CouponSchema },
      { name: OrderArchive.name, schema: OrderArchiveSchema },
      { name: ContactMessageDoc.name, schema: ContactMessageDocSchema },
      { name: StaffApplication.name, schema: StaffApplicationSchema },
      { name: Staff.name, schema: StaffSchema },
    ]),
    MeModule,
  ],
  controllers: [AdminAuthController, AdminController],
  providers: [
    AdminService,
    OrderRecordsService,
    StaffAuthService,
    QueriesService,
    ProductsAdminService,
    StaffApplicationsService,
    StaffGuard,
  ],
})
export class AdminHttpModule {}
