import type { Metadata } from "next";
import CheckoutSteps from "@/components/CheckoutSteps";
import OrderConfirmation from "./OrderConfirmation";

export const metadata: Metadata = { title: "Order confirmed | Eswear" };

export default function ConfirmationPage() {
  return (
    <>
      <CheckoutSteps current={3} />
      <OrderConfirmation />
    </>
  );
}
