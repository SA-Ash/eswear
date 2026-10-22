// T08: catalog and inventory collections. Collections are created up front
// because stock changes happen inside transactions.
async function ensureCollection(db, name) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) await db.createCollection(name);
  return db.collection(name);
}

module.exports = {
  async up(db) {
    const products = await ensureCollection(db, "products");
    await products.createIndex({ slug: 1 }, { name: "slug_unique", unique: true });
    await products.createIndex(
      { "variants.sku": 1 },
      { name: "variants_sku_unique", unique: true, sparse: true },
    );
    await products.createIndex({ active: 1, kind: 1 }, { name: "active_kind" });

    const sales = await ensureCollection(db, "sale_events");
    await sales.createIndex({ active: 1, startsAt: 1, endsAt: 1 }, { name: "active_startsAt_endsAt" });

    const inventory = await ensureCollection(db, "inventory");
    await inventory.createIndex({ sku: 1 }, { name: "sku_unique", unique: true });
    await inventory.createIndex({ productId: 1 }, { name: "productId" });

    // Released by the reservations.expire cron (it must also return the stock), NOT a TTL index.
    const reservations = await ensureCollection(db, "stock_reservations");
    await reservations.createIndex({ orderId: 1 }, { name: "orderId_unique", unique: true });
    await reservations.createIndex({ status: 1, expiresAt: 1 }, { name: "status_expiresAt" });

    const movements = await ensureCollection(db, "stock_movements");
    await movements.createIndex({ sku: 1, at: -1 }, { name: "sku_at" });
  },

  async down(db) {
    const drop = (c, n) =>
      db
        .collection(c)
        .dropIndex(n)
        .catch(() => {});
    await drop("products", "slug_unique");
    await drop("products", "variants_sku_unique");
    await drop("products", "active_kind");
    await drop("sale_events", "active_startsAt_endsAt");
    await drop("inventory", "sku_unique");
    await drop("inventory", "productId");
    await drop("stock_reservations", "orderId_unique");
    await drop("stock_reservations", "status_expiresAt");
    await drop("stock_movements", "sku_at");
  },
};
