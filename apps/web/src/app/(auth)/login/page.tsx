import type { Metadata } from "next";
import { Suspense } from "react";
import AuthShell from "@/components/auth/AuthShell";
import LoginPage from "./LoginPage";

export const metadata: Metadata = { title: "Log in | SWEAR" };

export default function Page() {
  return (
    <AuthShell>
      <Suspense>
        <LoginPage />
      </Suspense>
    </AuthShell>
  );
}
