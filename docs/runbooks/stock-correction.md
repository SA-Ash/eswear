# Stock correction

Stock lives in `inventory`, one row per SKU:

| Field             | Meaning                                                       |
| ----------------- | ------------------------------------------------------------- |
| `onHand`          | In the warehouse                                              |
| `reserved`        | Held by unpaid checkouts (released after the reservation TTL) |
| `available`       | What can be sold                                              |
| `committedRefill` | Set aside for locked Refill boxes                             |

Every change writes a `stock_movements` row, so there's an audit trail. Crossing zero triggers the follow-ups automatically:

- product pages refresh;
- going from 0 to above 0 emails "Notify me" watchers (back-in-stock, at most once per person per SKU per 24 h).

SKUs look like `SBB-5-BLK-M`: style, inseam, colour, size.

```bash
pnpm --filter @eswear/server stock:adjust -- --sku SBB-5-BLK-M                       # show the numbers
pnpm --filter @eswear/server stock:adjust -- --sku SBB-5-BLK-M --add 50              # a delivery arrived
pnpm --filter @eswear/server stock:adjust -- --sku SBB-5-BLK-M --remove 2 --note "damaged in QC"
pnpm --filter @eswear/server stock:adjust -- --sku SBB-5-BLK-M --eta 2026-11-06      # sold out: show "back Nov 6"
pnpm --filter @eswear/server stock:adjust -- --sku SBB-5-BLK-M --eta none            # clear the date
```

## After a stock count

For each SKU where the count differs: `difference = counted − onHand`.

- Positive → `--add <difference> --note "count 2026-11-01"`.
- Negative → `--remove <difference> --note "count 2026-11-01"`.
- Don't touch `reserved`; those holds release by themselves.
- `--remove` refuses to take `available` below 0. If stock is missing that's already held for a paid order, ship that order first, then correct.

## Locked Refill boxes look short

If `committedRefill` looks wrong (for example after a manual fix to a box), run `pnpm --filter @eswear/server refill:run -- committed`.

## Confirm

- The product page shows the right state ("Only 9 left", "Sold out · back Nov 6") within a minute.
- `stock:adjust -- --sku …` shows the new numbers.
