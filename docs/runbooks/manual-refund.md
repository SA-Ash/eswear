# Manual refund

Use this for money back **without** a returned item: goodwill, a parcel lost in transit, a double charge, or a Razorpay refund that `failed`.

For returned items, use the returns flow instead: the customer requests the return; when it arrives, run `pnpm --filter @eswear/server return:received -- --return RT-10001 [--resellable]`. That restocks the item, issues the credit note and refunds automatically.

## 1. Look first

```bash
pnpm --filter @eswear/server refund:manual -- --order ES-20001
```

This prints the order status, the total and the amount already refunded, plus each payment and refund with its status. A refund marked `failed` needs re-issuing; one marked `pending` is still with Razorpay, so wait for the `refund.processed` webhook (usually minutes, up to 5–7 days for some banks).

## 2. Refund

```bash
# Back to the original payment method (Razorpay):
pnpm --filter @eswear/server refund:manual -- --order ES-20001 --amount 899 --reason "lost in transit, ticket #123"

# As store credit (instant; also for COD orders, which have no card to refund to):
pnpm --filter @eswear/server refund:manual -- --order ES-20001 --amount 899 --to store_credit --reason "goodwill, late delivery"
```

- **Amounts:** in rupees. The script refuses to refund more than is left on the order, and more than is left on the payment.
- **Reason:** always include a ticket reference. It's stored on the refund.
- **What it records:** `orders.totals.refunded`. A refund to source shows on `payments.refunds`; store credit shows as a `store_credit_entries` row with reason `goodwill`.
- **What it doesn't do:** restock anything, or issue a credit note. If tax needs one, create it with the accountant.

## If Razorpay refuses

- "This payment can't be refunded": the payment isn't captured, or it's fully refunded already. Check the Razorpay dashboard.
- A refund that keeps failing (closed card or account): refund as store credit, or agree a bank transfer with the customer and record it with `--to store_credit` and a note, then reverse the credit. Ask engineering if unsure.

## Confirm

- `refund:manual -- --order …` shows the new refund (`processed`, or `pending` until Razorpay confirms).
- The customer's store credit balance shows on `/account/payment`.
