// T12: orders and payments. Created up front: both are first written inside transactions.
async function ensureCollection(db, name) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) await db.createCollection(name);
  return db.collection(name);
}

module.exports = {
  async up(db) {
    const orders = await ensureCollection(db, "orders");
    await orders.createIndex({ number: 1 }, { name: "number_unique", unique: true });
    await orders.createIndex({ userId: 1, createdAt: -1 }, { name: "userId_createdAt" });
    await orders.createIndex({ status: 1, createdAt: 1 }, { name: "status_createdAt" });
    await orders.createIndex(
      { "payment.razorpayOrderId": 1 },
      {
        name: "razorpayOrderId_unique",
        unique: true,
        partialFilterExpression: { "payment.razorpayOrderId": { $type: "string" } },
      },
    );
    await orders.createIndex({ "shipment.awb": 1 }, { name: "shipment_awb", sparse: true });
    await orders.createIndex(
      { userId: 1, idempotencyKey: 1 },
      { name: "userId_idempotencyKey_unique", unique: true },
    );

    const payments = await ensureCollection(db, "payments");
    await payments.createIndex({ razorpayOrderId: 1 }, { name: "razorpayOrderId_unique", unique: true });
    await payments.createIndex(
      { razorpayPaymentId: 1 },
      {
        name: "razorpayPaymentId_unique",
        unique: true,
        partialFilterExpression: { razorpayPaymentId: { $type: "string" } },
      },
    );
    await payments.createIndex({ orderId: 1 }, { name: "orderId" });
    await payments.createIndex({ "refunds.razorpayRefundId": 1 }, { name: "refundId", sparse: true });
  },

  async down(db) {
    const drop = (c, n) =>
      db
        .collection(c)
        .dropIndex(n)
        .catch(() => {});
    for (const n of [
      "number_unique",
      "userId_createdAt",
      "status_createdAt",
      "razorpayOrderId_unique",
      "shipment_awb",
      "userId_idempotencyKey_unique",
    ]) {
      await drop("orders", n);
    }
    for (const n of ["razorpayOrderId_unique", "razorpayPaymentId_unique", "orderId", "refundId"])
      await drop("payments", n);
  },
};
