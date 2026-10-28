"use client";

import { useEffect, useState } from "react";
import { contactApi, type Me } from "@/lib/api/auth";
import { errorMessage } from "@/lib/api/client";
import { msg91Configured, msg91ResendOtp, msg91SendOtp, msg91VerifyOtp } from "@/lib/msg91";

const RESEND_SECONDS = 60;

const inputBase =
  "w-full border bg-white/60 px-3 py-3 text-[13px] text-ink placeholder:text-muted focus:outline-none";

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.trim());
const isMobile = (s: string) => {
  const d = s.replace(/\D/g, "");
  return /^[6-9]\d{9}$/.test(d) || /^91[6-9]\d{9}$/.test(d);
};
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * Checkout contact field. Already on the account: shown filled and locked.
 * Missing: "Send OTP" inside the input, then a 1-minute countdown and a code
 * box; a verified code saves it to the account (POST /me/contact/*).
 */
export default function ContactOtpField({
  kind,
  label,
  accountValue,
  value,
  onChange,
  onVerified,
  error,
  placeholder,
}: {
  kind: "email" | "phone";
  label: string;
  /** What the account already has (verified); empty when missing. */
  accountValue: string;
  value: string;
  onChange: (v: string) => void;
  onVerified: (me: Me) => void;
  error?: string;
  placeholder?: string;
}) {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"send" | "verify" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  // Phone numbers go through the MSG91 OTP Widget when it's configured.
  const viaMsg91 = kind === "phone" && msg91Configured();
  const [reqId, setReqId] = useState("");

  // Tick once a second while the countdown runs.
  useEffect(() => {
    if (!resendAt) return;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      if (n >= resendAt) clearInterval(t);
    }, 1000);
    return () => clearInterval(t);
  }, [resendAt]);

  if (accountValue) {
    return (
      <label className="block text-xs text-ink/80" data-field={kind}>
        {label}
        <div className="relative mt-1.5">
          <input value={accountValue} readOnly className={`${inputBase} border-line pr-24 text-ink/80`} />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-success">
            ✓ Verified
          </span>
        </div>
      </label>
    );
  }

  const valid = kind === "email" ? isEmail(value) : isMobile(value);
  const secondsLeft = Math.max(0, Math.ceil((resendAt - now) / 1000));
  const canSend = valid && busy === null && secondsLeft === 0;

  async function send() {
    setBusy("send");
    setMessage(null);
    try {
      let resendInSec = RESEND_SECONDS;
      if (viaMsg91) {
        setReqId(
          sentTo === value.trim() && reqId
            ? await msg91ResendOtp(value.trim(), reqId)
            : await msg91SendOtp(value.trim()),
        );
      } else {
        resendInSec = (await contactApi.sendOtp(value.trim())).resendInSec || RESEND_SECONDS;
      }
      setSentTo(value.trim());
      setCode("");
      const start = Date.now();
      setNow(start);
      setResendAt(start + resendInSec * 1000);
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function verify() {
    if (!sentTo) return;
    setBusy("verify");
    setMessage(null);
    try {
      onVerified(
        viaMsg91
          ? await contactApi.msg91(await msg91VerifyOtp(code, reqId))
          : await contactApi.verify(sentTo, code),
      );
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="block text-xs text-ink/80" data-field={kind}>
      <label htmlFor={`contact-${kind}`}>{label}</label>
      <div className="relative mt-1.5">
        <input
          id={`contact-${kind}`}
          type={kind === "email" ? "email" : "tel"}
          inputMode={kind === "email" ? "email" : "tel"}
          autoComplete={kind === "email" ? "email" : "tel"}
          value={value}
          placeholder={placeholder}
          onChange={(e) => {
            onChange(e.target.value);
            // A different address needs its own code.
            if (sentTo) setSentTo(null);
          }}
          className={`${inputBase} pr-28 ${error || message ? "border-accent" : "border-line focus:border-ink"}`}
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={!canSend}
          className="absolute right-2 top-1/2 -translate-y-1/2 px-2 py-1.5 text-[12px] text-ink underline underline-offset-2 disabled:text-muted disabled:no-underline"
        >
          {busy === "send"
            ? "Sending…"
            : secondsLeft > 0
              ? `Resend in ${mmss(secondsLeft)}`
              : sentTo
                ? "Resend OTP"
                : "Send OTP"}
        </button>
      </div>

      {sentTo && (
        <div className="mt-2 flex gap-2">
          <input
            aria-label="6-digit code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="Enter the 6-digit code"
            className={`${inputBase} flex-1 tracking-[0.3em] border-line focus:border-ink`}
          />
          <button
            type="button"
            onClick={() => void verify()}
            disabled={code.length !== 6 || busy !== null}
            className="bg-ink px-4 text-[12px] text-white hover:bg-ink/85 disabled:bg-ink/50"
          >
            {busy === "verify" ? "Verifying…" : "Verify"}
          </button>
        </div>
      )}
      {sentTo && !message && (
        <span className="mt-1 block text-muted">
          Code sent to {sentTo}
          {secondsLeft > 0 ? ` · resend in ${mmss(secondsLeft)}` : ""}
        </span>
      )}
      {(message || error) && <span className="mt-1 block text-accent">{message ?? error}</span>}
    </div>
  );
}
