"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import AuthFrame, { AuthHeading } from "@/components/admin/AuthFrame";
import { Button, Field, inputClass, Notice } from "@/components/admin/ui";
import { adminApi, landingFor, nextParam, type StaffRole } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

/**
 * Sign-in: email + password. The first time (email not verified yet) we email
 * a one-time link that finishes it; after that, email + password is enough.
 */
export default function AdminLogin() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  // Signed in with a temporary password: the link sets a new one.
  const [needsNewPassword, setNeedsNewPassword] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await adminApi.post<{
        signedIn?: boolean;
        email: string;
        role?: StaffRole;
        setPassword?: boolean;
      }>("/auth/login", {
        email,
        password,
      });
      if (r.data.signedIn) {
        // Land by role (from the account in the database): Sales on orders, admins on the dashboard.
        router.replace(landingFor(r.data.role ?? "sales", nextParam()));
        return;
      }
      setNeedsNewPassword(!!r.data.setPassword);
      setSentTo(r.data.email);
      setPassword("");
      setBusy(false);
    } catch (err) {
      setError(errorMessage(err));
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
          title={needsNewPassword ? "Verify your email" : "Check your email"}
          sub={
            needsNewPassword ? (
              <>
                You signed in with a temporary password. We sent a link to <b>{sentTo}</b>: open it to verify
                your email and set your own password (typed twice). The temporary password stops working once
                you do. The link works once and expires in 30 minutes.
              </>
            ) : (
              <>
                This is your first sign-in, so we sent a link to <b>{sentTo}</b> to confirm the email. Open it
                to finish signing in (on this device or any other). It works once and expires in 15 minutes.
                After this, your email and password are enough.
              </>
            )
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
        <AuthHeading title="Sign in" sub="Use your work email and password." />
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
          <Link href="/admin/apply" className="underline">
            Join the sales team
          </Link>
        </div>
      </form>
    </AuthFrame>
  );
}
