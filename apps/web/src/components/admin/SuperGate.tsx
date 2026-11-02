"use client";

import type { ReactNode } from "react";
import { useMe } from "./AdminShell";
import { PageHeader } from "./ui";

/** Super-admin pages. The API refuses admins anyway; this just explains it instead of an error. */
export default function SuperGate({ title, children }: { title: string; children: ReactNode }) {
  const me = useMe();
  if (me.role === "super_admin") return <>{children}</>;
  return (
    <>
      <PageHeader title={title} />
      <div className="rounded-xl border border-line bg-white/70 p-8 text-center">
        <p className="font-serif text-2xl">Super admins only</p>
        <p className="mt-2 text-[13px] text-muted">
          Money, pricing, staff accounts and the audit log are limited to super admins. Ask one if you need a
          change here.
        </p>
      </div>
    </>
  );
}
