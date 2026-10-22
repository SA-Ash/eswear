# Stuck Refill box

**Daily schedule** (worker crons, IST):

| Time  | Job               | What it does                                                                                                                      |
| ----- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 01:00 | `refill.generate` | Keeps 3 upcoming boxes per plan                                                                                                   |
| 02:00 | `refill.lock`     | Locks boxes shipping in 3 days and sets their stock aside (`inventory.committedRefill`)                                           |
| 06:00 | `refill.charge`   | Charges the AutoPay mandate for boxes due today, plus retries; a paid charge creates a `refill` order, which ships like any order |
| 09:00 | `refill.reminder` | Sends the 5-day reminders                                                                                                         |

A failed charge is retried every 24 h, 4 attempts in total (`chargeAttempts`, `nextChargeAt`, `lastChargeError`). After that, the box is `failed`, the plan becomes `payment_failed`, and the customer gets an email asking them to update their payment method.

Box statuses: `scheduled → locked → charging → charged → shipped → delivered`. Side exits: `skipped`, `failed`, `cancelled`.

## Check

```js
// mongosh (read-only)
const plan = db.refill_plans.findOne({ userId: db.users.findOne({ email: "x@y.com" })._id });
db.refill_boxes.find({ planId: plan._id }).sort({ scheduledFor: 1 });
db.mandates.find({ planId: plan._id }); // status should be active; tokenId present
```

| Box state                                             | Meaning                                                    | Fix                                                                                                   |
| ----------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `scheduled` past its lock time                        | The 02:00 lock didn't run (worker down)                    | `pnpm --filter @eswear/server refill:run -- lock`                                                     |
| `locked` past its ship date, `chargeAttempts: 0`      | The 06:00 charge didn't run                                | `refill:run -- charge`                                                                                |
| `locked`, `chargeAttempts` > 0, `lastChargeError` set | Waiting for the next retry at `nextChargeAt`               | Nothing; or ask the customer to update payment                                                        |
| `charging` for more than 1 h                          | Razorpay left the charge pending; the webhook completes it | See [failed-payment-webhook.md](failed-payment-webhook.md) §3 for the box's order                     |
| `charged` but no shipment                             | The order is stuck in fulfilment                           | Check the box's order (`orderId`) like any order; the Shiprocket logs                                 |
| `failed`, plan `payment_failed`                       | 4 charges failed                                           | The customer updates payment in `/account/refill` (₹1 AutoPay); the plan then restarts with a new box |

All `refill:run` steps are idempotent and only act on boxes that are due. After a long outage, run them in order: `generate`, `lock`, `charge`. If locked stock looks wrong, run `refill:run -- committed` to recompute the set-aside numbers.

## The customer wants it sorted now

- **Ship today:** the customer can press "Ship now" in their account. This charges and ships the next box now.
- **Skip, delay or pause:** customers do this themselves until the box locks. After that, a box can't be edited; cancel it only via engineering.

## Confirm

The box moves on to `charged` and has an `orderNumber` in `/account/refill`, and the order appears in `/account/orders`.
