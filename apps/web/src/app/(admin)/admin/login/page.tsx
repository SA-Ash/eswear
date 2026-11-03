"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Field, inputClass, Notice } from "@/components/admin/ui";
import { adminApi } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

export default function AdminLogin() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  // Step 2: the code emailed to the account (masked address shown).
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setInfo("");
    try {
      if (!sentTo) {
        const r = await adminApi.post<{ email: string }>("/auth/login", { email, password });
        setSentTo(r.data.email);
        setPassword("");
        setBusy(false);
        return;
      }
      await adminApi.post("/auth/login/verify", { code });
      const next = new URLSearchParams(window.location.search).get("next");
      router.replace(next?.startsWith("/admin") ? next : "/admin");
    } catch (err) {
      const message = errorMessage(err);
      // The 10-minute sign-in window ran out: back to the password step.
      if (sentTo && /timed out/i.test(message)) {
        setSentTo(null);
        setCode("");
      }
      setError(message);
      setBusy(false);
    }
  }

  async function resend() {
    setError("");
    setInfo("");
    try {
      const r = await adminApi.post<{ email: string }>("/auth/login/resend");
      setInfo(`A new code was sent to ${r.data.email}.`);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="grid min-h-screen bg-bg lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-ink p-12 text-white lg:flex">
        <p className="font-serif text-3xl">ØSwear</p>
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-white/50">Staff portal</p>
          <p className="mt-4 max-w-sm font-serif text-5xl leading-[1.05]">
            Orders, stock and reviews in one place.
          </p>
        </div>
        <p className="text-[12px] text-white/40">For the eShieldz team only. Every change is logged.</p>
      </div>
      <div className="flex items-center justify-center px-6 py-16">
        <form onSubmit={submit} className="w-full max-w-sm space-y-5">
          <div>
            <p className="font-serif text-2xl lg:hidden">ØSwear</p>
            <h1 className="mt-2 font-serif text-4xl">{sentTo ? "Check your email" : "Sign in"}</h1>
            <p className="mt-2 text-[13px] text-muted">
              {sentTo
                ? `We sent a 6-digit code to ${sentTo}. It expires in 10 minutes.`
                : "Use the email and password your super admin gave you. We'll then email you a code."}
            </p>
          </div>
          {error && <Notice kind="error">{error}</Notice>}
          {info && <Notice kind="ok">{info}</Notice>}
          {sentTo ? (
            <>
              <Field label="Code">
                <input
                  required
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                  className={`${inputClass} font-mono text-lg tracking-[0.4em]`}
                />
              </Field>
              <Button type="submit" disabled={busy || code.length !== 6} className="w-full py-2.5">
                {busy ? "Checking…" : "Sign in"}
              </Button>
              <div className="flex justify-between text-[12px] text-muted">
                <button type="button" onClick={() => void resend()} className="underline">
                  Send a new code
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSentTo(null);
                    setCode("");
                    setError("");
                    setInfo("");
                  }}
                  className="underline"
                >
                  Use another account
                </button>
              </div>
            </>
          ) : (
            <>
              <Field label="Work email">
                <input
                  type="email"
                  required
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                />
              </Field>
              <Field label="Password">
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputClass}
                />
              </Field>
              <Button type="submit" disabled={busy} className="w-full py-2.5">
                {busy ? "Checking…" : "Continue"}
              </Button>
            </>
          )}
          <p className="text-center text-[12px] text-muted">
            New to the team?{" "}
            <Link href="/admin/request-access" className="underline">
              Request access
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
