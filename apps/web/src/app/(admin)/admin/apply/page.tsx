"use client";

import Link from "next/link";
import { useState } from "react";
import AuthFrame, { AuthHeading } from "@/components/admin/AuthFrame";
import { Button, Field, inputClass, Notice } from "@/components/admin/ui";
import { adminApi } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

const MIN = 10;

/** Apply for a Sales account (admin / super admin accounts are never applied for). */
export default function Apply() {
  const [f, setF] = useState({
    name: "",
    email: "",
    phone: "",
    about: "",
    password: "",
    confirmPassword: "",
  });
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const mismatch = f.confirmPassword.length > 0 && f.password !== f.confirmPassword;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (f.password.length < MIN) return setError(`Use at least ${MIN} characters for the password`);
    if (f.password !== f.confirmPassword) return setError("The passwords don't match");
    setBusy(true);
    setError("");
    try {
      await adminApi.post("/auth/apply", f);
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <AuthFrame>
        <AuthHeading
          title="Check your email"
          sub={
            <>
              We sent a link to <b>{f.email}</b>. Open it to verify your email, then upload your ID proof and
              send the application. The link works for 24 hours.
            </>
          }
        />
        <ol className="list-decimal space-y-1 pl-5 text-[13px] text-muted">
          <li>Verify your email (the link).</li>
          <li>Upload an ID proof (and any other documents).</li>
          <li>An admin reviews it. You&apos;ll get an email when it&apos;s approved.</li>
        </ol>
        <Link href="/admin/login" className="block text-[12px] text-muted underline">
          Back to sign in
        </Link>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <form onSubmit={submit} className="space-y-4">
        <AuthHeading
          title="Join the sales team"
          sub="Apply for a sales account. After you verify your email and upload your documents, an admin reviews your application."
        />
        {error && <Notice kind="error">{error}</Notice>}
        <Field label="Full name">
          <input
            required
            minLength={2}
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
            className={inputClass}
            autoComplete="name"
          />
        </Field>
        <Field label="Email">
          <input
            required
            type="email"
            value={f.email}
            onChange={(e) => setF({ ...f, email: e.target.value })}
            className={inputClass}
            autoComplete="email"
          />
        </Field>
        <Field label="Mobile number">
          <input
            required
            inputMode="tel"
            pattern="\+?[0-9 ]{10,15}"
            value={f.phone}
            onChange={(e) => setF({ ...f, phone: e.target.value })}
            className={inputClass}
            autoComplete="tel"
            placeholder="98765 43210"
          />
        </Field>
        <Field label="About you (optional)">
          <textarea
            rows={3}
            maxLength={1000}
            value={f.about}
            onChange={(e) => setF({ ...f, about: e.target.value })}
            className={inputClass}
            placeholder="Experience, which city you're in…"
          />
        </Field>
        <Field label="Password" hint={`At least ${MIN} characters. You'll sign in with it once approved.`}>
          <input
            required
            type="password"
            minLength={MIN}
            autoComplete="new-password"
            value={f.password}
            onChange={(e) => setF({ ...f, password: e.target.value })}
            className={inputClass}
          />
        </Field>
        <Field label="Confirm password">
          <input
            required
            type="password"
            autoComplete="new-password"
            value={f.confirmPassword}
            onChange={(e) => setF({ ...f, confirmPassword: e.target.value })}
            className={inputClass}
            aria-invalid={mismatch}
          />
        </Field>
        {mismatch && <p className="text-[12px] text-accent">The passwords don&apos;t match.</p>}
        <Button type="submit" disabled={busy || mismatch} className="w-full py-2.5">
          {busy ? "Sending…" : "Apply"}
        </Button>
        <p className="text-center text-[12px] text-muted">
          Already have an account?{" "}
          <Link href="/admin/login" className="underline">
            Sign in
          </Link>
        </p>
      </form>
    </AuthFrame>
  );
}
