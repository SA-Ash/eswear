import { SetMetadata } from "@nestjs/common";
import type { OutboxEventType } from "@eswear/shared";

export const OUTBOX_HANDLER = Symbol("OUTBOX_HANDLER");

/**
 * Marks a worker method as a handler for an outbox event. Handlers may run
 * more than once (retries, crashes), so they must be idempotent. Several
 * handlers can listen to the same event type.
 *
 *   @OutboxHandler("OrderPaid")
 *   async sendConfirmation(payload: OutboxEventMap["OrderPaid"], meta: { eventId: string }) { … }
 */
export const OutboxHandler = (type: OutboxEventType) => SetMetadata(OUTBOX_HANDLER, type);
