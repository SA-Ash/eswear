// T20: indexes for hot queries flagged by `pnpm db:explain` (docs/performance.md).
module.exports = {
  async up(db) {
    // Webhooks and checkout status look orders up by Razorpay order id. The unique
    // index from T12 is partial ($type: string), which the planner can't use for a
    // plain equality, so this sparse twin serves the lookups.
    await db
      .collection("orders")
      .createIndex(
        { "payment.razorpayOrderId": 1 },
        { name: "payment_razorpayOrderId_lookup", sparse: true },
      );
    // Order history: newest first without an in-memory sort.
    await db
      .collection("orders")
      .createIndex({ userId: 1, placedAt: -1, createdAt: -1 }, { name: "userId_placedAt_createdAt" });
    await db.collection("wishlist_items").createIndex({ userId: 1, addedAt: -1 }, { name: "userId_addedAt" });
    // Home page "top reviews".
    await db
      .collection("reviews")
      .createIndex({ status: 1, rating: -1, createdAt: -1 }, { name: "status_rating_createdAt" });
  },

  async down(db) {
    const drop = (c, n) =>
      db
        .collection(c)
        .dropIndex(n)
        .catch(() => {});
    await drop("orders", "payment_razorpayOrderId_lookup");
    await drop("orders", "userId_placedAt_createdAt");
    await drop("wishlist_items", "userId_addedAt");
    await drop("reviews", "status_rating_createdAt");
  },
};
