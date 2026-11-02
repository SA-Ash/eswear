"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { STATUS_LABEL } from "@/lib/admin/api";

export function PageHeader({ title, sub, action }: { title: string; sub?: string; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-serif text-[clamp(2rem,4vw,2.75rem)] leading-none">{title}</h1>
        {sub && <p className="mt-2 text-[13px] text-muted">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function Card({
  children,
  className = "",
  title,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <section className={`rounded-xl border border-line bg-white/70 p-5 ${className}`}>
      {title && (
        <h2 className="mb-4 text-[11px] font-medium uppercase tracking-[0.14em] text-muted">{title}</h2>
      )}
      {children}
    </section>
  );
}

export function Stat({
  label,
  value,
  hint,
  href,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  href?: string;
  tone?: "default" | "warn" | "money";
}) {
  const body = (
    <div
      className={`h-full rounded-xl border p-4 transition-colors ${
        tone === "money"
          ? "border-ink bg-ink text-white"
          : tone === "warn"
            ? "border-accent/40 bg-accent/5"
            : "border-line bg-white/70"
      } ${href ? "hover:border-ink" : ""}`}
    >
      <p
        className={`text-[11px] uppercase tracking-[0.12em] ${tone === "money" ? "text-white/60" : "text-muted"}`}
      >
        {label}
      </p>
      <p className="mt-2 font-serif text-3xl leading-none">{value}</p>
      {hint && (
        <p className={`mt-2 text-[11px] ${tone === "money" ? "text-white/60" : "text-muted"}`}>{hint}</p>
      )}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

const STATUS_TONE: Record<string, string> = {
  paid: "bg-sky-100 text-sky-800",
  processing: "bg-amber-100 text-amber-800",
  shipped: "bg-indigo-100 text-indigo-800",
  out_for_delivery: "bg-violet-100 text-violet-800",
  delivered: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-zinc-200 text-zinc-700",
  expired: "bg-zinc-200 text-zinc-700",
  pending_payment: "bg-zinc-100 text-zinc-600",
  returned: "bg-rose-100 text-rose-800",
  partially_returned: "bg-rose-100 text-rose-800",
  approved: "bg-emerald-100 text-emerald-800",
  pending: "bg-amber-100 text-amber-800",
  rejected: "bg-zinc-200 text-zinc-700",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
        STATUS_TONE[status] ?? "bg-zinc-100 text-zinc-700"
      }`}
    >
      {label ?? STATUS_LABEL[status] ?? status}
    </span>
  );
}

export function Button({
  children,
  variant = "primary",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" }) {
  const look =
    variant === "primary"
      ? "bg-ink text-white hover:bg-ink/85"
      : variant === "danger"
        ? "border border-accent/60 text-accent hover:bg-accent hover:text-white"
        : "border border-line bg-white hover:border-ink";
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${look} ${className}`}
    >
      {children}
    </button>
  );
}

export const inputClass =
  "w-full rounded-lg border border-line bg-white px-3 py-2 text-[13px] outline-none transition-colors focus:border-ink";

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-muted">{hint}</span>}
    </label>
  );
}

export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-[12px] text-muted">
      <span>
        {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of {total}
      </span>
      <div className="flex gap-2">
        <Button variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button variant="ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

export function Notice({ kind, children }: { kind: "error" | "ok"; children: ReactNode }) {
  return (
    <p
      role={kind === "error" ? "alert" : "status"}
      className={`rounded-lg px-3 py-2 text-[12px] ${kind === "error" ? "bg-accent/10 text-accent" : "bg-success/10 text-success"}`}
    >
      {children}
    </p>
  );
}

export function Loading() {
  return (
    <div className="space-y-3" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-14 animate-pulse rounded-xl bg-surface/70" />
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-line px-4 py-10 text-center text-[13px] text-muted">
      {children}
    </p>
  );
}

/** Shown where an admin would see money: explains the lock instead of a blank. */
export function SuperOnlyNote() {
  return (
    <p className="rounded-lg bg-surface/60 px-3 py-2 text-[12px] text-muted">
      Amounts and payments are visible to super admins only.
    </p>
  );
}
