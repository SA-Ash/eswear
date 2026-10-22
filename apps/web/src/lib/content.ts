"use client";

import { useEffect, useState } from "react";
import type { ContactInput, Faq, LabReport, LabResult, SearchResult, Tip } from "@eswear/shared";
import { api } from "./api/client";

// Tips, FAQs, lab data, contact, newsletter and search (apps/server/src/modules/content).

const data = <T>(p: Promise<{ data: T }>) => p.then((r) => r.data);
const items = <T>(p: Promise<{ data: { items: T[] } }>) => p.then((r) => r.data.items);

export const contentApi = {
  tips: () => items(api.get<{ items: Tip[] }>("/tips")),
  saveTip: (id: string, saved: boolean) =>
    data(saved ? api.post<Tip>(`/me/tips/${id}/save`) : api.delete<Tip>(`/me/tips/${id}/save`)),
  faqs: (page: "science" | "general") => items(api.get<{ items: Faq[] }>("/faqs", { params: { page } })),
  labResults: () => items(api.get<{ items: LabResult[] }>("/lab-results")),
  labReports: () => items(api.get<{ items: LabReport[] }>("/lab-reports")),
  /** Signed link to the report PDF (valid 10 minutes). */
  labReportUrl: (id: string) => data(api.get<{ url: string; title: string }>(`/lab-reports/${id}`)),
  contact: (body: ContactInput) => data(api.post<{ received: true }>("/contact", body)),
  subscribe: (email: string, source = "footer") => data(api.post<{ pending: true }>("/newsletter", { email, source })),
  confirm: (token: string) => data(api.post<{ email: string; subscribed: boolean }>("/newsletter/confirm", { token })),
  unsubscribe: (token: string) =>
    data(api.post<{ email: string; subscribed: boolean }>("/newsletter/unsubscribe", { token })),
  search: (q: string) => data(api.get<SearchResult>("/search", { params: { q } })),
};

/**
 * Loads once on mount. `undefined` while loading, `null` if it failed (callers
 * keep their static fallback).
 */
export function useApi<T>(load: () => Promise<T>): T | null | undefined {
  const [value, setValue] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    let current = true;
    load().then(
      (v) => current && setValue(v),
      () => current && setValue(null),
    );
    return () => {
      current = false;
    };
    // `load` is a module-level call; load once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return value;
}

/** Exposure tips (featured first), with Save toggling for the signed-in user. */
export function useTips() {
  const [tips, setTips] = useState<Tip[] | null | undefined>(undefined);
  useEffect(() => {
    let current = true;
    contentApi.tips().then(
      (t) => current && setTips(t),
      () => current && setTips(null),
    );
    return () => {
      current = false;
    };
  }, []);

  async function toggleSaved(tip: Tip) {
    const next = !tip.saved;
    const set = (saved: boolean) => setTips((all) => all?.map((t) => (t.id === tip.id ? { ...t, saved } : t)));
    set(next);
    try {
      await contentApi.saveTip(tip.id, next);
    } catch {
      set(!next);
    }
  }

  return { tips, toggleSaved };
}

export const TIP_CATEGORY_LABEL: Record<Tip["category"], string> = {
  at_work: "At work",
  at_night: "At night",
  on_the_move: "On the move",
};
