import Link from "next/link";

// "ØSwear" wordmark: Schibsted Grotesk ExtraBold with tight tracking.
export default function Logo({ className = "" }: { className?: string }) {
  return (
    <Link
      href="/"
      aria-label="ØSwear home"
      className={`font-logo font-extrabold leading-none tracking-[-0.045em] ${className}`}
    >
      ØSwear
    </Link>
  );
}
