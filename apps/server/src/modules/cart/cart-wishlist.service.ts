import { Injectable } from "@nestjs/common";
import { AppException } from "../../common/errors/app.exception";
import { CartService } from "./cart.service";
import { WishlistService } from "./wishlist.service";

/** Moves between cart and wishlist (kept apart so the two services don't depend on each other). */
@Injectable()
export class CartWishlistService {
  constructor(
    private readonly cart: CartService,
    private readonly wishlist: WishlistService,
  ) {}

  /** Saves every pick of the item (a 3-pack saves up to 3 SKUs) and removes it from the cart. */
  async moveToWishlist(userId: string, itemId: string) {
    const item = await this.cart.takeItem(userId, itemId);
    for (const sku of new Set(item.picks.map((p) => p.sku))) {
      await this.wishlist.add(userId, sku).catch(() => undefined); // discontinued SKUs just aren't saved
    }
    return this.cart.get(userId);
  }

  /** One of each saved item, one-time purchase. Out-of-stock and discontinued items are skipped. */
  async addAllToCart(userId: string) {
    const items = await this.wishlist.list(userId);
    const added: string[] = [];
    const skipped: { id: string; reason: "out_of_stock" | "unavailable" | "cart_full" }[] = [];
    for (const item of items) {
      if (!item.price) {
        skipped.push({ id: item.id, reason: "unavailable" });
        continue;
      }
      if (item.stock === "out_of_stock") {
        skipped.push({ id: item.id, reason: "out_of_stock" });
        continue;
      }
      try {
        await this.cart.addItem(userId, { purchaseType: "single", picks: [item.sku], qty: 1 });
        added.push(item.id);
      } catch (err) {
        if (!(err instanceof AppException)) throw err;
        skipped.push({
          id: item.id,
          reason:
            err.code === "CART_LIMIT"
              ? "cart_full"
              : err.code === "OUT_OF_STOCK"
                ? "out_of_stock"
                : "unavailable",
        });
      }
    }
    return { added, skipped, cartCount: await this.cart.count(userId) };
  }
}
