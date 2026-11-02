"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { REVIEWS_PAGE_SIZE } from "@eswear/shared";
import DeleteReviewButton from "@/components/DeleteReviewButton";
import Modal from "@/components/Modal";
import Stars from "@/components/Stars";
import WriteReviewModal from "@/components/WriteReviewModal";
import { formatDate } from "@/lib/account";
import { INSEAMS, SIZES, type Inseam, type Size } from "@/lib/catalog";
import {
  FIT_LABEL,
  loginHref,
  reviewsApi,
  useMyReviews,
  useReviewPage,
  useReviewSummary,
  type ReviewSort,
  type ReviewView,
} from "@/lib/reviews";
import { useSignedIn } from "@/lib/store";

const PER_PAGE = REVIEWS_PAGE_SIZE;

// The API filters by an exact star rating.
type RatingFilter = "all" | "5" | "4" | "3" | "2" | "1";
type Sort = ReviewSort;

const SORTS: { id: Sort; label: string }[] = [
  { id: "recent", label: "Most recent" },
  { id: "highest", label: "Highest rated" },
  { id: "lowest", label: "Lowest rated" },
  { id: "helpful", label: "Most helpful" },
];

const chip = (on: boolean) =>
  `border px-3 py-2 text-xs transition-colors ${on ? "border-ink bg-ink text-white" : "border-line bg-white/60 hover:border-ink"}`;

// Page numbers with ellipses: 1 2 3 4 … 12
function pageList(current: number, total: number): (number | "…")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages = new Set([1, total, current - 1, current, current + 1]);
  if (current <= 3) [2, 3, 4].forEach((p) => pages.add(p));
  if (current >= total - 2) [total - 3, total - 2, total - 1].forEach((p) => pages.add(p));
  const sorted = [...pages].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  return sorted.flatMap((p, i) => (i > 0 && p - sorted[i - 1] > 1 ? (["…", p] as const) : [p]));
}

export default function AllReviews() {
  const router = useRouter();
  const signedIn = useSignedIn();
  const summary = useReviewSummary();
  const myReviews = useMyReviews();
  const mine = myReviews.map((r) => r.id);
  const awaiting = myReviews.filter((r) => r.status !== "approved");
  // Votes cast on this visit (the API counts each person once) and the new counts.
  const [helped, setHelped] = useState<Record<string, number>>({});
  const [reported, setReported] = useState<string[]>([]);
  const [deleted, setDeleted] = useState(false);
  const [rating, setRating] = useState<RatingFilter>("all");
  const [withPhotos, setWithPhotos] = useState(false);
  const [size, setSize] = useState<Size | "">("");
  const [inseam, setInseam] = useState<Inseam | 0>(0);
  const [sort, setSort] = useState<Sort>("recent");
  const [page, setPage] = useState(1);
  const [writing, setWriting] = useState(false);
  const [thanks, setThanks] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);

  const avg = summary?.avg ?? 0;
  const total = summary?.count ?? 0;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 0);
  const distribution = ([5, 4, 3, 2, 1] as const).map((stars) => ({
    stars,
    pct: pct(summary?.histogram[stars] ?? 0),
  }));
  const trueToSize = summary?.trueToSizePct;

  const list = useReviewPage({
    rating: rating === "all" ? undefined : Number(rating),
    photos: withPhotos || undefined,
    size: size || undefined,
    inseam: inseam || undefined,
    sort,
    page,
  });
  const loading = !list.value;
  const filteredCount = list.value?.total ?? 0;
  const shown = list.value?.items ?? [];
  const pages = Math.max(1, Math.ceil(filteredCount / PER_PAGE));
  const current = Math.min(page, pages);
  const filtersOn = rating !== "all" || withPhotos || !!size || !!inseam;

  // Any filter or sort change goes back to page 1.
  const set =
    <T,>(setter: (v: T) => void) =>
    (v: T) => {
      setter(v);
      setPage(1);
    };

  async function vote(id: string, kind: "helpful" | "report") {
    if (!signedIn) {
      router.push(loginHref());
      return;
    }
    try {
      if (kind === "helpful") {
        const res = await reviewsApi.helpful(id);
        setHelped((h) => ({ ...h, [id]: res.helpfulCount }));
      } else {
        await reviewsApi.report(id);
        setReported((ids) => [...ids, id]);
      }
    } catch {
      // Nothing to show: the vote just didn't count.
    }
  }

  function goTo(p: number) {
    setPage(p);
    document.getElementById("review-list")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="mx-auto max-w-[1440px] px-6 pb-24 pt-14 md:px-14">
      {/* Summary */}
      <section className="grid gap-10 border-b border-line pb-10 lg:grid-cols-[1.3fr_0.7fr_1fr] lg:items-start">
        <div>
          <p className="eyebrow">Reviews</p>
          <h1 className="mt-3 font-serif text-[clamp(3rem,6vw,5rem)] leading-none">What wearers say</h1>
          <button
            type="button"
            onClick={() => setWriting(true)}
            className="mt-7 bg-ink px-6 py-3.5 text-xs text-white hover:bg-ink/85"
          >
            Write a review
          </button>
        </div>

        <div>
          <p className="font-serif text-[clamp(3.5rem,6vw,5rem)] leading-none">
            {total ? avg.toFixed(1) : "–"}
          </p>
          <Stars
            value={avg}
            size={15}
            className="mt-3"
            label={total ? `Average ${avg} out of 5` : "No ratings yet"}
          />
          <p className="mt-2 text-xs text-ink/70">
            {total} {total === 1 ? "review" : "reviews"}
          </p>
        </div>

        <div>
          <ul className="space-y-1.5">
            {distribution.map((d) => (
              <li key={d.stars} className="grid grid-cols-[28px_1fr_40px] items-center gap-3 text-[11px]">
                <span>{d.stars} ★</span>
                <span className="relative h-1.5 bg-line" role="img" aria-label={`${d.pct}% ${d.stars} star`}>
                  <span className="absolute inset-y-0 left-0 bg-ink" style={{ width: `${d.pct}%` }} />
                </span>
                <span className="text-right font-mono text-muted">{d.pct}%</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-ink/80">
            Fit: <span className="text-ink">{trueToSize == null ? "–" : `${trueToSize}% true to size`}</span>
          </p>
        </div>
      </section>

      {(thanks || deleted) && (
        <p role="status" className="mt-6 bg-success/10 px-4 py-3 text-xs text-success">
          {deleted ? "Your review was deleted." : "Thanks, your review is posted."}
        </p>
      )}

      {awaiting.length > 0 && (
        <section aria-labelledby="awaiting" className="border-b border-line pt-8">
          <h2 id="awaiting" className="eyebrow">
            Your {awaiting.length === 1 ? "review" : "reviews"} awaiting check
          </h2>
          <ul>
            {awaiting.map((r) => (
              <ReviewRow
                key={r.id}
                review={r}
                helpfulCount={r.helpfulCount}
                votedHelpful={false}
                reported={false}
                isMine
                onDeleted={() => {
                  setThanks(false);
                  setDeleted(true);
                }}
                onPhoto={setPhoto}
              />
            ))}
          </ul>
        </section>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line py-6">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ["all", "All"],
              ["5", "5 ★"],
              ["4", "4 ★"],
              ["3", "3 ★"],
              ["2", "2 ★"],
              ["1", "1 ★"],
            ] as [RatingFilter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={rating === id}
              onClick={() => set(setRating)(id)}
              className={chip(rating === id)}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={withPhotos}
            onClick={() => set(setWithPhotos)(!withPhotos)}
            className={chip(withPhotos)}
          >
            With photos
          </button>
          <label className={`${chip(!!size)} relative`}>
            <span className="pointer-events-none">{size ? `Size ${size}` : "Size"} ▾</span>
            <select
              value={size}
              onChange={(e) => set(setSize)(e.target.value as Size | "")}
              aria-label="Filter by size"
              className="absolute inset-0 cursor-pointer opacity-0"
            >
              <option value="">Any size</option>
              {SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className={`${chip(!!inseam)} relative`}>
            <span className="pointer-events-none">{inseam ? `${inseam}" inseam` : "Inseam"} ▾</span>
            <select
              value={inseam}
              onChange={(e) => set(setInseam)(Number(e.target.value) as Inseam | 0)}
              aria-label="Filter by inseam"
              className="absolute inset-0 cursor-pointer opacity-0"
            >
              <option value={0}>Any inseam</option>
              {INSEAMS.map((i) => (
                <option key={i} value={i}>
                  {i}&quot;
                </option>
              ))}
            </select>
          </label>
          {filtersOn && (
            <button
              type="button"
              onClick={() => {
                setRating("all");
                setWithPhotos(false);
                setSize("");
                setInseam(0);
                setPage(1);
              }}
              className="link-underline ml-2 text-xs text-muted hover:text-ink"
            >
              Clear
            </button>
          )}
        </div>
        <label className="flex items-center gap-1 text-xs text-muted">
          Sort:
          <select
            value={sort}
            onChange={(e) => set(setSort)(e.target.value as Sort)}
            className="cursor-pointer bg-transparent font-medium text-ink focus:outline-none"
          >
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* List */}
      <div id="review-list" className="scroll-mt-24">
        <div className="flex justify-between border-b border-ink/70 py-4 text-xs text-ink/80">
          <p>
            {filteredCount
              ? `Showing ${(current - 1) * PER_PAGE + 1}–${(current - 1) * PER_PAGE + shown.length} of ${filteredCount} ${
                  filteredCount === 1 ? "review" : "reviews"
                }`
              : "No reviews to show"}
          </p>
          {pages > 1 && (
            <p>
              Page {current} of {pages}
            </p>
          )}
        </div>

        {loading ? (
          <p className="py-20 text-center text-xs text-muted">
            {list.error ? "Couldn't load reviews. Please try again." : "Loading reviews…"}
          </p>
        ) : filteredCount === 0 ? (
          <div className="py-20 text-center">
            <p className="font-serif text-3xl">
              {total ? "No reviews match those filters" : "No reviews yet"}
            </p>
            <p className="mt-2 text-xs text-ink/70">
              {total ? "Try clearing a filter." : "Wearing SWEAR? Yours could be the first review."}
            </p>
            {!total && (
              <button
                type="button"
                onClick={() => setWriting(true)}
                className="mt-5 bg-ink px-5 py-3 text-xs text-white"
              >
                Write a review
              </button>
            )}
          </div>
        ) : (
          <ul>
            {shown.map((r) => (
              <ReviewRow
                key={r.id}
                review={r}
                helpfulCount={helped[r.id] ?? r.helpfulCount}
                votedHelpful={r.id in helped}
                reported={reported.includes(r.id)}
                onHelpful={() => vote(r.id, "helpful")}
                onReport={() => vote(r.id, "report")}
                isMine={mine.includes(r.id)}
                onDeleted={() => {
                  setThanks(false);
                  setDeleted(true);
                }}
                onPhoto={setPhoto}
              />
            ))}
          </ul>
        )}
      </div>

      {/* Pagination */}
      {pages > 1 && (
        <nav aria-label="Review pages" className="mt-10 flex flex-wrap justify-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => goTo(current - 1)}
            disabled={current === 1}
            className="border border-line px-4 py-2.5 hover:border-ink disabled:cursor-default disabled:text-muted disabled:hover:border-line"
          >
            ← Prev
          </button>
          {pageList(current, pages).map((p, i) =>
            p === "…" ? (
              <span key={`gap-${i}`} className="px-3 py-2.5 text-muted">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                aria-current={p === current ? "page" : undefined}
                onClick={() => goTo(p)}
                className={`min-w-10 border px-3 py-2.5 ${p === current ? "border-ink bg-ink text-white" : "border-line hover:border-ink"}`}
              >
                {p}
              </button>
            ),
          )}
          <button
            type="button"
            onClick={() => goTo(current + 1)}
            disabled={current === pages}
            className="border border-line px-4 py-2.5 hover:border-ink disabled:cursor-default disabled:text-muted disabled:hover:border-line"
          >
            Next →
          </button>
        </nav>
      )}

      <WriteReviewModal
        open={writing}
        onClose={() => setWriting(false)}
        onSubmitted={() => {
          setWriting(false);
          setDeleted(false);
          setThanks(true);
          setSort("recent");
          setPage(1);
        }}
      />
      <Modal open={!!photo} onClose={() => setPhoto(null)} title="Customer photo">
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element -- customer photo (resized by the API)
          <img src={photo} alt="Customer photo" className="max-h-[70vh] w-full object-contain" />
        )}
      </Modal>
    </div>
  );
}

function ReviewRow({
  review,
  helpfulCount,
  votedHelpful,
  reported,
  isMine,
  onHelpful,
  onReport,
  onDeleted,
  onPhoto,
}: {
  review: ReviewView;
  helpfulCount: number;
  votedHelpful: boolean;
  reported: boolean;
  isMine: boolean;
  onHelpful?: () => void;
  onReport?: () => void;
  onDeleted: () => void;
  onPhoto: (src: string) => void;
}) {
  const pending = review.status !== "approved";
  return (
    <li className="grid gap-4 border-b border-line py-7 sm:grid-cols-[200px_1fr] sm:gap-10">
      <div className="text-xs leading-relaxed">
        <p className="font-medium">
          {review.author.displayName}
          {review.author.city && `, ${review.author.city}`}
        </p>
        {review.verified && <p className="text-success">Verified buyer</p>}
        {isMine && (
          <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-accent">
            {review.status === "pending"
              ? "Your review · being checked"
              : review.status === "rejected"
                ? "Your review · not published"
                : "Your review"}
          </p>
        )}
        <dl className="mt-3 space-y-0.5 text-ink/70">
          <div>
            <dt className="inline">Size: </dt>
            <dd className="inline">
              {review.bought.size} · {review.bought.inseam}&quot;
            </dd>
          </div>
          <div>
            <dt className="inline">Colour: </dt>
            <dd className="inline">{review.bought.colorName}</dd>
          </div>
          <div>
            <dt className="inline">Fit: </dt>
            <dd className="inline">{FIT_LABEL[review.fit]}</dd>
          </div>
        </dl>
      </div>

      <div>
        <div className="flex items-center justify-between gap-4">
          <Stars value={review.rating} size={14} />
          <time dateTime={review.createdAt} className="text-[11px] text-muted">
            {formatDate(review.createdAt.slice(0, 10))}
          </time>
        </div>
        <h2 className="mt-3 text-[15px] font-medium">{review.title}</h2>
        <p className="mt-2 max-w-3xl whitespace-pre-line text-[13px] leading-relaxed text-ink/80">
          {review.body}
        </p>
        {review.photos.length > 0 && (
          <div className="mt-4 flex gap-2">
            {review.photos.map(({ url: src }, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onPhoto(src)}
                aria-label={`View photo ${i + 1}`}
                className="h-20 w-20 overflow-hidden"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- customer photo (resized by the API) */}
                <img
                  src={src}
                  alt=""
                  className="h-full w-full object-cover transition-transform hover:scale-105"
                />
              </button>
            ))}
          </div>
        )}
        <div className="mt-4 flex items-center gap-4 text-[11px] text-ink/70">
          {!pending && (
            <span>
              Helpful?{" "}
              <button
                type="button"
                onClick={onHelpful}
                disabled={votedHelpful}
                className="link-underline text-ink disabled:cursor-default disabled:no-underline disabled:text-success"
              >
                {votedHelpful ? "Thanks" : "Yes"} ({helpfulCount})
              </button>
            </span>
          )}
          {isMine ? (
            <DeleteReviewButton id={review.id} title={review.title} onDeleted={onDeleted} />
          ) : reported ? (
            <span className="text-muted">Reported. We&apos;ll take a look.</span>
          ) : (
            <button type="button" onClick={onReport} className="link-underline hover:text-ink">
              Report
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
