"use client";

import type { PaymentSession } from "@eswear/shared";
import { api } from "./api/client";

// Razorpay Checkout (the hosted payment sheet). Card / UPI / bank details are
// typed into Razorpay's window, never into our pages. On success Razorpay
// hands us a signed result, which the API verifies to confirm the payment
// straight away (the webhook is a backup); the browser then polls for the result.

type CheckoutSuccess = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };

const SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";

type RazorpayInstance = { open(): void; on(event: "payment.failed", cb: (r: { error?: { description?: string } }) => void): void };
declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
  }
}

let loading: Promise<void> | null = null;
function load(): Promise<void> {
  loading ??= new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = SCRIPT;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      loading = null;
      reject(new Error("Couldn't load the payment window. Check your connection and try again."));
    };
    document.head.appendChild(el);
  });
  return loading;
}

/**
 * Opens Razorpay for an order (or, with `description`, a Refill payment-method
 * update). A `recurring` session also registers the card / UPI AutoPay that
 * pays the Refill boxes that follow. Resolves `submitted` when Razorpay says a
 * payment went through (then poll the status), or `dismissed` when the
 * window was closed, with the last failure reason if an attempt failed
 * (Razorpay keeps the window open after a failure so another method can be tried).
 */
export async function openRazorpay(
  session: PaymentSession,
  orderNumber: string,
  description = `Order ${orderNumber}`,
): Promise<{ result: "submitted" | "dismissed"; error?: string }> {
  await load();
  if (!window.Razorpay) throw new Error("Couldn't load the payment window. Try again.");
  return new Promise((resolve) => {
    let lastError: string | undefined;
    const rzp = new window.Razorpay!({
      key: session.keyId,
      order_id: session.razorpayOrderId,
      amount: session.amount,
      currency: session.currency,
      name: "SWEAR",
      description,
      ...(session.customerId ? { customer_id: session.customerId, remember_customer: true } : {}),
      ...(session.recurring ? { recurring: "1" } : {}),
      prefill: {
        name: session.prefill.name,
        email: session.prefill.email ?? undefined,
        contact: session.prefill.contact,
        ...(session.method ? { method: session.method } : {}),
      },
      theme: { color: "#1c1c1a" },
      handler: (r: CheckoutSuccess) => {
        // Best effort: if this fails, the webhook still confirms the payment.
        void api
          .post("/payments/verify", {
            razorpayOrderId: r.razorpay_order_id,
            razorpayPaymentId: r.razorpay_payment_id,
            razorpaySignature: r.razorpay_signature,
          })
          .catch(() => {})
          .finally(() => resolve({ result: "submitted" }));
      },
      modal: { ondismiss: () => resolve({ result: "dismissed", error: lastError }) },
    });
    rzp.on("payment.failed", (r) => {
      lastError = r.error?.description ?? "Payment failed. Try again or use another method.";
    });
    rzp.open();
  });
}
