import { z } from "zod";
import { AddressInputSchema, IndianMobileSchema } from "./addresses";
import { PurchaseTypeSchema } from "./catalog";
import { DeliveryMethodSchema } from "./pricing";

export const ORDER_STATUSES = [
  "pending_payment",
  "paid",
  "processing",
  "shipped",
  "out_for_delivery",
  "delivered",
  "cancelled",
  "expired",
  "returned",
  "partially_returned",
] as const;
export const OrderStatusSchema = z.enum(ORDER_STATUSES);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

/** What the customer picks on 04b. Everything but COD goes through Razorpay Checkout. */
export const CheckoutPaymentMethodSchema = z.enum(["upi", "card", "netbanking", "wallet", "emi", "cod"]);
export type CheckoutPaymentMethod = z.infer<typeof CheckoutPaymentMethodSchema>;

export const PaymentStatusSchema = z.enum([
  "none",
  "created",
  "authorized",
  "captured",
  "failed",
  "refunded",
  "partially_refunded",
]);
export type PaymentStatus = z.infer<typeof PaymentStatusSchema>;

export const CheckoutRequestSchema = z
  .object({
    /** A saved address… */
    addressId: z.string().max(64).optional(),
    /** …or one typed at checkout. */
    address: AddressInputSchema.optional(),
    /** Also save the typed address to the address book. */
    saveAddress: z.boolean().optional(),
    contact: z.object({
      email: z.string().trim().email("Enter a valid email").optional(),
      phone: IndianMobileSchema,
    }),
    delivery: DeliveryMethodSchema,
    paymentMethod: CheckoutPaymentMethodSchema,
    useStoreCredit: z.boolean().optional(),
    /**
     * Development only: pay through the simulator instead of Razorpay, even
     * when real keys are set. Refused in production (unless PAYMENTS_ALLOW_MOCK).
     */
    testPayment: z.boolean().optional(),
  })
  .refine((v) => !!v.addressId !== !!v.address, {
    path: ["address"],
    message: "Choose a saved address or enter one",
  });
export type CheckoutRequest = z.input<typeof CheckoutRequestSchema>;

/** What Razorpay Checkout's success handler returns (verified server-side, no webhook needed). */
export const PaymentVerifySchema = z.object({
  razorpayOrderId: z.string().min(1).max(64),
  razorpayPaymentId: z.string().min(1).max(64),
  razorpaySignature: z.string().min(1).max(128),
});
export type PaymentVerify = z.infer<typeof PaymentVerifySchema>;

/** What the browser needs to open Razorpay Checkout (or the dev mock). */
export const PaymentSessionSchema = z.object({
  provider: z.enum(["razorpay", "mock"]),
  /** Razorpay key id (public). */
  keyId: z.string(),
  razorpayOrderId: z.string(),
  amount: z.number().int(),
  currency: z.literal("INR"),
  /** Pre-selected method in the Razorpay sheet. */
  method: z.string().nullable(),
  customerId: z.string().nullable(),
  /** Register the card / UPI for automatic Refill charges (Razorpay `recurring`). */
  recurring: z.boolean(),
  prefill: z.object({ name: z.string(), email: z.string().nullable(), contact: z.string() }),
});
export type PaymentSession = z.infer<typeof PaymentSessionSchema>;

export const CheckoutResponseSchema = z.object({
  orderId: z.string(),
  number: z.string(),
  status: OrderStatusSchema,
  total: z.number().int(),
  /** Null for COD and fully-store-credit orders (already confirmed). */
  payment: PaymentSessionSchema.nullable(),
});
export type CheckoutResponse = z.infer<typeof CheckoutResponseSchema>;

export const CheckoutStatusSchema = z.object({
  orderId: z.string(),
  number: z.string(),
  status: OrderStatusSchema,
  paymentStatus: PaymentStatusSchema,
  failureReason: z.string().nullable(),
  /** While still payable (pending, not expired): reopen Razorpay with this. */
  payment: PaymentSessionSchema.nullable(),
});
export type CheckoutStatus = z.infer<typeof CheckoutStatusSchema>;

export const SavedPaymentMethodSchema = z.object({
  id: z.string(),
  method: z.string(),
  brand: z.string().nullable(),
  last4: z.string().nullable(),
  expiry: z.string().nullable(),
  /** e.g. "Visa •••• 4821" or "UPI · name@okhdfc". */
  display: z.string(),
});
export type SavedPaymentMethod = z.infer<typeof SavedPaymentMethodSchema>;

// ── Order history (T13) ──

export const OrderTypeFilterSchema = z.enum(["all", "refill", "one_time", "returns"]);

export const OrderListQuerySchema = z.object({
  type: OrderTypeFilterSchema.default("all"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
});

const money = z.number().int();

export const OrderItemSchema = z.object({
  /** Stable per order line (for returns). */
  lineId: z.string(),
  productId: z.string(),
  slug: z.string(),
  name: z.string(),
  title: z.string(),
  detail: z.string(),
  purchaseType: PurchaseTypeSchema,
  qty: z.number().int(),
  pairs: z.number().int(),
  picks: z.array(
    z.object({
      sku: z.string(),
      color: z.string(),
      colorName: z.string(),
      size: z.string(),
      inseam: z.number().nullable(),
    }),
  ),
  mrp: money,
  saleOff: money,
  planOff: money,
  couponOff: money,
  total: money,
  gst: z.object({ hsn: z.string(), ratePercent: z.number(), taxable: money, tax: money }),
});
export type OrderItem = z.infer<typeof OrderItemSchema>;

export const OrderTotalsSchema = z.object({
  mrp: money,
  saleOff: money,
  planOff: money,
  couponOff: money,
  delivery: money,
  codFee: money,
  storeCredit: money,
  total: money,
  refunded: money,
});

export const TimelineEntrySchema = z.object({
  status: z.string(),
  at: z.string(),
  note: z.string().nullable(),
});

export const ReturnStatusSchema = z.enum([
  "requested",
  "pickup_scheduled",
  "received",
  "refunded",
  "rejected",
]);
export type ReturnStatus = z.infer<typeof ReturnStatusSchema>;

export const ReturnViewSchema = z.object({
  id: z.string(),
  number: z.string(),
  orderId: z.string(),
  orderNumber: z.string(),
  status: ReturnStatusSchema,
  items: z.array(
    z.object({
      lineId: z.string(),
      sku: z.string(),
      qty: z.number().int(),
      title: z.string(),
      refundPaise: money,
    }),
  ),
  reason: z.string(),
  comment: z.string().nullable(),
  refund: z
    .object({
      to: z.enum(["original", "store_credit"]),
      amount: money,
      status: z.enum(["pending", "processed", "failed"]),
      creditNote: z.string().nullable(),
    })
    .nullable(),
  pickup: z.object({ awb: z.string().nullable(), courier: z.string().nullable() }).nullable(),
  createdAt: z.string(),
});
export type ReturnView = z.infer<typeof ReturnViewSchema>;

export const OrderSummarySchema = z.object({
  id: z.string(),
  number: z.string(),
  type: z.enum(["one_time", "refill"]),
  status: OrderStatusSchema,
  placedAt: z.string().nullable(),
  total: money,
  itemCount: z.number().int(),
  /** "1 × Shielded Long Brief · Black · 7" · M". */
  summary: z.string(),
  firstItem: z.object({ slug: z.string(), color: z.string() }).nullable(),
});
export type OrderSummary = z.infer<typeof OrderSummarySchema>;

export const OrderDetailSchema = OrderSummarySchema.extend({
  items: z.array(OrderItemSchema),
  totals: OrderTotalsSchema,
  coupon: z.object({ code: z.string(), discount: money }).nullable(),
  delivery: z.object({
    method: DeliveryMethodSchema,
    etaFrom: z.string().nullable(),
    etaTo: z.string().nullable(),
    etaLabel: z.string().nullable(),
  }),
  shippingAddress: z.object({
    name: z.string(),
    phone: z.string(),
    line1: z.string(),
    line2: z.string(),
    city: z.string(),
    state: z.string(),
    pin: z.string(),
  }),
  contact: z.object({ email: z.string().nullable(), phone: z.string() }),
  payment: z.object({
    method: CheckoutPaymentMethodSchema.or(z.literal("store_credit")),
    status: PaymentStatusSchema,
    display: z.string(),
  }),
  shipment: z
    .object({
      awb: z.string().nullable(),
      courier: z.string().nullable(),
      trackingUrl: z.string().nullable(),
      status: z.string().nullable(),
    })
    .nullable(),
  invoice: z.object({ number: z.string() }).nullable(),
  timeline: z.array(TimelineEntrySchema),
  returns: z.array(ReturnViewSchema),
  /** Last day a return can be requested (60 nights from delivery), or null if not returnable. */
  returnableUntil: z.string().nullable(),
  /** Units still returnable per line. */
  returnable: z.array(z.object({ lineId: z.string(), sku: z.string(), qty: z.number().int() })),
});
export type OrderDetail = z.infer<typeof OrderDetailSchema>;

// ── Returns (T14) ──

export const RETURN_REASONS = [
  "too_small",
  "too_large",
  "not_comfortable",
  "quality",
  "changed_mind",
  "other",
] as const;

export const ReturnRequestSchema = z.object({
  items: z
    .array(
      z.object({
        lineId: z.string().max(64),
        sku: z.string().max(40),
        qty: z.number().int().min(1).max(100),
      }),
    )
    .min(1, "Choose at least one item")
    .max(50),
  reason: z.enum(RETURN_REASONS),
  comment: z.string().trim().max(500).optional(),
  /** COD orders can only be refunded to store credit. */
  refundTo: z.enum(["original", "store_credit"]).default("original"),
});
export type ReturnRequest = z.input<typeof ReturnRequestSchema>;

/** 60-night wear trial (decisions.md §3). */
export const RETURN_WINDOW_DAYS = 60;
