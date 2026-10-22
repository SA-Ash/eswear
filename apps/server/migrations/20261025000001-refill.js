// T15: Refill plans, boxes and payment mandates.
async function ensureCollection(db, name) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) await db.createCollection(name);
  return db.collection(name);
}

module.exports = {
  async up(db) {
    const plans = await ensureCollection(db, "refill_plans");
    await plans.createIndex({ userId: 1, status: 1 }, { name: "userId_status" });
    // One open plan per customer.
    await plans.createIndex(
      { userId: 1 },
      {
        name: "userId_open_unique",
        unique: true,
        partialFilterExpression: { status: { $in: ["active", "paused", "payment_failed"] } },
      },
    );

    const boxes = await ensureCollection(db, "refill_boxes");
    await boxes.createIndex({ status: 1, locksAt: 1 }, { name: "status_locksAt" });
    await boxes.createIndex({ status: 1, scheduledFor: 1 }, { name: "status_scheduledFor" });
    await boxes.createIndex({ planId: 1, scheduledFor: 1 }, { name: "planId_scheduledFor" });
    await boxes.createIndex({ orderId: 1 }, { name: "orderId", sparse: true });

    const mandates = await ensureCollection(db, "mandates");
    await mandates.createIndex({ userId: 1 }, { name: "userId" });
    await mandates.createIndex({ planId: 1 }, { name: "planId" });
  },

  async down(db) {
    const drop = (c, n) =>
      db
        .collection(c)
        .dropIndex(n)
        .catch(() => {});
    await drop("refill_plans", "userId_status");
    await drop("refill_plans", "userId_open_unique");
    for (const n of ["status_locksAt", "status_scheduledFor", "planId_scheduledFor", "orderId"])
      await drop("refill_boxes", n);
    await drop("mandates", "userId");
    await drop("mandates", "planId");
  },
};
