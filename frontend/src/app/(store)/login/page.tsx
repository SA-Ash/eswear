import type { Metadata } from "next";
import { Suspense } from "react";
import LoginForm from "./LoginForm";

export const metadata: Metadata = { title: "Log in | SWEAR" };

export default function LoginPage() {
  return (
    <div className="mx-auto max-w-[1440px] px-6 pb-24 pt-16 md:px-14">
      <Suspense>
        <LoginForm />
      </Suspense>
    </div>
  );
}
