"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { FIT_LABEL, useMyReviews, useReviewSummary, useTopReviews, type ReviewView } from "@/lib/reviews";
import DeleteReviewButton from "./DeleteReviewButton";
import Stars from "./Stars";
import WriteReviewModal from "./WriteReviewModal";

const AUTO_ADVANCE_MS = 3500;
const TOUCH_RESUME_MS = 5000;
const GAP_PX = 12;

// Card widths: ~1.2 cards on phones, ~2.2 on tablets, ~3.3 on desktop so the
// next card peeks in and hints at scrolling.
const CARD = "w-[82%] shrink-0 snap-start sm:w-[45%] lg:w-[30%]";

function Arrow({
  dir,
  disabled,
  onClick,
}: {
  dir: "left" | "right";
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={dir === "left" ? "Previous reviews" : "Next reviews"}
      className="flex h-9 w-9 items-center justify-center rounded-full border border-ink/70 transition-colors hover:bg-ink hover:text-white disabled:cursor-default disabled:border-line disabled:text-muted disabled:hover:bg-transparent"
    >
      <svg
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <path d={dir === "right" ? "m9 6 6 6-6 6" : "m15 6-6 6 6 6"} />
      </svg>
    </button>
  );
}

function ReviewCard({
  review,
  index,
  total,
  isMine,
}: {
  review: ReviewView;
  index: number;
  total: number;
  isMine: boolean;
}) {
  const textRef = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);

  // Show "Read more" only when the text is actually cut off at 4 lines.
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setClamped(el.scrollHeight > el.clientHeight + 1));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bought = [
    `${review.bought.inseam}"`,
    review.bought.size,
    review.bought.colorName,
    `Fit: ${FIT_LABEL[review.fit]}`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <article className={`${CARD} flex flex-col border border-line bg-white p-5`}>
      <div className="flex items-center justify-between">
        <Stars value={review.rating} size={13} />
        <span className="font-mono text-[10px] text-muted">
          {index}/{total}
        </span>
      </div>
      <h3 className="mt-3 text-[14px] font-medium">{review.title}</h3>
      <p
        ref={textRef}
        className={`mt-2 text-xs leading-relaxed text-ink/75 ${expanded ? "" : "line-clamp-4"}`}
      >
        {review.body}
      </p>
      {(clamped || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="link-underline mt-1.5 self-start text-[11px]"
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      )}
      <div className="mt-auto flex items-start justify-between gap-3 border-t border-line pt-3 text-[11px]">
        <div>
          <p className="font-medium">
            {review.author.displayName}
            {review.author.city && `, ${review.author.city}`}
          </p>
          <p className="mt-0.5 text-muted">Bought: {bought}</p>
        </div>
        <div className="shrink-0 text-right">
          {review.verified && <p className="text-success">Verified buyer</p>}
          {isMine && (
            <p className="mt-0.5">
              <span className="text-muted">Yours · </span>
              <DeleteReviewButton id={review.id} title={review.title} />
            </p>
          )}
        </div>
      </div>
    </article>
  );
}

function SkeletonCard() {
  return (
    <div aria-hidden="true" className={`${CARD} border border-line bg-white/40 p-5`}>
      <Stars value={0} size={12} className="text-line" label="" />
      <div className="mt-4 h-3 w-1/2 bg-line/60" />
      <div className="mt-4 space-y-2">
        <div className="h-2 w-full bg-line/50" />
        <div className="h-2 w-5/6 bg-line/50" />
        <div className="h-2 w-2/3 bg-line/50" />
      </div>
      <div className="mt-14 h-2 w-1/3 bg-line/50" />
    </div>
  );
}

export default function ReviewsSection() {
  const topLoaded = useTopReviews();
  const summary = useReviewSummary();
  const mine = useMyReviews().map((r) => r.id);
  const trackRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  // Which cards are in view ("1–3 of 6") and the progress bar position.
  const [range, setRange] = useState({ from: 1, to: 1 });
  const [bar, setBar] = useState({ left: 0, width: 100 });
  const [writing, setWriting] = useState(false);
  const [thanks, setThanks] = useState(false);
  // Auto-scroll pauses while the cursor is over the section, it has keyboard
  // focus, or it was just touched.
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [touched, setTouched] = useState(false);
  const touchTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const top = topLoaded ?? [];
  const loading = topLoaded === undefined;
  const count = summary?.count ?? top.length;
  const avg = summary?.avg ?? 0;
  const empty = top.length === 0;

  // Track scroll position → current page and page count for the dashes/arrows.
  // Pages are counted from the scrollable distance, so a partly filled last
  // page still counts and "end of the row" is always the last page.
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    // Newest review is first: start at the beginning whenever the list changes.
    el.scrollTo({ left: 0 });
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth;
      const count = max <= 1 ? 1 : Math.ceil(max / el.clientWidth - 0.05) + 1;
      setPages(count);
      setPage(el.scrollLeft >= max - 2 ? count - 1 : Math.round(el.scrollLeft / el.clientWidth));

      const cards = el.querySelectorAll("article");
      const step = cards.length ? cards[0].getBoundingClientRect().width + GAP_PX : el.clientWidth;
      const first = Math.min(cards.length - 1, Math.floor(el.scrollLeft / step + 0.1));
      const inView = Math.max(1, Math.floor((el.clientWidth + GAP_PX) / step));
      setRange({ from: first + 1, to: Math.min(cards.length, first + inView) });
      setBar({
        left: (el.scrollLeft / el.scrollWidth) * 100,
        width: Math.min(100, (el.clientWidth / el.scrollWidth) * 100),
      });
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", measure);
      ro.disconnect();
    };
  }, [top.length]);

  const scrollToPage = (p: number) => {
    const el = trackRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    el.scrollTo({ left: p >= pages - 1 ? max : Math.max(0, p * el.clientWidth), behavior: "smooth" });
  };
  const atEnd = page >= pages - 1;
  const paused = hovered || focused || touched || writing;

  // Advance one card at a time; after the last card, glide back to the start.
  useEffect(() => {
    if (paused || pages <= 1) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const id = setInterval(() => {
      const el = trackRef.current;
      if (!el || document.hidden || reduceMotion.matches) return;
      const max = el.scrollWidth - el.clientWidth;
      if (el.scrollLeft >= max - 2) {
        el.scrollTo({ left: 0, behavior: "smooth" });
        return;
      }
      const card = el.querySelector("article");
      const step = card ? card.getBoundingClientRect().width + 12 : el.clientWidth;
      el.scrollTo({ left: Math.min(max, el.scrollLeft + step), behavior: "smooth" });
    }, AUTO_ADVANCE_MS);
    return () => clearInterval(id);
  }, [paused, pages]);

  useEffect(() => () => clearTimeout(touchTimer.current), []);

  return (
    <section
      id="reviews"
      aria-roledescription="carousel"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
      onTouchStart={() => {
        clearTimeout(touchTimer.current);
        setTouched(true);
      }}
      onTouchEnd={() => {
        touchTimer.current = setTimeout(() => setTouched(false), TOUCH_RESUME_MS);
      }}
      className="mx-auto max-w-[1440px] scroll-mt-20 px-6 py-24 md:px-14"
    >
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="eyebrow">Reviews</p>
          <h2 className="mt-3 font-serif text-[clamp(2.5rem,4.5vw,3.5rem)] leading-none">What wearers say</h2>
          {!empty && (
            <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink/80">
              <Stars value={avg} size={12} label={`Average ${avg} out of 5`} />
              <span>
                {avg.toFixed(1)} average · {count} {count === 1 ? "review" : "reviews"}
              </span>
              <button type="button" onClick={() => setWriting(true)} className="link-underline ml-1 text-ink">
                Write a review
              </button>
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!empty && (
            <Link href="/reviews" className="link-underline mr-3 text-xs">
              See all reviews
            </Link>
          )}
          <Arrow dir="left" disabled={empty || page === 0} onClick={() => scrollToPage(page - 1)} />
          <Arrow dir="right" disabled={empty || atEnd} onClick={() => scrollToPage(page + 1)} />
        </div>
      </div>

      {thanks && (
        <p role="status" className="mt-6 bg-success/10 px-4 py-3 text-xs text-success">
          Thanks, your review is posted.{" "}
          <Link href="/reviews" className="link-underline">
            See your reviews
          </Link>
        </p>
      )}

      {loading ? (
        <div className="mt-8 flex gap-3 overflow-hidden opacity-70">
          {Array.from({ length: 4 }, (_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : empty ? (
        <div className="relative mt-8">
          <div className="flex gap-3 overflow-hidden opacity-70">
            {Array.from({ length: 4 }, (_, i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
          <div className="absolute inset-0 flex items-center justify-center p-4">
            <div className="w-full max-w-[320px] border border-ink/40 bg-bg px-6 py-7 text-center shadow-sm">
              <Stars value={0} size={16} className="text-ink/60" label="No ratings yet" />
              <h3 className="mt-3 font-serif text-3xl">No reviews yet</h3>
              <p className="mt-2 text-xs leading-relaxed text-ink/75">
                Wearing SWEAR? Tell others how it fits and feels. Yours could be the first review here.
              </p>
              <button
                type="button"
                onClick={() => setWriting(true)}
                className="mt-5 bg-ink px-5 py-3 text-xs text-white hover:bg-ink/85"
              >
                Write a review
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div
            ref={trackRef}
            className="-mx-1 mt-8 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-1 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {top.map((r, i) => (
              <ReviewCard
                key={r.id}
                review={r}
                index={i + 1}
                total={top.length}
                isMine={mine.includes(r.id)}
              />
            ))}
            <div
              className={`${CARD.replace("snap-start", "snap-end")} flex flex-col justify-between bg-ink p-6 text-white`}
            >
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-white/55">
                  That&apos;s the top {top.length}
                </p>
                <h3 className="mt-4 font-serif text-3xl leading-tight">
                  Read all {count} {count === 1 ? "review" : "reviews"}
                </h3>
                <p className="mt-2 text-xs text-white/65">Filter by size, fit and rating.</p>
              </div>
              <Link href="/reviews" className="mt-6 bg-bg py-3 text-center text-xs text-ink hover:bg-white">
                See all reviews →
              </Link>
            </div>
          </div>
          <div className="mt-6 flex items-center gap-4">
            <div className="relative h-0.5 w-24 bg-line" aria-hidden="true">
              <span
                className="absolute inset-y-0 bg-ink transition-[left,width] duration-300"
                style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
              />
            </div>
            <p className="font-mono text-[10px] text-muted" aria-live="polite">
              {range.from === range.to ? range.from : `${range.from}–${range.to}`} of {top.length} top{" "}
              {top.length === 1 ? "review" : "reviews"}
            </p>
          </div>
        </>
      )}

      <WriteReviewModal
        open={writing}
        onClose={() => setWriting(false)}
        onSubmitted={() => {
          setWriting(false);
          setThanks(true);
        }}
      />
    </section>
  );
}
