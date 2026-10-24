"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import AuthShell, { AuthTopBar } from "@/components/auth/AuthShell";
import LoginForm from "@/components/auth/LoginForm";
import SignupFlow, { type SignupResult } from "@/components/auth/SignupFlow";
import WelcomeScreen from "@/components/auth/WelcomeScreen";
import type { AuthResponse } from "@/lib/api/auth";
import { safeNext } from "@/lib/nextPath";

export default function LoginPage() {
  const router = useRouter();
  const params = useSearchParams();
  const nextParam = params.get("next");
  // After logging in, go back to where the person came from.
  const next = safeNext(nextParam, "/account");
  const signupHref = nextParam ? `/signup?${new URLSearchParams({ next: nextParam })}` : "/signup";
  // "Continue with Google" here can create an account: then it gets the sign-up onboarding.
  const [googleNew, setGoogleNew] = useState<AuthResponse | null>(null);
  const [done, setDone] = useState<SignupResult | null>(null);

  if (done)
    return (
      <WelcomeScreen
        firstName={done.firstName}
        addressSaved={done.addressSaved}
        next={nextParam ? next : null}
      />
    );
  if (googleNew) {
    return (
      <AuthShell>
        <SignupFlow
          includeAddress
          googleStart={googleNew}
          onBack={() => router.replace(next)}
          onDone={setDone}
        />
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div className="text-xs">
        <AuthTopBar
          onBack={() => router.push(safeNext(nextParam, "/"))}
          right={
            <span className="text-ink/70">
              New here?{" "}
              <Link href={signupHref} className="link-underline text-ink">
                Sign up
              </Link>
            </span>
          }
        />
        <LoginForm onDone={() => router.replace(next)} onNewGoogleAccount={setGoogleNew} />
      </div>
    </AuthShell>
  );
}
