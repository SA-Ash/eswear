import { Inject, Injectable, Logger } from "@nestjs/common";
import type { Job } from "bullmq";
import type { OutboxEventMap } from "@eswear/shared";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { AlertsService } from "../../infra/observability/alerts.service";
import { OutboxHandler } from "../../infra/outbox/outbox-handler.decorator";
import { QueueProcessor, Schedule } from "../../infra/queue/queue.decorators";
import { QueueName } from "../../infra/queue/queue-names";
import { CatalogCache } from "./catalog-cache.service";
import { CatalogService } from "./catalog.service";
import { InventoryService } from "./inventory.service";
import { catalogPaths, type RevalidateJob, RevalidationService } from "./revalidation.service";
import { SaleService } from "./sale.service";

/** Worker side of the catalog: crons, cache/page refresh on stock changes, Next.js revalidation. */
@Injectable()
export class CatalogJobs {
  private readonly logger = new Logger(CatalogJobs.name);

  constructor(
    private readonly inventory: InventoryService,
    private readonly sales: SaleService,
    private readonly catalog: CatalogService,
    private readonly cache: CatalogCache,
    private readonly revalidation: RevalidationService,
    private readonly alerts: AlertsService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** Releases checkout holds that expired unpaid. */
  @Schedule("reservations.expire", "* * * * *")
  async expireReservations(): Promise<void> {
    const n = await this.inventory.releaseExpired();
    if (n) this.logger.log(`Released ${n} expired stock reservation(s)`);
    if (n >= this.cfg.ALERT_RESERVATION_SPIKE) {
      await this.alerts.alert({
        key: "reservations.expiry_spike",
        title: "Spike in abandoned checkouts",
        detail: `${n} unpaid checkout holds expired in one minute: payments may be failing (check Razorpay status and the payment webhook).`,
        context: { released: n },
      });
    }
  }

  /** Refreshes caches and pages when a sale starts or ends (and switches ended sales off). */
  @Schedule("sales.expire", "* * * * *")
  async saleTransitions(): Promise<void> {
    const { started, ended } = await this.sales.pendingTransitions();
    if (!started.length && !ended.length) return;
    await this.cache.invalidate();
    const touchesAll = [...started, ...ended].some((s) => s.productIds.length === 0);
    const slugs = touchesAll
      ? await this.catalog.allSlugs()
      : await this.catalog.slugsFor([...started, ...ended].flatMap((s) => s.productIds.map(String)));
    await this.revalidation.revalidate(catalogPaths(slugs));
    for (const s of started) await this.sales.markHandled(s._id, "start");
    for (const s of ended) await this.sales.markHandled(s._id, "end");
  }

  @OutboxHandler("StockStateChanged")
  async onStockState(payload: OutboxEventMap["StockStateChanged"]): Promise<void> {
    await this.cache.invalidate();
    await this.revalidation.revalidate(catalogPaths(await this.catalog.slugsFor([payload.productId])));
  }

  /** POSTs to the Next.js revalidate route. Skipped when NEXT_REVALIDATE_URL isn't set. */
  @QueueProcessor(QueueName.NextRevalidate)
  async revalidate(job: Job<RevalidateJob>): Promise<void> {
    const url = this.cfg.NEXT_REVALIDATE_URL;
    if (!url || !this.cfg.NEXT_REVALIDATE_SECRET) {
      this.logger.debug(`Revalidation not configured; skipped ${job.data.paths.join(", ")}`);
      return;
    }
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-revalidate-secret": this.cfg.NEXT_REVALIDATE_SECRET },
      body: JSON.stringify({ paths: job.data.paths }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Revalidate failed: HTTP ${res.status}`);
  }
}
