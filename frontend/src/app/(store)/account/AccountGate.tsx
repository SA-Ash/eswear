"use client";

import AuthPanel from "@/components/AuthPanel";
import { useSignedIn } from "@/lib/store";

// Account pages need a signed-in user; otherwise show the log-in panel in place.
export default function AccountGate({ children }: { children: React.ReactNode }) {
  const signedIn = useSignedIn();
  if (signedIn) return <>{children}</>;
  return (
    <div className="mx-auto max-w-[1440px] px-6 pb-24 pt-16 md:px-14">
      <AuthPanel
        title="Log in to your account"
        subtitle="Track orders, manage your Refill Plan and keep your fit and addresses saved."
        action="continue"
        onDone={() => window.scrollTo({ top: 0 })}
      />
    </div>
  );
}
