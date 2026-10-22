"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import AuthShell from "@/components/auth/AuthShell";
import SignupFlow, { type SignupResult } from "@/components/auth/SignupFlow";
import WelcomeScreen from "@/components/auth/WelcomeScreen";
import { safeNext } from "@/lib/nextPath";

export default function SignupPage() {
  const router = useRouter();
  const params = useSearchParams();
  const nextParam = params.get("next");
  const next = nextParam ? safeNext(nextParam) : null;
  const [done, setDone] = useState<SignupResult | null>(null);

  if (done) return <WelcomeScreen firstName={done.firstName} addressSaved={done.addressSaved} next={next} />;

  return (
    <AuthShell>
      <SignupFlow
        includeAddress
        onBack={() => router.push(next ?? "/")}
        onDone={setDone}
        firstStepRight={
          <span className="text-ink/70">
            Have an account?{" "}
            <Link href={next ? `/login?${new URLSearchParams({ next })}` : "/login"} className="link-underline text-ink">
              Log in
            </Link>
          </span>
        }
      />
    </AuthShell>
  );
}
