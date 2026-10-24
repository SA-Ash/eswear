"use client";

import { REFILL_ENABLED } from "@/lib/features";
import { useState } from "react";
import type { AuthResponse } from "@/lib/api/auth";
import LoginForm from "./LoginForm";
import SignupFlow from "./SignupFlow";

// Log in / create account inside another page (checkout, account) — same
// steps as /login and /signup, without the photo, and no address step.
export default function InlineAuth({
  title,
  subtitle,
  loginLabel,
  onDone,
}: {
  title: string;
  subtitle: string;
  loginLabel: string;
  onDone: () => void;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  // A new account from "Continue with Google" on the log-in tab: finish its onboarding.
  const [googleNew, setGoogleNew] = useState<AuthResponse | undefined>(undefined);

  return (
    <div className="max-w-[520px]">
      {mode === "login" && (
        <>
          <h1 className="font-serif text-[clamp(2.75rem,5vw,3.5rem)] leading-none">{title}</h1>
          <p className="mt-4 text-[14px] leading-relaxed text-ink/80">{subtitle}</p>
          <div role="tablist" className="mt-7 grid grid-cols-2 border border-line text-[13px]">
            <button type="button" role="tab" aria-selected className="bg-ink py-3 text-white">
              Log in
            </button>
            <button type="button" role="tab" aria-selected={false} onClick={() => setMode("signup")} className="py-3 hover:bg-white/70">
              Create account
            </button>
          </div>
          <LoginForm
            onDone={onDone}
            submitLabel={loginLabel}
            showHeading={false}
            onNewGoogleAccount={(res) => {
              setGoogleNew(res);
              setMode("signup");
            }}
          />
        </>
      )}
      {mode === "signup" && (
        <SignupFlow
          key={googleNew ? "google" : "signup"}
          googleStart={googleNew}
          includeAddress={false}
          onBack={() => setMode("login")}
          onDone={onDone}
          firstStepRight={
            <span className="text-ink/70">
              Have an account?{" "}
              <button type="button" onClick={() => setMode("login")} className="link-underline text-ink">
                Log in
              </button>
            </span>
          }
        />
      )}
      <div className="mt-10 border-t border-line pt-6">
        <p className="text-[13px] font-medium">Why an account?</p>
        <ul className="mt-3 grid gap-3 text-xs text-ink/75 sm:grid-cols-3">
          <li>Track your order and delivery</li>
          <li>{REFILL_ENABLED ? "Manage or skip Refill boxes" : "Wishlist and back-in-stock alerts"}</li>
          <li>Saved address &amp; fit for next time</li>
        </ul>
      </div>
    </div>
  );
}
