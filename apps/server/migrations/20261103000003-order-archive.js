// Admin order import: history rows with no matching order (one per source + number).
async function ensureCollection(db, name) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) await db.createCollection(name);
  return db.collection(name);
}

module.exports = {
  async up(db) {
    const archive = await ensureCollection(db, "order_archive");
    await archive.createIndex({ source: 1, number: 1 }, { name: "source_number_unique", unique: true });
    await archive.createIndex({ importedAt: -1 }, { name: "importedAt" });
  },

  async down(db) {
    await db
      .collection("order_archive")
      .drop()
      .catch(() => {});
  },
};
