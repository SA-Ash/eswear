import Link from "next/link";

const STEPS = [
  { label: "Cart", href: "/cart" },
  { label: "Checkout", href: "/checkout" },
  { label: "Confirmation" },
];

function Check() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

// Cart → Checkout → Confirmation progress bar. `current` is 1-based; steps
// before it show a check and link back (except once the order is placed).
export default function CheckoutSteps({ current }: { current: 1 | 2 | 3 }) {
  const done = current === 3;
  return (
    <nav aria-label="Checkout progress" className="border-b border-line">
      <ol className="mx-auto flex max-w-[1440px] items-center justify-center gap-3 px-6 py-5 text-xs sm:gap-4">
        {STEPS.map((s, i) => {
          const n = i + 1;
          const complete = n < current || done;
          const active = n === current && !done;
          const circle = (
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] ${
                complete ? "bg-ink text-white" : active ? "border border-ink text-ink" : "border border-line text-muted"
              }`}
            >
              {complete ? <Check /> : n}
            </span>
          );
          const label = <span className={complete || active ? "text-ink" : "text-muted"}>{s.label}</span>;
          return (
            <li key={s.label} className="flex items-center gap-3 sm:gap-4" aria-current={active ? "step" : undefined}>
              {complete && s.href && !done ? (
                <Link href={s.href} className="flex items-center gap-2 hover:underline">
                  {circle}
                  {label}
                </Link>
              ) : (
                <span className="flex items-center gap-2">
                  {circle}
                  {label}
                </span>
              )}
              {i < STEPS.length - 1 && (
                <span className={`hidden h-px w-16 sm:block md:w-24 ${n < current || done ? "bg-ink/70" : "bg-line"}`} />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
