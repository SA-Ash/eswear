# Runbooks

The ops manual until the admin portal exists. Each runbook covers: how you notice it, how to check, how to fix, and how to confirm.

Every command runs from the repo root against the environment in `.env` (or exported env vars). On staging and production, run them from a shell with production env loaded, e.g. a one-off container from the server image.

| Runbook                                                | When                                                                                         |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| [failed-payment-webhook.md](failed-payment-webhook.md) | A customer paid but the order is still "pending payment", or Razorpay shows webhook failures |
| [stuck-refill-box.md](stuck-refill-box.md)             | A Refill box didn't lock, charge or ship on time; the plan is `payment_failed`               |
| [manual-refund.md](manual-refund.md)                   | A goodwill refund, a lost parcel, or a Razorpay refund that failed                           |
| [stock-correction.md](stock-correction.md)             | Counted stock differs from the system; damaged stock; set a "back on" date                   |
| [review-moderation.md](review-moderation.md)           | Daily: approve or reject pending reviews; act on reported reviews                            |
| [backup-restore.md](backup-restore.md)                 | Before a risky migration; the quarterly restore drill; recovering data                       |
| [observability.md](observability.md)                   | Where logs, errors and alerts go, and what each alert means                                  |

All scripts that change data log what they did. Paste their output into the incident or ticket.
