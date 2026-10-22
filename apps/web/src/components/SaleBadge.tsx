// Rust "40% OFF" style tag used on cards, the product page and cart lines.
export default function SaleBadge({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={`inline-block bg-accent px-1.5 py-1 font-mono text-[9px] font-medium uppercase leading-none tracking-[0.08em] text-white ${className}`}
    >
      {children}
    </span>
  );
}
