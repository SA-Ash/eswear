import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { ClientSession, Model } from "mongoose";
import { Counter } from "./counter.schema";

/**
 * Monotonic sequences backed by the `counters` collection: `next('order')`
 * → 1, 2, 3 … Pass the transaction's session so a rolled-back transaction
 * doesn't consume a number (outside a transaction, gaps are possible).
 */
@Injectable()
export class CountersService {
  constructor(@InjectModel(Counter.name) private readonly counters: Model<Counter>) {}

  async next(name: string, session?: ClientSession): Promise<number> {
    const doc = await this.counters
      .findOneAndUpdate(
        { _id: name },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: "after", session },
      )
      .lean()
      .exec();
    return doc!.seq;
  }
}
