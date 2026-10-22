"use client";

import { REFILL_ENABLED } from "@/lib/features";
import InlineAuth from "@/components/auth/InlineAuth";
import { useSession } from "@/lib/store";

// Account pages need a signed-in user; otherwise show the log-in panel in place.
export default function AccountGate({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  if (status === "signedIn") return <>{children}</>;
  // Still checking the session: show nothing rather than flashing the log-in form.
  if (status === "loading") return <div className="min-h-[60vh]" aria-busy="true" />;
  return (
    <div className="mx-auto max-w-[1440px] px-6 pb-24 pt-16 md:px-14">
      <InlineAuth
        title="Log in to your account"
        subtitle={
          REFILL_ENABLED
            ? "Track orders, manage your Refill Plan and keep your fit and addresses saved."
            : "Track orders and keep your fit and addresses saved."
        }
        loginLabel="Log in"
        onDone={() => window.scrollTo({ top: 0 })}
      />
    </div>
  );
}
