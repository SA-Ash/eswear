"use client";

import { EMAIL_AUTH_ENABLED } from "@/lib/features";
import { useEffect, useState } from "react";
import { authApi, type OtpSent } from "@/lib/api/auth";
import { toApiError } from "@/lib/api/client";
import { setSignedIn } from "@/lib/store";
import { authInput } from "./AuthShell";
import CodeInput from "./CodeInput";
import DevCodeHint from "./DevCodeHint";
import { EyeIcon } from "./icons";
import { isEmail, isMobile } from "./LoginForm";

const passwordProblem = (p: string) =>
  p.length < 8 ? "Use at least 8 characters" : !/[A-Z]/.test(p) ? "Add an uppercase letter" : !/\d/.test(p) ? "Add a number" : undefined;

// Forgot password: code to the email/phone → new password → logged in.
export default function ResetPassword({
  initialTarget,
  onDone,
  onCancel,
}: {
  initialTarget: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [target, setTarget] = useState(initialTarget.trim());
  const [sent, setSent] = useState<OtpSent | null>(null);
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (seconds <= 0) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [seconds]);

  const targetError = !isEmail(target) && !isMobile(target) ? "Enter your email or a 10-digit mobile number" : undefined;
  const pwError = passwordProblem(password);

  async function send(via?: "sms" | "whatsapp") {
    setSubmitted(true);
    if (targetError) return;
    setBusy(true);
    setError(null);
    try {
      const res = await authApi.forgotPassword(target, via);
      setSent(res);
      setSeconds(res.resendInSec);
      setDigits(Array(6).fill(""));
      setSubmitted(false);
    } catch (err) {
      setError(toApiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  async function reset() {
    setSubmitted(true);
    if (digits.join("").length < 6 || pwError) return;
    setBusy(true);
    setError(null);
    try {
      const { token } = await authApi.verifyOtp("reset", target, digits.join(""));
      await authApi.resetPassword(token, password);
      const res = await authApi.login(target, password, true);
      setSignedIn(res.user);
      onDone();
    } catch (err) {
      const e = toApiError(err);
      setError(e.message);
      // The code is gone after too many tries or expiry: ask for a new one.
      if (e.code === "OTP_TOO_MANY_ATTEMPTS" || e.code === "OTP_EXPIRED") setSent(null);
    } finally {
      setBusy(false);
    }
  }

  const primary = "w-full bg-ink py-4 text-[13px] text-white hover:bg-ink/85 disabled:bg-ink/70";

  return (
    <div className="text-xs">
      <h1 className="font-serif text-[clamp(2.25rem,4vw,3rem)] leading-none">Reset your password</h1>
      {!sent ? (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          className="mt-6 space-y-5"
        >
          <p className="text-[13px] text-ink/75">
            We&apos;ll send a 6-digit code to your {EMAIL_AUTH_ENABLED ? "email or phone" : "phone"}.
          </p>
          <label className="block text-ink/80">
            {EMAIL_AUTH_ENABLED ? "Email or mobile number" : "Mobile number"}
            <input
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              autoComplete="username"
              autoFocus
              className={`${authInput} ${submitted && targetError ? "border-accent" : "border-line focus:border-ink"}`}
            />
            {submitted && targetError && <span className="mt-1 block text-accent">{targetError}</span>}
          </label>
          {error && <p className="text-accent" role="alert">{error}</p>}
          <button type="submit" disabled={busy} className={primary}>
            {busy ? "Sending…" : "Send code"}
          </button>
        </form>
      ) : (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            reset();
          }}
          className="mt-6"
        >
          <p className="text-[13px] text-ink/75">
            If there&apos;s an account for {sent.sentTo}, we&apos;ve sent it a code
            {sent.channel === "whatsapp" ? " on WhatsApp" : ""}.
          </p>
          <DevCodeHint channel={sent.channel} />
          <div className="mt-5">
            <CodeInput value={digits} onChange={setDigits} invalid={!!error && !busy} />
          </div>
          <div className="mt-3 flex items-center justify-between text-[11px] text-ink/70">
            {seconds > 0 ? (
              <span>Resend in 00:{String(seconds).padStart(2, "0")}</span>
            ) : (
              <button type="button" onClick={() => send()} className="link-underline text-ink">
                Resend code
              </button>
            )}
            {sent.channel !== "email" && seconds <= 0 && (
              <button type="button" onClick={() => send("whatsapp")} className="link-underline">
                Send on WhatsApp
              </button>
            )}
          </div>
          <label className="mt-5 block text-ink/80">
            New password
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                className={`${authInput} pr-12 ${submitted && pwError ? "border-accent" : "border-line focus:border-ink"}`}
              />
              <button
                type="button"
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((s) => !s)}
                className="absolute right-3 top-1/2 mt-[3px] -translate-y-1/2 p-1 text-muted hover:text-ink"
              >
                <EyeIcon open={showPassword} />
              </button>
            </div>
            <span className={`mt-1 block text-[11px] ${submitted && pwError ? "text-accent" : "text-muted"}`}>
              {pwError ?? "Looks good"} · 8+ characters, an uppercase letter and a number
            </span>
          </label>
          {error && <p className="mt-4 text-accent" role="alert">{error}</p>}
          <button type="submit" disabled={busy || digits.join("").length < 6} className={`mt-6 ${primary} disabled:bg-muted`}>
            {busy ? "Saving…" : "Set new password & log in"}
          </button>
        </form>
      )}
      <button type="button" onClick={onCancel} className="link-underline mt-5 text-ink">
        Back to log in
      </button>
    </div>
  );
}
