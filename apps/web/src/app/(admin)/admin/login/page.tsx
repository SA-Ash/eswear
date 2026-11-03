"use client";

import Link from "next/link";
import { useState } from "react";
import AuthFrame, { AuthHeading } from "@/components/admin/AuthFrame";
import { Button, Field, inputClass, Notice } from "@/components/admin/ui";
import { adminApi } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

/** Sign-in: email + password, then a one-time link emailed to the account. */
export default function AdminLogin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await adminApi.post<{ email: string }>("/auth/login", { email, password });
      setSentTo(r.data.email);
      setPassword("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError("");
    setInfo("");
    try {
      const r = await adminApi.post<{ email: string }>("/auth/login/resend");
      setInfo(`A new link was sent to ${r.data.email}. Only the newest one matters.`);
    } catch (err) {
      const message = errorMessage(err);
      if (/timed out/i.test(message)) setSentTo(null);
      setError(message);
    }
  }

  if (sentTo) {
    return (
      <AuthFrame>
        <AuthHeading
          title="Check your email"
          sub={
            <>
              We sent a sign-in link to <b>{sentTo}</b>. Open it to finish signing in (on this device or any
              other). It works once and expires in 15 minutes.
            </>
          }
        />
        {error && <Notice kind="error">{error}</Notice>}
        {info && <Notice kind="ok">{info}</Notice>}
        <div className="flex justify-between text-[12px] text-muted">
          <button type="button" onClick={() => void resend()} className="underline">
            Send the link again
          </button>
          <button
            type="button"
            onClick={() => {
              setSentTo(null);
              setError("");
              setInfo("");
            }}
            className="underline"
          >
            Use another account
          </button>
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <form onSubmit={submit} className="space-y-5">
        <AuthHeading
          title="Sign in"
          sub="Your email and password, then we email you a link to finish signing in."
        />
        {error && <Notice kind="error">{error}</Notice>}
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
        <div className="flex justify-between text-[12px] text-muted">
          <Link href="/admin/forgot-password" className="underline">
            Forgot password?
          </Link>
          <Link href="/admin/request-access" className="underline">
            Request access
          </Link>
        </div>
      </form>
    </AuthFrame>
  );
}
