// T18: tips, FAQs, lab data, contact messages, newsletter, and the text indexes behind search.
async function ensureCollection(db, name) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext();
  if (!exists) await db.createCollection(name);
  return db.collection(name);
}

module.exports = {
  async up(db) {
    const tips = await ensureCollection(db, "tips");
    await tips.createIndex({ slug: 1 }, { name: "slug_unique", unique: true });
    await tips.createIndex(
      { published: 1, category: 1, featured: -1, order: 1 },
      { name: "published_category_featured_order" },
    );
    await tips.createIndex(
      { title: "text", summary: "text" },
      { name: "tips_text", weights: { title: 3, summary: 1 } },
    );

    const faqs = await ensureCollection(db, "faqs");
    await faqs.createIndex({ page: 1, order: 1 }, { name: "page_order" });
    await faqs.createIndex(
      { question: "text", answer: "text" },
      { name: "faqs_text", weights: { question: 3, answer: 1 } },
    );

    const results = await ensureCollection(db, "lab_results");
    await results.createIndex({ order: 1 }, { name: "order" });
    await ensureCollection(db, "lab_reports");

    const messages = await ensureCollection(db, "contact_messages");
    await messages.createIndex({ status: 1, createdAt: -1 }, { name: "status_createdAt" });

    const subs = await ensureCollection(db, "newsletter_subscribers");
    await subs.createIndex({ email: 1 }, { name: "email_unique", unique: true });
    await subs.createIndex({ token: 1 }, { name: "token_unique", unique: true });

    const products = await ensureCollection(db, "products");
    await products.createIndex(
      { name: "text", keywords: "text", description: "text" },
      { name: "products_text", weights: { name: 5, keywords: 3, description: 1 } },
    );
  },

  async down(db) {
    const drop = (c, n) =>
      db
        .collection(c)
        .dropIndex(n)
        .catch(() => {});
    await drop("products", "products_text");
    for (const n of ["slug_unique", "published_category_featured_order", "tips_text"]) await drop("tips", n);
    for (const n of ["page_order", "faqs_text"]) await drop("faqs", n);
    await drop("lab_results", "order");
    await drop("contact_messages", "status_createdAt");
    for (const n of ["email_unique", "token_unique"]) await drop("newsletter_subscribers", n);
  },
};
