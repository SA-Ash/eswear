import type {
  AddAllToCartResult,
  Address,
  AddressInput,
  Cart,
  CartItemInput,
  Me,
  Overview,
  PresignResponse,
  PricingPreview,
  ProductDetail,
  ProductSummary,
  Quote,
  QuoteRequest,
  Serviceability,
  StoreCredit,
  WishlistItemView,
  WishlistShare,
  CheckoutRequest,
  CheckoutResponse,
  CheckoutStatus,
  OrderDetail,
  OrderSummary,
  Page,
  ReturnRequest,
  ReturnView,
  SavedPaymentMethod,
} from "@eswear/shared";
import { api } from "./client";

// Typed wrappers for the catalog, pricing, cart, wishlist, account and
// shipping endpoints (apps/server/src/modules/*). Money is integer paise.

const data = <T>(p: Promise<{ data: T }>) => p.then((r) => r.data);

export const catalogApi = {
  list: () => data(api.get<{ items: ProductSummary[] }>("/products")).then((r) => r.items),
  detail: (slug: string) => data(api.get<ProductDetail>(`/products/${encodeURIComponent(slug)}`)),
  preview: (sku: string) => data(api.get<PricingPreview>("/pricing/preview", { params: { sku } })),
  quote: (body: QuoteRequest) => data(api.post<Quote>("/pricing/quote", body)),
};

export type CartOptions = { delivery?: "standard" | "express"; paymentMethod?: "prepaid" | "cod" };

export const cartApi = {
  get: (opts: CartOptions = {}) => data(api.get<Cart>("/cart", { params: opts })),
  add: (item: CartItemInput) => data(api.post<Cart>("/cart/items", item)),
  update: (id: string, patch: { qty?: number; refillFrequencyMonths?: number; picks?: string[] }) =>
    data(api.patch<Cart>(`/cart/items/${id}`, patch)),
  remove: (id: string) => data(api.delete<Cart>(`/cart/items/${id}`)),
  moveToWishlist: (id: string) => data(api.post<Cart>(`/cart/items/${id}/move-to-wishlist`)),
  setCoupon: (code: string) => data(api.post<Cart>("/cart/coupon", { code })),
  removeCoupon: () => data(api.delete<Cart>("/cart/coupon")),
};

export const wishlistApi = {
  list: () => data(api.get<{ items: WishlistItemView[] }>("/me/wishlist")).then((r) => r.items),
  add: (sku: string) => data(api.post<WishlistItemView>("/me/wishlist", { sku })),
  remove: (id: string) => api.delete(`/me/wishlist/${id}`).then(() => undefined),
  notify: (id: string, enabled = true) => data(api.post<WishlistItemView>(`/me/wishlist/${id}/notify`, { enabled })),
  addAllToCart: () => data(api.post<AddAllToCartResult>("/me/wishlist/add-all-to-cart")),
  share: () => data(api.post<WishlistShare>("/me/wishlist/share")),
};

export const accountApi = {
  updateProfile: (patch: { firstName?: string; lastName?: string; dob?: string | null; email?: string; avatarKey?: string | null }) =>
    data(api.patch<Me>("/me/profile", patch)),
  updateFit: (patch: { size?: string | null; inseam?: number | null; phoneCarry?: string | null }) => data(api.patch<Me>("/me/fit", patch)),
  updatePrefs: (patch: { refillReminders?: boolean; backInStock?: boolean; journal?: boolean }) =>
    data(api.patch<Me>("/me/notification-prefs", patch)),
  changePassword: (currentPassword: string | undefined, newPassword: string) =>
    api.post("/me/password", { currentPassword, newPassword }).then(() => undefined),
  storeCredit: () => data(api.get<StoreCredit>("/me/store-credit")),
  /** DPDP: everything we hold about the account, as a JSON file. */
  exportData: () => data(api.get<Blob>("/me/export", { responseType: "blob" })),
  /** DPDP: deletes the account (`password` when it has one). The server clears the cookies. */
  deleteAccount: (password?: string) =>
    data(api.delete<{ deleted: true }>("/me", { data: { confirm: "DELETE", ...(password ? { password } : {}) } })),
  /** Portal home: Refill card, drawer, recent orders, tips (T19). */
  overview: () => data(api.get<Overview>("/me/overview")),
  presign: (kind: "avatar" | "review_photo", file: File) =>
    data(api.post<PresignResponse>("/uploads/presign", { kind, contentType: file.type, size: file.size })),
};

export const addressesApi = {
  list: () => data(api.get<{ items: Address[] }>("/me/addresses")).then((r) => r.items),
  create: (input: AddressInput) => data(api.post<Address>("/me/addresses", input)),
  update: (id: string, patch: Partial<AddressInput>) => data(api.patch<Address>(`/me/addresses/${id}`, patch)),
  remove: (id: string) => api.delete(`/me/addresses/${id}`).then(() => undefined),
  setDefault: (id: string) => data(api.post<Address>(`/me/addresses/${id}/default`)),
};

export const shippingApi = {
  serviceability: (pin: string) => data(api.get<Serviceability>("/shipping/serviceability", { params: { pin } })),
  deliveryOptions: (pin: string) => data(api.get<Serviceability>("/checkout/delivery-options", { params: { pin } })),
};

/** Presign → PUT the file → return the key to save (avatar: PATCH /me/profile { avatarKey }). */
export async function uploadFile(kind: "avatar" | "review_photo", file: File): Promise<string> {
  const p = await accountApi.presign(kind, file);
  // Straight to storage (S3, or the API's local stand-in); not through the axios instance.
  const res = await fetch(p.uploadUrl, { method: p.method, headers: p.headers, body: file, credentials: "include" });
  if (!res.ok) throw new Error("Upload failed. Try a smaller JPEG, PNG or WebP image.");
  return p.key;
}

export const checkoutApi = {
  /** One Idempotency-Key per "Pay" attempt: a repeat returns the same order. */
  place: (body: CheckoutRequest, idempotencyKey: string) =>
    data(api.post<CheckoutResponse>("/checkout", body, { headers: { "Idempotency-Key": idempotencyKey } })),
  status: (orderId: string) => data(api.get<CheckoutStatus>(`/checkout/${orderId}/status`)),
  /** Dev only (mock payments): pretend Razorpay captured / declined the payment. */
  simulate: (razorpayOrderId: string, outcome: "capture" | "fail", method?: string) =>
    data(api.post(`/dev/payments/${razorpayOrderId}/${outcome}`, { method })),
  savedMethods: () => data(api.get<{ items: SavedPaymentMethod[] }>("/me/payment-methods")).then((r) => r.items),
  removeMethod: (id: string) => api.delete(`/me/payment-methods/${id}`).then(() => undefined),
};

export const ordersApi = {
  list: (type: "all" | "refill" | "one_time" | "returns" = "all", page = 1, pageSize = 20) =>
    data(api.get<Page<OrderSummary>>("/me/orders", { params: { type, page, pageSize } })),
  detail: (id: string) => data(api.get<OrderDetail>(`/me/orders/${id}`)),
  invoice: (id: string) => data(api.get<{ url: string; number: string }>(`/me/orders/${id}/invoice`)),
  reorder: (id: string) =>
    data(api.post<{ added: string[]; skipped: { lineId: string; reason: string }[]; cart: Cart }>(`/me/orders/${id}/reorder`)),
  requestReturn: (id: string, body: ReturnRequest) => data(api.post<ReturnView>(`/me/orders/${id}/returns`, body)),
  returns: () => data(api.get<{ items: ReturnView[] }>("/me/returns")).then((r) => r.items),
};
