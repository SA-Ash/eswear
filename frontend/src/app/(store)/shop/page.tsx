import { Suspense } from "react";
import type { Metadata } from "next";
import ShopListing from "./ShopListing";

export const metadata: Metadata = { title: "Boxer Briefs — Eswear" };

export default function ShopPage() {
  return (
    <div className="mx-auto max-w-[1440px] px-6 pb-24 pt-16 md:px-14">
      <h1 className="font-serif text-[clamp(3rem,5vw,4.5rem)] leading-none">Boxer Briefs</h1>
      <Suspense>
        <ShopListing />
      </Suspense>
    </div>
  );
}
