"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import AuthFrame, { AuthHeading } from "@/components/admin/AuthFrame";
import { Button, Field, inputClass, Notice } from "@/components/admin/ui";
import { adminApi, landingFor, type StaffRole } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

const MIN = 10;

/** From an invite or reset link: choose a password (twice). Confirms the email and signs in. */
export default function SetPassword() {
  const router = useRouter();
  // Kept for the whole visit even after it's removed from the address bar.
  const [token] = useState(useSearchParams().get("token") ?? "");
  const [form, setForm] = useState({ password: "", confirmPassword: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    window.history.replaceState(null, "", "/admin/set-password");
  }, []);

  const tooShort = form.password.length > 0 && form.password.length < MIN;
  const mismatch = form.confirmPassword.length > 0 && form.password !== form.confirmPassword;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (form.password.length < MIN) return setError(`Use at least ${MIN} characters`);
    if (form.password !== form.confirmPassword) return setError("The passwords don't match");
    setBusy(true);
    setError("");
    try {
      const r = await adminApi.post<{ role: StaffRole }>("/auth/password/set", { token, ...form });
      router.replace(landingFor(r.data.role));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AuthFrame>
        <AuthHeading
          title="Link not valid"
          sub="Open the link straight from the email, or ask for a new one."
        />
        <Link href="/admin/forgot-password" className="text-[13px] underline">
          Send me a new link
        </Link>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <form onSubmit={submit} className="space-y-5">
        <AuthHeading
          title="Choose your password"
          sub="This confirms your email and signs you in. Use something you don't use anywhere else."
        />
        {error && <Notice kind="error">{error}</Notice>}
        <Field label="New password" hint={`At least ${MIN} characters.`}>
          <input
            type="password"
            required
            minLength={MIN}
            autoComplete="new-password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            className={inputClass}
            aria-invalid={tooShort}
          />
        </Field>
        <Field label="Confirm password">
          <input
            type="password"
            required
            autoComplete="new-password"
            value={form.confirmPassword}
            onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
            className={inputClass}
            aria-invalid={mismatch}
          />
        </Field>
        {mismatch && <p className="text-[12px] text-accent">The passwords don&apos;t match.</p>}
        <Button type="submit" disabled={busy || tooShort || mismatch} className="w-full py-2.5">
          {busy ? "Saving…" : "Save password and sign in"}
        </Button>
      </form>
    </AuthFrame>
  );
}
