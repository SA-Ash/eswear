import type { Metadata } from "next";
import { Suspense } from "react";
import OrderHistory from "./OrderHistory";

export const metadata: Metadata = { title: "Order history | Eswear" };

export default function OrdersPage() {
  // Reads ?order= (deep link from the confirmation page) on the client.
  return (
    <Suspense fallback={<div className="min-h-[200px]" />}>
      <OrderHistory />
    </Suspense>
  );
}
