import Image from "next/image";
import Link from "next/link";

const WORDMARK = { src: "/brand/swear-wordmark.png", width: 1241, height: 317 };
const EMBLEM = { src: "/brand/swear-emblem.svg", width: 456, height: 696 };

// SWEAR logo: full wordmark from `sm` up, the S emblem on narrow screens.
// `light` renders it white for dark backgrounds (footer); `full` always
// shows the wordmark.
export default function Logo({
  light = false,
  full = false,
  preload = false,
  className = "",
}: {
  light?: boolean;
  full?: boolean;
  preload?: boolean;
  className?: string;
}) {
  const tone = light ? "brightness-0 invert" : "";
  return (
    <Link href="/" aria-label="SWEAR home" className={`inline-flex items-center ${className}`}>
      <Image
        src={WORDMARK.src}
        width={WORDMARK.width}
        height={WORDMARK.height}
        alt="SWEAR"
        preload={preload}
        sizes="160px"
        className={`h-full w-auto ${tone} ${full ? "" : "hidden sm:block"}`}
      />
      {!full && (
        <Image
          src={EMBLEM.src}
          width={EMBLEM.width}
          height={EMBLEM.height}
          alt="SWEAR"
          unoptimized
          className={`h-full w-auto sm:hidden ${tone}`}
        />
      )}
    </Link>
  );
}
