// T10: carts (one per user), wishlist items and share links.
async function ensureCollection(db, name) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) await db.createCollection(name);
  return db.collection(name);
}

module.exports = {
  async up(db) {
    const carts = await ensureCollection(db, "carts");
    await carts.createIndex({ userId: 1 }, { name: "userId_unique", unique: true });

    const wishlist = await ensureCollection(db, "wishlist_items");
    await wishlist.createIndex({ userId: 1, sku: 1 }, { name: "userId_sku_unique", unique: true });
    // Back-in-stock (T19): who is waiting for this SKU.
    await wishlist.createIndex({ sku: 1, notifyOnRestock: 1 }, { name: "sku_notifyOnRestock" });

    const shares = await ensureCollection(db, "wishlist_shares");
    await shares.createIndex({ token: 1 }, { name: "token_unique", unique: true });
    await shares.createIndex({ userId: 1 }, { name: "userId_unique", unique: true });
  },

  async down(db) {
    const drop = (c, n) =>
      db
        .collection(c)
        .dropIndex(n)
        .catch(() => {});
    await drop("carts", "userId_unique");
    await drop("wishlist_items", "userId_sku_unique");
    await drop("wishlist_items", "sku_notifyOnRestock");
    await drop("wishlist_shares", "token_unique");
    await drop("wishlist_shares", "userId_unique");
  },
};
