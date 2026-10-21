"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { SummaryItems, SummaryTotals } from "@/components/OrderSummary";
import { summarize } from "@/lib/pricing";
import { useLastOrder } from "@/lib/store";
import { addMonths, longDay } from "../delivery";

const REDIRECT_SECONDS = 10;

const useHydrated = () =>
  useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );

export default function OrderConfirmation() {
  const router = useRouter();
  const order = useLastOrder();
  const hydrated = useHydrated();
  const [seconds, setSeconds] = useState(REDIRECT_SECONDS);
  const [paused, setPaused] = useState(false);

  // Restart the countdown next time the page is shown (Activity keeps state).
  useLayoutEffect(
    () => () => {
      setSeconds(REDIRECT_SECONDS);
      setPaused(false);
    },
    [],
  );

  // Count down to the home page. Effects pause while Activity hides the page.
  useEffect(() => {
    if (!order || paused) return;
    if (seconds <= 0) {
      router.push("/");
      return;
    }
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [order, paused, seconds, router]);

  if (!hydrated) return <div className="min-h-[60vh]" />;

  if (!order) {
    return (
      <div className="mx-auto max-w-md px-6 py-28 text-center">
        <h1 className="font-serif text-5xl">No recent order</h1>
        <p className="mt-4 text-[13px] text-ink/80">Orders you place will show their confirmation here.</p>
        <Link href="/shop" className="mt-8 inline-block bg-ink px-8 py-4 text-[13px] text-white hover:bg-ink/85">
          Shop boxer briefs
        </Link>
      </div>
    );
  }

  const summary = summarize(order.items, { coupon: order.coupon, shipping: order.shipping, cod: order.cod });
  const nextBox = longDay(addMonths(new Date(order.placedAt), 4));
  const firstName = order.contact.name.split(" ")[0];

  return (
    <div className="mx-auto max-w-[920px] px-6 pb-24 pt-14 text-center md:px-14">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-ink text-white">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      </span>
      <p className="mt-5 font-mono text-[10px] uppercase tracking-[0.14em] text-ink/70">
        {order.cod ? "Order placed" : "Payment successful"}
      </p>
      <h1 className="mx-auto mt-4 max-w-[620px] font-serif text-[clamp(2.5rem,5vw,3.75rem)] leading-[1.02]">
        Thank you, {firstName}. Your order is confirmed.
      </h1>
      <p className="mt-5 text-[13px] text-ink/80">
        Order <span className="font-mono">#{order.id}</span> · We&apos;ve sent the details to {order.contact.email} and{" "}
        {order.contact.phone}.
      </p>

      <div className="mt-10 grid border border-ink/80 text-left md:grid-cols-[1.2fr_1fr]">
        <section className="p-6 sm:p-8">
          <h2 className="font-serif text-3xl">Items</h2>
          <div className="mt-5 border-b border-line pb-5">
            <SummaryItems
              items={order.items}
              noteFor={(i) => (i.discount === "refill" ? `Refill Plan · next box ${nextBox}` : i.note)}
            />
          </div>
          <div className="mt-5">
            <SummaryTotals summary={summary} />
          </div>
        </section>
        <section className="space-y-5 border-t border-line bg-white/40 p-6 text-xs sm:p-8 md:border-l md:border-t-0">
          <div>
            <p className="eyebrow !text-muted">Estimated delivery</p>
            <p className="mt-2">{order.delivery}</p>
          </div>
          <div>
            <p className="eyebrow !text-muted">Delivering to</p>
            <p className="mt-2">{order.contact.name}</p>
            <p className="mt-1 leading-relaxed text-ink/80">{order.address}</p>
          </div>
          <div>
            <p className="eyebrow !text-muted">Paid with</p>
            <p className="mt-2">{order.payment}</p>
            {order.paymentRef && <p className="mt-1 text-[11px] text-muted">Razorpay ref. {order.paymentRef}</p>}
          </div>
          <div className="flex gap-5 border-t border-line pt-5">
            <Link href="/account/orders" className="link-underline">
              Track order
            </Link>
            <button type="button" onClick={() => window.print()} className="link-underline">
              Download invoice
            </button>
          </div>
        </section>
      </div>

      <div className="mt-10 flex flex-wrap justify-center gap-2">
        <Link href="/shop" className="bg-ink px-8 py-4 text-[13px] text-white hover:bg-ink/85">
          Continue shopping
        </Link>
        <Link href="/" className="border border-ink px-8 py-4 text-[13px] hover:bg-ink hover:text-white">
          Back to home
        </Link>
      </div>
      <p className="mt-4 text-[11px] text-muted" aria-live="polite">
        {paused ? (
          "Auto-redirect paused."
        ) : (
          <>
            Redirecting to home in {seconds} {seconds === 1 ? "second" : "seconds"} ·{" "}
            <button type="button" onClick={() => setPaused(true)} className="link-underline">
              Stay here
            </button>
          </>
        )}
      </p>
    </div>
  );
}
