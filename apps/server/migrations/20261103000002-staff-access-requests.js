// Admin portal: requests for a portal account, approved or declined by a super admin.
async function ensureCollection(db, name) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) await db.createCollection(name);
  return db.collection(name);
}

module.exports = {
  async up(db) {
    const requests = await ensureCollection(db, "staff_requests");
    await requests.createIndex({ status: 1, createdAt: -1 }, { name: "status_createdAt" });
    // One open request per email; decided ones stay as history.
    await requests.createIndex(
      { email: 1 },
      { name: "email_pending_unique", unique: true, partialFilterExpression: { status: "pending" } },
    );
  },

  async down(db) {
    await db.collection("staff_requests").drop().catch(() => {});
  },
};
