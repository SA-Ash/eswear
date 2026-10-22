/**
 * Outbox event registry: every event type and its payload.
 * Modules add their events here (e.g. OrderPaid in T12), so the writer
 * (`OutboxService.add`) and handlers (`@OutboxHandler`) agree on types.
 */
export interface OutboxEventMap {
  /** Platform self-test: used by e2e tests and to check the relay end to end. */
  "System.Ping": { note: string };
  /** A variant went from 0 available to more than 0 (back-in-stock alerts, T19). */
  VariantRestocked: { sku: string; productId: string; available: number };
  /** A variant's stock state changed (in_stock / low / out_of_stock): refresh caches and pages. */
  StockStateChanged: { sku: string; productId: string; from: string; to: string };
  /** A checkout's stock hold expired unpaid; orders (T12) cancel the pending order. */
  StockReservationExpired: { orderId: string };
  /** A new account was created (T09 gives it WELCOME10). */
  UserRegistered: { userId: string };
  /** Checkout created a pending order and held its stock. */
  OrderCreated: { orderId: string; userId: string };
  /** Payment captured (or COD confirmed): T13 sends the confirmation, invoice and shipment. */
  OrderPaid: { orderId: string; userId: string };
  /** Payment captured but the stock was gone: the order was cancelled and refunded. */
  OrderCancelled: { orderId: string; userId: string; reason: string };
  OrderShipped: { orderId: string; userId: string };
  /** Reviews (verified buyer, T17) and Refill (T16) build on this. */
  OrderDelivered: { orderId: string; userId: string; productIds: string[] };
  ReturnRequested: { returnId: string; orderId: string; userId: string };
  RefillPlanCreated: { planId: string; userId: string };
  /** A Refill box couldn't be charged after every retry; the plan is paused for payment. */
  RefillPaymentFailed: { planId: string; boxId: string; userId: string };
  /** A review was approved, edited back to pending, deleted or rejected: recompute the product's rating. */
  ReviewChanged: { reviewId: string; productId: string };
  ReturnRefunded: {
    returnId: string;
    orderId: string;
    userId: string;
    amountPaise: number;
    to: "original" | "store_credit";
  };
}

export type OutboxEventType = keyof OutboxEventMap;

export interface OutboxEvent<T extends OutboxEventType = OutboxEventType> {
  type: T;
  payload: OutboxEventMap[T];
}
