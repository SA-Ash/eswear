// T07: profile fields on existing users (fit, notification prefs, address book, store credit).
// Addresses are embedded in users, so no new indexes.
module.exports = {
  async up(db) {
    const users = db.collection("users");
    await users.updateMany({ fit: { $exists: false } }, { $set: { fit: {} } });
    await users.updateMany(
      { notificationPrefs: { $exists: false } },
      { $set: { notificationPrefs: { refillReminders: true, backInStock: true, journal: false } } },
    );
    await users.updateMany({ addresses: { $exists: false } }, { $set: { addresses: [] } });
    await users.updateMany({ savedTipIds: { $exists: false } }, { $set: { savedTipIds: [] } });
    await users.updateMany({ storeCreditPaise: { $exists: false } }, { $set: { storeCreditPaise: 0 } });
  },

  async down() {
    // Additive defaults only; nothing to undo.
  },
};
