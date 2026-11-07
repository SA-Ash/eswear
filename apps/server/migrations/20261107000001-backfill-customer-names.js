// Phone sign-ups had no name on the profile; the name given at checkout was only
// on the order. Fill empty profiles from the latest placed order, else the
// default (or first) saved address. Never overwrites a name. Safe to run twice.
const PLACED = [
  "paid",
  "processing",
  "shipped",
  "out_for_delivery",
  "delivered",
  "returned",
  "partially_returned",
];

const split = (full) => {
  const [first, ...rest] = String(full || "")
    .trim()
    .split(/\s+/);
  return first ? { firstName: first, ...(rest.length ? { lastName: rest.join(" ") } : {}) } : null;
};

module.exports = {
  async up(db) {
    const users = db.collection("users");
    const orders = db.collection("orders");
    const cursor = users.find(
      { $or: [{ firstName: { $exists: false } }, { firstName: "" }, { firstName: null }] },
      { projection: { addresses: 1 } },
    );
    for await (const u of cursor) {
      const order = await orders.findOne(
        { userId: u._id, status: { $in: PLACED }, "shippingAddress.name": { $type: "string" } },
        { sort: { placedAt: -1 }, projection: { "shippingAddress.name": 1 } },
      );
      const addresses = u.addresses || [];
      const address = addresses.find((a) => a.isDefault) || addresses[0];
      const name = split(order?.shippingAddress?.name) || split(address?.name);
      if (!name) continue;
      await users.updateOne(
        { _id: u._id, $or: [{ firstName: { $exists: false } }, { firstName: "" }, { firstName: null }] },
        { $set: name },
      );
    }
  },

  async down() {
    // Names can't be told apart from ones customers typed later; nothing to undo.
  },
};
