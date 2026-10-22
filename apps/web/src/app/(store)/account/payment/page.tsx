import type { Metadata } from "next";
import PaymentMethods from "./PaymentMethods";

export const metadata: Metadata = { title: "Payment | Eswear" };

export default function PaymentPage() {
  return <PaymentMethods />;
}
