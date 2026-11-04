"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import AuthFrame, { AuthHeading } from "@/components/admin/AuthFrame";
import { Loading, Notice } from "@/components/admin/ui";
import { adminApi, landingFor, type StaffRole } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

type LinkResult = { kind: "login"; role: StaffRole } | { kind: "email_change"; done: boolean; email: string };

/**
 * Where emailed sign-in and email-change links land. The token is posted from
 * here (not used on page load by the server), so mail scanners that only fetch
 * the URL can't use it up.
 */
export default function VerifyLink() {
  const router = useRouter();
  const [token] = useState(useSearchParams().get("token") ?? "");
  const [state, setState] = useState<{ error?: string; result?: LinkResult } | null>(
    token ? null : { error: "This link is incomplete. Open it straight from the email." },
  );
  const once = useRef(false);

  useEffect(() => {
    if (once.current || !token) return;
    once.current = true;
    // Drop the token from the address bar and history.
    window.history.replaceState(null, "", "/admin/verify");
    adminApi.post<LinkResult>("/auth/link", { token }).then(
      (r) => {
        if (r.data.kind === "login") router.replace(landingFor(r.data.role));
        else setState({ result: r.data });
      },
      (e) => setState({ error: errorMessage(e) }),
    );
  }, [router, token]);

  if (!state) {
    return (
      <AuthFrame>
        <Loading />
      </AuthFrame>
    );
  }
  if (state.error) {
    return (
      <AuthFrame>
        <AuthHeading title="Link not valid" />
        <Notice kind="error">{state.error}</Notice>
        <Link href="/admin/login" className="text-[13px] underline">
          Back to sign in
        </Link>
      </AuthFrame>
    );
  }
  const r = state.result as Extract<LinkResult, { kind: "email_change" }>;
  return (
    <AuthFrame>
      <AuthHeading
        title={r.done ? "Email changed" : "One more step"}
        sub={
          r.done
            ? `Your portal email is now ${r.email}. Every session was signed out: sign in again with the new email.`
            : "This address is confirmed. Now open the link we sent to the other address; the email changes once both are confirmed."
        }
      />
      {r.done && (
        <Link href="/admin/login" className="text-[13px] underline">
          Sign in
        </Link>
      )}
    </AuthFrame>
  );
}
