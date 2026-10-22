import Link from "next/link";
import Logo from "../Logo";

// Final sign-up screen. `next` is where the person started (e.g. /cart);
// when there is one, "Continue" takes them straight back.
export default function WelcomeScreen({
  firstName,
  addressSaved,
  next,
}: {
  firstName: string;
  addressSaved: boolean;
  next: string | null;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-bg px-6 py-8 sm:px-12">
      <Logo full className="h-7" />
      <div className="mx-auto flex max-w-lg flex-1 flex-col items-center justify-center py-16 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-ink text-white">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
        </span>
        <h1 className="mt-6 font-serif text-[clamp(2.75rem,6vw,4rem)] leading-none">
          Welcome{firstName ? `, ${firstName}` : ""}.
        </h1>
        <p className="mt-5 text-[13px] leading-relaxed text-ink/80">
          Your account is ready{addressSaved ? " and your address is saved" : ""}. As a welcome, take an extra 10% off your
          first order.
        </p>
        <p className="mt-5 inline-flex items-center gap-3 border border-line bg-white/60 px-4 py-2.5 text-xs">
          <span className="font-mono tracking-[0.12em]">WELCOME10</span>
          <span className="text-accent">Applied at checkout</span>
        </p>
        <div className="mt-8 flex flex-wrap justify-center gap-2 text-[13px]">
          {next ? (
            <>
              <Link href={next} className="bg-ink px-8 py-4 text-white hover:bg-ink/85">
                {next.startsWith("/checkout") || next.startsWith("/cart") ? "Back to checkout" : "Continue"}
              </Link>
              <Link href="/shop" className="border border-ink px-8 py-4 hover:bg-ink hover:text-white">
                Shop boxer briefs
              </Link>
            </>
          ) : (
            <>
              <Link href="/shop" className="bg-ink px-8 py-4 text-white hover:bg-ink/85">
                Shop boxer briefs
              </Link>
              <Link href="/" className="border border-ink px-8 py-4 hover:bg-ink hover:text-white">
                Go to home
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
