"use client";

import { useEffect, useRef, useState } from "react";
import { googleConfigured, renderGoogleButton } from "@/lib/google";
import { GoogleIcon } from "./icons";

// "Continue with Google" in our own design, with Google's real button
// (lib/google.ts) stretched invisibly over it: the look matches the form,
// and the click still opens Google's account chooser (a popup browsers allow,
// unlike the One Tap prompt).
export default function GoogleButton({
  onToken,
  busy = false,
  iconLeft = false,
  className = "",
}: {
  /** Called with Google's ID token once the customer picks an account. */
  onToken: (token: string) => void;
  busy?: boolean;
  /** Sign-up's layout: logo pinned to the left edge. */
  iconLeft?: boolean;
  className?: string;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const handler = useRef(onToken);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    handler.current = onToken;
  }, [onToken]);

  // Render Google's button once.
  useEffect(() => {
    const el = inner.current;
    if (!el || !googleConfigured()) return;
    let current = true;
    renderGoogleButton(el, "continue_with", (token) => handler.current(token)).then(
      () => current && setReady(true),
      (err: Error) => current && setProblem(err.message),
    );
    return () => {
      current = false;
    };
  }, []);

  // Stretch it over our button (it renders at most 400 px wide).
  useEffect(() => {
    const outer = frame.current;
    const g = inner.current;
    if (!ready || !outer || !g) return;
    const fit = () => {
      const w = g.offsetWidth || 1;
      const h = g.offsetHeight || 1;
      g.style.transform = `scale(${outer.clientWidth / w}, ${outer.clientHeight / h})`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(outer);
    return () => ro.disconnect();
  }, [ready]);

  const label = busy ? "Connecting…" : googleConfigured() ? "Continue with Google" : "Google sign-in isn't set up yet";

  return (
    <div className={className}>
      <div
        ref={frame}
        className={`group relative overflow-hidden ${busy || !googleConfigured() ? "pointer-events-none" : ""}`}
      >
        <div
          aria-hidden="true"
          className={`relative flex w-full items-center justify-center gap-3 border bg-white/60 py-3.5 text-[13px] transition-colors group-hover:bg-white ${
            iconLeft ? "border-ink/70" : "border-ink/80"
          } ${busy || !googleConfigured() ? "opacity-60" : ""}`}
        >
          {iconLeft ? (
            <span className="absolute left-4">
              <GoogleIcon />
            </span>
          ) : (
            <GoogleIcon />
          )}
          {label}
        </div>
        {/* Google's button: invisible, on top, catches the click. */}
        <div className="absolute inset-0 opacity-[0.01]" aria-label="Continue with Google">
          <div ref={inner} className="inline-block origin-top-left" />
        </div>
      </div>
      {problem && <p className="mt-2 text-[12px] text-accent">{problem}</p>}
    </div>
  );
}
