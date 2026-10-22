// T02/T03 platform collections. Collections are created up front because
// Mongoose's autoCreate is off and some are first written inside transactions.

const DAY = 24 * 3600;

async function ensureCollection(db, name) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) await db.createCollection(name);
}

module.exports = {
  async up(db) {
    for (const name of ["counters", "outbox_events", "idempotency_keys", "webhook_events"]) {
      await ensureCollection(db, name);
    }

    // Relay claims the oldest available pending/processing event.
    await db
      .collection("outbox_events")
      .createIndex({ status: 1, availableAt: 1 }, { name: "status_availableAt" });

    await db
      .collection("idempotency_keys")
      .createIndex({ userId: 1, key: 1 }, { name: "userId_key_unique", unique: true });
    await db
      .collection("idempotency_keys")
      .createIndex({ expiresAt: 1 }, { name: "expiresAt_ttl", expireAfterSeconds: 0 });

    await db
      .collection("webhook_events")
      .createIndex({ provider: 1, eventId: 1 }, { name: "provider_eventId_unique", unique: true });
    await db
      .collection("webhook_events")
      .createIndex({ receivedAt: 1 }, { name: "receivedAt_ttl_180d", expireAfterSeconds: 180 * DAY });
  },

  async down(db) {
    await db
      .collection("outbox_events")
      .dropIndex("status_availableAt")
      .catch(() => {});
    await db
      .collection("idempotency_keys")
      .dropIndex("userId_key_unique")
      .catch(() => {});
    await db
      .collection("idempotency_keys")
      .dropIndex("expiresAt_ttl")
      .catch(() => {});
    await db
      .collection("webhook_events")
      .dropIndex("provider_eventId_unique")
      .catch(() => {});
    await db
      .collection("webhook_events")
      .dropIndex("receivedAt_ttl_180d")
      .catch(() => {});
  },
};
