// Admin portal: self-registration for Sales accounts, reviewed by admins / super admins.
async function ensureCollection(db, name) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) await db.createCollection(name);
  return db.collection(name);
}

module.exports = {
  async up(db) {
    const apps = await ensureCollection(db, "staff_applications");
    await apps.createIndex({ status: 1, createdAt: -1 }, { name: "status_createdAt" });
    // One open application per email; decided ones stay as history.
    await apps.createIndex(
      { email: 1 },
      {
        name: "email_open_unique",
        unique: true,
        partialFilterExpression: { status: { $in: ["unverified", "documents", "pending"] } },
      },
    );
  },

  async down(db) {
    await db
      .collection("staff_applications")
      .drop()
      .catch(() => {});
  },
};
