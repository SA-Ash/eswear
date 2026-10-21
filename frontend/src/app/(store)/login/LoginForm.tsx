"use client";

import { useRouter, useSearchParams } from "next/navigation";
import AuthPanel from "@/components/AuthPanel";

// Only allow same-site paths as the post-login destination.
function safeNext(next: string | null) {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/account";
}

export default function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const signup = params.get("mode") === "signup";
  return (
    <AuthPanel
      key={signup ? "signup" : "login"}
      initialMode={signup ? "signup" : "login"}
      title={signup ? "Create your account" : "Log in"}
      subtitle="Welcome back. Log in or create an account to track orders and manage your Refill Plan."
      action="continue"
      onDone={() => router.replace(next)}
    />
  );
}
