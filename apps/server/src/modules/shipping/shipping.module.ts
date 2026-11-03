import { Global, Module } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { MockShippingProvider } from "./mock.provider";
import { OwnDeliveryProvider } from "./own-delivery.provider";
import { ShippingController } from "./shipping.controller";
import { ShippingService } from "./shipping.service";
import { SHIPPING_PROVIDER } from "./shipping.types";

/** Shipping (global, in CoreModule): provider from SHIPPING_PROVIDER. */
@Global()
@Module({
  providers: [
    ShippingService,
    {
      provide: SHIPPING_PROVIDER,
      inject: [APP_CONFIG],
      useFactory: (cfg: AppConfig) =>
        cfg.SHIPPING_PROVIDER === "own"
          ? new OwnDeliveryProvider(cfg.DELIVERY_DAYS)
          : new MockShippingProvider(),
    },
  ],
  exports: [ShippingService, SHIPPING_PROVIDER],
})
export class ShippingModule {}

/** API: serviceability and checkout delivery options. */
@Module({ controllers: [ShippingController] })
export class ShippingHttpModule {}
