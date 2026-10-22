// T13/T14: returns (60-night wear trial).
module.exports = {
  async up(db) {
    const exists = await db.listCollections({ name: "returns" }, { nameOnly: true }).hasNext();
    if (!exists) await db.createCollection("returns");
    const returns = db.collection("returns");
    await returns.createIndex({ number: 1 }, { name: "number_unique", unique: true });
    await returns.createIndex({ userId: 1, createdAt: -1 }, { name: "userId_createdAt" });
    await returns.createIndex({ orderId: 1 }, { name: "orderId" });
    await returns.createIndex({ "pickup.awb": 1 }, { name: "pickup_awb", sparse: true });
  },

  async down(db) {
    for (const n of ["number_unique", "userId_createdAt", "orderId", "pickup_awb"]) {
      await db
        .collection("returns")
        .dropIndex(n)
        .catch(() => {});
    }
  },
};
