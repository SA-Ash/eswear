import { Inject, Injectable, Logger } from "@nestjs/common";
import type { OutboxEventMap } from "@eswear/shared";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { OutboxHandler } from "../../infra/outbox/outbox-handler.decorator";
import { RedisService } from "../../infra/redis/redis.module";
import { CatalogService } from "../catalog/catalog.service";
import { NotificationsService } from "../notifications/notifications.service";
import { UsersService } from "../users/users.service";
import { WishlistService } from "./wishlist.service";

/** One back-in-stock email per user and SKU per day, however often stock flaps. */
const DEDUPE_SEC = 24 * 3600;

/** Back-in-stock emails (T19) for wishlist items with "Notify me" on. */
@Injectable()
export class StockAlertsJobs {
  private readonly logger = new Logger(StockAlertsJobs.name);

  constructor(
    private readonly wishlist: WishlistService,
    private readonly catalog: CatalogService,
    private readonly users: UsersService,
    private readonly notifications: NotificationsService,
    private readonly redis: RedisService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  @OutboxHandler("VariantRestocked")
  async onRestocked({ sku }: OutboxEventMap["VariantRestocked"]): Promise<void> {
    const watchers = await this.wishlist.watchers(sku);
    if (!watchers.length) return;
    const v = (await this.catalog.getVariants([sku])).get(sku);
    if (!v) return;
    const base = this.cfg.WEB_URL.replace(/\/$/, "");
    const url = `${base}/products/${v.slug}?color=${v.color}&size=${encodeURIComponent(v.size)}`;
    let sent = 0;
    for (const userId of watchers) {
      const user = await this.users.findById(userId);
      if (!user?.email) continue;
      // Switched off: keep "Notify me" so it works once they turn it back on.
      if (!(await this.users.notificationPrefs(userId)).backInStock) continue;
      const key = this.redis.key("stock-alert", userId, sku);
      // Set first, so a retried outbox job doesn't email twice.
      if ((await this.redis.client.set(key, "1", "EX", DEDUPE_SEC, "NX")) !== "OK") {
        await this.wishlist.clearNotify(userId, sku);
        continue;
      }
      try {
        await this.notifications.send({
          userId,
          to: { email: user.email },
          template: "stock.back_in_stock",
          channels: ["email"],
          data: {
            firstName: user.firstName ?? "",
            productName: v.name,
            variant: [v.colorName, v.size].filter(Boolean).join(" · "),
            url,
          },
        });
      } catch (err) {
        await this.redis.client.del(key);
        throw err;
      }
      await this.wishlist.clearNotify(userId, sku);
      sent++;
    }
    if (sent) this.logger.log(`Back-in-stock: emailed ${sent} user(s) about ${sku}`);
  }
}
