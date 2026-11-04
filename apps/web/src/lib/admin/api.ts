"use client";

import axios from "axios";
import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "@/lib/api/client";

/** Admin portal API (`/v1/admin/*`). Separate from the shop client: no customer session refresh. */
export const adminApi = axios.create({
  baseURL: "/api/v1/admin",
  withCredentials: true,
  timeout: 20_000,
  headers: { "Content-Type": "application/json" },
});

/** Lowest to highest. A higher role can do everything a lower one can. */
export type StaffRole = "sales" | "admin" | "super_admin";
const RANK: Record<StaffRole, number> = { sales: 1, admin: 2, super_admin: 3 };
export const atLeast = (role: StaffRole, min: StaffRole) => RANK[role] >= RANK[min];
export type Me = {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
  /** Super admins: access requests waiting for a decision. */
  pendingRequests?: number;
  /** Customer queries nobody has answered yet. */
  newQueries?: number;
  /** Admins+: sales-account applications waiting for review. */
  pendingApplications?: number;
};

export const ROLE_LABEL: Record<StaffRole, string> = {
  sales: "Sales",
  admin: "Admin",
  super_admin: "Super admin",
};

export type Page<T> = { items: T[]; page: number; pageSize: number; total: number };

export type OrderRow = {
  id: string;
  number: string;
  status: string;
  placedAt: string;
  customer: string;
  phone: string;
  city: string;
  pieces: number;
  itemsLabel: string;
  awb: string | null;
  courier: string | null;
  // Super admin only:
  totalPaise?: number;
  refundedPaise?: number;
  paymentMethod?: string;
};

/** Loads `path` on mount and whenever `path` changes; `reload()` fetches again. */
export function useAdmin<T>(path: string | null) {
  const [tick, setTick] = useState(0);
  const key = path ? `${path}#${tick}` : null;
  // Results are tagged with the request they answer; anything else means "loading".
  const [state, setState] = useState<{ key: string; data?: T; error?: string } | null>(null);
  const [last, setLast] = useState<T | undefined>(undefined);
  useEffect(() => {
    if (!key || !path) return;
    let live = true;
    adminApi.get<T>(path).then(
      (r) => {
        if (!live) return;
        setState({ key, data: r.data });
        setLast(r.data);
      },
      (e) => live && setState({ key, error: errorMessage(e) }),
    );
    return () => {
      live = false;
    };
  }, [key, path]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const current = state && state.key === key ? state : null;
  // While reloading, keep showing the previous data instead of flashing a skeleton.
  return { data: current ? current.data : last, error: current?.error, loading: !current, reload };
}

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
export const rupees = (paise: number | null | undefined) => (paise == null ? "—" : inr.format(paise / 100));

export const when = (iso: string | null | undefined, withTime = true) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        ...(withTime ? { hour: "numeric", minute: "2-digit" } : { year: "numeric" }),
        timeZone: "Asia/Kolkata",
      })
    : "—";

export const STATUS_LABEL: Record<string, string> = {
  pending_payment: "Awaiting payment",
  expired: "Expired",
  paid: "Paid",
  processing: "Packing",
  shipped: "Shipped",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  partially_returned: "Part returned",
  returned: "Returned",
  cancelled: "Cancelled",
};
