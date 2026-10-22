import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { ORDER_HISTORY } from "../pricing/order-history";
import { CheckoutController, DevPaymentsController, RazorpayWebhookController } from "./checkout.controller";
import { CheckoutService } from "./checkout.service";
import { DevShipmentsController } from "./dev-shipments.controller";
import { FulfilmentJobs } from "./fulfilment.jobs";
import { FulfilmentService } from "./fulfilment.service";
import { InvoiceService } from "./invoice.service";
import { OrderNotifier } from "./order-notifier";
import { OrderViewsService } from "./order-views.service";
import { OrdersController } from "./orders.controller";
import { OrderDoc, OrderDocSchema } from "./order.schema";
import { OrdersJobs } from "./orders.jobs";
import { OrdersService } from "./orders.service";

/** Orders and checkout (global, in CoreModule). Also answers ORDER_HISTORY for first-order coupons. */
@Global()
@Module({
  imports: [MongooseModule.forFeature([{ name: OrderDoc.name, schema: OrderDocSchema }])],
  providers: [
    OrdersService,
    CheckoutService,
    OrderNotifier,
    InvoiceService,
    FulfilmentService,
    OrderViewsService,
    { provide: ORDER_HISTORY, useExisting: OrdersService },
  ],
  exports: [
    OrdersService,
    CheckoutService,
    OrderNotifier,
    InvoiceService,
    FulfilmentService,
    OrderViewsService,
    ORDER_HISTORY,
  ],
})
export class OrdersModule {}

/** API: checkout, payment methods, the Razorpay webhook, dev payment simulator. */
@Module({
  controllers: [
    CheckoutController,
    RazorpayWebhookController,
    DevPaymentsController,
    OrdersController,
    DevShipmentsController,
  ],
})
export class OrdersHttpModule {}

/** Worker: Razorpay webhooks, expired holds. */
@Module({ providers: [OrdersJobs, FulfilmentJobs] })
export class OrdersWorkerModule {}
