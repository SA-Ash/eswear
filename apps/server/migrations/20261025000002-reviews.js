// T17: reviews, helpful votes and reports.
async function ensureCollection(db, name) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) await db.createCollection(name);
  return db.collection(name);
}

module.exports = {
  async up(db) {
    const reviews = await ensureCollection(db, "reviews");
    await reviews.createIndex(
      { productId: 1, status: 1, createdAt: -1 },
      { name: "productId_status_createdAt" },
    );
    await reviews.createIndex({ productId: 1, status: 1, rating: 1 }, { name: "productId_status_rating" });
    await reviews.createIndex({ userId: 1, productId: 1 }, { name: "userId_productId_unique", unique: true });
    await reviews.createIndex({ status: 1, createdAt: 1 }, { name: "status_createdAt" });

    const votes = await ensureCollection(db, "review_votes");
    await votes.createIndex({ reviewId: 1, userId: 1 }, { name: "reviewId_userId_unique", unique: true });
    const reports = await ensureCollection(db, "review_reports");
    await reports.createIndex({ reviewId: 1, userId: 1 }, { name: "reviewId_userId_unique", unique: true });
  },

  async down(db) {
    const drop = (c, n) =>
      db
        .collection(c)
        .dropIndex(n)
        .catch(() => {});
    for (const n of [
      "productId_status_createdAt",
      "productId_status_rating",
      "userId_productId_unique",
      "status_createdAt",
    ])
      await drop("reviews", n);
    await drop("review_votes", "reviewId_userId_unique");
    await drop("review_reports", "reviewId_userId_unique");
  },
};
