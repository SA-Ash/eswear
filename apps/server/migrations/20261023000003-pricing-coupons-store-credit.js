// T09: coupons, redemptions, grants (WELCOME10) and the store credit ledger.
async function ensureCollection(db, name) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) await db.createCollection(name);
  return db.collection(name);
}

module.exports = {
  async up(db) {
    const coupons = await ensureCollection(db, "coupons");
    await coupons.createIndex({ code: 1 }, { name: "code_unique", unique: true });

    const redemptions = await ensureCollection(db, "coupon_redemptions");
    await redemptions.createIndex(
      { couponId: 1, orderId: 1 },
      { name: "couponId_orderId_unique", unique: true },
    );
    await redemptions.createIndex({ couponId: 1, userId: 1 }, { name: "couponId_userId" });

    const grants = await ensureCollection(db, "coupon_grants");
    await grants.createIndex({ couponId: 1, userId: 1 }, { name: "couponId_userId_unique", unique: true });

    const ledger = await ensureCollection(db, "store_credit_entries");
    await ledger.createIndex({ userId: 1, createdAt: -1 }, { name: "userId_createdAt" });
  },

  async down(db) {
    const drop = (c, n) =>
      db
        .collection(c)
        .dropIndex(n)
        .catch(() => {});
    await drop("coupons", "code_unique");
    await drop("coupon_redemptions", "couponId_orderId_unique");
    await drop("coupon_redemptions", "couponId_userId");
    await drop("coupon_grants", "couponId_userId_unique");
    await drop("store_credit_entries", "userId_createdAt");
  },
};
