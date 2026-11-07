"use client";

import { useEffect, useState } from "react";
import { authApi, type AuthResponse } from "@/lib/api/auth";
import { errorMessage, toApiError } from "@/lib/api/client";
import { msg91Configured, msg91ResendOtp, msg91SendOtp, msg91VerifyOtp } from "@/lib/msg91";
import { setSignedIn } from "@/lib/store";
import { authInput } from "./AuthShell";
import { EMAIL_AUTH_ENABLED, GOOGLE_AUTH_ENABLED, PASSWORDLESS_AUTH } from "@/lib/features";
import CodeInput from "./CodeInput";
import DevCodeHint from "./DevCodeHint";
import GoogleButton from "./GoogleButton";
import { EyeIcon } from "./icons";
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
  onNewGoogleAccount,
}: {
  onDone: () => void;
  submitLabel?: string;
  showHeading?: boolean;
  /** "Continue with Google" created a new account: hand over to sign-up's onboarding. */
  onNewGoogleAccount?: (res: AuthResponse) => void;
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
    id: EMAIL_AUTH_ENABLED
      ? !isEmail(id) && !isMobile(id)
        ? "Enter your email or a 10-digit mobile number"
        : undefined
      : !isMobile(id)
        ? "Enter your 10-digit mobile number"
        : undefined,
    password: !password ? "Enter your password" : undefined,
  };
  const show = (k: keyof typeof errors) => (submitted ? errors[k] : undefined);

  async function finish(via: "form" | "google", googleToken?: string) {
    setBusy(via);
    setError(null);
    setNotRegistered(false);
    try {
      let res: AuthResponse;
      if (via === "google") res = await authApi.google(googleToken!);
      else res = await authApi.login(id.trim(), password, remember);
      setSignedIn(res.user);
      // New account, or one that never gave a name: finish the details step first.
      if ((res.isNew || !res.user.firstName) && onNewGoogleAccount) return onNewGoogleAccount(res);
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

      {/* Google sign-in: switched off for now (lib/features.ts). */}
      {GOOGLE_AUTH_ENABLED && (
        <GoogleButton
          className="mt-7"
          busy={busy === "google"}
          onToken={(token) => void finish("google", token)}
        />
      )}

      {GOOGLE_AUTH_ENABLED ? (
        <div className="my-6 flex items-center gap-4 text-xs text-muted">
          <span className="h-px flex-1 bg-line" />
          or
          <span className="h-px flex-1 bg-line" />
        </div>
      ) : (
        <div className="mt-7" />
      )}

      {/* No passwords (lib/features.ts): a code by SMS instead. */}
      {PASSWORDLESS_AUTH ? (
        <OtpLoginFields onDone={onDone} submitLabel={submitLabel} onNewAccount={onNewGoogleAccount} />
      ) : (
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
            {EMAIL_AUTH_ENABLED ? "Email or mobile number" : "Mobile number"}
            <input
              value={id}
              onChange={(e) => setId(e.target.value)}
              autoComplete={EMAIL_AUTH_ENABLED ? "username" : "tel"}
              inputMode={EMAIL_AUTH_ENABLED ? undefined : "tel"}
              placeholder={EMAIL_AUTH_ENABLED ? "you@email.com" : "98765 43210"}
              className={`${authInput} ${show("id") ? "border-accent" : "border-line focus:border-ink"}`}
            />
            {show("id") && <span className="mt-1 block text-accent">{show("id")}</span>}
          </label>
          <div>
            <div className="flex items-baseline justify-between">
              <label htmlFor="login-password" className="text-ink/80">
                Password
              </label>
              <button type="button" onClick={() => setResetting(true)} className="link-underline text-ink">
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
      )}
    </div>
  );
}

const RESEND_SECONDS = 60;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Passwordless log in: mobile number → code by SMS → logged in. */
function OtpLoginFields({
  onDone,
  submitLabel,
  onNewAccount,
}: {
  onDone: () => void;
  submitLabel: string;
  /** MSG91: a number with no account becomes one; hand over to the sign-up onboarding. */
  onNewAccount?: (res: AuthResponse) => void;
}) {
  // MSG91 OTP Widget when configured (SMS without DLT); else our own codes.
  const viaMsg91 = msg91Configured();
  const [reqId, setReqId] = useState("");
  const [phone, setPhone] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [channel, setChannel] = useState<"email" | "sms" | "whatsapp">("sms");
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [remember, setRemember] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notRegistered, setNotRegistered] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  // Tick once a second while the resend countdown runs.
  useEffect(() => {
    if (!resendAt) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= resendAt) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [resendAt]);

  const phoneError = !isMobile(phone) ? "Enter your 10-digit mobile number" : undefined;
  const code = digits.join("");
  const secondsLeft = Math.max(0, Math.ceil((resendAt - now) / 1000));

  async function sendCode() {
    setBusy(true);
    setError(null);
    setNotRegistered(false);
    try {
      let resendInSec = RESEND_SECONDS;
      if (viaMsg91) {
        // First send, or resend for the same request.
        setReqId(
          sentTo && reqId ? await msg91ResendOtp(phone.trim(), reqId) : await msg91SendOtp(phone.trim()),
        );
        setSentTo(
          `+91 ${phone
            .replace(/\D/g, "")
            .slice(-10)
            .replace(/(\d{5})(\d{5})/, "$1 $2")}`,
        );
        setChannel("sms");
      } else {
        const res = await authApi.sendOtp("login", phone.trim());
        setSentTo(res.sentTo);
        setChannel(res.channel);
        resendInSec = res.resendInSec || RESEND_SECONDS;
      }
      setDigits(Array(6).fill(""));
      setSubmitted(false);
      const start = Date.now();
      setNow(start);
      setResendAt(start + resendInSec * 1000);
    } catch (err) {
      setError(errorMessage(err));
      setNotRegistered(toApiError(err).code === "ACCOUNT_NOT_FOUND");
    } finally {
      setBusy(false);
    }
  }

  async function logIn() {
    setBusy(true);
    setError(null);
    try {
      const res = viaMsg91
        ? await authApi.msg91(await msg91VerifyOtp(code, reqId), remember)
        : await authApi.loginWithOtp(phone.trim(), code, remember);
      setSignedIn(res.user);
      // New account, or one that never gave a name: finish the details step first.
      if ((res.isNew || !res.user.firstName) && onNewAccount) return onNewAccount(res);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setSubmitted(true);
        if (!sentTo) {
          if (!phoneError) void sendCode();
        } else if (code.length === 6) void logIn();
      }}
      className="space-y-5 text-xs"
    >
      {!sentTo ? (
        <label className="block text-ink/80">
          Mobile number
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            autoComplete="tel"
            inputMode="tel"
            placeholder="98765 43210"
            autoFocus
            className={`${authInput} ${submitted && phoneError ? "border-accent" : "border-line focus:border-ink"}`}
          />
          {submitted && phoneError && <span className="mt-1 block text-accent">{phoneError}</span>}
        </label>
      ) : (
        <div>
          <p className="text-[13px] text-ink/75">
            We sent a 6-digit code to <span className="text-ink">{sentTo}</span>.{" "}
            <button
              type="button"
              onClick={() => {
                setSentTo(null);
                setReqId("");
              }}
              className="link-underline text-ink"
            >
              Change number
            </button>
          </p>
          {!viaMsg91 && <DevCodeHint channel={channel} />}
          <div className="mt-5">
            <CodeInput value={digits} onChange={setDigits} invalid={!!error && !busy} />
          </div>
          {submitted && code.length !== 6 && (
            <span className="mt-2 block text-accent">Enter the 6-digit code</span>
          )}
          <p className="mt-3 text-[11px] text-muted">
            {secondsLeft > 0 ? (
              `Resend code in ${mmss(secondsLeft)}`
            ) : (
              <button
                type="button"
                onClick={() => void sendCode()}
                disabled={busy}
                className="link-underline text-ink"
              >
                Resend code
              </button>
            )}
          </p>
        </div>
      )}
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
        disabled={busy}
        className="w-full bg-ink py-4 text-[13px] text-white hover:bg-ink/85 disabled:bg-ink/70"
      >
        {busy ? (sentTo ? "Logging in…" : "Sending code…") : sentTo ? submitLabel : "Send OTP"}
      </button>
    </form>
  );
}
