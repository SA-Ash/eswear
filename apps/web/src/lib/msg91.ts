"use client";

// MSG91 OTP Widget (custom UI): MSG91 generates, sends (SMS) and checks the
// code; on success it hands back an access token that our API confirms with
// MSG91 (POST /auth/msg91, /me/contact/msg91). Widget id + token are public;
// the secret auth key stays on the server.

const WIDGET_ID = process.env.NEXT_PUBLIC_MSG91_WIDGET_ID ?? "";
const TOKEN_AUTH = process.env.NEXT_PUBLIC_MSG91_WIDGET_TOKEN ?? "";
const SCRIPTS = ["https://verify.msg91.com/otp-provider.js", "https://verify.phone91.com/otp-provider.js"];

type Cb = (data: { type?: string; message?: string; [k: string]: unknown }) => void;
declare global {
  interface Window {
    initSendOTP?: (config: Record<string, unknown>) => void;
    sendOtp?: (identifier: string, success?: Cb, failure?: Cb) => void;
    verifyOtp?: (otp: string | number, success?: Cb, failure?: Cb, reqId?: string) => void;
    retryOtp?: (channel: string | null, success?: Cb, failure?: Cb, reqId?: string) => void;
  }
}

export const msg91Configured = () => WIDGET_ID !== "" && TOKEN_AUTH !== "";

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error(`load failed: ${src}`));
    document.head.appendChild(el);
  });
}

let ready: Promise<void> | null = null;
function init(): Promise<void> {
  ready ??= (async () => {
    let loaded = false;
    for (const src of SCRIPTS) {
      try {
        await loadScript(src);
        loaded = true;
        break;
      } catch {
        // try the next mirror
      }
    }
    if (!loaded || !window.initSendOTP)
      throw new Error("Couldn't load SMS verification. Check your connection.");
    window.initSendOTP({
      widgetId: WIDGET_ID,
      tokenAuth: TOKEN_AUTH,
      exposeMethods: true,
      // Required by the widget even when we drive it ourselves.
      success: () => {},
      failure: () => {},
    });
    // The methods appear once the widget has initialised.
    for (let i = 0; i < 50 && !window.sendOtp; i++) await new Promise((r) => setTimeout(r, 100));
    if (!window.sendOtp) throw new Error("SMS verification didn't start. Reload the page and try again.");
  })().catch((err: unknown) => {
    ready = null;
    throw err;
  });
  return ready;
}

const failMessage = (e: unknown, fallback: string) => {
  const m = (e as { message?: unknown })?.message;
  return typeof m === "string" && m && !/^\w{20,}$/.test(m) ? m : fallback;
};

/** "98765 43210" / "+91 98765 43210" → "919876543210" (the widget's format). */
export function msg91Identifier(phone: string): string {
  const d = phone.replace(/\D/g, "");
  return d.length === 10 ? `91${d}` : d;
}

/** Sends the code by SMS; resolves with the request id the other calls need. */
export async function msg91SendOtp(phone: string): Promise<string> {
  await init();
  return new Promise((resolve, reject) =>
    window.sendOtp!(
      msg91Identifier(phone),
      (data) => resolve(String(data?.message ?? "")),
      (err) => reject(new Error(failMessage(err, "Couldn't send the code. Try again."))),
    ),
  );
}

/** Checks the code; resolves with the access token for our API. */
export async function msg91VerifyOtp(otp: string, reqId: string): Promise<string> {
  await init();
  return new Promise((resolve, reject) =>
    window.verifyOtp!(
      otp,
      (data) => {
        const token = data?.message ?? data?.["access-token"] ?? data?.token;
        if (typeof token === "string" && token) resolve(token);
        else reject(new Error("That code couldn't be verified. Try again."));
      },
      (err) => reject(new Error(failMessage(err, "That code isn't right. Check it and try again."))),
      reqId || undefined,
    ),
  );
}

// The widget's channel codes; "11" is SMS. Widgets with a custom channel set-up
// (widget type 2) require it on retryOtp(); default widgets ignore it.
const SMS_CHANNEL = "11";

/**
 * Sends the code again by SMS. If MSG91 won't retry that request (expired,
 * retry limit), sends a fresh code instead; resolves with the request id to use next.
 */
export async function msg91ResendOtp(phone: string, reqId: string): Promise<string> {
  await init();
  try {
    await new Promise<void>((resolve, reject) =>
      window.retryOtp!(
        SMS_CHANNEL,
        () => resolve(),
        (err) => reject(new Error(failMessage(err, "Couldn't resend the code."))),
        reqId || undefined,
      ),
    );
    return reqId;
  } catch {
    return msg91SendOtp(phone);
  }
}
