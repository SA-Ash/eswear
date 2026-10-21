"use client";

import { useEffect, useRef, useState } from "react";
import { INSEAMS, SIZES } from "@/lib/catalog";
import { initials, saveProfile, useProfile, type Profile } from "@/lib/store";

const POCKETS: { id: Profile["phonePocket"]; label: string }[] = [
  { id: "left", label: "Left" },
  { id: "right-front", label: "Right front" },
  { id: "back", label: "Back" },
];

const NOTIFICATIONS: { id: keyof Profile["notifications"]; title: string; detail: string }[] = [
  { id: "refill", title: "Refill reminders", detail: "Email 5 days before each box ships" },
  { id: "backInStock", title: "Back-in-stock alerts", detail: "For sizes saved in your wishlist" },
  { id: "journal", title: "Journal & new releases", detail: "About once a month" },
];

const inputClass =
  "mt-2 w-full border border-line bg-white/60 px-3 py-3 text-[13px] focus:border-ink focus:outline-none";

function chipClass(active: boolean) {
  return `border px-2.5 py-1.5 text-xs transition-colors ${
    active ? "border-ink bg-ink text-white" : "border-line bg-white/60 hover:border-ink"
  }`;
}

function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? "bg-ink" : "bg-line"}`}
    >
      <span
        className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-[left] ${
          checked ? "left-[18px]" : "left-0.5"
        }`}
      />
    </button>
  );
}

export default function AccountProfile() {
  return <ProfileForm profile={useProfile()} />;
}

function ProfileForm({ profile }: { profile: Profile }) {
  const [draft, setDraft] = useState(profile);
  const [base, setBase] = useState(profile);
  // Reset the draft when the stored profile changes (hydration from storage, save).
  if (profile !== base) {
    setBase(profile);
    setDraft(profile);
  }
  const [saved, setSaved] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo);
  }, [photo]);

  const set = <K extends keyof Profile>(key: K, value: Profile[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setSaved(false);
  };

  const field = (key: "firstName" | "lastName" | "email" | "phone" | "dob" | "address", label: string, type = "text") => (
    <label className="block text-xs text-muted">
      {label}
      <input
        type={type}
        value={draft[key]}
        onChange={(e) => set(key, e.target.value)}
        required={key === "firstName" || key === "email"}
        className={`${inputClass} text-ink`}
      />
    </label>
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    saveProfile({ ...draft, firstName: draft.firstName.trim(), lastName: draft.lastName.trim() });
    setSaved(true);
  }

  return (
    <form onSubmit={submit} className="max-w-[720px]">
      <div className="flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-6">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- local blob preview
            <img src={photo} alt="" className="h-24 w-24 rounded-full object-cover" />
          ) : (
            <span className="flex h-24 w-24 items-center justify-center rounded-full bg-ink font-serif text-4xl text-white">
              {initials(draft)}
            </span>
          )}
          <div>
            <h1 className="font-serif text-[clamp(2.25rem,4vw,3rem)] leading-none">
              {draft.firstName} {draft.lastName}
            </h1>
            <p className="mt-2 text-xs text-muted">
              Member since {profile.memberSince} · Refill Plan active
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="border border-ink px-4 py-2.5 text-xs hover:bg-ink hover:text-white"
        >
          Change photo
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) setPhoto(URL.createObjectURL(file));
          }}
        />
      </div>

      <section className="mt-12">
        <h2 className="font-serif text-3xl">Personal details</h2>
        <div className="mt-6 grid gap-x-3 gap-y-5 sm:grid-cols-2">
          {field("firstName", "First name")}
          {field("lastName", "Last name")}
          {field("email", "Email", "email")}
          {field("phone", "Phone", "tel")}
          {field("dob", "Date of birth")}
          {field("address", "Default address")}
        </div>
      </section>

      <section className="mt-12">
        <h2 className="font-serif text-3xl">Fit preferences</h2>
        <div className="mt-6 grid gap-6 text-xs text-muted sm:grid-cols-3">
          <div>
            <p>Size</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {SIZES.map((s) => (
                <button key={s} type="button" aria-pressed={draft.size === s} onClick={() => set("size", s)} className={chipClass(draft.size === s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
          <div>
            <p>Inseam</p>
            <div className="mt-2 flex gap-1.5">
              {INSEAMS.map((i) => (
                <button key={i} type="button" aria-pressed={draft.inseam === i} onClick={() => set("inseam", i)} className={chipClass(draft.inseam === i)}>
                  {i}&quot;
                </button>
              ))}
            </div>
          </div>
          <div>
            <p>Phone usually carried in</p>
            <div className="mt-2 flex gap-1.5">
              {POCKETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={draft.phonePocket === p.id}
                  onClick={() => set("phonePocket", p.id)}
                  className={chipClass(draft.phonePocket === p.id)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="mt-12">
        <h2 className="font-serif text-3xl">Notifications</h2>
        <ul className="mt-4">
          {NOTIFICATIONS.map((n) => (
            <li key={n.id} className="flex items-center justify-between gap-6 border-b border-line py-4 text-xs">
              <div>
                <p className="text-ink">{n.title}</p>
                <p className="mt-1 text-muted">{n.detail}</p>
              </div>
              <Toggle
                label={n.title}
                checked={draft.notifications[n.id]}
                onChange={(v) => set("notifications", { ...draft.notifications, [n.id]: v })}
              />
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-10 flex flex-wrap items-center gap-2 text-xs">
        <button type="submit" className="bg-ink px-6 py-3.5 text-white hover:bg-ink/85">
          Save changes
        </button>
        <button
          type="button"
          onClick={() => setResetSent(true)}
          className="border border-line bg-white/60 px-6 py-3.5 hover:border-ink"
        >
          Change password
        </button>
        <p role="status" className="ml-3 text-muted">
          {saved ? "Saved." : resetSent ? `Reset link sent to ${profile.email}.` : ""}
        </p>
      </div>
    </form>
  );
}
