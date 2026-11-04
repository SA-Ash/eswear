"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { adminApi, atLeast, homeFor, type Me, minRoleFor, ROLE_LABEL, type StaffRole } from "@/lib/admin/api";

const MeContext = createContext<Me | null>(null);

/** The signed-in staff member (inside the portal shell). */
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe outside the admin shell");
  return me;
}

type NavItem = {
  href: string;
  label: string;
  icon: ReactNode;
  minRole: StaffRole;
  badge?: "queries" | "requests" | "applications";
};

const icon = (d: string) => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    aria-hidden="true"
  >
    <path d={d} strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: "Sales",
    items: [
      {
        href: "/admin",
        label: "Dashboard",
        icon: icon("M3 12 12 4l9 8M5 10v10h5v-6h4v6h5V10"),
        minRole: "sales",
      },
      {
        href: "/admin/orders",
        label: "Orders",
        icon: icon("M6 7h12l-1 13H7L6 7Zm3 0a3 3 0 1 1 6 0"),
        minRole: "sales",
      },
      {
        href: "/admin/queries",
        label: "Customer queries",
        icon: icon("M4 5h16v11H8l-4 4V5Zm4 5h8"),
        minRole: "sales",
        badge: "queries",
      },
      {
        href: "/admin/customers",
        label: "Customers",
        icon: icon("M16 19a4 4 0 0 0-8 0M12 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z"),
        minRole: "sales",
      },
    ],
  },
  {
    group: "Catalog & team (admin)",
    items: [
      {
        href: "/admin/applications",
        label: "Applications",
        icon: icon("M7 3h7l5 5v13H7V3Zm7 0v5h5M10 13h6M10 17h6"),
        minRole: "admin",
        badge: "applications",
      },
      {
        href: "/admin/products",
        label: "Products",
        icon: icon("M4 7h16v13H4V7Zm4 0V4h8v3M9 12h6"),
        minRole: "admin",
      },
      {
        href: "/admin/inventory",
        label: "Inventory",
        icon: icon("M4 8 12 4l8 4v8l-8 4-8-4V8Zm0 0 8 4 8-4M12 12v8"),
        minRole: "admin",
      },
      {
        href: "/admin/reviews",
        label: "Reviews",
        icon: icon("m12 4 2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8L12 4Z"),
        minRole: "admin",
      },
    ],
  },
  {
    group: "Super admin",
    items: [
      {
        href: "/admin/finance",
        label: "Finance",
        icon: icon("M4 19h16M7 16V9m5 7V5m5 11v-4"),
        minRole: "super_admin",
      },
      {
        href: "/admin/pricing",
        label: "Pricing & coupons",
        icon: icon("M3 12V4h8l9 9-8 8-9-9Zm4-4h.01"),
        minRole: "super_admin",
      },
      {
        href: "/admin/staff",
        label: "Staff",
        icon: icon("M17 20a5 5 0 0 0-10 0M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7-4v4m2-2h-4"),
        minRole: "super_admin",
        badge: "requests",
      },
      {
        href: "/admin/audit",
        label: "Audit log",
        icon: icon("M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"),
        minRole: "super_admin",
      },
    ],
  },
];

export default function AdminShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  // Public pages: no portal session needed.
  const onLogin = [
    "/admin/login",
    "/admin/request-access",
    "/admin/verify",
    "/admin/set-password",
    "/admin/forgot-password",
    "/admin/apply",
    "/admin/apply/continue",
  ].includes(pathname);
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (onLogin) return;
    adminApi.get<Me>("/auth/me").then(
      (r) => {
        setMe(r.data);
        // A page above their role (typed URL, old link): send them to their own home instead.
        if (!atLeast(r.data.role, minRoleFor(pathname))) router.replace(homeFor(r.data.role));
      },
      () => {
        setMe(null);
        router.replace(`/admin/login?next=${encodeURIComponent(pathname)}`);
      },
    );
  }, [onLogin, pathname, router]);

  if (onLogin) return <>{children}</>;
  if (!me || !atLeast(me.role, minRoleFor(pathname))) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg text-[13px] text-muted">
        {me === null ? "Redirecting to sign in…" : me ? "Taking you to your page…" : "Loading the portal…"}
      </div>
    );
  }

  async function logout() {
    await adminApi.post("/auth/logout").catch(() => {});
    router.replace("/admin/login");
  }

  const isSuper = me.role === "super_admin";
  const active = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname.startsWith(href));

  const nav = (
    <nav className="flex h-full flex-col">
      <Link href="/admin" className="flex items-center gap-2 px-5 py-5">
        <span className="font-serif text-2xl leading-none text-white">ØSwear</span>
        <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white/70">
          Admin
        </span>
      </Link>
      <div className="flex-1 space-y-6 overflow-y-auto px-3 pb-6">
        {NAV.map((g) => (
          <div key={g.group}>
            <p className="px-2 pb-2 font-mono text-[10px] uppercase tracking-[0.14em] text-white/40">
              {g.group}
            </p>
            <ul className="space-y-0.5">
              {g.items.map((item) => {
                const locked = !atLeast(me.role, item.minRole);
                const count =
                  item.badge === "queries"
                    ? me.newQueries
                    : item.badge === "requests"
                      ? me.pendingRequests
                      : item.badge === "applications"
                        ? me.pendingApplications
                        : 0;
                return (
                  <li key={item.href}>
                    {locked ? (
                      <span
                        className="flex cursor-not-allowed items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] text-white/30"
                        title={
                          item.minRole === "super_admin"
                            ? "Super admins only"
                            : "Admins and super admins only"
                        }
                      >
                        {item.icon}
                        <span className="flex-1">{item.label}</span>
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          aria-label="Locked"
                        >
                          <rect x="5" y="11" width="14" height="9" rx="2" />
                          <path d="M8 11V8a4 4 0 0 1 8 0v3" />
                        </svg>
                      </span>
                    ) : (
                      <Link
                        href={item.href}
                        aria-current={active(item.href) ? "page" : undefined}
                        className={`flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] transition-colors ${
                          active(item.href)
                            ? "bg-white text-ink"
                            : "text-white/75 hover:bg-white/10 hover:text-white"
                        }`}
                      >
                        {item.icon}
                        <span className="flex-1">{item.label}</span>
                        {!!count && (
                          <span
                            className="rounded-full bg-accent px-1.5 text-[10px] font-medium text-white"
                            aria-label={`${count} waiting`}
                          >
                            {count}
                          </span>
                        )}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10 p-4">
        <Link href="/admin/account" className="block rounded-lg p-2 hover:bg-white/10">
          <p className="truncate text-[13px] text-white">{me.name}</p>
          <p className="truncate text-[11px] text-white/50">{me.email}</p>
          <span
            className={`mt-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider ${
              isSuper ? "bg-accent text-white" : "bg-white/15 text-white/80"
            }`}
          >
            {ROLE_LABEL[me.role]}
          </span>
        </Link>
        <button
          type="button"
          onClick={() => void logout()}
          className="mt-2 w-full rounded-lg px-2 py-1.5 text-left text-[12px] text-white/60 hover:text-white"
        >
          Sign out
        </button>
      </div>
    </nav>
  );

  return (
    <MeContext.Provider value={me}>
      <div className="min-h-screen bg-bg text-ink">
        {/* Desktop sidebar */}
        <aside className="fixed inset-y-0 left-0 hidden w-60 bg-ink lg:block">{nav}</aside>

        {/* Phone/tablet top bar + drawer */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-bg/90 px-4 py-3 backdrop-blur lg:hidden">
          <button
            type="button"
            aria-label="Open menu"
            aria-expanded={open}
            onClick={() => setOpen(true)}
            className="-ml-1 p-1"
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <path d="M3 7h18M3 12h18M3 17h18" />
            </svg>
          </button>
          <span className="font-serif text-xl">ØSwear Admin</span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] uppercase ${isSuper ? "bg-accent text-white" : "bg-surface"}`}
          >
            {ROLE_LABEL[me.role]}
          </span>
        </header>
        {open && (
          <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
            <button
              type="button"
              aria-label="Close menu"
              className="absolute inset-0 bg-black/40"
              onClick={() => setOpen(false)}
            />
            {/* Any link tap closes the drawer. */}
            <aside
              className="absolute inset-y-0 left-0 w-64 bg-ink shadow-xl"
              onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}
            >
              {nav}
            </aside>
          </div>
        )}

        <main className="px-4 py-6 sm:px-6 lg:ml-60 lg:px-10 lg:py-10">
          <div className="mx-auto max-w-6xl">{children}</div>
        </main>
      </div>
    </MeContext.Provider>
  );
}
