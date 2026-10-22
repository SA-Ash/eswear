import { Module } from "@nestjs/common";
import { DiscoveryModule } from "@nestjs/core";
import { CoreModule } from "./core.module";
import { OutboxDispatcherService } from "./infra/outbox/outbox-dispatcher.service";
import { OutboxRelayService } from "./infra/outbox/outbox-relay.service";
import { WorkerHostService } from "./infra/queue/worker-host.service";
import { ObservabilityWorkerModule } from "./infra/observability/observability.module";
import { CartWorkerModule } from "./modules/cart/cart.module";
import { CatalogWorkerModule } from "./modules/catalog/catalog.module";
import { PricingWorkerModule } from "./modules/pricing/pricing.module";
import { OrdersWorkerModule } from "./modules/orders/orders.module";
import { ReturnsWorkerModule } from "./modules/returns/returns.module";
import { RefillWorkerModule } from "./modules/refill/refill.module";
import { ReviewsWorkerModule } from "./modules/reviews/reviews.module";
import { ImagesModule } from "./modules/uploads/images.module";

/**
 * The worker process (main.worker.ts): outbox relay, queue processors and
 * cron schedules. Modules that own processors/handlers are imported here.
 */
@Module({
  imports: [
    CoreModule,
    DiscoveryModule,
    ImagesModule,
    CatalogWorkerModule,
    CartWorkerModule,
    ObservabilityWorkerModule,
    PricingWorkerModule,
    OrdersWorkerModule,
    ReturnsWorkerModule,
    RefillWorkerModule,
    ReviewsWorkerModule,
  ],
  providers: [OutboxDispatcherService, OutboxRelayService, WorkerHostService],
})
export class WorkerModule {}
