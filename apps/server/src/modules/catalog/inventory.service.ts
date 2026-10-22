import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { ClientSession, Model } from "mongoose";
import { ErrorCode, stockState } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { MongoTx } from "../../infra/mongo/mongo-tx.service";
import { OutboxService } from "../../infra/outbox/outbox.service";
import {
  InventoryItem,
  type InventoryRecord,
  StockMovement,
  type StockMovementReason,
  StockReservation,
  type StockReservationRecord,
} from "./inventory.schema";

export interface StockLine {
  sku: string;
  qty: number;
}

/** Unpaid checkouts hold stock this long (architecture §7.3). */
export const RESERVATION_TTL_MIN = 15;

/**
 * The only code that changes stock. Every method takes the caller's
 * transaction session, so stock moves together with the order/payment
 * change that caused it (and rolls back with it).
 *
 * Reserve:  available ≥ qty → available −qty, reserved +qty   (all-or-nothing)
 * Commit:   reserved −qty, onHand −qty                       (payment captured)
 * Release:  reserved −qty, available +qty                    (expired / failed)
 * Restock:  onHand +qty, available +qty                      → VariantRestocked if it was 0
 */
@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);

  constructor(
    @InjectModel(InventoryItem.name) private readonly inventory: Model<InventoryItem>,
    @InjectModel(StockReservation.name) private readonly reservations: Model<StockReservation>,
    @InjectModel(StockMovement.name) private readonly movements: Model<StockMovement>,
    private readonly outbox: OutboxService,
    private readonly tx: MongoTx,
  ) {}

  /** Holds stock for an order. Throws OUT_OF_STOCK (nothing is held) if any line can't be met. Idempotent per order. */
  async reserve(
    session: ClientSession,
    orderId: string,
    lines: StockLine[],
    ttlMinutes = RESERVATION_TTL_MIN,
  ): Promise<StockReservationRecord> {
    const existing = await this.reservations
      .findOne({ orderId })
      .session(session)
      .lean<StockReservationRecord>();
    if (existing) {
      if (existing.status === "active") return existing;
      throw new AppException(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        `Stock for order ${orderId} was already ${existing.status}`,
      );
    }
    const items = merge(lines);
    const short: Record<string, string> = {};
    for (const { sku, qty } of items) {
      const before = await this.inventory
        .findOneAndUpdate(
          { sku, available: { $gte: qty } },
          { $inc: { available: -qty, reserved: qty } },
          { session },
        )
        .lean<InventoryRecord>();
      if (!before) {
        const row = await this.inventory
          .findOne({ sku }, { available: 1 })
          .session(session)
          .lean<InventoryRecord>();
        const left = Math.max(0, row?.available ?? 0);
        short[sku] = left === 0 ? "Out of stock" : `Only ${left} left`;
        continue;
      }
      await this.transition(session, before, -qty);
    }
    if (Object.keys(short).length) {
      // Throwing aborts the caller's transaction, undoing the lines that did succeed.
      throw new AppException(
        ErrorCode.OUT_OF_STOCK,
        HttpStatus.CONFLICT,
        "Some items are no longer available in that quantity",
        short,
      );
    }
    await this.log(
      session,
      items.map((i) => ({ sku: i.sku, delta: -i.qty, reason: "reserve", refId: orderId })),
    );
    const [res] = await this.reservations.create(
      [{ orderId, items, status: "active", expiresAt: new Date(Date.now() + ttlMinutes * 60_000) }],
      { session },
    );
    return res!.toObject() as StockReservationRecord;
  }

  /** Payment captured: the held units leave the warehouse count. Idempotent. */
  async commit(session: ClientSession, orderId: string): Promise<void> {
    const res = await this.reservations
      .findOneAndUpdate(
        { orderId, status: "active" },
        { $set: { status: "committed", committedAt: new Date() } },
        { session },
      )
      .lean<StockReservationRecord>();
    if (!res) {
      const existing = await this.reservations
        .findOne({ orderId })
        .session(session)
        .lean<StockReservationRecord>();
      if (existing?.status === "committed") return;
      if (existing?.status === "released") {
        throw new AppException(
          ErrorCode.RESERVATION_RELEASED,
          HttpStatus.CONFLICT,
          "The stock hold for this order expired",
        );
      }
      throw new AppException(
        ErrorCode.NOT_FOUND,
        HttpStatus.NOT_FOUND,
        `No stock reservation for order ${orderId}`,
      );
    }
    for (const { sku, qty } of res.items) {
      await this.inventory.updateOne({ sku }, { $inc: { reserved: -qty, onHand: -qty } }, { session });
    }
    await this.log(
      session,
      res.items.map((i) => ({ sku: i.sku, delta: -i.qty, reason: "sale", refId: orderId })),
    );
  }

  /** Expired or failed checkout: units go back on sale. Idempotent; refuses a committed order. */
  async release(session: ClientSession, orderId: string): Promise<boolean> {
    const res = await this.reservations
      .findOneAndUpdate(
        { orderId, status: "active" },
        { $set: { status: "released", releasedAt: new Date() } },
        { session },
      )
      .lean<StockReservationRecord>();
    if (!res) {
      const existing = await this.reservations
        .findOne({ orderId })
        .session(session)
        .lean<StockReservationRecord>();
      if (!existing || existing.status === "released") return false;
      throw new AppException(
        ErrorCode.CONFLICT,
        HttpStatus.CONFLICT,
        "Order stock is already committed; use a return",
      );
    }
    for (const { sku, qty } of res.items) {
      const before = await this.inventory
        .findOneAndUpdate({ sku }, { $inc: { reserved: -qty, available: qty } }, { session })
        .lean<InventoryRecord>();
      if (before) await this.transition(session, before, qty);
    }
    await this.log(
      session,
      res.items.map((i) => ({ sku: i.sku, delta: i.qty, reason: "release", refId: orderId })),
    );
    return true;
  }

  /** New stock or a resellable return. */
  async restock(
    session: ClientSession,
    sku: string,
    qty: number,
    reason: "restock" | "return",
    refId?: string,
  ): Promise<void> {
    if (!Number.isInteger(qty) || qty <= 0)
      throw new Error(`restock qty must be a positive integer, got ${qty}`);
    const before = await this.inventory
      .findOneAndUpdate({ sku }, { $inc: { onHand: qty, available: qty } }, { session })
      .lean<InventoryRecord>();
    if (!before) throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, `Unknown SKU ${sku}`);
    await this.transition(session, before, qty);
    await this.log(session, [{ sku, delta: qty, reason, refId }]);
  }

  /** Stock count correction (damage, miscount). Negative deltas can't take `available` below 0. */
  async adjust(session: ClientSession, sku: string, delta: number, note: string): Promise<void> {
    if (!Number.isInteger(delta) || delta === 0)
      throw new Error(`adjust delta must be a non-zero integer, got ${delta}`);
    const filter = delta < 0 ? { sku, available: { $gte: -delta } } : { sku };
    const before = await this.inventory
      .findOneAndUpdate(filter, { $inc: { onHand: delta, available: delta } }, { session })
      .lean<InventoryRecord>();
    if (!before) {
      const exists = await this.inventory.exists({ sku }).session(session);
      throw exists
        ? new AppException(
            ErrorCode.CONFLICT,
            HttpStatus.CONFLICT,
            `Can't remove ${-delta}: not that many available for ${sku}`,
          )
        : new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, `Unknown SKU ${sku}`);
    }
    await this.transition(session, before, delta);
    await this.log(session, [{ sku, delta, reason: "adjust", refId: note }]);
  }

  /**
   * Sets aside units for locked Refill boxes (T16): moves `units` between
   * `available` and `committedRefill` (negative releases them). Never takes
   * `available` below 0: returns how many were actually set aside.
   */
  async commitRefill(session: ClientSession | null, sku: string, units: number): Promise<number> {
    if (units === 0) return 0;
    if (units < 0) {
      await this.inventory.updateOne(
        { sku, committedRefill: { $gte: -units } },
        { $inc: { committedRefill: units, available: -units } },
        { session: session ?? undefined },
      );
      return units;
    }
    const row = await this.inventory
      .findOne({ sku }, { available: 1 })
      .session(session)
      .lean<InventoryRecord>();
    const take = Math.min(units, Math.max(0, row?.available ?? 0));
    if (take > 0) {
      const before = await this.inventory
        .findOneAndUpdate(
          { sku, available: { $gte: take } },
          { $inc: { committedRefill: take, available: -take } },
          { session: session ?? undefined },
        )
        .lean<InventoryRecord>();
      if (before) await this.transition(session as ClientSession, before, -take);
      else return 0;
    }
    return take;
  }

  /** SKUs with units set aside for Refill, plus any asked about (for recomputing). */
  async committedRows(skus: string[]): Promise<{ sku: string; committedRefill: number }[]> {
    return this.inventory
      .find(
        { $or: [{ committedRefill: { $gt: 0 } }, { sku: { $in: skus } }] },
        { sku: 1, committedRefill: 1 },
      )
      .lean<{ sku: string; committedRefill: number }[]>();
  }

  /** Available units and threshold per SKU (missing SKUs are absent from the map). */
  async availability(
    skus: string[],
  ): Promise<Map<string, { available: number; lowStockThreshold: number; restockEta: Date | null }>> {
    const rows = await this.inventory
      .find({ sku: { $in: skus } }, { sku: 1, available: 1, lowStockThreshold: 1, restockEta: 1 })
      .lean<InventoryRecord[]>();
    return new Map(
      rows.map((r) => [
        r.sku,
        { available: r.available, lowStockThreshold: r.lowStockThreshold, restockEta: r.restockEta ?? null },
      ]),
    );
  }

  /** Sets (or clears, with null) the "back Nov 6" date shown while a SKU is out of stock. */
  async setRestockEta(sku: string, eta: Date | null): Promise<void> {
    const r = await this.inventory.updateOne(
      { sku },
      eta ? { $set: { restockEta: eta } } : { $unset: { restockEta: 1 } },
    );
    if (!r.matchedCount)
      throw new AppException(ErrorCode.NOT_FOUND, HttpStatus.NOT_FOUND, `Unknown SKU ${sku}`);
  }

  /** Cron `reservations.expire`: releases holds past their expiry, one transaction each. */
  async releaseExpired(now = new Date(), batch = 100): Promise<number> {
    const due = await this.reservations
      .find({ status: "active", expiresAt: { $lte: now } }, { orderId: 1 })
      .sort({ expiresAt: 1 })
      .limit(batch)
      .lean<StockReservationRecord[]>();
    let released = 0;
    for (const { orderId } of due) {
      try {
        const done = await this.tx.run(async (session) => {
          const ok = await this.release(session, orderId);
          if (ok) await this.outbox.add(session, { type: "StockReservationExpired", payload: { orderId } });
          return ok;
        });
        if (done) released++;
      } catch (err) {
        this.logger.error({ err, orderId }, "Failed to release expired reservation");
      }
    }
    return released;
  }

  /** Emits StockStateChanged / VariantRestocked when `available` crosses a threshold. */
  private async transition(session: ClientSession, before: InventoryRecord, availableDelta: number) {
    const after = before.available + availableDelta;
    const from = stockState(before.available, before.lowStockThreshold);
    const to = stockState(after, before.lowStockThreshold);
    const productId = before.productId.toString();
    if (from !== to) {
      await this.outbox.add(session, {
        type: "StockStateChanged",
        payload: { sku: before.sku, productId, from, to },
      });
    }
    if (before.available <= 0 && after > 0) {
      // Back in stock: the ETA has served its purpose.
      if (before.restockEta)
        await this.inventory.updateOne({ sku: before.sku }, { $unset: { restockEta: 1 } }, { session });
      await this.outbox.add(session, {
        type: "VariantRestocked",
        payload: { sku: before.sku, productId, available: after },
      });
    }
  }

  private async log(
    session: ClientSession,
    rows: { sku: string; delta: number; reason: StockMovementReason; refId?: string }[],
  ) {
    if (rows.length)
      await this.movements.insertMany(
        rows.map((r) => ({ ...r, at: new Date() })),
        { session },
      );
  }
}

/** Same SKU on several lines → one line; validates quantities. Sorted so concurrent transactions lock in the same order. */
function merge(lines: StockLine[]): StockLine[] {
  const totals = new Map<string, number>();
  for (const { sku, qty } of lines) {
    if (!Number.isInteger(qty) || qty <= 0) throw new Error(`Invalid quantity ${qty} for ${sku}`);
    totals.set(sku, (totals.get(sku) ?? 0) + qty);
  }
  return [...totals].map(([sku, qty]) => ({ sku, qty })).sort((a, b) => a.sku.localeCompare(b.sku));
}
