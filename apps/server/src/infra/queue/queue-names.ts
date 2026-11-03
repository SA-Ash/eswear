/** Every BullMQ queue (architecture §8). Add new queues here. */
export const QueueName = {
  /** Outbox events relayed from MongoDB → handlers. */
  Outbox: "outbox",
  /** Cron jobs registered with @Schedule. */
  Scheduler: "scheduler",
  /** Jobs that failed every attempt (inspect, fix, re-enqueue). */
  DeadLetter: "dead-letter",
  Notifications: "notifications",
  Invoices: "invoices",
  WebhooksRazorpay: "webhooks.razorpay",
  /** Delivery status updates (order / return pickup) → FulfilmentJobs.tracking. */
  CourierUpdates: "courier.updates",
  ShipmentsCreate: "shipments.create",
  ImagesProcess: "images.process",
  StockAlerts: "stock-alerts",
  RatingsRecompute: "ratings.recompute",
  NextRevalidate: "next.revalidate",
} as const;

export type QueueName = (typeof QueueName)[keyof typeof QueueName];

/** Default retry policy: 5 attempts, exponential backoff from 2 s (2, 4, 8, 16 s). */
export const DEFAULT_JOB_OPTIONS = {
  attempts: 5,
  backoff: { type: "exponential", delay: 2000 },
  removeOnComplete: { age: 24 * 3600, count: 1000 },
  removeOnFail: { age: 7 * 24 * 3600 },
} as const;
