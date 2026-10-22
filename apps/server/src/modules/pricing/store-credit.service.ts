import { HttpStatus, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type ClientSession, type Model, Types } from "mongoose";
import { ErrorCode } from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { UsersService } from "../users/users.service";
import { StoreCreditEntry, type StoreCreditEntryRecord, type StoreCreditReason } from "./store-credit.schema";

/** Store credit: ledger + cached balance on the user, always changed together in one transaction. */
@Injectable()
export class StoreCreditService {
  constructor(
    @InjectModel(StoreCreditEntry.name) private readonly entries: Model<StoreCreditEntry>,
    private readonly users: UsersService,
  ) {}

  async balance(userId: string): Promise<number> {
    return (await this.users.findById(userId))?.storeCreditPaise ?? 0;
  }

  async history(userId: string, limit = 50): Promise<StoreCreditEntryRecord[]> {
    return this.entries
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean<StoreCreditEntryRecord[]>();
  }

  /** Adds credit (refund to store credit, goodwill). */
  async credit(
    session: ClientSession,
    userId: string,
    amountPaise: number,
    reason: Exclude<StoreCreditReason, "redeemed">,
    ref: { orderId?: string; note?: string } = {},
  ) {
    assertPositive(amountPaise);
    await this.users.incStoreCredit(session, userId, amountPaise);
    await this.entries.create(
      [{ userId: new Types.ObjectId(userId), deltaPaise: amountPaise, reason, ...ref }],
      { session },
    );
  }

  /** Spends credit on an order (inside the payment transaction). Throws INSUFFICIENT_STORE_CREDIT. Idempotent per order. */
  async debit(session: ClientSession, userId: string, amountPaise: number, orderId: string) {
    assertPositive(amountPaise);
    const already = await this.entries
      .exists({ userId: new Types.ObjectId(userId), orderId, reason: "redeemed" })
      .session(session);
    if (already) return;
    const ok = await this.users.incStoreCredit(session, userId, -amountPaise);
    if (!ok)
      throw new AppException(
        ErrorCode.INSUFFICIENT_STORE_CREDIT,
        HttpStatus.CONFLICT,
        "Your store credit balance has changed. Review your order.",
      );
    await this.entries.create(
      [{ userId: new Types.ObjectId(userId), deltaPaise: -amountPaise, reason: "redeemed", orderId }],
      { session },
    );
  }
}

function assertPositive(n: number) {
  if (!Number.isSafeInteger(n) || n <= 0)
    throw new Error(`Store credit amount must be a positive integer (paise), got ${n}`);
}
