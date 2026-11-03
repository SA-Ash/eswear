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
  // Email change: password + new address, then a code from each address.
  const [mail, setMail] = useState({ newEmail: "", password: "", currentCode: "", newCode: "" });
  const [mailStep, setMailStep] = useState<{ current: string; next: string } | null>(null);
  const [mailMsg, setMailMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [mailBusy, setMailBusy] = useState(false);

  async function changeEmail(e: React.FormEvent) {
    e.preventDefault();
    setMailBusy(true);
    setMailMsg(null);
    try {
      if (!mailStep) {
        const r = await adminApi.post<{ current: string; next: string }>("/auth/email", {
          newEmail: mail.newEmail,
          password: mail.password,
        });
        setMailStep(r.data);
        setMail({ ...mail, password: "" });
      } else {
        const r = await adminApi.post<{ email: string }>("/auth/email/confirm", {
          currentCode: mail.currentCode,
          newCode: mail.newCode,
        });
        setMailMsg({
          kind: "ok",
          text: `Your email is now ${r.data.email}. Other sessions were signed out.`,
        });
        setMailStep(null);
        setMail({ newEmail: "", password: "", currentCode: "", newCode: "" });
        setTimeout(() => window.location.reload(), 1200);
      }
    } catch (err) {
      setMailMsg({ kind: "error", text: errorMessage(err) });
    } finally {
      setMailBusy(false);
    }
  }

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
        <Card title="Change email">
          <form onSubmit={changeEmail} className="space-y-4">
            {mailMsg && <Notice kind={mailMsg.kind}>{mailMsg.text}</Notice>}
            {!mailStep ? (
              <>
                <Field label="New email">
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={mail.newEmail}
                    onChange={(e) => setMail({ ...mail, newEmail: e.target.value })}
                    className={inputClass}
                  />
                </Field>
                <Field label="Your password">
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={mail.password}
                    onChange={(e) => setMail({ ...mail, password: e.target.value })}
                    className={inputClass}
                  />
                </Field>
                <Button type="submit" disabled={mailBusy}>
                  {mailBusy ? "Sending codes…" : "Send codes"}
                </Button>
                <p className="text-[11px] text-muted">
                  We email a code to your current address and another to the new one. You need both.
                </p>
              </>
            ) : (
              <>
                <Field label={`Code sent to ${mailStep.current} (current)`}>
                  <input
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="\d{6}"
                    maxLength={6}
                    value={mail.currentCode}
                    onChange={(e) => setMail({ ...mail, currentCode: e.target.value.replace(/\D/g, "") })}
                    className={`${inputClass} font-mono tracking-[0.3em]`}
                  />
                </Field>
                <Field label={`Code sent to ${mailStep.next} (new)`}>
                  <input
                    required
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    value={mail.newCode}
                    onChange={(e) => setMail({ ...mail, newCode: e.target.value.replace(/\D/g, "") })}
                    className={`${inputClass} font-mono tracking-[0.3em]`}
                  />
                </Field>
                <div className="flex gap-2">
                  <Button
                    type="submit"
                    disabled={mailBusy || mail.currentCode.length !== 6 || mail.newCode.length !== 6}
                  >
                    {mailBusy ? "Checking…" : "Change email"}
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setMailStep(null);
                      setMailMsg(null);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
                <p className="text-[11px] text-muted">Codes expire in 10 minutes.</p>
              </>
            )}
          </form>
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
