"use client";

import { useState } from "react";
import type { PaymentSession } from "@eswear/shared";
import Modal from "@/components/Modal";
import { errorMessage } from "@/lib/api/client";
import { simulatePaymentUpdate, startPaymentUpdate } from "@/lib/refill";

/**
 * "Update payment method": a ₹1 Razorpay payment (refunded) that registers a
 * new card / UPI AutoPay for the Refill boxes. With mock payments (development)
 * a test dialog stands in for Razorpay, as at checkout.
 */
export default function PaymentUpdateButton({
  onDone,
  className = "bg-ink px-4 py-2.5 text-xs text-white hover:bg-ink/85 disabled:bg-muted",
  label = "Update payment method",
}: {
  onDone: (message: string) => void;
  className?: string;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [mock, setMock] = useState<PaymentSession | null>(null);

  function finish(r: { done: true } | { error: string }) {
    setBusy(false);
    onDone("error" in r ? r.error : "Payment method updated. Your next boxes are charged to it.");
  }

  async function start() {
    setBusy(true);
    try {
      const r = await startPaymentUpdate();
      if ("mock" in r) return setMock(r.mock);
      finish(r);
    } catch (err) {
      setBusy(false);
      onDone(errorMessage(err));
    }
  }

  async function simulate(outcome: "capture" | "fail") {
    const session = mock!;
    setMock(null);
    try {
      finish(await simulatePaymentUpdate(session, outcome));
    } catch (err) {
      setBusy(false);
      onDone(errorMessage(err));
    }
  }

  return (
    <>
      <button type="button" onClick={() => void start()} disabled={busy} className={className}>
        {busy ? "Updating…" : label}
      </button>
      <Modal
        open={!!mock}
        onClose={() => {
          setMock(null);
          setBusy(false);
        }}
        title="Test payment"
        subtitle="Development mode: a ₹1 payment registers the new card or UPI AutoPay (refunded). Nothing is charged."
      >
        <div className="grid grid-cols-2 gap-2 text-xs">
          <button type="button" onClick={() => void simulate("capture")} className="bg-ink py-3.5 text-white hover:bg-ink/85">
            Pay ₹1
          </button>
          <button type="button" onClick={() => void simulate("fail")} className="border border-ink py-3.5 hover:bg-ink hover:text-white">
            Decline payment
          </button>
        </div>
      </Modal>
    </>
  );
}
