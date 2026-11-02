"use client";

import Link from "next/link";
import { useState } from "react";
import { Button, Field, inputClass, Notice } from "@/components/admin/ui";
import { adminApi } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

export default function RequestAccess() {
  const [form, setForm] = useState({ name: "", email: "", reason: "" });
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await adminApi.post("/auth/request-access", form);
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-6 py-16">
      <div className="w-full max-w-md">
        <p className="font-serif text-2xl">ØSwear</p>
        {sent ? (
          <div className="mt-6 space-y-4">
            <h1 className="font-serif text-4xl">Request sent</h1>
            <p className="text-[13px] text-muted">
              A super admin will review it. Once approved, they&apos;ll send you your sign-in details
              privately.
            </p>
            <Link href="/admin/login" className="inline-block text-[13px] underline">
              Back to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-6 space-y-5">
            <div>
              <h1 className="font-serif text-4xl">Request access</h1>
              <p className="mt-2 text-[13px] text-muted">
                For the eShieldz team. A super admin approves each request and chooses your role.
              </p>
            </div>
            {error && <Notice kind="error">{error}</Notice>}
            <Field label="Your name">
              <input
                required
                minLength={2}
                maxLength={80}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="Work email">
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field
              label="What do you need it for?"
              hint="e.g. packing orders, managing stock, replying to reviews."
            >
              <textarea
                rows={3}
                maxLength={500}
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Button type="submit" disabled={busy} className="w-full py-2.5">
              {busy ? "Sending…" : "Send request"}
            </Button>
            <p className="text-center text-[12px] text-muted">
              Already have an account?{" "}
              <Link href="/admin/login" className="underline">
                Sign in
              </Link>
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
