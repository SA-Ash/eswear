import Image from "next/image";
import Link from "next/link";

const WORDMARK = { src: "/brand/eswear-wordmark.png", width: 1881, height: 417 };

// ØSwear wordmark on every screen size. `light` renders it white for dark
// backgrounds (footer). `full` is kept for callers; the wordmark always shows.
export default function Logo({
  light = false,
  preload = false,
  className = "",
}: {
  light?: boolean;
  full?: boolean;
  preload?: boolean;
  className?: string;
}) {
  return (
    <Link href="/" aria-label="ØSwear home" className={`inline-flex items-center ${className}`}>
      <Image
        src={WORDMARK.src}
        width={WORDMARK.width}
        height={WORDMARK.height}
        alt="ØSwear"
        preload={preload}
        sizes="160px"
        className={`h-full w-auto ${light ? "brightness-0 invert" : ""}`}
      />
    </Link>
  );
}
