"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { errorMessage } from "@/lib/api/client";
import { contentApi } from "@/lib/content";

type Result = { key: string; ok: true; email: string; subscribed: boolean } | { key: string; ok: false; message: string };

export default function NewsletterLink() {
  const params = useSearchParams();
  const confirm = params.get("confirm");
  const unsubscribe = params.get("unsubscribe");
  const key = confirm ? `c:${confirm}` : unsubscribe ? `u:${unsubscribe}` : "";
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    if (!key) return;
    let current = true;
    (confirm ? contentApi.confirm(confirm) : contentApi.unsubscribe(unsubscribe!)).then(
      (r) => current && setResult({ key, ok: true, ...r }),
      (err) => current && setResult({ key, ok: false, message: errorMessage(err) }),
    );
    return () => {
      current = false;
    };
  }, [key, confirm, unsubscribe]);

  const done = result?.key === key ? result : null;
  let heading = "Newsletter";
  let body = "Use the link in your email to confirm or unsubscribe.";
  if (key && !done) {
    heading = confirm ? "Confirming…" : "Unsubscribing…";
    body = "";
  } else if (done && !done.ok) {
    heading = "That link didn't work";
    body = done.message;
  } else if (done?.ok) {
    heading = done.subscribed ? "You're subscribed." : "You're unsubscribed.";
    body = done.subscribed
      ? `The SWEAR journal will reach ${done.email} about once a month.`
      : `${done.email} won't get the SWEAR journal any more.`;
  }

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-6 py-24 text-center">
      <h1 className="font-serif text-[clamp(2.5rem,5vw,4rem)] leading-none">{heading}</h1>
      {body && (
        <p role="status" className="mt-5 text-[13px] leading-relaxed text-ink/80">
          {body}
        </p>
      )}
      <Link href="/shop" className="mt-8 border border-ink px-6 py-3.5 text-xs hover:bg-ink hover:text-white">
        Back to shop
      </Link>
    </div>
  );
}
