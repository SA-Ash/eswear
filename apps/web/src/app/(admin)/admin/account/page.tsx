"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMe } from "@/components/admin/AdminShell";
import { Button, Card, Field, inputClass, Notice, PageHeader } from "@/components/admin/ui";
import { adminApi, ROLE_LABEL } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

export default function AdminAccount() {
  const me = useMe();
  const router = useRouter();
  const [form, setForm] = useState({ current: "", next: "", again: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (form.next !== form.again) return setError("The new passwords don't match");
    setBusy(true);
    setError("");
    try {
      await adminApi.post("/auth/password", { currentPassword: form.current, newPassword: form.next });
      router.replace("/admin/login");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Your account" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Signed in as">
          <p className="text-[15px]">{me.name}</p>
          <p className="text-[13px] text-muted">{me.email}</p>
          <p className="mt-3 text-[12px]">
            Role: <b>{ROLE_LABEL[me.role]}</b>
          </p>
        </Card>
        <Card title="Change password">
          <form onSubmit={submit} className="space-y-4">
            {error && <Notice kind="error">{error}</Notice>}
            <Field label="Current password">
              <input
                type="password"
                required
                autoComplete="current-password"
                value={form.current}
                onChange={(e) => setForm({ ...form, current: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="New password" hint="At least 10 characters.">
              <input
                type="password"
                required
                minLength={10}
                autoComplete="new-password"
                value={form.next}
                onChange={(e) => setForm({ ...form, next: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Field label="New password again">
              <input
                type="password"
                required
                minLength={10}
                autoComplete="new-password"
                value={form.again}
                onChange={(e) => setForm({ ...form, again: e.target.value })}
                className={inputClass}
              />
            </Field>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : "Change password"}
            </Button>
            <p className="text-[11px] text-muted">
              You&apos;ll be signed out everywhere and sign in again with the new password.
            </p>
          </form>
        </Card>
      </div>
    </>
  );
}
