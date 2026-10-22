import { Global, Module } from "@nestjs/common";
import { MongooseModule } from "@nestjs/mongoose";
import { CartWishlistService } from "./cart-wishlist.service";
import { CartController, SharedWishlistController, WishlistController } from "./cart.controller";
import {
  CartDoc,
  CartDocSchema,
  WishlistItemDoc,
  WishlistItemDocSchema,
  WishlistShare,
  WishlistShareSchema,
} from "./cart.schema";
import { CartService } from "./cart.service";
import { StockAlertsJobs } from "./stock-alerts.jobs";
import { WishlistService } from "./wishlist.service";

/** Cart and wishlist data (global, in CoreModule: checkout uses the cart, back-in-stock the wishlist). */
@Global()
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: CartDoc.name, schema: CartDocSchema },
      { name: WishlistItemDoc.name, schema: WishlistItemDocSchema },
      { name: WishlistShare.name, schema: WishlistShareSchema },
    ]),
  ],
  providers: [CartService, WishlistService, CartWishlistService],
  exports: [CartService, WishlistService, CartWishlistService],
})
export class CartModule {}

/** API: `/v1/cart`, `/v1/me/wishlist`, `/v1/wishlists/shared/:token`. */
@Module({ controllers: [CartController, WishlistController, SharedWishlistController] })
export class CartHttpModule {}

/** Worker: back-in-stock emails. */
@Module({ providers: [StockAlertsJobs] })
export class CartWorkerModule {}
