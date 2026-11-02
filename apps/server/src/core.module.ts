import { StaffModule } from "./modules/admin/admin.module";
import { Module } from "@nestjs/common";
import { IdempotencyModule } from "./common/idempotency/idempotency.module";
import { ConfigModule } from "./config/config.module";
import { ClockModule } from "./infra/clock/clock";
import { LoggerModule } from "./infra/logger/logger.module";
import { MongoModule } from "./infra/mongo/mongo.module";
import { ObservabilityModule } from "./infra/observability/observability.module";
import { OutboxModule } from "./infra/outbox/outbox.module";
import { QueueModule } from "./infra/queue/queue.module";
import { RedisModule } from "./infra/redis/redis.module";
import { StorageModule } from "./infra/storage/storage.module";
import { WebhooksModule } from "./infra/webhooks/webhooks.module";
import { CatalogModule } from "./modules/catalog/catalog.module";
import { PricingModule } from "./modules/pricing/pricing.module";
import { CartModule } from "./modules/cart/cart.module";
import { ShippingModule } from "./modules/shipping/shipping.module";
import { OrdersModule } from "./modules/orders/orders.module";
import { PaymentsModule } from "./modules/payments/payments.module";
import { ContentModule } from "./modules/content/content.module";
import { RefillModule } from "./modules/refill/refill.module";
import { ReviewsModule } from "./modules/reviews/reviews.module";
import { UploadsCoreModule } from "./modules/uploads/uploads-core.module";
import { ReturnsModule } from "./modules/returns/returns.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { UsersModule } from "./modules/users/users.module";

/** Infrastructure shared by the API and the worker processes. */
@Module({
  imports: [
    ConfigModule,
    ClockModule,
    LoggerModule,
    MongoModule,
    RedisModule,
    QueueModule,
    ObservabilityModule,
    OutboxModule,
    WebhooksModule,
    IdempotencyModule,
    StorageModule,
    NotificationsModule,
    UsersModule,
    CatalogModule,
    PricingModule,
    CartModule,
    ShippingModule,
    PaymentsModule,
    ReturnsModule,
    RefillModule,
    UploadsCoreModule,
    ReviewsModule,
    StaffModule,
    ContentModule,
    OrdersModule,
  ],
})
export class CoreModule {}
