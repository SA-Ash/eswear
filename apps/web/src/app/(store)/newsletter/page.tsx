import type { Metadata } from "next";
import { Suspense } from "react";
import NewsletterLink from "./NewsletterLink";

export const metadata: Metadata = { title: "Newsletter | Eswear", robots: { index: false } };

export default function NewsletterPage() {
  // The confirm / unsubscribe links from the email (?confirm= / ?unsubscribe=) are read on the client.
  return (
    <Suspense fallback={<div className="min-h-[60vh]" />}>
      <NewsletterLink />
    </Suspense>
  );
}
