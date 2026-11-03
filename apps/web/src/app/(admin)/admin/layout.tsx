import type { Metadata } from "next";
import { Suspense } from "react";
import AdminShell from "@/components/admin/AdminShell";

export const metadata: Metadata = {
  title: "Admin | ØSwear",
  robots: { index: false, follow: false },
};

// AdminShell reads the URL (usePathname); pages like /admin/orders/[id] only
// know it at request time, so it needs a Suspense boundary to prerender.
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-bg" />}>
      <AdminShell>{children}</AdminShell>
    </Suspense>
  );
}
