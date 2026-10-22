// T06: users (identity fields) and refresh_tokens (rotating login sessions).
// Optional identity fields are omitted rather than null, so partial unique
// indexes only cover documents that have the field.
const DAY = 24 * 3600;

async function ensureCollection(db, name) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) await db.createCollection(name);
  return db.collection(name);
}

module.exports = {
  async up(db) {
    const users = await ensureCollection(db, "users");
    for (const field of ["email", "phone", "googleId"]) {
      await users.createIndex(
        { [field]: 1 },
        { name: `${field}_unique`, unique: true, partialFilterExpression: { [field]: { $type: "string" } } },
      );
    }

    const tokens = await ensureCollection(db, "refresh_tokens");
    await tokens.createIndex({ tokenHash: 1 }, { name: "tokenHash_unique", unique: true });
    await tokens.createIndex({ userId: 1 }, { name: "userId" });
    await tokens.createIndex({ family: 1 }, { name: "family" });
    // Rows go 1 day after expiry (kept briefly so reuse of an expired token is still recognised).
    await tokens.createIndex({ expiresAt: 1 }, { name: "expiresAt_ttl", expireAfterSeconds: DAY });
  },

  async down(db) {
    for (const field of ["email", "phone", "googleId"]) {
      await db
        .collection("users")
        .dropIndex(`${field}_unique`)
        .catch(() => {});
    }
    for (const name of ["tokenHash_unique", "userId", "family", "expiresAt_ttl"]) {
      await db
        .collection("refresh_tokens")
        .dropIndex(name)
        .catch(() => {});
    }
  },
};
