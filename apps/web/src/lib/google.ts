"use client";

// "Sign in with Google" via Google Identity Services: Google's own button
// (renderButton) opens the account chooser as a popup and hands back an ID
// token that POST /v1/auth/google verifies. (The One Tap prompt is avoided on
// purpose: browsers suppress it with third-party cookies off or after dismissals.)
// Needs GOOGLE_OAUTH_CLIENT_ID in the root .env (exposed by next.config.ts).

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
const SCRIPT_SRC = "https://accounts.google.com/gsi/client";

type ButtonOptions = {
  type: "standard";
  theme: "outline";
  size: "large";
  text: "continue_with" | "signin_with" | "signup_with";
  shape: "rectangular";
  logo_alignment: "center";
  width: number;
};
type GoogleId = {
  initialize(config: { client_id: string; callback: (r: { credential?: string }) => void; ux_mode?: "popup" }): void;
  renderButton(parent: HTMLElement, options: ButtonOptions): void;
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

// Google Identity Services has one callback per page: it goes to the button
// that was rendered last (only one auth form is on screen at a time).
let onCredential: ((token: string) => void) | null = null;
let initialized = false;

/** Draws Google's button into `parent`; `handler` gets the ID token after the customer picks an account. */
export async function renderGoogleButton(
  parent: HTMLElement,
  text: ButtonOptions["text"],
  handler: (token: string) => void,
): Promise<void> {
  if (!CLIENT_ID) throw new Error("Google sign-in isn't set up yet. Use email or phone for now.");
  await loadScript();
  const id = window.google?.accounts.id;
  if (!id) throw new Error("Couldn't load Google sign-in. Try again.");
  onCredential = handler;
  if (!initialized) {
    id.initialize({
      client_id: CLIENT_ID,
      ux_mode: "popup",
      callback: (r) => {
        if (r.credential) onCredential?.(r.credential);
      },
    });
    initialized = true;
  }
  parent.replaceChildren();
  id.renderButton(parent, {
    type: "standard",
    theme: "outline",
    size: "large",
    text,
    shape: "rectangular",
    logo_alignment: "center",
    // Google allows 200–400 px.
    width: Math.max(200, Math.min(400, Math.floor(parent.clientWidth || 400))),
  });
}
