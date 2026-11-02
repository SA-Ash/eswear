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
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await adminApi.post("/auth/login", { email, password });
      const next = new URLSearchParams(window.location.search).get("next");
      router.replace(next?.startsWith("/admin") ? next : "/admin");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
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
            <h1 className="mt-2 font-serif text-4xl">Sign in</h1>
            <p className="mt-2 text-[13px] text-muted">
              Use the email and password your super admin gave you.
            </p>
          </div>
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
            {busy ? "Signing in…" : "Sign in"}
          </Button>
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
