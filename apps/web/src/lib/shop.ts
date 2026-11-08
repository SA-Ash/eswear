"use client";

import { useEffect } from "react";
import {
  accessorySku,
  type Address as ApiAddress,
  type AddressInput,
  type Cart,
  type PurchaseType,
  type Quote,
  type QuoteLine,
  type WishlistItemView,
} from "@eswear/shared";
import { errorMessage, toApiError } from "./api/client";
import { addressesApi, cartApi, catalogApi, wishlistApi } from "./api/shop";
import { WASH_BAG, packColorsFor, skuFor, type CartLine, type ColorId, type Size } from "./catalog";
import { clearCheckoutDraft } from "./checkout-draft";
import { invalidateLiveCatalog } from "./live";
import { changePlan, refillApi, useCachedRefillPlan } from "./refill";
import { createStore, setFlash } from "./local-store";

// Cart, wishlist, coupon and address book.
//
// Signed in: the server is the source of truth (GET /cart, /me/wishlist,
// /me/addresses); every change goes to the API and the response replaces the
// cached copy. Signed out: cart and wishlist live in localStorage and are
// priced by POST /pricing/quote; they're merged into the account on login.
// Prices always come from the API's quote, never from local math.

export const WASH_BAG_SKU = accessorySku("WASHBAG");

let signedIn = false;

/* ---------- Cart ---------- */

export type CartItem = CartLine & {
  qty: number;
  /** Server cart item id (signed in). */
  serverId?: string;
  /** Always set on cart items; optional so catalog/demo order lines can be passed to addToCart. */
  purchaseType?: PurchaseType;
  picks?: string[];
  refillFrequencyMonths?: number | null;
  /** Server badge, e.g. "40% OFF + 15% REFILL". */
  badge?: string | null;
};

type Frequency = 2 | 3 | 4 | 6;

/** What a guest's cart stores (no prices: those come from the quote). */
type GuestLine = { purchaseType: PurchaseType; picks: string[]; qty: number; refillFrequencyMonths?: Frequency };

const guestCartStore = createStore<GuestLine[]>("eswear.guestCart.v1", []);
const guestCouponStore = createStore<string | null>("eswear.coupon", null);
/** A coupon to apply once the signed-in cart has items (e.g. WELCOME10 right after sign-up). */
const pendingCouponStore = createStore<string | null>("eswear.pendingCoupon", null);

type CartState = { status: "idle" | "loading" | "ready" | "error"; quote: Quote | null; cart: Cart | null };
const cartState = createStore<CartState>("eswear.cartState", { status: "idle", quote: null, cart: null }, { persist: false });

const sameLine = (a: GuestLine, b: { purchaseType?: PurchaseType; picks?: string[]; refillFrequencyMonths?: number | null }) =>
  a.purchaseType === b.purchaseType &&
  [...a.picks].sort().join() === [...(b.picks ?? [])].sort().join() &&
  (a.purchaseType !== "refill" || (a.refillFrequencyMonths ?? 4) === (b.refillFrequencyMonths ?? 4));

/** Same ids the static catalog uses (`cartLineFor`), so cards can find "their" line. */
function lineIdFor(line: QuoteLine, serverId?: string): string {
  if (line.slug === "wash-bag") return WASH_BAG.id;
  const [first] = line.picks;
  const uniform = line.picks.every((p) => p.sku === first!.sku);
  // A 3-pack: one of each colour in one size.
  if (
    line.purchaseType === "pack3" &&
    new Set(line.picks.map((p) => p.color)).size === line.picks.length &&
    line.picks.every((p) => p.size === first!.size)
  ) {
    return `${line.slug}-3pack/${first!.size}`;
  }
  if (!uniform) return `mixed:${serverId ?? line.picks.map((p) => p.sku).join("+")}`;
  const { color, size } = first!;
  if (line.purchaseType === "pack3") return `${line.slug}-3pack/${color}/${size}`;
  if (line.purchaseType === "refill") {
    return line.pairs === 3 ? `${line.slug}-3pack/refill/${color}/${size}` : `${line.slug}/${color}/${size}/refill`;
  }
  return `${line.slug}/${color}/${size}/one-time`;
}

function toCartItem(line: QuoteLine, meta: { serverId?: string; refillFrequencyMonths?: number | null }): CartItem {
  const first = line.picks[0]!;
  const rupees = (p: number) => p / 100;
  const frequency = meta.refillFrequencyMonths ?? 4;
  const isBag = line.slug === "wash-bag";
  const id = lineIdFor(line, meta.serverId);
  return {
    id,
    serverId: meta.serverId,
    title: line.title,
    detail: isBag ? WASH_BAG.detail : line.detail,
    note: line.purchaseType === "refill" ? `Refill Plan · every ${frequency} months` : undefined,
    href: isBag
      ? undefined
      : id === `${line.slug}-3pack/${first.size}`
        ? `/shop/${line.slug}?pack=3-pack&size=${first.size}`
        : `/shop/${line.slug}?color=${first.color}`,
    unitPrice: rupees(line.unit.price),
    mrp: rupees(line.unit.mrp),
    saleOff: rupees(line.unit.saleOff),
    planOff: rupees(line.unit.planOff),
    discount: line.purchaseType === "refill" ? "refill" : line.purchaseType === "pack3" ? "3-pack" : undefined,
    variant: isBag ? undefined : { slug: line.slug, color: first.color as ColorId, size: first.size as Size },
    qty: line.qty,
    purchaseType: line.purchaseType,
    picks: line.picks.map((p) => p.sku),
    refillFrequencyMonths: line.purchaseType === "refill" ? frequency : null,
    badge: line.badge,
  };
}

function itemsFrom(state: CartState, guest: GuestLine[]): CartItem[] {
  if (!state.quote) return [];
  if (state.cart) {
    return state.quote.lines.map((l) =>
      toCartItem(l, { serverId: l.id ?? undefined, refillFrequencyMonths: state.cart!.items.find((i) => i.id === l.id)?.refillFrequencyMonths }),
    );
  }
  return state.quote.lines.map((l) => toCartItem(l, { refillFrequencyMonths: guest[Number(l.id)]?.refillFrequencyMonths }));
}

export function useCart() {
  const state = cartState.useValue();
  const guest = guestCartStore.useValue();
  const items = itemsFrom(state, guest);
  return {
    items,
    count: state.cart ? state.cart.count : guest.reduce((n, l) => n + l.qty, 0),
    subtotal: items.reduce((n, i) => n + i.unitPrice * i.qty, 0),
    quote: state.quote,
    warnings: state.cart?.warnings ?? [],
    loading: state.status === "loading" && !state.quote,
  };
}

function setCart(cart: Cart) {
  cartState.set(() => ({ status: "ready", quote: cart.quote, cart }));
}

/** Reloads the signed-in cart, or re-prices the guest cart. */
export async function refreshCart(): Promise<void> {
  cartState.set((s) => ({ ...s, status: "loading" }));
  try {
    if (signedIn) {
      const cart = await cartApi.get();
      if (!signedIn) return; // signed out meanwhile
      setCart(cart);
      await applyPendingCoupon();
    } else {
      const lines = guestCartStore.get();
      const quote = await catalogApi.quote({
        lines: lines.map((l, i) => ({ id: String(i), purchaseType: l.purchaseType, picks: l.picks, qty: l.qty })),
        couponCode: guestCouponStore.get() ?? undefined,
      });
      if (signedIn) return; // the session check finished first; the account cart wins
      cartState.set(() => ({ status: "ready", quote, cart: null }));
    }
  } catch (err) {
    cartState.set((s) => ({ ...s, status: "error" }));
    // A guest line for something discontinued: drop it rather than break the cart.
    if (!signedIn && toApiError(err).code === "VARIANT_UNAVAILABLE") {
      guestCartStore.set(() => []);
      setFlash("An item in your cart is no longer available and was removed.");
    }
  }
}

/** Turns a catalog line (`cartLineFor`) or an existing cart item into what the API takes. */
function purchaseOf(
  item: Omit<CartLine, "qty"> & Partial<Pick<CartItem, "purchaseType" | "picks" | "refillFrequencyMonths">>,
): { purchaseType: PurchaseType; picks: string[]; refillFrequencyMonths?: Frequency } {
  if (item.purchaseType && item.picks?.length) {
    const f = item.refillFrequencyMonths;
    return { purchaseType: item.purchaseType, picks: item.picks, refillFrequencyMonths: item.purchaseType === "refill" && f ? (f as Frequency) : undefined };
  }
  if (item.id === WASH_BAG.id) return { purchaseType: "single" as const, picks: [WASH_BAG_SKU] };
  const v = item.variant!;
  const sku = skuFor(v.slug, v.color, v.size);
  const threePairs = item.id.includes("-3pack");
  const purchaseType: PurchaseType = item.discount === "refill" ? "refill" : item.discount === "3-pack" ? "pack3" : "single";
  if (purchaseType === "pack3") return { purchaseType, picks: packColorsFor(v.slug).map((c) => skuFor(v.slug, c, v.size)) };
  return { purchaseType, picks: threePairs ? [sku, sku, sku] : [sku] };
}

/** Adds to the cart. Problems (out of stock, limits) show as a flash message. Resolves to false on failure. */
export async function addToCart(item: Omit<CartItem, "qty"> & { qty?: number }, qty = 1): Promise<boolean> {
  const p = purchaseOf(item);
  try {
    if (signedIn) {
      setCart(await cartApi.add({ ...p, qty }));
      await applyPendingCoupon();
    } else {
      guestCartStore.set((lines) =>
        lines.some((l) => sameLine(l, p))
          ? lines.map((l) => (sameLine(l, p) ? { ...l, qty: Math.min(10, l.qty + qty) } : l))
          : [...lines, { ...p, qty }],
      );
      await refreshCart();
    }
    return true;
  } catch (err) {
    setFlash(errorMessage(err));
    return false;
  }
}

function findItem(id: string): CartItem | undefined {
  return itemsFrom(cartState.get(), guestCartStore.get()).find((i) => i.id === id || i.serverId === id);
}

/** Sets a line's quantity; 0 removes it. */
export async function setCartQty(id: string, qty: number): Promise<void> {
  const item = findItem(id);
  if (!item) return;
  try {
    if (signedIn && item.serverId) {
      setCart(qty <= 0 ? await cartApi.remove(item.serverId) : await cartApi.update(item.serverId, { qty }));
    } else {
      guestCartStore.set((lines) =>
        qty <= 0 ? lines.filter((l) => !sameLine(l, item)) : lines.map((l) => (sameLine(l, item) ? { ...l, qty } : l)),
      );
      await refreshCart();
    }
  } catch (err) {
    setFlash(errorMessage(err));
  }
}

export async function setRefillFrequency(id: string, months: Frequency): Promise<void> {
  const item = findItem(id);
  if (!item) return;
  try {
    if (signedIn && item.serverId) setCart(await cartApi.update(item.serverId, { refillFrequencyMonths: months }));
    else {
      guestCartStore.set((lines) => lines.map((l) => (sameLine(l, item) ? { ...l, refillFrequencyMonths: months } : l)));
      await refreshCart();
    }
  } catch (err) {
    setFlash(errorMessage(err));
  }
}

/** Saves the item's pairs to the wishlist and takes it out of the cart. */
export async function moveToWishlist(id: string): Promise<void> {
  const item = findItem(id);
  if (!item) return;
  try {
    if (signedIn && item.serverId) {
      setCart(await cartApi.moveToWishlist(item.serverId));
      await refreshWishlist();
    } else {
      if (item.variant && !guestWishlistStore.get().some((w) => sameWish(w, item.variant!))) {
        guestWishlistStore.set((ws) => [...ws, item.variant!]);
      }
      await setCartQty(id, 0);
    }
  } catch (err) {
    setFlash(errorMessage(err));
  }
}

/** Empties the cart (used after placing an order until checkout runs on the server, T12). */
export async function clearCart(): Promise<void> {
  if (signedIn) {
    const cart = cartState.get().cart;
    for (const i of cart?.items ?? []) await cartApi.remove(i.id).catch(() => undefined);
    await cartApi.removeCoupon().catch(() => undefined);
    invalidateLiveCatalog();
  } else {
    guestCartStore.set(() => []);
    guestCouponStore.set(() => null);
  }
  await refreshCart();
}

/* ---------- Coupon ---------- */

export function useCoupon(): string | null {
  const state = cartState.useValue();
  const guest = guestCouponStore.useValue();
  return state.cart ? state.cart.couponCode : state.quote?.coupon?.code ?? guest;
}

/** Applies (or with `null` removes) a coupon. Resolves to an error message, or null when it worked. */
export async function setCoupon(code: string | null): Promise<string | null> {
  try {
    if (signedIn) {
      if (code) setCart(await cartApi.setCoupon(code));
      else setCart(await cartApi.removeCoupon());
      return null;
    }
    guestCouponStore.set(() => code?.toUpperCase() ?? null);
    await refreshCart();
    const err = cartState.get().quote?.couponError;
    if (code && err) {
      guestCouponStore.set(() => null);
      await refreshCart();
      return err.message;
    }
    return null;
  } catch (err) {
    return errorMessage(err);
  }
}

/** Remembers a coupon to apply as soon as the signed-in cart has something in it. */
export function queueCoupon(code: string) {
  pendingCouponStore.set(() => code);
  if (signedIn) void applyPendingCoupon();
}

async function applyPendingCoupon() {
  const code = pendingCouponStore.get();
  const cart = cartState.get().cart;
  if (!code || !cart || cart.couponCode || !cart.items.length) return;
  pendingCouponStore.set(() => null);
  try {
    setCart(await cartApi.setCoupon(code));
  } catch {
    // Not applicable to this cart; the customer can still type another code.
  }
}

/* ---------- Wishlist ---------- */

export type WishlistItem = {
  slug: string;
  color: ColorId;
  size: Size;
  /** Signed in: the saved item's id, live stock and price from the API. */
  id?: string;
  sku?: string;
  notifyOnRestock?: boolean;
  stock?: WishlistItemView["stock"];
  /** "Only 9 left" / "back Nov 6". */
  left?: number | null;
  restockEta?: string | null;
  price?: WishlistItemView["price"];
};

const guestWishlistStore = createStore<WishlistItem[]>("eswear.wishlist.v2", []);
const serverWishlistStore = createStore<WishlistItem[] | null>("eswear.serverWishlist", null, { persist: false });

const sameWish = (a: Pick<WishlistItem, "slug" | "color" | "size">, b: Pick<WishlistItem, "slug" | "color" | "size">) =>
  a.slug === b.slug && a.color === b.color && a.size === b.size;

const fromView = (w: WishlistItemView): WishlistItem => ({
  slug: w.slug,
  color: w.color as ColorId,
  size: w.size as Size,
  id: w.id,
  sku: w.sku,
  notifyOnRestock: w.notifyOnRestock,
  stock: w.stock,
  left: w.left,
  restockEta: w.restockEta,
  price: w.price,
});

const skuOf = (w: Pick<WishlistItem, "slug" | "color" | "size">) => skuFor(w.slug, w.color, w.size);

export function useWishlist(): WishlistItem[] {
  const server = serverWishlistStore.useValue();
  const guest = guestWishlistStore.useValue();
  return server ?? guest;
}

export async function refreshWishlist(): Promise<void> {
  if (!signedIn) return;
  try {
    const items = await wishlistApi.list();
    serverWishlistStore.set(() => items.filter((w) => w.slug !== "wash-bag").map(fromView));
  } catch {
    // Keep whatever we had.
  }
}

// Signed-in toggles: each click flips the heart at once (what the customer
// wants), and one sync per item at a time brings the server in line with the
// latest click. Rapid clicks never add the same item twice.
const wishWanted = new Map<string, boolean>();
const wishSyncing = new Set<string>();
const wishKey = (i: Pick<WishlistItem, "slug" | "color" | "size">) => `${i.slug}/${i.color}/${i.size}`;

export async function toggleWishlist(item: Pick<WishlistItem, "slug" | "color" | "size">): Promise<void> {
  if (!signedIn) {
    guestWishlistStore.set((ws) => (ws.some((w) => sameWish(w, item)) ? ws.filter((w) => !sameWish(w, item)) : [...ws, item]));
    return;
  }
  const key = wishKey(item);
  const shown = serverWishlistStore.get()?.find((w) => sameWish(w, item));
  const want = !(wishWanted.get(key) ?? !!shown);
  wishWanted.set(key, want);
  serverWishlistStore.set((ws) =>
    want ? (ws?.some((w) => sameWish(w, item)) ? ws : [...(ws ?? []), item]) : (ws?.filter((w) => !sameWish(w, item)) ?? null),
  );
  if (wishSyncing.has(key)) return; // the running sync picks up the new wish
  wishSyncing.add(key);
  // The server's copy (its id), as of before this click.
  let serverId: string | null = shown?.id ?? null;
  try {
    while (wishWanted.get(key) !== (serverId !== null)) {
      if (wishWanted.get(key)) serverId = (await wishlistApi.add(skuOf(item))).id;
      else {
        await wishlistApi.remove(serverId!);
        serverId = null;
      }
    }
  } catch (err) {
    setFlash(errorMessage(err));
  } finally {
    wishSyncing.delete(key);
    wishWanted.delete(key);
  }
  // Reload once nothing else is mid-sync, so other hearts don't flicker back.
  if (wishSyncing.size === 0) await refreshWishlist();
}

export async function removeFromWishlist(item: WishlistItem): Promise<void> {
  const saved = signedIn ? serverWishlistStore.get()?.some((w) => sameWish(w, item)) : guestWishlistStore.get().some((w) => sameWish(w, item));
  if (saved) await toggleWishlist(item);
}

/** "Notify me" for an out-of-stock saved size (signed in only; guests are asked to log in). */
export async function notifyWhenBack(item: WishlistItem): Promise<boolean> {
  if (!signedIn || !item.id) return false;
  try {
    const updated = await wishlistApi.notify(item.id, true);
    serverWishlistStore.set((ws) => ws?.map((w) => (w.id === updated.id ? fromView(updated) : w)) ?? null);
    return true;
  } catch (err) {
    setFlash(errorMessage(err));
    return false;
  }
}

/** Adds every in-stock saved item to the cart (one-time, one each). Returns how many were added. */
export async function addWishlistToCart(): Promise<number> {
  if (signedIn) {
    try {
      const res = await wishlistApi.addAllToCart();
      await refreshCart();
      if (res.skipped.length) setFlash(`${res.skipped.length} item${res.skipped.length === 1 ? " was" : "s were"} out of stock and not added.`);
      return res.added.length;
    } catch (err) {
      setFlash(errorMessage(err));
      return 0;
    }
  }
  let added = 0;
  for (const w of guestWishlistStore.get()) {
    const sku = skuOf(w);
    if (await addToCart({ id: `${w.slug}/${w.color}/${w.size}/one-time`, title: "", detail: "", unitPrice: 0, purchaseType: "single", picks: [sku] })) added++;
  }
  return added;
}

/** Read-only link to the saved list (signed in). */
export async function shareWishlist(): Promise<string | null> {
  if (!signedIn) return null;
  try {
    const { token } = await wishlistApi.share();
    return `${window.location.origin}/wishlists/shared?token=${encodeURIComponent(token)}`;
  } catch (err) {
    setFlash(errorMessage(err));
    return null;
  }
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
  /** Where the Refill box ships (Refill Plan is still local until T15). */
  refillBox: boolean;
  location?: { lat: number; lng: number } | null;
  placeId?: string | null;
};

const addressesStore = createStore<ApiAddress[] | null>("eswear.serverAddresses", null, { persist: false });
const LABEL_OUT: Record<string, string> = { home: "Home", work: "Work", other: "Other" };
const labelIn = (label: string): "home" | "work" | "other" => {
  const l = label.trim().toLowerCase();
  return l === "home" ? "home" : l === "work" || l === "office" ? "work" : "other";
};
export const formatPhone = (e164: string) =>
  e164.startsWith("+91") && e164.length === 13 ? `+91 ${e164.slice(3, 8)} ${e164.slice(8)}` : e164;

export function useAddresses(): Address[] {
  const list = addressesStore.useValue();
  const refill = useCachedRefillPlan();
  // The Refill box ships to the plan's address (T15).
  const refillId = refill.status === "ready" ? refill.plan.shippingAddress.addressId : null;
  return (list ?? []).map((a) => ({
    id: a.id,
    label: LABEL_OUT[a.label] ?? "Other",
    name: a.name,
    street: a.line1,
    area: a.line2,
    city: a.city,
    state: a.state,
    pin: a.pin,
    phone: formatPhone(a.phone),
    isDefault: a.isDefault,
    refillBox: a.id === refillId,
    location: a.location,
    placeId: a.placeId,
  }));
}

/** True once the signed-in address book has loaded. */
export const useAddressesLoaded = () => addressesStore.useValue() !== null;

export async function refreshAddresses(): Promise<void> {
  if (!signedIn) return;
  try {
    const items = await addressesApi.list();
    addressesStore.set(() => items);
  } catch {
    // Keep the old list; if there was none yet, settle on an empty one so
    // screens waiting for the address book (checkout) don't wait forever.
    addressesStore.set((prev) => prev ?? []);
  }
}

const isServerId = (id: string) => /^[0-9a-f]{24}$/.test(id);

function toInput(a: Address): AddressInput {
  return {
    label: labelIn(a.label),
    name: a.name.trim(),
    phone: a.phone,
    line1: a.street.trim(),
    line2: a.area.trim(),
    city: a.city.trim(),
    state: a.state as AddressInput["state"],
    pin: a.pin.trim(),
    ...(a.location ? { location: a.location } : {}),
    ...(a.placeId ? { placeId: a.placeId } : {}),
  };
}

/** Creates (unknown id) or updates an address. Resolves to field errors / a message, or null on success. */
export async function saveAddress(a: Address & { isDefault?: boolean }): Promise<{ message: string; fields: Record<string, string> } | null> {
  try {
    const input = toInput(a);
    const saved = isServerId(a.id)
      ? await addressesApi.update(a.id, { ...input, ...(a.isDefault ? { isDefault: true } : {}) })
      : await addressesApi.create({ ...input, isDefault: a.isDefault || undefined });
    if (a.refillBox) await setRefillAddress(saved.id);
    await refreshAddresses();
    return null;
  } catch (err) {
    const e = toApiError(err);
    // Server field names → the form's.
    const map: Record<string, string> = { line1: "street", line2: "area" };
    const fields = Object.fromEntries(Object.entries(e.fields).map(([k, v]) => [map[k] ?? k, v]));
    return { message: e.message, fields };
  }
}

export async function setDefaultAddress(id: string): Promise<void> {
  if (!isServerId(id)) return;
  try {
    await addressesApi.setDefault(id);
    await refreshAddresses();
  } catch (err) {
    setFlash(errorMessage(err));
  }
}

export async function removeAddress(id: string): Promise<void> {
  try {
    await addressesApi.remove(id);
    await refreshAddresses();
  } catch (err) {
    setFlash(errorMessage(err));
  }
}

/** Points the Refill plan at this address (no-op without a plan). */
export async function setRefillAddress(id: string): Promise<void> {
  try {
    await changePlan(() => refillApi.address(id));
  } catch (err) {
    const e = toApiError(err);
    if (e.code !== "REFILL_PLAN_NOT_FOUND") setFlash(e.message);
  }
}

/* ---------- Session hooks (called by lib/store) ---------- */

/** After log in / page load with a session: merge what the guest had, then load everything. */
export async function onSignedIn(): Promise<void> {
  const firstTime = !signedIn;
  signedIn = true;
  if (!firstTime) return;
  const guestLines = guestCartStore.get();
  const guestWishes = guestWishlistStore.get();
  const guestCoupon = guestCouponStore.get();
  guestCartStore.set(() => []);
  guestWishlistStore.set(() => []);
  guestCouponStore.set(() => null);
  for (const l of guestLines) await cartApi.add({ ...l }).catch(() => undefined);
  for (const w of guestWishes) await wishlistApi.add(skuOf(w)).catch(() => undefined);
  if (guestCoupon) pendingCouponStore.set(() => guestCoupon);
  await Promise.all([refreshCart(), refreshWishlist(), refreshAddresses()]);
}

export async function onSignedOut(): Promise<void> {
  signedIn = false;
  clearCheckoutDraft();
  cartState.set(() => ({ status: "idle", quote: null, cart: null }));
  serverWishlistStore.set(() => null);
  addressesStore.set(() => null);
  await refreshCart();
}

/** Mount once (SessionGuard): prices the guest cart on first load. */
export function useCartBootstrap() {
  useEffect(() => {
    if (!signedIn && cartState.get().status === "idle") void refreshCart();
  }, []);
}
