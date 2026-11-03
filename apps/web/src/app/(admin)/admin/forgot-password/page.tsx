"use client";

import Link from "next/link";
import { useState } from "react";
import AuthFrame, { AuthHeading } from "@/components/admin/AuthFrame";
import { Button, Field, inputClass, Notice } from "@/components/admin/ui";
import { adminApi } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await adminApi.post("/auth/password/forgot", { email });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame>
      {done ? (
        <AuthHeading
          title="Check your email"
          sub="If that address has a portal account, a link to choose a new password is on its way. It expires in 30 minutes."
        />
      ) : (
        <form onSubmit={submit} className="space-y-5">
          <AuthHeading title="Forgot your password?" sub="We'll email you a link to choose a new one." />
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
          <Button type="submit" disabled={busy} className="w-full py-2.5">
            {busy ? "Sending…" : "Send link"}
          </Button>
        </form>
      )}
      <Link href="/admin/login" className="block text-[12px] text-muted underline">
        Back to sign in
      </Link>
    </AuthFrame>
  );
}
