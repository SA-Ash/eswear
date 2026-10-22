"use client";

import { useState } from "react";
import { authApi, type AuthResponse } from "@/lib/api/auth";
import { errorMessage, toApiError } from "@/lib/api/client";
import { googleIdToken } from "@/lib/google";
import { setSignedIn } from "@/lib/store";
import { authInput } from "./AuthShell";
import { EyeIcon, GoogleIcon } from "./icons";
import ResetPassword from "./ResetPassword";

/**
 * Link to the other auth page (log in ↔ sign up) that keeps where the
 * customer was going: on /login or /signup it carries the same `?next=`,
 * elsewhere (e.g. checkout) it comes back to this page. Client-only (errors
 * only render after a submit).
 */
export function switchAuthHref(to: "/login" | "/signup") {
  const { pathname, search } = window.location;
  if (pathname === "/login" || pathname === "/signup") return `${to}${search}`;
  return `${to}?next=${encodeURIComponent(pathname + search)}`;
}

export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());
export const isMobile = (v: string) => {
  const d = v.replace(/\D/g, "");
  return /^[6-9]\d{9}$/.test(d) || /^91[6-9]\d{9}$/.test(d);
};

// Email-or-mobile + password log in, plus Google (POST /v1/auth/login, /google).
export default function LoginForm({
  onDone,
  submitLabel = "Log in",
  showHeading = true,
}: {
  onDone: () => void;
  submitLabel?: string;
  showHeading?: boolean;
}) {
  const [id, setId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState<"form" | "google" | null>(null);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // "Not registered" also offers the way to sign up.
  const [notRegistered, setNotRegistered] = useState(false);

  const errors = {
    id: !isEmail(id) && !isMobile(id) ? "Enter your email or a 10-digit mobile number" : undefined,
    password: !password ? "Enter your password" : undefined,
  };
  const show = (k: keyof typeof errors) => (submitted ? errors[k] : undefined);

  async function finish(via: "form" | "google") {
    setBusy(via);
    setError(null);
    setNotRegistered(false);
    try {
      let res: AuthResponse;
      if (via === "google") res = await authApi.google(await googleIdToken());
      else res = await authApi.login(id.trim(), password, remember);
      setSignedIn(res.user);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setNotRegistered(toApiError(err).code === "ACCOUNT_NOT_FOUND");
    } finally {
      setBusy(null);
    }
  }

  if (resetting) {
    return <ResetPassword initialTarget={id} onDone={onDone} onCancel={() => setResetting(false)} />;
  }

  return (
    <div>
      {showHeading && (
        <>
          <h1 className="font-serif text-[clamp(2.5rem,4vw,3.25rem)] leading-none">Welcome back</h1>
          <p className="mt-3 text-[13px] text-ink/75">Log in to your SWEAR account.</p>
        </>
      )}

      <button
        type="button"
        onClick={() => finish("google")}
        disabled={busy !== null}
        className="mt-7 flex w-full items-center justify-center gap-3 border border-ink/80 bg-white/60 py-3.5 text-[13px] hover:bg-white disabled:opacity-60"
      >
        <GoogleIcon />
        {busy === "google" ? "Connecting…" : "Continue with Google"}
      </button>

      <div className="my-6 flex items-center gap-4 text-xs text-muted">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(true);
          if (!Object.values(errors).some(Boolean)) finish("form");
        }}
        className="space-y-5 text-xs"
      >
        <label className="block text-ink/80">
          Email or mobile number
          <input
            value={id}
            onChange={(e) => setId(e.target.value)}
            autoComplete="username"
            placeholder="you@email.com"
            className={`${authInput} ${show("id") ? "border-accent" : "border-line focus:border-ink"}`}
          />
          {show("id") && <span className="mt-1 block text-accent">{show("id")}</span>}
        </label>
        <div>
          <div className="flex items-baseline justify-between">
            <label htmlFor="login-password" className="text-ink/80">
              Password
            </label>
            <button
              type="button"
              onClick={() => setResetting(true)}
              className="link-underline text-ink"
            >
              Forgot password?
            </button>
          </div>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              placeholder="Password"
              className={`${authInput} pr-12 ${show("password") ? "border-accent" : "border-line focus:border-ink"}`}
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
        </div>
        <label className="flex cursor-pointer items-center gap-2.5 text-ink/80">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="h-4 w-4 accent-ink"
          />
          Keep me logged in
        </label>
        {error && (
          <p className="text-accent" role="alert">
            {error}
            {notRegistered && (
              <>
                {" "}
                <a href={switchAuthHref("/signup")} className="text-ink underline underline-offset-2">
                  Sign up
                </a>
              </>
            )}
          </p>
        )}
        <button
          type="submit"
          disabled={busy !== null}
          className="w-full bg-ink py-4 text-[13px] text-white hover:bg-ink/85 disabled:bg-ink/70"
        >
          {busy === "form" ? "Logging in…" : submitLabel}
        </button>
      </form>
    </div>
  );
}
