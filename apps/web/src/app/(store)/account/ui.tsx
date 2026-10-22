// Small building blocks shared by the account pages.

export function PageHeading({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-6">
      <div>
        <h1 className="font-serif text-[clamp(2.75rem,4.5vw,4rem)] leading-none">{title}</h1>
        <p className="mt-3 text-[13px] text-ink/80">{subtitle}</p>
      </div>
      {children}
    </div>
  );
}

export function Badge({ tone = "outline", children }: { tone?: "solid" | "outline" | "success"; children: React.ReactNode }) {
  const tones = {
    solid: "border border-ink bg-ink text-white",
    outline: "border border-line text-ink/80",
    success: "border border-transparent bg-success/10 text-success",
  };
  return <span className={`px-2 py-1 text-[10px] leading-none ${tones[tone]}`}>{children}</span>;
}

export function chipClass(active: boolean) {
  return `border px-3 py-2 text-xs transition-colors ${
    active ? "border-ink bg-ink text-white" : "border-line bg-white/60 hover:border-ink"
  }`;
}

// Inline text action used under address/card tiles ("Edit · Default · Remove").
export function TextAction({
  onClick,
  underline,
  disabled,
  children,
}: {
  onClick?: () => void;
  underline?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`text-xs ${underline ? "link-underline text-ink" : "text-muted hover:text-ink"} disabled:cursor-default disabled:hover:text-muted`}
    >
      {children}
    </button>
  );
}

export const inputClass =
  "mt-1.5 w-full border border-line bg-white/60 px-3 py-2.5 text-[13px] text-ink focus:border-ink focus:outline-none";

export const panelClass = "border border-line bg-white/50";

export { formatPrice as money } from "@/lib/catalog";
