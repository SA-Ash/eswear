// T05: notification_log, one entry per delivery attempt, kept 180 days.
const DAY = 24 * 3600;

module.exports = {
  async up(db) {
    const exists = await db.listCollections({ name: "notification_log" }, { nameOnly: true }).hasNext();
    if (!exists) await db.createCollection("notification_log");
    const log = db.collection("notification_log");
    await log.createIndex({ userId: 1, createdAt: -1 }, { name: "userId_createdAt" });
    await log.createIndex({ createdAt: 1 }, { name: "createdAt_ttl_180d", expireAfterSeconds: 180 * DAY });
  },

  async down(db) {
    await db
      .collection("notification_log")
      .dropIndex("userId_createdAt")
      .catch(() => {});
    await db
      .collection("notification_log")
      .dropIndex("createdAt_ttl_180d")
      .catch(() => {});
  },
};
