import Link from "next/link";
import ImagePlaceholder from "./ImagePlaceholder";
import SaleBadge from "./SaleBadge";

type Props = {
  href: string;
  name: string;
  meta: string;
  price: string;
  // Struck-through list price and corner badge, for sale items.
  mrp?: string;
  badge?: string;
  imageLabel: string;
  imageSrc?: string;
  aspect?: string;
  // Rendered over the image, outside the link (e.g. <CardActions />).
  actions?: React.ReactNode;
  /** Under the meta line (e.g. <CardSizes />). */
  extra?: React.ReactNode;
};

export default function ProductCard({
  href,
  name,
  meta,
  price,
  mrp,
  badge,
  imageLabel,
  imageSrc,
  aspect = "aspect-[4/5]",
  actions,
  extra,
}: Props) {
  return (
    <div className="relative">
      <Link href={href} className="group block">
        <ImagePlaceholder
          label={imageLabel}
          src={imageSrc}
          sizes="(min-width: 1024px) 25vw, 50vw"
          className={`${aspect} w-full transition-opacity group-hover:opacity-85`}
        />
        <div className="mt-3 flex items-baseline justify-between gap-3 text-[13px]">
          <span>{name}</span>
          <span className="whitespace-nowrap">
            {price}
            {mrp && <s className="ml-1.5 text-[11px] text-muted">{mrp}</s>}
          </span>
        </div>
        <p className="mt-1.5 text-xs text-muted">{meta}</p>
        {extra}
      </Link>
      {badge && <SaleBadge className="pointer-events-none absolute left-3 top-3">{badge}</SaleBadge>}
      {actions}
    </div>
  );
}
