import type { Metadata } from "next";
import OrderHistory from "./OrderHistory";

export const metadata: Metadata = { title: "Order history | Eswear" };

export default function OrdersPage() {
  return <OrderHistory />;
}
