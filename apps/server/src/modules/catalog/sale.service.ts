import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { Model, Types } from "mongoose";
import type { Sale } from "@eswear/shared";
import { SaleEvent, type SaleEventRecord } from "./sale-event.schema";

/** Sales are [startsAt, endsAt): active from the start instant, over at the end instant. */
@Injectable()
export class SaleService {
  constructor(@InjectModel(SaleEvent.name) private readonly sales: Model<SaleEvent>) {}

  /** The best sale running for a product at `at` (biggest discount wins), or null. */
  async activeSaleFor(productId: Types.ObjectId | string, at = new Date()): Promise<SaleEventRecord | null> {
    return (await this.activeSalesFor([productId], at)).get(productId.toString()) ?? null;
  }

  /** Same, for many products in one query. */
  async activeSalesFor(
    productIds: (Types.ObjectId | string)[],
    at = new Date(),
  ): Promise<Map<string, SaleEventRecord>> {
    const running = await this.sales
      .find({ active: true, startsAt: { $lte: at }, endsAt: { $gt: at } })
      .lean<SaleEventRecord[]>();
    const best = new Map<string, SaleEventRecord>();
    for (const id of productIds.map(String)) {
      for (const s of running) {
        const applies = s.productIds.length === 0 || s.productIds.some((p) => p.toString() === id);
        if (applies && (!best.get(id) || s.percentOff > best.get(id)!.percentOff)) best.set(id, s);
      }
    }
    return best;
  }

  /** Sales that started or ended and whose pages haven't been refreshed yet (cron `sales.expire`). */
  async pendingTransitions(at = new Date()) {
    const [started, ended] = await Promise.all([
      this.sales
        .find({ active: true, startsAt: { $lte: at }, startHandledAt: { $exists: false } })
        .lean<SaleEventRecord[]>(),
      this.sales
        .find({ active: true, endsAt: { $lte: at }, endHandledAt: { $exists: false } })
        .lean<SaleEventRecord[]>(),
    ]);
    return { started, ended };
  }

  async markHandled(id: Types.ObjectId, edge: "start" | "end", at = new Date()) {
    // An ended sale is switched off so it drops out of every query.
    const $set =
      edge === "start" ? { startHandledAt: at } : { endHandledAt: at, active: false, startHandledAt: at };
    await this.sales.updateOne({ _id: id }, { $set });
  }
}

export function toSale(s: SaleEventRecord): Sale {
  return {
    name: s.name,
    percentOff: s.percentOff,
    startsAt: s.startsAt.toISOString(),
    endsAt: s.endsAt.toISOString(),
  };
}
