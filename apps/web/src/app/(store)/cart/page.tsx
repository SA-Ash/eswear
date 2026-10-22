"use client";

import Link from "next/link";
import CheckoutSteps from "@/components/CheckoutSteps";
import { CouponForm, ItemThumb, SummaryTotals, TrustNotes } from "@/components/OrderSummary";
import SaleBadge from "@/components/SaleBadge";
import { discountBadge, formatPrice } from "@/lib/catalog";
import { quoteToSummary } from "@/lib/pricing";
import { moveToWishlist, setCartQty, useCart } from "@/lib/store";

export default function CartPage() {
  const { items, count, quote, warnings, loading } = useCart();
  const summary = quoteToSummary(quote);
  const warningFor = (id?: string) => warnings.filter((w) => w.itemId === id);

  return (
    <>
      <CheckoutSteps current={1} />
      <div className="mx-auto grid max-w-[1440px] lg:min-h-[calc(100vh-180px)] lg:grid-cols-[1.5fr_1fr]">
        <section className="px-6 pb-20 pt-12 md:px-14 lg:pr-12">
          <div className="flex items-end justify-between">
            <h1 className="font-serif text-[clamp(3rem,5vw,4rem)] leading-none">Your cart</h1>
            <p className="text-xs text-muted">
              {count} {count === 1 ? "item" : "items"}
            </p>
          </div>

          {loading ? (
            <div className="mt-8 min-h-[240px] border-t border-ink/70" aria-busy="true" />
          ) : items.length === 0 ? (
            <div className="mt-8 border-t border-ink/70 py-20 text-center">
              <p className="text-sm text-muted">Your cart is empty.</p>
              <Link href="/shop" className="link-underline mt-4 inline-block text-[13px]">
                Shop boxer briefs
              </Link>
            </div>
          ) : (
            <>
              <p
                className={`mt-6 px-4 py-3 text-xs ${
                  summary.freeDelivery ? "bg-success/10 text-success" : "bg-surface text-ink/80"
                }`}
              >
                {summary.freeDelivery
                  ? "You're getting free delivery on this order."
                  : `Add ${formatPrice(summary.toFreeDelivery)} more for free delivery.`}
              </p>

              <ul className="mt-6 border-t border-ink/70">
                {items.map((item) => (
                  <li key={item.id} className="grid grid-cols-[84px_1fr_auto] gap-4 border-b border-line py-5 sm:gap-5">
                    {item.href ? (
                      <Link href={item.href}>
                        <ItemThumb item={item} className="aspect-[4/5] w-full" />
                      </Link>
                    ) : (
                      <ItemThumb item={item} className="aspect-[4/5] w-full" />
                    )}
                    <div className="flex flex-col text-xs">
                      {item.href ? (
                        <Link href={item.href} className="text-[14px] font-medium hover:underline">
                          {item.title}
                        </Link>
                      ) : (
                        <p className="text-[14px] font-medium">{item.title}</p>
                      )}
                      <p className="mt-1.5 text-muted">{item.detail}</p>
                      {warningFor(item.serverId).map((w) => (
                        <p key={w.code + (w.sku ?? "")} className="mt-1 text-accent">
                          {w.message}
                        </p>
                      ))}
                      {item.note && (
                        <p className="mt-1 text-accent">
                          {item.note}
                          {item.discount === "refill" && item.href && (
                            <>
                              {" · "}
                              <Link href={`${item.href}&plan=refill`} className="hover:underline">
                                Change
                              </Link>
                            </>
                          )}
                        </p>
                      )}
                      <div className="mt-auto flex flex-wrap items-center gap-x-5 gap-y-2 pt-5">
                        <div className="flex items-center border border-line bg-white/60">
                          <button
                            aria-label="Decrease quantity"
                            onClick={() => void setCartQty(item.id, item.qty - 1)}
                            className="h-8 w-8 hover:bg-surface"
                          >
                            −
                          </button>
                          <span className="w-8 border-x border-line text-center leading-8 tabular-nums">{item.qty}</span>
                          <button
                            aria-label="Increase quantity"
                            onClick={() => void setCartQty(item.id, item.qty + 1)}
                            className="h-8 w-8 hover:bg-surface"
                          >
                            +
                          </button>
                        </div>
                        {item.variant && (
                          <button onClick={() => void moveToWishlist(item.id)} className="link-underline hover:text-ink/70">
                            Move to wishlist
                          </button>
                        )}
                        <button onClick={() => void setCartQty(item.id, 0)} className="text-muted hover:text-ink">
                          Remove
                        </button>
                      </div>
                    </div>
                    <div className="flex flex-col items-end text-right">
                      <p className="text-[14px]">{formatPrice(item.unitPrice * item.qty)}</p>
                      {!!item.mrp && item.mrp > item.unitPrice && (
                        <>
                          <s className="mt-0.5 text-[11px] text-muted">{formatPrice(item.mrp * item.qty)}</s>
                          {discountBadge(item) && <SaleBadge className="mt-1.5">{discountBadge(item)}</SaleBadge>}
                          <p className="mt-1.5 text-[11px] text-success">
                            You save {formatPrice((item.mrp - item.unitPrice) * item.qty)}
                          </p>
                        </>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              <Link href="/shop" className="link-underline mt-6 inline-block text-xs">
                ← Continue shopping
              </Link>
            </>
          )}
        </section>

        <aside className="bg-surface/60 px-6 py-12 md:px-14 lg:px-10">
          <div className="lg:sticky lg:top-24">
            <h2 className="font-serif text-4xl">Order summary</h2>
            <div className="mt-6 border-b border-line pb-6">
              <CouponForm />
            </div>
            <div className="mt-5">
              <SummaryTotals summary={summary} />
            </div>
            {items.length > 0 ? (
              <Link
                href="/checkout"
                className="mt-6 block bg-ink py-4 text-center text-[13px] text-white hover:bg-ink/85"
              >
                Proceed to checkout · {formatPrice(summary.total)}
              </Link>
            ) : (
              <span className="mt-6 block bg-muted py-4 text-center text-[13px] text-white">Proceed to checkout</span>
            )}
            <div className="mt-6 border-t border-line pt-5">
              <TrustNotes />
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
