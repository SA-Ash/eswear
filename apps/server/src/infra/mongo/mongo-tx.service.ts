import { Injectable } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import type { ClientSession, Connection } from "mongoose";

/**
 * Runs a function inside a MongoDB transaction.
 *
 *   await this.tx.run(async (session) => {
 *     await this.orders.create([...], { session });
 *     await this.outbox.add(session, { type: "OrderCreated", payload });
 *   });
 *
 * Every query inside must receive `session`. The whole callback is retried on
 * transient errors (TransientTransactionError / UnknownTransactionCommitResult),
 * so it must not have side effects outside the database — write an outbox
 * event instead. Read/write concern is `majority`.
 */
@Injectable()
export class MongoTx {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  async run<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
    const session = await this.connection.startSession();
    try {
      let result!: T;
      await session.withTransaction(
        async () => {
          result = await fn(session);
        },
        { readConcern: { level: "majority" }, writeConcern: { w: "majority" }, readPreference: "primary" },
      );
      return result;
    } finally {
      await session.endSession();
    }
  }
}
