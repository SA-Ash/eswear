"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MAX_REVIEW_PHOTOS, UPLOAD_RULES, type ReviewFit } from "@eswear/shared";
import { errorMessage } from "@/lib/api/client";
import { COLORS, SIZES, STYLES, getStyle, type ColorId, type Size } from "@/lib/catalog";
import { FIT_LABEL, loginHref, reloadReviews, reviewsApi, uploadReviewPhotos } from "@/lib/reviews";
import { useProfile, useSignedIn } from "@/lib/store";
import Modal from "./Modal";

const FITS: ReviewFit[] = ["small", "true", "large"];
const MAX_PHOTOS = MAX_REVIEW_PHOTOS;
const PHOTO_RULE = UPLOAD_RULES.review_photo;
const RATING_LABELS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

const inputClass =
  "mt-1.5 w-full border bg-white/60 px-3 py-2.5 text-[13px] text-ink placeholder:text-muted focus:outline-none";
const chip = (on: boolean) =>
  `border px-2.5 py-1.5 text-xs transition-colors ${on ? "border-ink bg-ink text-white" : "border-line bg-white/60 hover:border-ink"}`;

export default function WriteReviewModal({
  open,
  onClose,
  onSubmitted,
  product,
}: {
  open: boolean;
  onClose: () => void;
  onSubmitted: () => void;
  /** Preselects the product (slug). */
  product?: string;
}) {
  const router = useRouter();
  const profile = useProfile();
  const signedIn = useSignedIn();
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [city, setCity] = useState("");
  const [slug, setSlug] = useState(getStyle(product ?? "")?.slug ?? STYLES[0].slug);
  const [color, setColor] = useState<ColorId>("black");
  const [size, setSize] = useState<Size>(profile.size ?? "M");
  const [fit, setFit] = useState<ReviewFit>("true");
  // Picked files with a local preview URL; uploaded when the review is posted.
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function addPhotos(files: FileList | null) {
    if (!files) return;
    setPhotoError(null);
    const room = MAX_PHOTOS - photos.length;
    const all = Array.from(files);
    const ok = all.filter(
      (f) => (PHOTO_RULE.contentTypes as readonly string[]).includes(f.type) && f.size <= PHOTO_RULE.maxBytes,
    );
    if (ok.length < all.length)
      setPhotoError(`Use JPEG, PNG or WebP images up to ${PHOTO_RULE.maxBytes / (1024 * 1024)} MB.`);
    else if (all.length > room) setPhotoError(`Up to ${MAX_PHOTOS} photos.`);
    setPhotos((cur) => [
      ...cur,
      ...ok.slice(0, room).map((file) => ({ file, url: URL.createObjectURL(file) })),
    ]);
  }

  function removePhoto(i: number) {
    setPhotos((cur) => {
      URL.revokeObjectURL(cur[i].url);
      return cur.filter((_, j) => j !== i);
    });
  }

  // The name shown on the review comes from the account ("Marcus K.").
  const shownName = `${profile.firstName} ${profile.lastName.charAt(0)}${profile.lastName ? "." : ""}`.trim();

  const errors = {
    rating: !rating ? "Pick a star rating" : undefined,
    title: !title.trim() ? "Add a short title" : undefined,
    body: body.trim().length < 20 ? "Tell us a bit more (at least 20 characters)" : undefined,
  };
  const show = (k: keyof typeof errors) => (submitted ? errors[k] : undefined);
  const border = (k: keyof typeof errors) => (show(k) ? "border-accent" : "border-line focus:border-ink");

  function reset() {
    setRating(0);
    setTitle("");
    setBody("");
    setCity("");
    setFit("true");
    photos.forEach((p) => URL.revokeObjectURL(p.url));
    setPhotos([]);
    setPhotoError(null);
    setSubmitted(false);
    setError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean) || sending) return;
    setSending(true);
    setError(null);
    try {
      const photoKeys = await uploadReviewPhotos(photos.map((p) => p.file));
      await reviewsApi.submit({
        product: slug,
        rating,
        title: title.trim(),
        body: body.trim(),
        bought: { size, inseam: getStyle(slug)!.inseam, color },
        fit,
        photoKeys,
        city: city.trim() || undefined,
      });
      reset();
      reloadReviews();
      onSubmitted();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Write a review"
      subtitle="How do they fit and feel? Your review helps the next person pick."
    >
      {!signedIn ? (
        <div className="space-y-4 text-xs">
          <p className="leading-relaxed text-ink/80">
            Log in to write a review. It shows your first name and initial, and a verified badge if you bought
            the pair.
          </p>
          <button
            type="button"
            onClick={() => router.push(loginHref())}
            className="block w-full bg-ink py-3.5 text-center text-[13px] text-white hover:bg-ink/85"
          >
            Log in to write a review
          </button>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-5 text-xs">
          <div>
            <p className="text-ink/80">Your rating</p>
            <div className="mt-1.5 flex items-center gap-3">
              <div className="flex" onMouseLeave={() => setHover(0)} role="radiogroup" aria-label="Rating">
                {[1, 2, 3, 4, 5].map((i) => (
                  <button
                    key={i}
                    type="button"
                    role="radio"
                    aria-checked={rating === i}
                    aria-label={`${i} star${i > 1 ? "s" : ""}`}
                    onMouseEnter={() => setHover(i)}
                    onClick={() => setRating(i)}
                    className="p-0.5 text-ink"
                  >
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill={i <= (hover || rating) ? "currentColor" : "none"}
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8L12 2.8z" />
                    </svg>
                  </button>
                ))}
              </div>
              <span className="text-muted">{RATING_LABELS[hover || rating]}</span>
            </div>
            {show("rating") && <span className="mt-1 block text-accent">{show("rating")}</span>}
          </div>

          <label className="block text-ink/80">
            Title
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={80}
              placeholder="e.g. Forgot I was wearing them"
              className={`${inputClass} ${border("title")}`}
            />
            {show("title") && <span className="mt-1 block text-accent">{show("title")}</span>}
          </label>

          <label className="block text-ink/80">
            Review
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={4}
              maxLength={1000}
              placeholder="Fit, comfort, how they hold up in the wash…"
              className={`${inputClass} resize-y ${border("body")}`}
            />
            {show("body") && <span className="mt-1 block text-accent">{show("body")}</span>}
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="text-ink/80">
              Shown as
              <p className="mt-1.5 border border-line bg-white/30 px-3 py-2.5 text-[13px] text-ink">
                {shownName || "Your name"}
              </p>
            </div>
            <label className="block text-ink/80">
              City <span className="text-muted">(optional)</span>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Hyderabad"
                className={`${inputClass} border-line focus:border-ink`}
              />
            </label>
          </div>

          <div>
            <p className="text-ink/80">What you bought</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {STYLES.map((s) => (
                <button
                  key={s.slug}
                  type="button"
                  aria-pressed={slug === s.slug}
                  onClick={() => setSlug(s.slug)}
                  className={chip(slug === s.slug)}
                >
                  {s.inseam}&quot; {s.name.replace("Shielded ", "")}
                </button>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {COLORS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-label={c.name}
                  aria-pressed={color === c.id}
                  title={c.name}
                  onClick={() => setColor(c.id)}
                  className={`mr-1 h-5 w-5 rounded-full ring-offset-2 ring-offset-bg ${color === c.id ? "ring-1 ring-ink" : "hover:ring-1 hover:ring-line"}`}
                  style={{ background: c.hex }}
                />
              ))}
              <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />
              {SIZES.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={size === s}
                  onClick={() => setSize(s)}
                  className={chip(size === s)}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-ink/80">Fit</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {FITS.map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={fit === f}
                  onClick={() => setFit(f)}
                  className={chip(fit === f)}
                >
                  {FIT_LABEL[f]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-ink/80">
              Photos <span className="text-muted">(optional, up to {MAX_PHOTOS})</span>
            </p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {photos.map((p, i) => (
                <div key={p.url} className="relative h-16 w-16">
                  {/* eslint-disable-next-line @next/next/no-img-element -- local blob URL preview */}
                  <img src={p.url} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
                  <button
                    type="button"
                    aria-label={`Remove photo ${i + 1}`}
                    onClick={() => removePhoto(i)}
                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-ink text-[10px] text-white"
                  >
                    ✕
                  </button>
                </div>
              ))}
              {photos.length < MAX_PHOTOS && (
                <label className="flex h-16 w-16 cursor-pointer flex-col items-center justify-center border border-dashed border-[#bdbab2] text-[10px] text-muted hover:border-ink hover:text-ink">
                  <span className="text-lg leading-none">+</span>
                  Add
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    className="sr-only"
                    onChange={(e) => {
                      addPhotos(e.target.files);
                      e.target.value = "";
                    }}
                  />
                </label>
              )}
            </div>
            {photoError && <span className="mt-1 block text-accent">{photoError}</span>}
          </div>

          {error && (
            <p role="alert" className="text-accent">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={sending}
            className="w-full bg-ink py-3.5 text-[13px] text-white hover:bg-ink/85 disabled:opacity-60"
          >
            {sending ? "Posting…" : "Post review"}
          </button>
          <p className="text-center text-[11px] text-muted">
            Your review appears on the site as soon as you post it.
          </p>
        </form>
      )}
    </Modal>
  );
}
