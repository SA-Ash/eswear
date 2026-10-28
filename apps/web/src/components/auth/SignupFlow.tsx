"use client";

import { useEffect, useState } from "react";
import { AddressSearch, LocateIcon, useCurrentLocation } from "@/components/AddressSearch";
import { authApi, type AuthResponse } from "@/lib/api/auth";
import { accountApi } from "@/lib/api/shop";
import { msg91Configured, msg91ResendOtp, msg91SendOtp, msg91VerifyOtp } from "@/lib/msg91";
import { errorMessage, toApiError } from "@/lib/api/client";
import { INDIAN_STATES, type PlaceAddress } from "@/lib/places";
import { queueCoupon, saveAddress, setFlash, setSignedIn, updateProfile, useProfile } from "@/lib/store";
import { AuthTopBar, StepBar, authInput } from "./AuthShell";
import CodeInput from "./CodeInput";
import DevCodeHint from "./DevCodeHint";
import { EMAIL_AUTH_ENABLED, GOOGLE_AUTH_ENABLED, PASSWORDLESS_AUTH, PHONE_ONLY_AUTH } from "@/lib/features";
import GoogleButton from "./GoogleButton";
import { EyeIcon } from "./icons";
import { isEmail, switchAuthHref } from "./LoginForm";

const RESEND_SECONDS = 30;
const WELCOME_COUPON = "WELCOME10";

type Method = "email" | "phone";
export type SignupResult = { firstName: string; addressSaved: boolean };

const isPhone10 = (v: string) => /^[6-9]\d{9}$/.test(v);
const formatPhone = (d: string) => `+91 ${d.slice(0, 5)} ${d.slice(5)}`;

// "marcus.kade@email.com" → ["Marcus", "Kade"]
function namesFromEmail(email: string): [string, string] {
  const parts = email
    .split("@")[0]
    .split(/[._-]+/)
    .filter((p) => /^[a-z]+$/i.test(p))
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase());
  return [parts[0] ?? "", parts.slice(1).join(" ")];
}

const PASSWORD_CHECKS = [
  { id: "len", label: "At least 8 characters", test: (p: string) => p.length >= 8, required: true },
  { id: "upper", label: "One uppercase letter", test: (p: string) => /[A-Z]/.test(p), required: true },
  { id: "num", label: "One number", test: (p: string) => /\d/.test(p), required: true },
  { id: "sym", label: "One symbol (optional)", test: (p: string) => /[^A-Za-z0-9]/.test(p), required: false },
];
const STRENGTH = ["Too weak", "Weak", "Fair", "Good", "Strong"];

/* ---------- Flow ---------- */

export default function SignupFlow({
  includeAddress,
  onBack,
  onDone,
  firstStepRight,
  googleStart,
}: {
  // Final "Where should we deliver?" step (skipped inside checkout).
  includeAddress: boolean;
  // Back from step 1.
  onBack?: () => void;
  onDone: (result: SignupResult) => void;
  // Shown top-right on step 1, e.g. "Have an account? Log in".
  firstStepRight?: React.ReactNode;
  /**
   * A brand-new account just created with Google (e.g. from the login form):
   * start at the name step so it gets the same onboarding as email / phone.
   */
  googleStart?: AuthResponse;
}) {
  const profile = useProfile();
  const total = includeAddress ? 5 : 4;
  // Step 0 is the "Create your account" chooser (Google / email / phone).
  // Mobile number only (lib/features.ts): skip the chooser and open on the phone step.
  const [step, setStep] = useState(googleStart ? 4 : PHONE_ONLY_AUTH ? 1 : 0);
  // The account already exists (Google): the name step saves to it instead of signing up.
  const [viaGoogle, setViaGoogle] = useState(!!googleStart);

  // Step 1
  // A just-created account (Google or MSG91) starts with what it has: a phone-only one is a phone sign-up.
  const startedByPhone = !!googleStart?.user.phone && !googleStart.user.email;
  const [method, setMethod] = useState<Method>(
    googleStart ? (startedByPhone ? "phone" : "email") : PHONE_ONLY_AUTH ? "phone" : "email",
  );
  const [email, setEmail] = useState(googleStart?.user.email ?? "");
  const [phone, setPhone] = useState(googleStart?.user.phone?.replace(/\D/g, "").slice(-10) ?? "");
  // MSG91 OTP Widget (phone codes without DLT): its request id for verify / resend.
  const viaMsg91 = msg91Configured();
  const [reqId, setReqId] = useState("");
  // Step 2
  const [signupToken, setSignupToken] = useState("");
  const [channel, setChannel] = useState<"email" | "sms" | "whatsapp">("email");
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [seconds, setSeconds] = useState(RESEND_SECONDS);
  const [viaWhatsApp, setViaWhatsApp] = useState(false);
  // Step 3
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  // Step 4
  const [first, setFirst] = useState(googleStart?.user.firstName ?? "");
  const [last, setLast] = useState(googleStart?.user.lastName ?? "");
  const [optEmail, setOptEmail] = useState("");
  const [namesFromMail, setNamesFromMail] = useState(false);
  // Step 5
  const [addr, setAddr] = useState({ building: "", area: "", city: "", state: "", pin: "" });
  // Couriers need a phone number; email sign-ups give one here.
  const [deliveryPhone, setDeliveryPhone] = useState("");
  const [autofilled, setAutofilled] = useState<string[]>([]);

  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  // Last API error, shown on the current step.
  const [error, setError] = useState<string | null>(null);
  // "Already registered" also offers the way to log in.
  const [alreadyRegistered, setAlreadyRegistered] = useState(false);

  const destination = method === "email" ? email.trim() : formatPhone(phone);

  // Resend countdown while on the code step.
  useEffect(() => {
    if (step !== 2 || seconds <= 0) return;
    const t = setTimeout(() => setSeconds((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [step, seconds]);

  const geo = useCurrentLocation((d) => fillAddress(d.address));

  function fillAddress(a: PlaceAddress) {
    const next = { building: a.building ?? "", area: a.area, city: a.city, state: a.state, pin: a.pin };
    setAddr(next);
    setAutofilled(
      Object.entries(next)
        .filter(([, v]) => v)
        .map(([k]) => k),
    );
  }

  function go(n: number) {
    setSubmitted(false);
    setError(null);
    setStep(n);
  }

  // Email as typed, or the 10 digits (the API normalizes both).
  const target = method === "email" ? email.trim() : phone;

  async function sendCode(via?: "sms" | "whatsapp"): Promise<boolean> {
    setBusy(true);
    setError(null);
    setAlreadyRegistered(false);
    try {
      if (viaMsg91 && method === "phone") {
        setReqId(step === 2 && reqId ? await msg91ResendOtp(phone, reqId) : await msg91SendOtp(phone));
        setChannel("sms");
        setDigits(Array(6).fill(""));
        setSeconds(RESEND_SECONDS);
        setSubmitted(false);
        return true;
      }
      const res = await authApi.sendOtp("signup", target, via);
      setChannel(res.channel);
      setDigits(Array(6).fill(""));
      setSeconds(res.resendInSec || RESEND_SECONDS);
      setViaWhatsApp(res.channel === "whatsapp");
      setSubmitted(false);
      return true;
    } catch (err) {
      setError(errorMessage(err));
      setAlreadyRegistered(toApiError(err).code === "ACCOUNT_EXISTS");
      return false;
    } finally {
      setBusy(false);
    }
  }

  /* ----- step handlers ----- */

  const contactError =
    method === "email"
      ? !isEmail(email)
        ? "Enter a valid email address"
        : undefined
      : !isPhone10(phone)
        ? "Enter a 10-digit mobile number"
        : undefined;

  async function submitContact() {
    setSubmitted(true);
    if (contactError) return;
    if (await sendCode()) go(2);
  }

  // A wrong code after submitting; on the code step any error (e.g. a failed resend) shows too.
  const codeWrong = (submitted || step === 2) && !!error;

  async function submitCode() {
    setSubmitted(true);
    setBusy(true);
    setError(null);
    if (viaMsg91 && method === "phone") {
      // MSG91 verifies the code; our API logs the number in (an existing account)
      // or creates the account now, and the name step then saves to it.
      try {
        const res = await authApi.msg91(await msg91VerifyOtp(digits.join(""), reqId));
        setSignedIn(res.user);
        if (!res.isNew) {
          onDone({ firstName: res.user.firstName, addressSaved: false });
          return;
        }
        setViaGoogle(true);
        go(4);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
      return;
    }
    try {
      const res = await authApi.verifyOtp("signup", target, digits.join(""));
      setSignupToken(res.token);
    } catch (err) {
      setError(errorMessage(err));
      const code = toApiError(err).code;
      if (code === "OTP_TOO_MANY_ATTEMPTS" || code === "OTP_EXPIRED") setSeconds(0);
      return;
    } finally {
      setBusy(false);
    }
    // Prefill names from the email address on the next step.
    if (method === "email") {
      const [f, l] = namesFromEmail(email);
      setFirst(f);
      setLast(l);
      setNamesFromMail(!!f);
    }
    // No passwords (lib/features.ts): straight to the name.
    go(PASSWORDLESS_AUTH ? 4 : 3);
  }

  const checks = PASSWORD_CHECKS.map((c) => ({ ...c, ok: c.test(password) }));
  const score = checks.filter((c) => c.ok).length;
  const passwordOk = checks.every((c) => !c.required || c.ok);
  const matches = confirm.length > 0 && confirm === password;

  function submitPassword() {
    setSubmitted(true);
    if (!passwordOk || !matches) return;
    go(4);
  }

  const optEmailError =
    optEmail.trim() && !isEmail(optEmail) ? "Enter a valid email or leave it empty" : undefined;

  // The account is created here, with the name (or without, on Skip).
  // Google accounts already exist: the name is saved to the profile instead.
  async function submitName(skip = false) {
    setSubmitted(true);
    if (!skip && (!first.trim() || optEmailError)) return;
    setBusy(true);
    setError(null);
    if (viaGoogle) {
      try {
        const me = skip
          ? null
          : await accountApi.updateProfile({ firstName: first.trim(), lastName: last.trim() });
        if (me) setSignedIn(me);
        const names = { firstName: me?.firstName ?? first.trim(), lastName: me?.lastName ?? last.trim() };
        if (includeAddress) go(5);
        else finish(false, names);
      } catch (err) {
        setError(errorMessage(err));
      } finally {
        setBusy(false);
      }
      return;
    }
    try {
      const res = await authApi.signup({
        signupToken,
        ...(PASSWORDLESS_AUTH ? {} : { password }),
        ...(skip ? {} : { firstName: first.trim(), lastName: last.trim() }),
        keepLoggedIn: true,
      });
      setSignedIn(res.user);
      setFirst(res.user.firstName);
      setLast(res.user.lastName);
      if (includeAddress) go(5);
      else finish(false, res.user);
    } catch (err) {
      const e = toApiError(err);
      setError(
        e.code === "TOKEN_INVALID" ? "Your code expired. Go back and request a new one." : errorMessage(err),
      );
    } finally {
      setBusy(false);
    }
  }

  const addrErrors = {
    building: !addr.building.trim() ? "Required" : undefined,
    area: !addr.area.trim() ? "Required" : undefined,
    city: !addr.city.trim() ? "Required" : undefined,
    state: !addr.state ? "Select a state" : undefined,
    pin: !/^[1-9]\d{5}$/.test(addr.pin) ? "6-digit PIN" : undefined,
    phone: method === "email" && !isPhone10(deliveryPhone) ? "Enter a 10-digit mobile number" : undefined,
  };

  function submitAddress(skip = false) {
    setSubmitted(true);
    if (!skip && Object.values(addrErrors).some(Boolean)) return;
    finish(!skip);
  }

  // Name, email and phone are already on the profile (setSignedIn).
  function finish(withAddress: boolean, names = { firstName: first.trim(), lastName: last.trim() }) {
    const { firstName, lastName } = names;
    // A phone sign-up's optional email isn't on the account yet (profile API: T07).
    if (method === "phone" && optEmail.trim()) updateProfile({ email: optEmail.trim() });
    if (withAddress) {
      // The account's first address becomes its default.
      void saveAddress({
        id: "new",
        label: "Home",
        name: `${firstName} ${lastName}`.trim() || `${profile.firstName} ${profile.lastName}`,
        street: addr.building.trim(),
        area: addr.area.trim(),
        city: addr.city.trim(),
        state: addr.state,
        pin: addr.pin,
        phone: method === "phone" ? formatPhone(phone) : formatPhone(deliveryPhone),
        isDefault: true,
        refillBox: false,
      }).then((problem) => problem && setFlash(`Your address wasn't saved: ${problem.message}`));
    }
    // Granted at sign-up; applied to the cart as soon as it has something in it.
    queueCoupon(WELCOME_COUPON);
    onDone({ firstName, addressSaved: withAddress });
  }

  async function continueWithGoogle(token: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await authApi.google(token);
      setSignedIn(res.user);
      if (!res.isNew) {
        // Already had an account: just logged in.
        onDone({ firstName: res.user.firstName, addressSaved: false });
        return;
      }
      // New account: same onboarding as email / phone, from the name step
      // (filled in from Google, editable).
      setViaGoogle(true);
      setMethod("email");
      setEmail(res.user.email ?? "");
      setFirst(res.user.firstName);
      setLast(res.user.lastName);
      go(4);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  // A Google account is created already: Back from its name step leaves the flow.
  const firstStep = PHONE_ONLY_AUTH ? 1 : 0;
  const back =
    step === firstStep || (viaGoogle && step === 4)
      ? onBack
      : () => go(PASSWORDLESS_AUTH && step === 4 ? 2 : step - 1);
  const right =
    step === firstStep ? (
      firstStepRight
    ) : step === 4 ? (
      <button type="button" onClick={() => submitName(true)} className="text-ink/70 hover:text-ink">
        Skip
      </button>
    ) : step === 5 ? (
      <button type="button" onClick={() => submitAddress(true)} className="text-ink/70 hover:text-ink">
        Skip for now
      </button>
    ) : undefined;

  const err = (msg?: string) =>
    submitted && msg ? <span className="mt-1 block text-accent">{msg}</span> : null;
  const border = (bad: boolean, good = false) =>
    bad && submitted
      ? "border-accent"
      : good
        ? "border-success/60 bg-success/[0.05]"
        : "border-line focus:border-ink";
  const primary = "w-full bg-ink py-4 text-[13px] text-white hover:bg-ink/85 disabled:bg-ink/70";

  return (
    <div className="text-xs">
      <AuthTopBar onBack={back} right={right} />
      {/* Without the password step, steps 4–5 show as 3–4 of 4. */}
      {step > 0 && (
        <StepBar
          step={PASSWORDLESS_AUTH && step > 3 ? step - 1 : step}
          total={PASSWORDLESS_AUTH ? total - 1 : total}
        />
      )}

      {step === 0 && (
        <div>
          <h1 className="font-serif text-[clamp(2.5rem,4vw,3.25rem)] leading-none">Create your account</h1>
          <p className="mt-3 text-[13px] text-ink/75">Sign up in under a minute.</p>
          <div className="mt-7 space-y-2.5 text-[13px]">
            {/* Google and email sign-up: switched off for now (lib/features.ts). */}
            {GOOGLE_AUTH_ENABLED && (
              <GoogleButton iconLeft busy={busy} onToken={(token) => void continueWithGoogle(token)} />
            )}
            {(
              [
                ...(EMAIL_AUTH_ENABLED ? ([["email", "Continue with email"]] as const) : []),
                ["phone", "Continue with phone number"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMethod(m);
                  go(1);
                }}
                className="relative flex w-full items-center justify-center border border-ink/70 bg-white/60 py-3.5 hover:bg-white"
              >
                <span className="absolute left-4 text-ink/70" aria-hidden="true">
                  {m === "email" ? (
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                    >
                      <rect x="3" y="5" width="18" height="14" rx="1.5" />
                      <path d="m4 7 8 6 8-6" />
                    </svg>
                  ) : (
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                    >
                      <rect x="7" y="2.5" width="10" height="19" rx="2" />
                      <path d="M11 18.5h2" />
                    </svg>
                  )}
                </span>
                {label}
              </button>
            ))}
          </div>
          {error && (
            <p className="mt-4 text-accent" role="alert">
              {error}
            </p>
          )}
          <p className="mt-5 text-[11px] text-muted">
            By continuing you agree to SWEAR&apos;s <span className="underline">Terms</span> and{" "}
            <span className="underline">Privacy Policy</span>.
          </p>
        </div>
      )}

      {step === 1 && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submitContact();
          }}
          className="mt-6"
        >
          <h1 className="font-serif text-[clamp(2.25rem,4vw,3rem)] leading-none">
            {PHONE_ONLY_AUTH
              ? "Create your account"
              : `Continue with ${method === "email" ? "email" : "phone"}`}
          </h1>
          <p className="mt-3 text-[13px] text-ink/75">
            {method === "email"
              ? "We'll send a 6-digit code to verify it's you."
              : "We'll send a 6-digit code by SMS."}
          </p>
          {/* Email sign-up: switched off for now (lib/features.ts). */}
          {EMAIL_AUTH_ENABLED && (
            <div role="tablist" className="mt-6 grid grid-cols-2 border border-line">
              {(["email", "phone"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={method === m}
                  onClick={() => {
                    setMethod(m);
                    setSubmitted(false);
                  }}
                  className={`py-3 text-[13px] transition-colors ${method === m ? "bg-ink text-white" : "hover:bg-white/70"}`}
                >
                  {m === "email" ? "Email" : "Phone"}
                </button>
              ))}
            </div>
          )}
          {method === "email" ? (
            <label className="mt-5 block text-ink/80">
              Email address
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                autoFocus
                placeholder="you@email.com"
                className={`${authInput} ${border(!!contactError)}`}
              />
              {err(contactError)}
            </label>
          ) : (
            <label className="mt-5 block text-ink/80">
              Mobile number
              <div className={`mt-1.5 flex border bg-white/60 ${border(!!contactError)}`}>
                <span className="flex items-center border-r border-line px-3 text-[13px] text-ink/70">
                  +91
                </span>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  autoComplete="tel-national"
                  inputMode="numeric"
                  autoFocus
                  placeholder="98765 43210"
                  className="min-w-0 flex-1 bg-transparent px-3 py-3 text-[13px] focus:outline-none"
                />
              </div>
              {err(contactError)}
            </label>
          )}
          {error && (
            <p className="mt-3 text-accent" role="alert">
              {error}
              {alreadyRegistered && (
                <>
                  {" "}
                  <a href={switchAuthHref("/login")} className="text-ink underline underline-offset-2">
                    Log in
                  </a>
                </>
              )}
            </p>
          )}
          <button type="submit" disabled={busy} className={`mt-5 ${primary}`}>
            {busy ? "Sending…" : method === "email" ? "Send code" : "Send OTP"}
          </button>
          <p className="mt-4 text-[11px] text-muted">
            By continuing you agree to SWEAR&apos;s <span className="underline">Terms</span> and{" "}
            <span className="underline">Privacy Policy</span>.
          </p>
        </form>
      )}

      {step === 2 && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submitCode();
          }}
          className="mt-6"
        >
          <h1 className="font-serif text-[clamp(2.25rem,4vw,3rem)] leading-none">Enter the code</h1>
          <p className="mt-3 text-[13px] text-ink/75">
            Sent to {destination}
            {viaWhatsApp && " on WhatsApp"} ·{" "}
            <button type="button" onClick={() => go(1)} className="link-underline text-ink">
              Change
            </button>
          </p>
          {!(viaMsg91 && method === "phone") && <DevCodeHint channel={channel} />}
          <div className="mt-5">
            <CodeInput value={digits} onChange={setDigits} invalid={codeWrong} />
          </div>
          {codeWrong && (
            <span className="mt-2 block text-accent" role="alert">
              {error}
            </span>
          )}
          <div className="mt-4 flex items-center justify-between text-[11px] text-ink/70">
            {seconds > 0 ? (
              <span>Didn&apos;t get it? Resend in 00:{String(seconds).padStart(2, "0")}</span>
            ) : (
              <button
                type="button"
                onClick={() => sendCode(viaWhatsApp ? "whatsapp" : undefined)}
                className="link-underline text-ink"
              >
                Resend code
              </button>
            )}
            {method === "phone" && !viaMsg91 && (
              <button
                type="button"
                onClick={() => sendCode("whatsapp")}
                disabled={busy}
                className="link-underline"
              >
                Send on WhatsApp
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={busy || digits.join("").length < 6}
            className={`mt-6 ${primary} disabled:bg-muted`}
          >
            {busy ? "Checking…" : "Verify"}
          </button>
        </form>
      )}

      {step === 3 && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submitPassword();
          }}
          className="mt-6"
        >
          <h1 className="font-serif text-[clamp(2.25rem,4vw,3rem)] leading-none">Create a password</h1>
          <p className="mt-3 text-[13px] text-ink/75">
            You&apos;ll use this with your email or phone to log in.
          </p>
          <label className="mt-6 block text-ink/80">
            Password
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                autoFocus
                className={`${authInput} pr-12 ${border(!passwordOk, passwordOk)}`}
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
          </label>
          <div className="mt-3 flex gap-1.5" aria-hidden="true">
            {[1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className={`h-1 flex-1 transition-colors ${
                  i <= score
                    ? score >= 3
                      ? "bg-success"
                      : score === 2
                        ? "bg-accent/70"
                        : "bg-accent"
                    : "bg-line"
                }`}
              />
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-ink/70" aria-live="polite">
            {password ? STRENGTH[score] : " "}
          </p>
          <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
            {checks.map((c) => (
              <li key={c.id} className={`flex items-center gap-1.5 ${c.ok ? "text-success" : "text-muted"}`}>
                <span aria-hidden="true">{c.ok ? "✓" : "○"}</span>
                {c.label}
              </li>
            ))}
          </ul>
          <label className="mt-5 block text-ink/80">
            Confirm password
            <input
              type={showPassword ? "text" : "password"}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              className={`${authInput} ${border(!matches, matches)}`}
            />
            {confirm && (
              <span className={`mt-1 block text-[11px] ${matches ? "text-success" : "text-accent"}`}>
                {matches ? "Passwords match" : "Passwords don't match yet"}
              </span>
            )}
            {!confirm && err(passwordOk ? "Confirm your password" : "Meet the password requirements above")}
          </label>
          <button type="submit" className={`mt-6 ${primary}`}>
            Create account
          </button>
        </form>
      )}

      {step === 4 && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submitName();
          }}
          className="mt-6"
        >
          <h1 className="font-serif text-[clamp(2.25rem,4vw,3rem)] leading-none">What should we call you?</h1>
          <p className="mt-3 text-[13px] text-ink/75">
            {namesFromMail
              ? "We filled this in from your email. Change it if it's not right."
              : "Add your name for orders and deliveries."}
          </p>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <label className="block text-ink/80">
              First name
              <input
                value={first}
                onChange={(e) => {
                  setFirst(e.target.value);
                  setNamesFromMail(false);
                }}
                autoComplete="given-name"
                autoFocus={!namesFromMail}
                placeholder="First name"
                className={`${authInput} ${border(!first.trim(), namesFromMail)}`}
              />
              {err(!first.trim() ? "Required" : undefined)}
            </label>
            <label className="block text-ink/80">
              Last name
              <input
                value={last}
                onChange={(e) => {
                  setLast(e.target.value);
                  setNamesFromMail(false);
                }}
                autoComplete="family-name"
                placeholder="Last name"
                className={`${authInput} ${border(false, namesFromMail)}`}
              />
            </label>
          </div>
          {namesFromMail && <p className="mt-2 text-[11px] text-success">✓ From {email.trim()} · editable</p>}
          {method === "email" ? (
            <label className="mt-5 block text-ink/80">
              Email
              <div className="relative">
                <input
                  value={email.trim()}
                  readOnly
                  className={`${authInput} border-line pr-20 text-ink/80`}
                />
                <span className="absolute right-3 top-1/2 mt-[3px] -translate-y-1/2 text-[10px] text-success">
                  Verified
                </span>
              </div>
            </label>
          ) : (
            <>
              <label className="mt-5 block text-ink/80">
                Email <span className="text-muted">(optional)</span>
                <input
                  type="email"
                  value={optEmail}
                  onChange={(e) => setOptEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="For order receipts"
                  className={`${authInput} ${border(!!optEmailError)}`}
                />
                {err(optEmailError)}
              </label>
              <label className="mt-5 block text-ink/80">
                Mobile number
                <div className="relative">
                  <input
                    value={formatPhone(phone)}
                    readOnly
                    className={`${authInput} border-line pr-20 text-ink/80`}
                  />
                  <span className="absolute right-3 top-1/2 mt-[3px] -translate-y-1/2 text-[10px] text-success">
                    Verified
                  </span>
                </div>
              </label>
            </>
          )}
          {error && (
            <p className="mt-4 text-accent" role="alert">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy} className={`mt-6 ${primary}`}>
            {busy ? (viaGoogle ? "Saving…" : "Creating your account…") : "Continue"}
          </button>
        </form>
      )}

      {step === 5 && (
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submitAddress();
          }}
          className="mt-6 space-y-4"
        >
          <div>
            <h1 className="font-serif text-[clamp(2.25rem,4vw,3rem)] leading-none">
              Where should we deliver?
            </h1>
            <p className="mt-3 text-[13px] text-ink/75">Save an address now and checkout becomes one tap.</p>
          </div>
          <button
            type="button"
            onClick={geo.locate}
            disabled={geo.status === "locating"}
            className="flex w-full items-center gap-3 border border-ink/70 px-4 py-3 text-left text-[13px] hover:bg-white/60 disabled:cursor-wait"
          >
            <LocateIcon />
            <span className="flex-1">
              {geo.status === "locating" ? "Finding your location…" : "Use my current location"}
            </span>
            <span className="text-[11px] text-muted">Auto-fills</span>
          </button>
          {geo.status === "error" && <p className="text-accent">{geo.message}</p>}
          <AddressSearch onPick={fillAddress} />
          <div className="flex items-center gap-3 text-[11px] text-muted">
            <span className="h-px flex-1 bg-line" />
            or enter manually
            <span className="h-px flex-1 bg-line" />
          </div>
          {(
            [
              ["building", "Flat, house no., building", "Flat, house no., building"],
              ["area", "Area, street, landmark", "e.g. Military Dairy Farm Rd"],
            ] as const
          ).map(([k, label, ph]) => (
            <label key={k} className="block text-ink/80">
              {label}
              <input
                value={addr[k]}
                onChange={(e) => {
                  setAddr((a) => ({ ...a, [k]: e.target.value }));
                  setAutofilled((f) => f.filter((x) => x !== k));
                }}
                placeholder={ph}
                className={`${authInput} ${border(!!addrErrors[k], autofilled.includes(k))}`}
              />
              {err(addrErrors[k])}
            </label>
          ))}
          <div className="grid grid-cols-[1.2fr_1fr_0.9fr] gap-2">
            <label className="block text-ink/80">
              City
              <input
                value={addr.city}
                onChange={(e) => {
                  setAddr((a) => ({ ...a, city: e.target.value }));
                  setAutofilled((f) => f.filter((x) => x !== "city"));
                }}
                placeholder="City"
                className={`${authInput} ${border(!!addrErrors.city, autofilled.includes("city"))}`}
              />
              {err(addrErrors.city)}
            </label>
            <label className="block text-ink/80">
              State
              <select
                value={addr.state}
                onChange={(e) => setAddr((a) => ({ ...a, state: e.target.value }))}
                className={`${authInput} cursor-pointer px-2 ${addr.state ? "" : "text-muted"} ${border(!!addrErrors.state, autofilled.includes("state"))}`}
              >
                <option value="">State</option>
                {INDIAN_STATES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              {err(addrErrors.state)}
            </label>
            <label className="block text-ink/80">
              PIN code
              <input
                value={addr.pin}
                onChange={(e) => {
                  setAddr((a) => ({ ...a, pin: e.target.value.replace(/\D/g, "").slice(0, 6) }));
                  setAutofilled((f) => f.filter((x) => x !== "pin"));
                }}
                inputMode="numeric"
                placeholder="PIN"
                className={`${authInput} ${border(!!addrErrors.pin, autofilled.includes("pin"))}`}
              />
              {err(addrErrors.pin)}
            </label>
          </div>
          {method === "email" && (
            <label className="block text-ink/80">
              Mobile number <span className="text-muted">(for the courier)</span>
              <div className={`mt-1.5 flex border bg-white/60 ${border(!!addrErrors.phone)}`}>
                <span className="flex items-center border-r border-line px-3 text-[13px] text-ink/70">
                  +91
                </span>
                <input
                  type="tel"
                  value={deliveryPhone}
                  onChange={(e) => setDeliveryPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  autoComplete="tel-national"
                  inputMode="numeric"
                  placeholder="98765 43210"
                  className="min-w-0 flex-1 bg-transparent px-3 py-3 text-[13px] focus:outline-none"
                />
              </div>
              {err(addrErrors.phone)}
            </label>
          )}
          <button type="submit" className={`mt-2 ${primary}`}>
            Save &amp; continue
          </button>
        </form>
      )}
    </div>
  );
}
