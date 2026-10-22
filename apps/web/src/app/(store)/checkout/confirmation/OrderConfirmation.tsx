"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useState } from "react";
import type { OrderDetail } from "@eswear/shared";
import { SummaryItems, SummaryTotals } from "@/components/OrderSummary";
import { errorMessage } from "@/lib/api/client";
import { checkoutApi, ordersApi } from "@/lib/api/shop";
import { orderItems, orderSummary } from "@/lib/orders";
import { useProfile } from "@/lib/store";

const REDIRECT_SECONDS = 10;
const PAID = ["paid", "processing", "shipped", "out_for_delivery", "delivered"];

export default function OrderConfirmation() {
  const router = useRouter();
  const orderId = useSearchParams().get("order");
  const profile = useProfile();
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(REDIRECT_SECONDS);
  const [paused, setPaused] = useState(false);
  const [invoiceBusy, setInvoiceBusy] = useState(false);

  // Restart the countdown next time the page is shown (Activity keeps state).
  useLayoutEffect(
    () => () => {
      setSeconds(REDIRECT_SECONDS);
      setPaused(false);
    },
    [],
  );

  // Load the order; while the payment webhook is still on its way, keep checking.
  useEffect(() => {
    if (!orderId) return;
    let stop = false;
    (async () => {
      for (let i = 0; i < 30 && !stop; i++) {
        try {
          const detail = await ordersApi.detail(orderId).catch(async (err) => {
            // Not "placed" yet (pending payment): the status endpoint knows.
            const status = await checkoutApi.status(orderId);
            if (["expired", "cancelled"].includes(status.status)) throw new Error("This order wasn't completed.");
            if (status.status === "pending_payment") return null;
            throw err;
          });
          if (stop) return;
          if (detail && PAID.includes(detail.status)) {
            setOrder(detail);
            return;
          }
        } catch (err) {
          if (!stop) setError(errorMessage(err));
          return;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
      if (!stop) setError("We're still confirming your payment. Check your orders in a minute.");
    })();
    return () => {
      stop = true;
    };
  }, [orderId]);

  // Count down to the home page once confirmed. Effects pause while Activity hides the page.
  useEffect(() => {
    if (!order || paused) return;
    if (seconds <= 0) {
      router.push("/");
      return;
    }
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [order, paused, seconds, router]);

  async function downloadInvoice() {
    if (!order) return;
    setInvoiceBusy(true);
    setPaused(true);
    try {
      const { url } = await ordersApi.invoice(order.id);
      window.open(url, "_blank", "noopener");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setInvoiceBusy(false);
    }
  }

  if (!orderId || error) {
    return (
      <div className="mx-auto max-w-md px-6 py-28 text-center">
        <h1 className="font-serif text-5xl">{orderId ? "Almost there" : "No recent order"}</h1>
        <p className="mt-4 text-[13px] text-ink/80">{error ?? "Orders you place will show their confirmation here."}</p>
        <Link href={orderId ? "/account/orders" : "/shop"} className="mt-8 inline-block bg-ink px-8 py-4 text-[13px] text-white hover:bg-ink/85">
          {orderId ? "Your orders" : "Shop boxer briefs"}
        </Link>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-md px-6 py-28 text-center" aria-busy="true">
        <h1 className="font-serif text-4xl">Confirming your payment…</h1>
        <p className="mt-4 text-[13px] text-ink/70">This usually takes a few seconds.</p>
      </div>
    );
  }

  const summary = orderSummary(order);
  const firstName = profile.firstName || order.shippingAddress.name.split(" ")[0];
  const a = order.shippingAddress;

  return (
    <div className="mx-auto max-w-[920px] px-6 pb-24 pt-14 text-center md:px-14">
      <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-ink text-white">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      </span>
      <p className="mt-5 font-mono text-[10px] uppercase tracking-[0.14em] text-ink/70">
        {order.payment.method === "cod" ? "Order placed" : "Payment successful"}
      </p>
      <h1 className="mx-auto mt-4 max-w-[620px] font-serif text-[clamp(2.5rem,5vw,3.75rem)] leading-[1.02]">
        Thank you, {firstName}. Your order is confirmed.
      </h1>
      <p className="mt-5 text-[13px] text-ink/80">
        Order <span className="font-mono">{order.number}</span> · We&apos;ve sent the details to{" "}
        {order.contact.email ? `${order.contact.email} and ` : ""}
        {order.contact.phone}.
      </p>

      <div className="mt-10 grid border border-ink/80 text-left md:grid-cols-[1.2fr_1fr]">
        <section className="p-6 sm:p-8">
          <h2 className="font-serif text-3xl">Items</h2>
          <div className="mt-5 border-b border-line pb-5">
            <SummaryItems items={orderItems(order)} />
          </div>
          <div className="mt-5">
            <SummaryTotals summary={summary} />
          </div>
        </section>
        <section className="space-y-5 border-t border-line bg-white/40 p-6 text-xs sm:p-8 md:border-l md:border-t-0">
          <div>
            <p className="eyebrow !text-muted">Estimated delivery</p>
            <p className="mt-2">
              {order.delivery.etaLabel ?? "Within a week"} · {order.delivery.method === "express" ? "Express" : "Standard"} (
              {order.totals.delivery ? `₹${order.totals.delivery / 100}` : "free"})
            </p>
          </div>
          <div>
            <p className="eyebrow !text-muted">Delivering to</p>
            <p className="mt-2">{a.name}</p>
            <p className="mt-1 leading-relaxed text-ink/80">
              {a.line1}, {a.line2}, {a.city}, {a.state} {a.pin}
            </p>
          </div>
          <div>
            <p className="eyebrow !text-muted">Paid with</p>
            <p className="mt-2">{order.payment.display}</p>
          </div>
          <div className="flex gap-5 border-t border-line pt-5">
            <Link href={`/account/orders?order=${order.id}`} className="link-underline">
              Track order
            </Link>
            <button type="button" onClick={() => void downloadInvoice()} disabled={invoiceBusy} className="link-underline disabled:opacity-60">
              {invoiceBusy ? "Preparing…" : order.invoice ? "Download invoice" : "Invoice (a minute)"}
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
