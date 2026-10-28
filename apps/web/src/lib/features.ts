// Feature switches for the storefront.

/**
 * Refill Plan (subscriptions, T15–T16). Fully built but switched off until
 * it launches: set REFILL_CHECKOUT_ENABLED=true in the root .env (it drives
 * the API's checkout and this flag) and restart to bring every Refill screen back.
 */
export const REFILL_ENABLED = process.env.NEXT_PUBLIC_REFILL_ENABLED === "true";

/**
 * Sign-in methods. The founder wants mobile number only for now: email and
 * Google sign-in are built (and the API still supports them) but hidden.
 * Flip these to bring them back.
 */
export const EMAIL_AUTH_ENABLED = false;
export const GOOGLE_AUTH_ENABLED = false;
/** Delivery & COD: the same switches as the API (FREE_DELIVERY, COD_ENABLED, EXPRESS_DELIVERY_ENABLED in .env). */
export const FREE_DELIVERY = process.env.NEXT_PUBLIC_FREE_DELIVERY !== "false";
export const COD_ENABLED = process.env.NEXT_PUBLIC_COD_ENABLED === "true";
export const EXPRESS_DELIVERY_ENABLED = process.env.NEXT_PUBLIC_EXPRESS_DELIVERY_ENABLED === "true";

/**
 * No passwords: log in with a code sent to the phone, and sign-up skips the
 * password step. (Password log in is still in the API and LoginForm.)
 */
export const PASSWORDLESS_AUTH = true;

/** Only the mobile number: sign-up opens straight on the phone step. */
export const PHONE_ONLY_AUTH = !EMAIL_AUTH_ENABLED && !GOOGLE_AUTH_ENABLED;
