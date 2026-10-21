import Image from "next/image";

type Props = {
  label: string;
  src?: string;
  className?: string;
  sizes?: string;
};

// Renders a photo when `src` is given, otherwise the dashed placeholder box
// from the designs. Drop real product shots into /public and pass `src`.
export default function ImagePlaceholder({
  label,
  src,
  className = "",
  sizes = "100vw",
}: Props) {
  if (src) {
    return (
      <div className={`relative overflow-hidden bg-surface ${className}`}>
        <Image src={src} alt={label} fill sizes={sizes} className="object-cover" />
      </div>
    );
  }

  return (
    <div
      role="img"
      aria-label={label}
      className={`flex flex-col items-center justify-center gap-1.5 border border-dashed border-[#bdbab2] bg-surface text-center text-[11px] text-muted ${className}`}
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <path d="m21 15-5-5L5 21" />
      </svg>
      <span className="px-2">{label}</span>
    </div>
  );
}
