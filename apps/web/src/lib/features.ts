// Feature switches for the storefront.

/**
 * Refill Plan (subscriptions, T15–T16). Fully built but switched off until
 * it launches: set REFILL_CHECKOUT_ENABLED=true in the root .env (it drives
 * the API's checkout and this flag) and restart to bring every Refill screen back.
 */
export const REFILL_ENABLED = process.env.NEXT_PUBLIC_REFILL_ENABLED === "true";
