"use client";

import { useState } from "react";
import { errorMessage } from "@/lib/api/client";
import { contentApi } from "@/lib/content";

/** Footer signup (double opt-in: the API emails a confirmation link). */
export default function NewsletterSignup() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    setError("");
    try {
      await contentApi.subscribe(email.trim());
      setState("sent");
    } catch (err) {
      setError(errorMessage(err));
      setState("idle");
    }
  }

  return (
    <div className="text-[13px]">
      <p className="mb-4">The SWEAR journal</p>
      {state === "sent" ? (
        <p role="status" className="max-w-xs leading-relaxed text-white/70">
          Check your inbox to confirm your subscription.
        </p>
      ) : (
        <form onSubmit={submit} className="max-w-xs">
          <p className="mb-3 leading-relaxed text-white/60">New releases and science updates, about once a month.</p>
          <div className="flex border-b border-white/30 focus-within:border-white">
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@email.com"
              aria-label="Email for the newsletter"
              autoComplete="email"
              className="min-w-0 flex-1 bg-transparent py-2 text-white placeholder:text-white/40 focus:outline-none"
            />
            <button type="submit" disabled={state === "sending"} className="py-2 pl-3 text-white/80 hover:text-white disabled:opacity-60">
              {state === "sending" ? "…" : "Subscribe"}
            </button>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-[12px] text-[#e0a37f]">
              {error}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
