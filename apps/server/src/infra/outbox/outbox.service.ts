import { Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import type { ClientSession, Model } from "mongoose";
import type { OutboxEvent, OutboxEventType } from "@eswear/shared";
import { OutboxEventDoc } from "./outbox-event.schema";

/**
 * Writes outbox events. Must be called inside `MongoTx.run`, with its
 * session, so the event exists only if the transaction commits:
 *
 *   await this.tx.run(async (session) => {
 *     const order = await this.orders.create([...], { session });
 *     await this.outbox.add(session, { type: "OrderCreated", payload: { orderId } });
 *   });
 *
 * The worker's relay then delivers it to every @OutboxHandler for that type.
 */
@Injectable()
export class OutboxService {
  constructor(@InjectModel(OutboxEventDoc.name) private readonly events: Model<OutboxEventDoc>) {}

  async add<T extends OutboxEventType>(session: ClientSession, event: OutboxEvent<T>): Promise<string> {
    if (!session?.inTransaction()) {
      throw new Error(
        `OutboxService.add("${event.type}") must be called inside MongoTx.run with its session`,
      );
    }
    const [doc] = await this.events.create(
      [{ type: event.type, payload: event.payload as Record<string, unknown> }],
      { session },
    );
    return doc!._id.toString();
  }
}
