const STAR =
  "M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8L12 2.8z";

// Row of five stars, filled up to `value` (rounded to the nearest whole star).
export default function Stars({
  value,
  size = 12,
  className = "",
  label,
}: {
  value: number;
  size?: number;
  className?: string;
  label?: string;
}) {
  const filled = Math.round(value);
  return (
    <span
      role="img"
      aria-label={label ?? `${value} out of 5 stars`}
      className={`inline-flex gap-0.5 ${className}`}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <svg
          key={i}
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill={i <= filled ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d={STAR} />
        </svg>
      ))}
    </span>
  );
}
