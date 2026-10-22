# Review moderation

Every new or edited review starts as `pending` and isn't shown publicly; the author sees it under "Your reviews awaiting check". Moderate daily.

```bash
pnpm --filter @eswear/server reviews:moderate                                  # list pending (oldest first)
pnpm --filter @eswear/server reviews:moderate -- --approve <id> [<id>…]
pnpm --filter @eswear/server reviews:moderate -- --reject <id> --reason "contains a phone number"
```

**Approve** when the review is about the product, even if it's negative. Negative reviews stay.

**Reject** when it contains any of:

- personal data (phone, email, address, names of others);
- links or promotion;
- abuse or hate;
- medical claims we can't make (for example "cured my …");
- off-topic content, or a review of the courier only (pass that on to support instead);
- duplicate spam.

Reasons are stored, not shown publicly.

After approval, the worker recomputes the product's rating (`ratings.recompute`), refreshes the catalog cache and revalidates the home, product and reviews pages, all within a minute. "Verified buyer" is automatic for customers with a delivered order of that product.

**Reported reviews.** Each user can report a review once. Check reported ones weekly:

```js
// mongosh
db.reviews.find({ status: "approved", reportCount: { $gte: 2 } }).sort({ reportCount: -1 });
```

Reject a reported review with `--reject <id> --reason "…"`. A rejected review disappears from the site, and the rating is recomputed.

**Photos** are resized to 1600 px WebP by the `review_photo` job. Check them like the text: no faces of other people, nothing explicit.
