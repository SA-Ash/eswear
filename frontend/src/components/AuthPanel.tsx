"use client";

import { useState } from "react";
import { saveProfile, signIn, useProfile } from "@/lib/store";

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
const isMobile = (v: string) => {
  const d = v.replace(/\D/g, "");
  return /^[6-9]\d{9}$/.test(d) || /^91[6-9]\d{9}$/.test(d);
};

const inputClass =
  "mt-1.5 w-full border bg-white/60 px-4 py-3.5 text-[13px] text-ink placeholder:text-muted focus:outline-none";

function GoogleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function EyeIcon({ open }: { open: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
      {!open && <path d="M4 4l16 16" />}
    </svg>
  );
}

// Log in / create account. Calls onDone once signed in. No backend yet:
// any well-formed credentials sign in to the demo account.
export default function AuthPanel({
  title,
  subtitle,
  action,
  onDone,
  initialMode = "login",
}: {
  title: string;
  subtitle: string;
  // Verb phrase for the submit button, e.g. "continue to checkout".
  action: string;
  onDone: () => void;
  initialMode?: "login" | "signup";
}) {
  const profile = useProfile();
  const [mode, setMode] = useState<"login" | "signup">(initialMode);
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState({ first: "", last: "" });
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState<"form" | "google" | null>(null);
  const [resetSent, setResetSent] = useState(false);

  const errors = {
    first: mode === "signup" && !name.first.trim() ? "Required" : undefined,
    id: !isEmail(id) && !isMobile(id) ? "Enter your email or a 10-digit mobile number" : undefined,
    password:
      mode === "signup" && password.length < 8
        ? "Use at least 8 characters"
        : !password
          ? "Enter your password"
          : undefined,
  };
  const show = (k: keyof typeof errors) => (submitted ? errors[k] : undefined);

  async function finish(via: "form" | "google") {
    setBusy(via);
    await new Promise((r) => setTimeout(r, 600));
    if (via === "form" && mode === "signup") {
      saveProfile({
        ...profile,
        firstName: name.first.trim(),
        lastName: name.last.trim(),
        ...(isEmail(id) ? { email: id.trim() } : { phone: id.trim() }),
      });
    }
    signIn();
    setBusy(null);
    onDone();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean)) return;
    finish("form");
  }

  const tab = (m: typeof mode, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => {
        setMode(m);
        setSubmitted(false);
      }}
      className={`flex-1 py-3 text-[13px] transition-colors ${mode === m ? "bg-ink text-white" : "hover:bg-white/70"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="max-w-[560px]">
      <h1 className="font-serif text-[clamp(2.75rem,5vw,3.5rem)] leading-none">{title}</h1>
      <p className="mt-4 text-[14px] leading-relaxed text-ink/80">{subtitle}</p>

      <div role="tablist" className="mt-7 flex border border-line">
        {tab("login", "Log in")}
        {tab("signup", "Create account")}
      </div>

      <button
        type="button"
        onClick={() => finish("google")}
        disabled={busy !== null}
        className="mt-5 flex w-full items-center justify-center gap-3 border border-ink/80 bg-white/60 py-3.5 text-[13px] hover:bg-white disabled:opacity-60"
      >
        <GoogleIcon />
        {busy === "google" ? "Connecting…" : "Continue with Google"}
      </button>

      <div className="my-6 flex items-center gap-4 text-xs text-muted">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>

      <form onSubmit={submit} noValidate className="space-y-5 text-xs">
        {mode === "signup" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-ink/80">
              First name
              <input
                value={name.first}
                onChange={(e) => setName((n) => ({ ...n, first: e.target.value }))}
                autoComplete="given-name"
                className={`${inputClass} ${show("first") ? "border-accent" : "border-line focus:border-ink"}`}
              />
              {show("first") && <span className="mt-1 block text-accent">{show("first")}</span>}
            </label>
            <label className="block text-ink/80">
              Last name
              <input
                value={name.last}
                onChange={(e) => setName((n) => ({ ...n, last: e.target.value }))}
                autoComplete="family-name"
                className={`${inputClass} border-line focus:border-ink`}
              />
            </label>
          </div>
        )}
        <label className="block text-ink/80">
          Email or mobile number
          <input
            value={id}
            onChange={(e) => setId(e.target.value)}
            autoComplete="username"
            placeholder="you@email.com"
            className={`${inputClass} ${show("id") ? "border-accent" : "border-line focus:border-ink"}`}
          />
          {show("id") && <span className="mt-1 block text-accent">{show("id")}</span>}
        </label>
        <div>
          <div className="flex items-baseline justify-between">
            <label htmlFor="auth-password" className="text-ink/80">
              Password
            </label>
            {mode === "login" && (
              <button
                type="button"
                onClick={() => setResetSent(isEmail(id) || isMobile(id))}
                className="link-underline text-ink"
              >
                Forgot password?
              </button>
            )}
          </div>
          <div className="relative">
            <input
              id="auth-password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              placeholder={mode === "login" ? "Password" : "At least 8 characters"}
              className={`${inputClass} pr-12 ${show("password") ? "border-accent" : "border-line focus:border-ink"}`}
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
          {show("password") && <span className="mt-1 block text-accent">{show("password")}</span>}
          {resetSent && mode === "login" && (
            <span className="mt-1 block text-success">We&apos;ve sent a reset link to {id.trim()}.</span>
          )}
        </div>
        <button
          type="submit"
          disabled={busy !== null}
          className="w-full bg-ink py-4 text-[13px] text-white hover:bg-ink/85 disabled:bg-ink/70"
        >
          {busy === "form" ? "Please wait…" : `${mode === "login" ? "Log in" : "Create account"} & ${action}`}
        </button>
      </form>

      <div className="mt-8 border-t border-line pt-6">
        <p className="text-[13px] font-medium">Why an account?</p>
        <ul className="mt-3 grid gap-3 text-xs text-ink/75 sm:grid-cols-3">
          <li>Track your order and delivery</li>
          <li>Manage or skip Refill boxes</li>
          <li>Saved address &amp; fit for next time</li>
        </ul>
      </div>
    </div>
  );
}
