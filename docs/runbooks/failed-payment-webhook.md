# Failed payment webhook

**Symptoms**

- A customer says they paid, but the order shows "pending payment".
- Razorpay Dashboard → Webhooks shows failed deliveries.
- An alert names a `webhooks.razorpay` job that failed all its attempts.
- An alert says webhook signatures are failing.

**How it works.** `POST /v1/webhooks/razorpay`:

1. Checks the HMAC signature (`RAZORPAY_WEBHOOK_SECRET`).
2. Stores the event in `webhook_events`. Duplicates are ignored, keyed on provider + event id.
3. Enqueues it on `webhooks.razorpay` and answers 200 straight away.

The worker then marks the payment captured, moves the order to `paid`, and so on, and sets `processedAt` on the event. An unpaid order's stock hold expires after the reservation TTL, and the order then becomes `expired`.

## 1. Find out which case it is

```js
// mongosh (read-only)
db.orders.findOne({ number: "ES-20001" }, { status: 1, payment: 1, placedAt: 1 })
db.payments.find({ orderId: <order _id> }, { status: 1, razorpayOrderId: 1, razorpayPaymentId: 1 })
db.webhook_events.find({ "payload.payload.payment.entity.order_id": "<razorpayOrderId>" }).sort({ receivedAt: -1 })
```

| What you see                                            | Cause                                                           | Go to |
| ------------------------------------------------------- | --------------------------------------------------------------- | ----- |
| No `webhook_events` row                                 | Razorpay never reached us: wrong URL, bad signature or downtime | 2     |
| A row without `processedAt`                             | The worker was down, or the handler kept failing                | 3     |
| A row with `processedAt` but the order is still pending | A bug: the payment didn't match the order                       | 4     |

## 2. The webhook never arrived

- **Check the endpoint.** Razorpay Dashboard → Settings → Webhooks: the URL must be `https://api.<domain>/v1/webhooks/razorpay`, active, with the events `payment.captured`, `payment.failed`, `order.paid`, `refund.processed` and `refund.failed`.
- **Signature failures** (401 in the API logs, or the "webhook signature failures" alert): the secret in Razorpay and `RAZORPAY_WEBHOOK_SECRET` differ. Fix the env var, restart the API, then use "Resend" on the failed deliveries in the Razorpay dashboard.
- **Downtime:** use "Resend" in the dashboard. Duplicates are safe.

## 3. Stored but not processed

```bash
pnpm --filter @eswear/server webhooks:replay                 # lists unprocessed events older than 5 minutes
pnpm --filter @eswear/server webhooks:replay -- --run        # re-enqueues them
pnpm --filter @eswear/server webhooks:replay -- --event pay_XXXX --run   # one event, even if processed
```

If the replayed job fails again, the worker logs and Sentry have the error, tagged `queue=webhooks.razorpay`. Fix the cause before replaying again.

## 4. Processed but the order didn't move

- Check the payment in the Razorpay dashboard: status `captured`, and the amount matches `orders.totals.total`.
- If the order already `expired` (stock released) before the capture arrived, the customer paid for an order we no longer hold. Two options:
  - refund in full (see [manual-refund.md](manual-refund.md)) and ask them to order again; or
  - if stock allows, ask engineering to re-open it. There's no script for that yet, on purpose.
- Open an engineering ticket with the order number, `razorpayOrderId` and the webhook event id.

## Confirm

- The order shows `paid` or `processing` in `/account/orders`.
- The customer received the "order confirmed" email (check `notification_log`).
