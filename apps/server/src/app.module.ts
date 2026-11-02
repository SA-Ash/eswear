import { AdminHttpModule } from "./modules/admin/admin.module";
import { type MiddlewareConsumer, Module, type NestModule, RequestMethod } from "@nestjs/common";
import { APP_FILTER, APP_INTERCEPTOR, APP_PIPE } from "@nestjs/core";
import { ZodSerializerInterceptor, ZodValidationPipe } from "nestjs-zod";
import { AllExceptionsFilter } from "./common/errors/all-exceptions.filter";
import { RateLimitModule } from "./common/rate-limit/rate-limit.module";
import { OriginCheckMiddleware } from "./common/security/origin-check.middleware";
import { CoreModule } from "./core.module";
import { AuthModule } from "./modules/auth/auth.module";
import { CatalogHttpModule } from "./modules/catalog/catalog.module";
import { PricingHttpModule } from "./modules/pricing/pricing.module";
import { CartHttpModule } from "./modules/cart/cart.module";
import { ShippingHttpModule } from "./modules/shipping/shipping.module";
import { OrdersHttpModule } from "./modules/orders/orders.module";
import { ReturnsHttpModule } from "./modules/returns/returns.module";
import { RefillHttpModule } from "./modules/refill/refill.module";
import { ReviewsHttpModule } from "./modules/reviews/reviews.module";
import { ContentHttpModule } from "./modules/content/content.module";
import { OverviewHttpModule } from "./modules/overview/overview.module";
import { HealthModule } from "./modules/health/health.module";
import { UploadsModule } from "./modules/uploads/uploads.module";
import { MeModule } from "./modules/users/me.module";

/** The HTTP API (main.api.ts). Domain modules are added here as they're built. */
@Module({
  imports: [
    CoreModule,
    RateLimitModule,
    HealthModule,
    AuthModule,
    MeModule,
    UploadsModule,
    CatalogHttpModule,
    PricingHttpModule,
    CartHttpModule,
    ShippingHttpModule,
    OrdersHttpModule,
    ReturnsHttpModule,
    RefillHttpModule,
    ReviewsHttpModule,
    ContentHttpModule,
    OverviewHttpModule,
    AdminHttpModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    // Webhooks come from providers without an Origin header and verify signatures instead.
    consumer
      .apply(OriginCheckMiddleware)
      .exclude({ path: "webhooks/*path", method: RequestMethod.ALL })
      .forRoutes({ path: "*path", method: RequestMethod.ALL });
  }
}
