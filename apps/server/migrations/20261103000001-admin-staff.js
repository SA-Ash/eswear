// Admin portal: staff accounts and the audit log of portal changes.
async function ensureCollection(db, name) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) await db.createCollection(name);
  return db.collection(name);
}

module.exports = {
  async up(db) {
    const staff = await ensureCollection(db, "staff");
    await staff.createIndex({ email: 1 }, { name: "email_unique", unique: true });

    const audit = await ensureCollection(db, "admin_audit");
    await audit.createIndex({ at: -1 }, { name: "at_desc" });
  },

  async down(db) {
    await db.collection("admin_audit").drop().catch(() => {});
    await db.collection("staff").drop().catch(() => {});
  },
};
