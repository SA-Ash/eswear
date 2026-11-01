import Image from "next/image";
import { REFILL_ENABLED } from "@/lib/features";
import Logo from "../Logo";

// Full-page auth layout: everyday-carry photo on the left (desktop), form on the right.
export default function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen bg-bg lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden lg:block">
        <Image
          src="/photos/metro-commuter.jpg"
          alt="A commuter on the metro, hand at his trouser pocket"
          fill
          preload
          sizes="55vw"
          className="object-cover object-top"
        />
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-linear-to-t from-black/55 to-transparent" />
        <div className="absolute left-8 top-8 bg-white/90 px-3 py-2 backdrop-blur">
          <Logo full className="h-6" />
        </div>
        <div className="absolute bottom-10 left-8 right-8 text-white">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-white/70">SWEAR members</p>
          <p className="mt-3 max-w-md font-serif text-[clamp(2rem,3vw,2.75rem)] leading-[1.05]">
            {REFILL_ENABLED
              ? "Track your Refill Plan, save your fit, check out faster."
              : "Track your orders, save your fit, check out faster."}
          </p>
        </div>
      </div>
      <div className="flex flex-col px-6 py-8 sm:px-12 lg:px-16">
        <div className="mb-8 lg:hidden">
          <Logo full className="h-7" />
        </div>
        <div className="w-full max-w-[440px] flex-1">{children}</div>
      </div>
    </div>
  );
}

// "STEP 2 OF 5" with a segmented bar.
export function StepBar({ step, total }: { step: number; total: number }) {
  return (
    <div aria-label={`Step ${step} of ${total}`}>
      <div className="flex gap-1.5">
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={`h-0.5 flex-1 transition-colors ${i < step ? "bg-ink" : "bg-line"}`} />
        ))}
      </div>
      <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.14em] text-muted">
        Step {step} of {total}
      </p>
    </div>
  );
}

// Top row of every auth screen: "← Back" on the left, an optional link on the right.
export function AuthTopBar({ onBack, right }: { onBack?: () => void; right?: React.ReactNode }) {
  return (
    <div className="mb-6 flex min-h-5 items-center justify-between text-xs">
      {onBack ? (
        <button type="button" onClick={onBack} className="text-ink/70 hover:text-ink">
          ← Back
        </button>
      ) : (
        <span />
      )}
      {right}
    </div>
  );
}

export const authInput =
  "mt-1.5 w-full border bg-white/60 px-3.5 py-3 text-[13px] text-ink placeholder:text-muted focus:outline-none";
