import type { Metadata } from "next";
import { Suspense } from "react";
import CheckoutSteps from "@/components/CheckoutSteps";
import OrderConfirmation from "./OrderConfirmation";

export const metadata: Metadata = { title: "Order confirmed | Eswear" };

export default function ConfirmationPage() {
  return (
    <>
      <CheckoutSteps current={3} />
      {/* Reads ?order= on the client. */}
      <Suspense fallback={<div className="min-h-[60vh]" />}>
        <OrderConfirmation />
      </Suspense>
    </>
  );
}
