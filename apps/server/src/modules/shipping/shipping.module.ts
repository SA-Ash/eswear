import { Global, Module } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { RedisService } from "../../infra/redis/redis.module";
import { MockShippingProvider } from "./mock.provider";
import { ShippingController, ShippingWebhookController } from "./shipping.controller";
import { ShippingService } from "./shipping.service";
import { SHIPPING_PROVIDER } from "./shipping.types";
import { ShiprocketClient } from "./shiprocket.client";
import { ShiprocketProvider } from "./shiprocket.provider";

/** Shipping (global, in CoreModule): provider from SHIPPING_PROVIDER. */
@Global()
@Module({
  providers: [
    ShippingService,
    {
      provide: SHIPPING_PROVIDER,
      inject: [APP_CONFIG, RedisService],
      useFactory: (cfg: AppConfig, redis: RedisService) =>
        cfg.SHIPPING_PROVIDER === "shiprocket"
          ? new ShiprocketProvider(
              new ShiprocketClient(
                {
                  baseUrl: cfg.SHIPROCKET_BASE_URL,
                  email: cfg.SHIPROCKET_EMAIL!,
                  password: cfg.SHIPROCKET_PASSWORD!,
                },
                redis,
              ),
              { pin: cfg.SHIPPING_PICKUP_PIN, location: cfg.SHIPROCKET_PICKUP_LOCATION! },
            )
          : new MockShippingProvider(),
    },
  ],
  exports: [ShippingService, SHIPPING_PROVIDER],
})
export class ShippingModule {}

/** API: serviceability, checkout delivery options, the Shiprocket webhook. */
@Module({ controllers: [ShippingController, ShippingWebhookController] })
export class ShippingHttpModule {}
