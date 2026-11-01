"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { Page, ReviewFit, ReviewInput, ReviewSummary, ReviewView } from "@eswear/shared";
import { api } from "./api/client";
import { uploadFile } from "./api/shop";
import { useSignedIn } from "./store";

// Reviews (T17, apps/server/src/modules/reviews). Lists show approved reviews
// only; a new or edited review is pending until it's checked.

export type { ReviewSummary, ReviewView };
export type ReviewSort = "recent" | "helpful" | "highest" | "lowest";
export type ReviewQuery = {
  product?: string;
  rating?: number;
  size?: string;
  inseam?: number;
  photos?: boolean;
  sort?: ReviewSort;
  page?: number;
};

const data = <T>(p: Promise<{ data: T }>) => p.then((r) => r.data);

export const reviewsApi = {
  list: (q: ReviewQuery) => data(api.get<Page<ReviewView>>("/reviews", { params: q })),
  summary: (product?: string) => data(api.get<ReviewSummary>("/reviews/summary", { params: { product } })),
  top: () => data(api.get<{ items: ReviewView[] }>("/reviews/top")).then((r) => r.items),
  mine: () => data(api.get<{ items: ReviewView[] }>("/me/reviews")).then((r) => r.items),
  submit: (input: ReviewInput) => data(api.post<ReviewView>("/reviews", input)),
  helpful: (id: string) => data(api.post<{ helpfulCount: number }>(`/reviews/${id}/helpful`)),
  report: (id: string) => data(api.post<{ reported: true }>(`/reviews/${id}/report`, { reason: "other" })),
  remove: (id: string) => api.delete(`/me/reviews/${id}`).then(() => undefined),
};

export const FIT_LABEL: Record<ReviewFit, string> = {
  small: "Runs small",
  true: "True to size",
  large: "Runs large",
};

/** Uploads the photos (presign → PUT) and returns their keys for `photoKeys`. */
export const uploadReviewPhotos = (files: File[]) =>
  Promise.all(files.map((f) => uploadFile("review_photo", f)));

/* ---------- Hooks ---------- */

// Bumped after a submit / delete / vote so every list on the page reloads.
let version = 0;
const listeners = new Set<() => void>();
export function reloadReviews() {
  version += 1;
  listeners.forEach((l) => l());
}
function useVersion() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
    () => 0,
  );
}

/**
 * Loads `key` with `load`; `undefined` while loading (or when `key` is null).
 * The last value stays shown while a reload for the same key is in flight.
 */
function useLoad<T>(key: string | null, load: () => Promise<T>): { value: T | undefined; error: boolean } {
  const v = useVersion();
  const [state, setState] = useState<{ key: string; value?: T; error: boolean } | null>(null);
  useEffect(() => {
    if (key === null) return;
    let current = true;
    load().then(
      (value) => current && setState({ key, value, error: false }),
      () => current && setState((s) => ({ key, value: s?.key === key ? s.value : undefined, error: true })),
    );
    return () => {
      current = false;
    };
    // `load` is recreated every render; `key` captures what it fetches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, v]);
  return state && state.key === key
    ? { value: state.value, error: state.error }
    : { value: undefined, error: false };
}

export function useReviewSummary(product?: string) {
  return useLoad(`summary:${product ?? ""}`, () => reviewsApi.summary(product)).value;
}

/** Undefined while loading. A failed load counts as "no reviews", so the section
 *  offers "Write a review" instead of showing placeholder cards forever. */
export function useTopReviews() {
  const { value, error } = useLoad("top", reviewsApi.top);
  return value ?? (error ? [] : undefined);
}

export function useReviewPage(q: ReviewQuery) {
  return useLoad(`list:${JSON.stringify(q)}`, () => reviewsApi.list(q));
}

/** Your reviews, including pending ones (empty when signed out). */
export function useMyReviews(): ReviewView[] {
  const signedIn = useSignedIn();
  return useLoad(signedIn ? "mine" : null, reviewsApi.mine).value ?? [];
}

/** "/login?next=…" back to the current page. Browser only (call it in an event handler). */
export function loginHref() {
  return `/login?${new URLSearchParams({ next: window.location.pathname + window.location.search })}`;
}
