import type { Metadata } from "next";
import CheckoutSteps from "@/components/CheckoutSteps";
import CheckoutForm from "./CheckoutForm";

export const metadata: Metadata = { title: "Checkout — Eswear" };

export default function CheckoutPage() {
  return (
    <>
      <CheckoutSteps current={2} />
      <CheckoutForm />
    </>
  );
}
