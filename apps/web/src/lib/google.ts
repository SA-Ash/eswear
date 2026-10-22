"use client";

// "Continue with Google" via Google Identity Services: gets an ID token that
// POST /v1/auth/google verifies. Needs GOOGLE_OAUTH_CLIENT_ID in the root
// .env (exposed to the browser by next.config.ts).

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
const SCRIPT_SRC = "https://accounts.google.com/gsi/client";

type PromptNotification = { isNotDisplayed(): boolean; isSkippedMoment(): boolean };
type GoogleId = {
  initialize(config: { client_id: string; callback: (r: { credential?: string }) => void; cancel_on_tap_outside?: boolean }): void;
  prompt(listener?: (n: PromptNotification) => void): void;
};
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } };
  }
}

export const googleConfigured = () => CLIENT_ID !== "";

let script: Promise<void> | null = null;
function loadScript(): Promise<void> {
  script ??= new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = SCRIPT_SRC;
    el.async = true;
    el.onload = () => resolve();
    el.onerror = () => {
      script = null;
      reject(new Error("Couldn't load Google sign-in. Check your connection."));
    };
    document.head.appendChild(el);
  });
  return script;
}

/** Opens Google's account chooser and resolves with an ID token. */
export async function googleIdToken(): Promise<string> {
  if (!CLIENT_ID) throw new Error("Google sign-in isn't set up yet. Use email or phone for now.");
  await loadScript();
  const id = window.google?.accounts.id;
  if (!id) throw new Error("Couldn't load Google sign-in. Try again.");
  return new Promise((resolve, reject) => {
    id.initialize({
      client_id: CLIENT_ID,
      cancel_on_tap_outside: false,
      callback: (r) => (r.credential ? resolve(r.credential) : reject(new Error("Google sign-in was cancelled."))),
    });
    id.prompt((n) => {
      if (n.isNotDisplayed() || n.isSkippedMoment()) {
        reject(new Error("Google sign-in was closed or blocked by the browser. Try again, or use email or phone."));
      }
    });
  });
}
