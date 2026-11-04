import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { CatalogCache } from "./catalog-cache.service";
import { CatalogController, MediaController } from "./catalog.controller";
import { CatalogJobs } from "./catalog.jobs";
import { CatalogService } from "./catalog.service";
import {
  InventoryItem,
  InventoryItemSchema,
  StockMovement,
  StockMovementSchema,
  StockReservation,
  StockReservationSchema,
} from "./inventory.schema";
import { InventoryService } from "./inventory.service";
import { Product, ProductSchema } from "./product.schema";
import { RevalidationService } from "./revalidation.service";
import { SaleEvent, SaleEventSchema } from "./sale-event.schema";
import { SaleService } from "./sale.service";

/** Catalog and inventory data (global, in CoreModule, so the API, worker and scripts share it). */
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Product.name, schema: ProductSchema },
      { name: SaleEvent.name, schema: SaleEventSchema },
      { name: InventoryItem.name, schema: InventoryItemSchema },
      { name: StockReservation.name, schema: StockReservationSchema },
      { name: StockMovement.name, schema: StockMovementSchema },
    ]),
  ],
  providers: [CatalogService, SaleService, InventoryService, CatalogCache, RevalidationService],
  exports: [CatalogService, SaleService, InventoryService, CatalogCache, RevalidationService],
})
export class CatalogModule {}

/** API: `/v1/products`. */
@Module({ controllers: [CatalogController, MediaController] })
export class CatalogHttpModule {}

/** Worker: crons, outbox handlers, `next.revalidate`. */
@Module({ providers: [CatalogJobs] })
export class CatalogWorkerModule {}
