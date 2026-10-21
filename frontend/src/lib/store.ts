"use client";

import { useSyncExternalStore } from "react";
import { WASH_BAG, cartLineFor, type CartLine, type ColorId, type Inseam, type Size } from "./catalog";

// Tiny localStorage-backed store. The server (and first client render) sees
// `initial`, then the persisted value takes over after hydration.
function createStore<T>(key: string, initial: T) {
  let state = initial;
  let loaded = false;
  const listeners = new Set<() => void>();

  function load() {
    if (loaded || typeof window === "undefined") return;
    loaded = true;
    try {
      const raw = window.localStorage.getItem(key);
      if (raw) state = JSON.parse(raw) as T;
    } catch {
      // Storage unavailable (private mode etc.) — keep in-memory state.
    }
  }

  function set(update: (prev: T) => T) {
    load();
    state = update(state);
    try {
      window.localStorage.setItem(key, JSON.stringify(state));
    } catch {}
    listeners.forEach((l) => l());
  }

  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function useValue() {
    return useSyncExternalStore(
      subscribe,
      () => {
        load();
        return state;
      },
      () => initial,
    );
  }

  return { set, useValue };
}

/* ---------- Cart ---------- */

export type CartItem = CartLine & { qty: number };

// Demo contents so the cart/checkout match the designs out of the box.
const DEMO_CART: CartItem[] = [
  {
    ...cartLineFor("shield-boxer-brief", "black", "M", "refill", { refillPairs: 3 }),
    detail: 'Black, Graphite, Navy · 5" · M',
    qty: 1,
  },
  { ...WASH_BAG, qty: 1 },
];

const cartStore = createStore<CartItem[]>("eswear.cart.v3", DEMO_CART);

export function useCart() {
  const items = cartStore.useValue();
  const count = items.reduce((n, i) => n + i.qty, 0);
  const subtotal = items.reduce((n, i) => n + i.unitPrice * i.qty, 0);
  return { items, count, subtotal };
}

export function addToCart(item: Omit<CartItem, "qty">, qty = 1) {
  cartStore.set((items) => {
    const existing = items.find((i) => i.id === item.id);
    if (existing) {
      return items.map((i) =>
        i.id === item.id ? { ...i, qty: i.qty + qty } : i,
      );
    }
    return [...items, { ...item, qty }];
  });
}

export function setCartQty(id: string, qty: number) {
  cartStore.set((items) =>
    qty <= 0
      ? items.filter((i) => i.id !== id)
      : items.map((i) => (i.id === id ? { ...i, qty } : i)),
  );
}

export function clearCart() {
  cartStore.set(() => []);
}

/* ---------- Wishlist ---------- */

export type WishlistItem = { slug: string; color: ColorId; size: Size };

const DEMO_WISHLIST: WishlistItem[] = [
  { slug: "shield-boxer-brief", color: "navy", size: "M" },
  { slug: "shield-long-brief", color: "black", size: "L" },
  { slug: "shield-boxer-brief", color: "sand", size: "XXL" },
];

const wishlistStore = createStore<WishlistItem[]>(
  "eswear.wishlist",
  DEMO_WISHLIST,
);

const sameItem = (a: WishlistItem, b: WishlistItem) =>
  a.slug === b.slug && a.color === b.color && a.size === b.size;

export function useWishlist() {
  return wishlistStore.useValue();
}

export function toggleWishlist(item: WishlistItem) {
  wishlistStore.set((items) =>
    items.some((i) => sameItem(i, item))
      ? items.filter((i) => !sameItem(i, item))
      : [...items, item],
  );
}

export function removeFromWishlist(item: WishlistItem) {
  wishlistStore.set((items) => items.filter((i) => !sameItem(i, item)));
}

/* ---------- Profile ---------- */

export type Profile = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  dob: string;
  address: string;
  memberSince: string;
  size: Size;
  inseam: Inseam;
  phonePocket: "left" | "right-front" | "back";
  notifications: { refill: boolean; backInStock: boolean; journal: boolean };
};

// Demo account until auth is wired up.
const DEMO_PROFILE: Profile = {
  firstName: "Marcus",
  lastName: "Kade",
  email: "marcus.kade@email.com",
  phone: "+91 98765 43210",
  dob: "14 / 03 / 1990",
  address: "FNO 303, Fortune Greenview Apartments, Hyderabad",
  memberSince: "Aug 2025",
  size: "M",
  inseam: 5,
  phonePocket: "right-front",
  notifications: { refill: true, backInStock: true, journal: false },
};

const profileStore = createStore<Profile>("eswear.profile.v2", DEMO_PROFILE);

export function useProfile() {
  return profileStore.useValue();
}

export function saveProfile(profile: Profile) {
  profileStore.set(() => profile);
}

export function initials(p: Pick<Profile, "firstName" | "lastName">) {
  return `${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toUpperCase();
}

/* ---------- Refill Plan ---------- */

// One pair in the Refill Plan box. `id` keeps edits traceable per pair.
export type BoxPair = { id: string; slug: string; color: ColorId; size: Size };

export type RefillPlan = {
  box: BoxPair[];
  lastShip: string;
  nextShip: string;
  everyMonths: number;
  // Set when the customer ships a box early with "Ship now".
  shipment?: { orderId: string; shippedOn: string; arrivesFrom: string; arrivesTo: string };
  status?: "active" | "paused" | "cancelled";
  pausedUntil?: string;
  // Future ship dates the customer chose to skip (beyond the next box).
  skipped?: string[];
};

const refillStore = createStore<RefillPlan>("eswear.refill.v2", {
  box: [
    { id: "p1", slug: "shield-boxer-brief", color: "black", size: "M" },
    { id: "p2", slug: "shield-boxer-brief", color: "graphite", size: "M" },
    { id: "p3", slug: "shield-boxer-brief", color: "navy", size: "M" },
  ],
  lastShip: "2026-07-14",
  nextShip: "2026-11-14",
  everyMonths: 4,
});

export function useRefillPlan() {
  return refillStore.useValue();
}

export function updateRefillPlan(update: (prev: RefillPlan) => RefillPlan) {
  refillStore.set(update);
}

/* ---------- Addresses ---------- */

export type Address = {
  id: string;
  label: string;
  name: string;
  street: string;
  area: string;
  city: string;
  state: string;
  pin: string;
  phone: string;
  isDefault: boolean;
  refillBox: boolean;
};

const DEMO_ADDRESSES: Address[] = [
  {
    id: "home",
    label: "Home",
    name: "Marcus Kade",
    street: "FNO 303, Fortune Greenview Apartments",
    area: "Military Dairy Farm Rd, Mythri Nagar, Old Bowenpally",
    city: "Hyderabad",
    state: "Telangana",
    pin: "500011",
    phone: "+91 98765 43210",
    isDefault: true,
    refillBox: false,
  },
  {
    id: "office",
    label: "Office",
    name: "Marcus Kade",
    street: "Floor 6, Cyber Towers",
    area: "Hitech City Rd, Madhapur",
    city: "Hyderabad",
    state: "Telangana",
    pin: "500081",
    phone: "+91 98765 43210",
    isDefault: false,
    refillBox: true,
  },
  {
    id: "parents",
    label: "Parents",
    name: "R. Kade",
    street: "42, 2nd Cross",
    area: "Jayanagar 4th Block",
    city: "Bengaluru",
    state: "Karnataka",
    pin: "560011",
    phone: "+91 98450 12345",
    isDefault: false,
    refillBox: false,
  },
];

const addressStore = createStore<Address[]>("eswear.addresses.v2", DEMO_ADDRESSES);

export function useAddresses() {
  return addressStore.useValue();
}

export function saveAddress(address: Address) {
  addressStore.set((items) =>
    items.some((a) => a.id === address.id)
      ? items.map((a) => (a.id === address.id ? address : a))
      : [...items, { ...address, isDefault: items.length === 0 }],
  );
}

export function setDefaultAddress(id: string) {
  addressStore.set((items) => items.map((a) => ({ ...a, isDefault: a.id === id })));
}

export function removeAddress(id: string) {
  addressStore.set((items) => {
    const rest = items.filter((a) => a.id !== id);
    // Keep exactly one default once the old default is gone.
    if (rest.length && !rest.some((a) => a.isDefault)) rest[0] = { ...rest[0], isDefault: true };
    return rest;
  });
}

/* ---------- Payment cards ---------- */

export type Card = {
  id: string;
  brand: "Visa" | "Mastercard" | "Amex" | "Card";
  last4: string;
  name: string;
  expiry: string;
  isDefault: boolean;
};

const DEMO_CARDS: Card[] = [
  { id: "visa-4821", brand: "Visa", last4: "4821", name: "Marcus Kade", expiry: "08/28", isDefault: true },
  { id: "mc-0937", brand: "Mastercard", last4: "0937", name: "Marcus Kade", expiry: "02/27", isDefault: false },
];

const cardStore = createStore<Card[]>("eswear.cards", DEMO_CARDS);

export function useCards() {
  return cardStore.useValue();
}

export function saveCard(card: Card) {
  cardStore.set((items) =>
    items.some((c) => c.id === card.id)
      ? items.map((c) => (c.id === card.id ? card : c))
      : [...items, { ...card, isDefault: items.length === 0 }],
  );
}

export function setDefaultCard(id: string) {
  cardStore.set((items) => items.map((c) => ({ ...c, isDefault: c.id === id })));
}

export function removeCard(id: string) {
  cardStore.set((items) => {
    const rest = items.filter((c) => c.id !== id);
    if (rest.length && !rest.some((c) => c.isDefault)) rest[0] = { ...rest[0], isDefault: true };
    return rest;
  });
}

/* ---------- Saved tips ---------- */

const savedTipsStore = createStore<string[]>("eswear.savedTips", ["speaker", "one-bar", "airplane"]);

export function useSavedTips() {
  return savedTipsStore.useValue();
}

export function toggleSavedTip(id: string) {
  savedTipsStore.set((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));
}

/* ---------- Coupon (shared by cart and checkout) ---------- */

const couponStore = createStore<string | null>("eswear.coupon", null);

export function useCoupon() {
  return couponStore.useValue();
}

export function setCoupon(code: string | null) {
  couponStore.set(() => code);
}

/* ---------- Last placed order (for the confirmation page) ---------- */

export type PlacedOrder = {
  id: string;
  placedAt: string;
  items: CartItem[];
  coupon: string | null;
  shipping: "standard" | "express";
  cod: boolean;
  contact: { name: string; email: string; phone: string };
  address: string;
  delivery: string;
  payment: string;
  paymentRef: string;
};

const lastOrderStore = createStore<PlacedOrder | null>("eswear.lastOrder", null);

export function useLastOrder() {
  return lastOrderStore.useValue();
}

export function saveLastOrder(order: PlacedOrder) {
  lastOrderStore.set(() => order);
}

/* ---------- One-off flash message (e.g. "Box updated") ---------- */

const flashStore = createStore<string | null>("eswear.flash", null);

export function useFlash() {
  return flashStore.useValue();
}

export function setFlash(message: string | null) {
  flashStore.set(() => message);
}

/* ---------- Announcement bar ---------- */

const announcementStore = createStore<boolean>("eswear.announcementDismissed", false);

export function useAnnouncementDismissed() {
  return announcementStore.useValue();
}

export function dismissAnnouncement() {
  announcementStore.set(() => true);
}

/* ---------- Session (demo auth until the backend exists) ---------- */

const sessionStore = createStore<{ signedIn: boolean }>("eswear.session", { signedIn: true });

export function useSignedIn() {
  return sessionStore.useValue().signedIn;
}

export function signIn() {
  sessionStore.set(() => ({ signedIn: true }));
}

export function signOut() {
  sessionStore.set(() => ({ signedIn: false }));
}

/* ---------- Reviews (stored locally until there's a reviews API) ---------- */

export type Fit = "Runs small" | "True to size" | "Runs large";

export type Review = {
  id: string;
  rating: number;
  title: string;
  body: string;
  name: string;
  city: string;
  slug: string;
  color: ColorId;
  size: Size;
  fit: Fit;
  verified: boolean;
  createdAt: string;
  // Small JPEG data URLs, resized in the browser before saving.
  photos?: string[];
  helpful?: number;
};

const reviewStore = createStore<Review[]>("eswear.reviews", []);

export function useReviews() {
  return reviewStore.useValue();
}

// Ids of reviews written in this browser, so their author can delete them.
// (With accounts on a backend this becomes "reviews owned by the user".)
const myReviewsStore = createStore<string[]>("eswear.myReviews", []);

export function useMyReviewIds() {
  return myReviewsStore.useValue();
}

export function addReview(review: Review) {
  reviewStore.set((all) => [review, ...all]);
  myReviewsStore.set((ids) => [...ids, review.id]);
}

export function deleteReview(id: string) {
  reviewStore.set((all) => all.filter((r) => r.id !== id));
  myReviewsStore.set((ids) => ids.filter((i) => i !== id));
  reviewVotesStore.set((v) => ({
    helpful: v.helpful.filter((i) => i !== id),
    reported: v.reported.filter((i) => i !== id),
  }));
}

// Ids of reviews this browser marked helpful / reported, so each person votes once.
const reviewVotesStore = createStore<{ helpful: string[]; reported: string[] }>("eswear.reviewVotes", {
  helpful: [],
  reported: [],
});

export function useReviewVotes() {
  return reviewVotesStore.useValue();
}

export function markHelpful(id: string) {
  reviewVotesStore.set((v) => (v.helpful.includes(id) ? v : { ...v, helpful: [...v.helpful, id] }));
  reviewStore.set((all) => all.map((r) => (r.id === id ? { ...r, helpful: (r.helpful ?? 0) + 1 } : r)));
}

export function reportReview(id: string) {
  reviewVotesStore.set((v) => (v.reported.includes(id) ? v : { ...v, reported: [...v.reported, id] }));
}

// Home page "top" reviews: best rated, then most helpful, then newest.
export function topReviews(reviews: Review[], limit: number) {
  return [...reviews]
    .sort(
      (a, b) =>
        b.rating - a.rating || (b.helpful ?? 0) - (a.helpful ?? 0) || b.createdAt.localeCompare(a.createdAt),
    )
    .slice(0, limit);
}

export function averageRating(reviews: Review[]) {
  if (!reviews.length) return 0;
  return Math.round((reviews.reduce((n, r) => n + r.rating, 0) / reviews.length) * 10) / 10;
}
