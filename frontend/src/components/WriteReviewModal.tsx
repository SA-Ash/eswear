"use client";

import { useState } from "react";
import { COLORS, SIZES, STYLES, type ColorId, type Size } from "@/lib/catalog";
import { addReview, useProfile, useSignedIn, type Fit } from "@/lib/store";
import Modal from "./Modal";

const FITS: Fit[] = ["Runs small", "True to size", "Runs large"];
const MAX_PHOTOS = 3;
const PHOTO_MAX_PX = 800;

// Downscale an image file to a JPEG data URL so it fits in local storage.
async function shrink(file: File) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, PHOTO_MAX_PX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.8);
}
const RATING_LABELS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

const inputClass =
  "mt-1.5 w-full border bg-white/60 px-3 py-2.5 text-[13px] text-ink placeholder:text-muted focus:outline-none";
const chip = (on: boolean) =>
  `border px-2.5 py-1.5 text-xs transition-colors ${on ? "border-ink bg-ink text-white" : "border-line bg-white/60 hover:border-ink"}`;

export default function WriteReviewModal({
  open,
  onClose,
  onSubmitted,
}: {
  open: boolean;
  onClose: () => void;
  onSubmitted: () => void;
}) {
  const profile = useProfile();
  const signedIn = useSignedIn();
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [slug, setSlug] = useState(STYLES[1].slug);
  const [color, setColor] = useState<ColorId>("black");
  const [size, setSize] = useState<Size>(profile.size);
  const [fit, setFit] = useState<Fit>("True to size");
  const [photos, setPhotos] = useState<string[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  async function addPhotos(files: FileList | null) {
    if (!files) return;
    setPhotoError(null);
    const room = MAX_PHOTOS - photos.length;
    const picked = Array.from(files).filter((f) => f.type.startsWith("image/")).slice(0, room);
    try {
      const shrunk = await Promise.all(picked.map(shrink));
      setPhotos((cur) => [...cur, ...shrunk].slice(0, MAX_PHOTOS));
    } catch {
      setPhotoError("Couldn't read that image. Try a JPG or PNG.");
    }
    if (files.length > room) setPhotoError(`Up to ${MAX_PHOTOS} photos.`);
  }

  const defaultName = signedIn ? `${profile.firstName} ${profile.lastName.charAt(0)}.`.trim() : "";
  const shownName = name || defaultName;

  const errors = {
    rating: !rating ? "Pick a star rating" : undefined,
    title: !title.trim() ? "Add a short title" : undefined,
    body: body.trim().length < 20 ? "Tell us a bit more (at least 20 characters)" : undefined,
    name: !shownName.trim() ? "Add your name" : undefined,
  };
  const show = (k: keyof typeof errors) => (submitted ? errors[k] : undefined);
  const border = (k: keyof typeof errors) => (show(k) ? "border-accent" : "border-line focus:border-ink");

  function reset() {
    setRating(0);
    setTitle("");
    setBody("");
    setName("");
    setCity("");
    setFit("True to size");
    setPhotos([]);
    setPhotoError(null);
    setSubmitted(false);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    if (Object.values(errors).some(Boolean)) return;
    addReview({
      id: `r${Date.now()}`,
      rating,
      title: title.trim(),
      body: body.trim(),
      name: shownName.trim(),
      city: city.trim(),
      slug,
      color,
      size,
      fit,
      // Demo: a signed-in customer counts as a verified buyer.
      verified: signedIn,
      createdAt: new Date().toISOString(),
      photos,
      helpful: 0,
    });
    reset();
    onSubmitted();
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
                  <svg width="22" height="22" viewBox="0 0 24 24" fill={i <= (hover || rating) ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true">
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
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="e.g. Forgot I was wearing them" className={`${inputClass} ${border("title")}`} />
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
          <label className="block text-ink/80">
            Name
            <input value={shownName} onChange={(e) => setName(e.target.value)} placeholder="Marcus K." className={`${inputClass} ${border("name")}`} />
            {show("name") && <span className="mt-1 block text-accent">{show("name")}</span>}
          </label>
          <label className="block text-ink/80">
            City <span className="text-muted">(optional)</span>
            <input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Hyderabad" className={`${inputClass} border-line focus:border-ink`} />
          </label>
        </div>

        <div>
          <p className="text-ink/80">What you bought</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {STYLES.map((s) => (
              <button key={s.slug} type="button" aria-pressed={slug === s.slug} onClick={() => setSlug(s.slug)} className={chip(slug === s.slug)}>
                {s.inseam}&quot; {s.name.replace("Shield ", "")}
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
              <button key={s} type="button" aria-pressed={size === s} onClick={() => setSize(s)} className={chip(size === s)}>
                {s}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="text-ink/80">Fit</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {FITS.map((f) => (
              <button key={f} type="button" aria-pressed={fit === f} onClick={() => setFit(f)} className={chip(fit === f)}>
                {f}
              </button>
            ))}
          </div>
        </div>

        <div>
          <p className="text-ink/80">
            Photos <span className="text-muted">(optional, up to {MAX_PHOTOS})</span>
          </p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {photos.map((src, i) => (
              <div key={i} className="relative h-16 w-16">
                {/* eslint-disable-next-line @next/next/no-img-element -- local data URL preview */}
                <img src={src} alt={`Photo ${i + 1}`} className="h-full w-full object-cover" />
                <button
                  type="button"
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={() => setPhotos((cur) => cur.filter((_, j) => j !== i))}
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
                  accept="image/*"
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

        <button type="submit" className="w-full bg-ink py-3.5 text-[13px] text-white hover:bg-ink/85">
          Post review
        </button>
      </form>
    </Modal>
  );
}
