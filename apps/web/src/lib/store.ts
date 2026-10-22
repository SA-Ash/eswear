"use client";

import { createStore, setFlash, useFlash } from "./local-store";
import { type ColorId, type Inseam, type Size } from "./catalog";
import { authApi, type Me } from "./api/auth";
import { errorMessage } from "./api/client";
import { accountApi, uploadFile } from "./api/shop";
import { formatPhone, onSignedIn, onSignedOut } from "./shop";

// Server-synced shopping state lives in ./shop; re-exported so pages keep importing from here.
export {
  addToCart,
  addWishlistToCart,
  clearCart,
  moveToWishlist,
  notifyWhenBack,
  queueCoupon,
  refreshAddresses,
  refreshCart,
  refreshWishlist,
  removeAddress,
  removeFromWishlist,
  saveAddress,
  setCartQty,
  setCoupon,
  setDefaultAddress,
  setRefillAddress,
  setRefillFrequency,
  shareWishlist,
  toggleWishlist,
  useAddresses,
  useAddressesLoaded,
  useCart,
  useCartBootstrap,
  useCoupon,
  useWishlist,
  type Address,
  type CartItem,
  type WishlistItem,
} from "./shop";

/* ---------- Profile ---------- */

export type Profile = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  /** `YYYY-MM-DD`, or "" when not set. */
  dob: string;
  /** Default address, one line (derived from the address book). */
  address: string;
  memberSince: string;
  size: Size | null;
  inseam: Inseam | null;
  phonePocket: "left" | "right-front" | "back" | null;
  notifications: { refill: boolean; backInStock: boolean; journal: boolean };
  avatarUrl: string | null;
  emailVerified: boolean;
  hasPassword: boolean;
};

const EMPTY_PROFILE: Profile = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  dob: "",
  address: "",
  memberSince: "",
  size: null,
  inseam: null,
  phonePocket: null,
  notifications: { refill: true, backInStock: true, journal: false },
  avatarUrl: null,
  emailVerified: false,
  hasPassword: false,
};

const profileStore = createStore<Profile>("eswear.profile.v3", EMPTY_PROFILE);

export function useProfile() {
  return profileStore.useValue();
}

/** Changes some profile fields locally (until the next GET /me). */
export function updateProfile(patch: Partial<Profile>) {
  profileStore.set((p) => ({ ...p, ...patch }));
}

export function initials(p: Pick<Profile, "firstName" | "lastName">) {
  return `${p.firstName.charAt(0)}${p.lastName.charAt(0)}`.toUpperCase();
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pocketIn = { left: "left", right_front: "right-front", back: "back" } as const;
const pocketOut = { left: "left", "right-front": "right_front", back: "back" } as const;

function profileFrom(user: Me, prev: Profile): Profile {
  const since = new Date(user.createdAt);
  return {
    ...prev,
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email ?? "",
    phone: user.phone ? formatPhone(user.phone) : "",
    dob: user.dob ?? "",
    memberSince: `${MONTHS[since.getMonth()]} ${since.getFullYear()}`,
    size: (user.fit.size as Size | null) ?? null,
    inseam: (user.fit.inseam as Inseam | null) ?? null,
    phonePocket: user.fit.phoneCarry ? pocketIn[user.fit.phoneCarry] : null,
    notifications: {
      refill: user.notificationPrefs.refillReminders,
      backInStock: user.notificationPrefs.backInStock,
      journal: user.notificationPrefs.journal,
    },
    avatarUrl: user.avatarUrl,
    emailVerified: user.emailVerified,
    hasPassword: user.hasPassword,
  };
}

/**
 * Saves the profile form (name, email, date of birth, fit, notifications)
 * with only the calls whose fields changed. Resolves to an error message, or null.
 */
export async function saveProfile(next: Profile, prev: Profile): Promise<string | null> {
  try {
    let me: Me | undefined;
    const profile: Parameters<typeof accountApi.updateProfile>[0] = {};
    if (next.firstName !== prev.firstName) profile.firstName = next.firstName.trim();
    if (next.lastName !== prev.lastName) profile.lastName = next.lastName.trim();
    if (next.dob !== prev.dob) profile.dob = next.dob || null;
    if (next.email.trim() && next.email.trim() !== prev.email && !prev.emailVerified) profile.email = next.email.trim();
    if (Object.keys(profile).length) me = await accountApi.updateProfile(profile);
    if (next.size !== prev.size || next.inseam !== prev.inseam || next.phonePocket !== prev.phonePocket) {
      me = await accountApi.updateFit({
        size: next.size,
        inseam: next.inseam,
        phoneCarry: next.phonePocket ? pocketOut[next.phonePocket] : null,
      });
    }
    const n = next.notifications;
    const o = prev.notifications;
    if (n.refill !== o.refill || n.backInStock !== o.backInStock || n.journal !== o.journal) {
      me = await accountApi.updatePrefs({ refillReminders: n.refill, backInStock: n.backInStock, journal: n.journal });
    }
    if (me) setSignedIn(me);
    return null;
  } catch (err) {
    return errorMessage(err);
  }
}

/** Uploads a new profile photo; the resized version appears after a few seconds. */
export async function uploadAvatar(file: File): Promise<string | null> {
  try {
    const key = await uploadFile("avatar", file);
    await accountApi.updateProfile({ avatarKey: key });
    // The worker resizes it; poll /me briefly for the new URL.
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const me = await authApi.me();
      if (me.avatarUrl && me.avatarUrl !== profileStore.get().avatarUrl) {
        setSignedIn(me);
        break;
      }
    }
    return null;
  } catch (err) {
    return errorMessage(err);
  }
}

/* ---------- Refill Plan ---------- */

// The plan itself comes from the API (lib/refill). One pair in a box, as the
// box editor and summaries use it; `id` keeps edits traceable per pair.
export type BoxPair = { id: string; slug: string; color: ColorId; size: Size };

export { setFlash, useFlash };

/* ---------- Announcement bar ---------- */

const announcementStore = createStore<boolean>("eswear.announcementDismissed", false);

export function useAnnouncementDismissed() {
  return announcementStore.useValue();
}

export function dismissAnnouncement() {
  announcementStore.set(() => true);
}

/* ---------- Session (cookies from the API; see lib/api) ---------- */

// The real session lives in httpOnly cookies the page can't read. This store
// remembers who's signed in so the header renders right away; <SessionGuard />
// checks it against GET /v1/me on every page load.
type Session = { status: "loading" | "signedIn" | "signedOut"; user?: Me };

const sessionStore = createStore<Session>("eswear.session.v2", { status: "loading" });

export function useSession() {
  return sessionStore.useValue();
}

export function useSignedIn() {
  return sessionStore.useValue().status === "signedIn";
}

/** After log in / sign up / GET /me: remember the user and load their cart, wishlist and addresses. */
export function setSignedIn(user: Me) {
  sessionStore.set(() => ({ status: "signedIn", user }));
  profileStore.set((p) => profileFrom(user, p));
  void onSignedIn();
}

/** The session ended (expired or logged out elsewhere). */
export function setSignedOut() {
  const wasSignedIn = sessionStore.get().status !== "signedOut";
  sessionStore.set(() => ({ status: "signedOut" }));
  if (wasSignedIn) {
    profileStore.set(() => EMPTY_PROFILE);
    void onSignedOut();
  }
}

/** Logs out on the server (clears the cookies) and locally. */
export async function signOut() {
  setSignedOut();
  try {
    await authApi.logout();
  } catch {
    // Cookies may already be gone; signed out locally either way.
  }
}
