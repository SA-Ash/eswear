/**
 * A refund outside the returns flow (goodwill, a lost parcel, a Razorpay
 * refund that failed). Returns of goods go through T14 instead (`return:received`).
 *
 *   pnpm --filter @eswear/server refund:manual -- --order ES-20001                          # show payments and refunds
 *   pnpm --filter @eswear/server refund:manual -- --order ES-20001 --amount 899 --reason "lost in transit"
 *   pnpm --filter @eswear/server refund:manual -- --order ES-20001 --amount 899 --to store_credit --reason "goodwill"
 *
 * Amounts are rupees. Refunds to source go through Razorpay; `refund.processed` completes them.
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { getModelToken } from "@nestjs/mongoose";
import type { Model } from "mongoose";
import { loadDotenv } from "../src/config/load-dotenv";
import { CoreModule } from "../src/core.module";
import { MongoTx } from "../src/infra/mongo/mongo-tx.service";
import { OrderDoc } from "../src/modules/orders/order.schema";
import { PaymentDoc } from "../src/modules/payments/payment.schema";
import { PaymentsService } from "../src/modules/payments/payments.service";
import { StoreCreditService } from "../src/modules/pricing/store-credit.service";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  loadDotenv();
  const number = arg("order");
  if (!number) throw new Error("Pass --order <order number>");
  const rupees = arg("amount");
  const to = arg("to") ?? "source";
  const reason = arg("reason");
  if (!["source", "store_credit"].includes(to)) throw new Error("--to is source or store_credit");

  const app = await NestFactory.createApplicationContext(CoreModule, { logger: ["warn", "error"] });
  try {
    const orders = app.get<Model<OrderDoc>>(getModelToken(OrderDoc.name));
    const payments = app.get<Model<PaymentDoc>>(getModelToken(PaymentDoc.name));
    const order = await orders.findOne({ number }).lean();
    if (!order) throw new Error(`No order ${number}`);
    const rows = await payments.find({ orderId: order._id }).lean();
    console.warn(
      `${number}: ${order.status}, total ₹${order.totals.total / 100}, refunded ₹${order.totals.refunded / 100}`,
    );
    for (const p of rows) {
      console.warn(`  payment ${p._id} ${p.status} ₹${p.amountPaise / 100} ${p.razorpayPaymentId ?? ""}`);
      for (const r of p.refunds)
        console.warn(`    refund ${r.razorpayRefundId} ${r.status} ₹${r.amountPaise / 100} ${r.reason}`);
    }
    if (!rupees) return;

    const paise = Math.round(Number(rupees) * 100);
    if (!Number.isFinite(paise) || paise <= 0)
      throw new Error("--amount must be a positive number of rupees");
    if (!reason) throw new Error("Pass --reason (it's kept on the refund)");
    if (order.totals.refunded + paise > order.totals.total)
      throw new Error("That's more than is left to refund on this order");

    if (to === "source") {
      const payment = rows.find((p) => ["captured", "partially_refunded"].includes(p.status));
      if (!payment) throw new Error("No captured payment on this order: refund to store_credit instead");
      await app.get(PaymentsService).refund(payment._id, paise, reason);
    } else {
      if (!order.userId) throw new Error("Guest order: store credit needs an account");
      await app.get(MongoTx).run((s) =>
        app.get(StoreCreditService).credit(s, order.userId!.toString(), paise, "goodwill", {
          orderId: order._id.toString(),
          note: reason,
        }),
      );
    }
    await orders.updateOne({ _id: order._id }, { $inc: { "totals.refunded": paise } });
    console.warn(`Refunded ₹${paise / 100} to ${to === "source" ? "the original payment" : "store credit"}.`);
  } finally {
    await app.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
