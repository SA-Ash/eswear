"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AuthTopBar } from "@/components/auth/AuthShell";
import LoginForm from "@/components/auth/LoginForm";
import { safeNext } from "@/lib/nextPath";

export default function LoginPage() {
  const router = useRouter();
  const params = useSearchParams();
  const nextParam = params.get("next");
  // After logging in, go back to where the person came from.
  const next = safeNext(nextParam, "/account");
  const signupHref = nextParam ? `/signup?${new URLSearchParams({ next: nextParam })}` : "/signup";

  return (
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
      <LoginForm onDone={() => router.replace(next)} />
    </div>
  );
}
