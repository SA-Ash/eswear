"use client";

import { REFILL_ENABLED } from "@/lib/features";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { INSEAMS, SIZES } from "@/lib/catalog";
import { accountApi } from "@/lib/api/shop";
import { errorMessage, toApiError } from "@/lib/api/client";
import {
  initials,
  saveProfile,
  setSignedOut,
  uploadAvatar,
  useAddresses,
  useProfile,
  type Profile,
} from "@/lib/store";

const POCKETS: { id: Profile["phonePocket"]; label: string }[] = [
  { id: "left", label: "Left" },
  { id: "right-front", label: "Right front" },
  { id: "back", label: "Back" },
];

const NOTIFICATIONS: { id: keyof Profile["notifications"]; title: string; detail: string }[] = [
  // Refill Plan: switched off for now (lib/features.ts).
  ...(REFILL_ENABLED ? [{ id: "refill" as const, title: "Refill reminders", detail: "Email 5 days before each box ships" }] : []),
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
  const profile = useProfile();
  return (
    <>
      <ProfileForm profile={profile} />
      <YourData hasPassword={profile.hasPassword} />
    </>
  );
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoStatus, setPhotoStatus] = useState<string | null>(null);
  const defaultAddress = useAddresses().find((a) => a.isDefault);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo);
  }, [photo]);

  const set = <K extends keyof Profile>(key: K, value: Profile[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setSaved(false);
  };

  const field = (
    key: "firstName" | "lastName" | "email" | "phone" | "dob",
    label: string,
    type = "text",
    { readOnly = false, hint }: { readOnly?: boolean; hint?: string } = {},
  ) => (
    <label className="block text-xs text-muted">
      {label}
      <input
        type={type}
        value={draft[key]}
        onChange={(e) => set(key, e.target.value)}
        required={key === "firstName"}
        readOnly={readOnly}
        className={`${inputClass} ${readOnly ? "text-ink/70" : "text-ink"}`}
      />
      {hint && <span className="mt-1 block text-[11px] text-muted">{hint}</span>}
    </label>
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const problem = await saveProfile(draft, profile);
    setBusy(false);
    setError(problem);
    setSaved(!problem);
  }

  async function changePhoto(file: File) {
    setPhoto(URL.createObjectURL(file));
    setPhotoStatus("Uploading…");
    const problem = await uploadAvatar(file);
    setPhotoStatus(problem);
    if (!problem) setPhoto(null);
  }

  return (
    <form onSubmit={submit} className="max-w-[720px]">
      <div className="flex flex-wrap items-center justify-between gap-6">
        <div className="flex items-center gap-6">
          {photo || profile.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- local preview / signed storage URL
            <img src={photo ?? profile.avatarUrl!} alt="" className="h-24 w-24 rounded-full object-cover" />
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
              Member since {profile.memberSince}
            </p>
            {photoStatus && <p className="mt-1 text-xs text-accent">{photoStatus}</p>}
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
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void changePhoto(file);
            e.target.value = "";
          }}
        />
      </div>

      <section className="mt-12">
        <h2 className="font-serif text-3xl">Personal details</h2>
        <div className="mt-6 grid gap-x-3 gap-y-5 sm:grid-cols-2">
          {field("firstName", "First name")}
          {field("lastName", "Last name")}
          {field("email", "Email", "email", {
            readOnly: profile.emailVerified,
            hint: profile.emailVerified ? "Verified · contact us to change it" : undefined,
          })}
          {field("phone", "Phone", "tel", { readOnly: true, hint: profile.phone ? "Verified" : "Sign up with your phone to add one" })}
          {field("dob", "Date of birth", "date")}
          <label className="block text-xs text-muted">
            Default address
            <input
              readOnly
              value={defaultAddress ? `${defaultAddress.street}, ${defaultAddress.city}` : ""}
              placeholder="Add one in Addresses"
              className={`${inputClass} text-ink/70`}
            />
          </label>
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
        <button type="submit" disabled={busy} className="bg-ink px-6 py-3.5 text-white hover:bg-ink/85 disabled:bg-ink/70">
          {busy ? "Saving…" : "Save changes"}
        </button>
        <button
          type="button"
          onClick={() => setChangingPassword((v) => !v)}
          className="border border-line bg-white/60 px-6 py-3.5 hover:border-ink"
        >
          {profile.hasPassword ? "Change password" : "Set a password"}
        </button>
        <p role="status" className={`ml-3 ${error ? "text-accent" : "text-muted"}`}>
          {error ?? (saved ? "Saved." : "")}
        </p>
      </div>
      {changingPassword && <PasswordForm needsCurrent={profile.hasPassword} onDone={() => setChangingPassword(false)} />}
    </form>
  );
}

/** POST /me/password: other devices are logged out, this one stays signed in. */
function PasswordForm({ needsCurrent, onDone }: { needsCurrent: boolean; onDone: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const problem =
    next.length < 8 ? "Use at least 8 characters" : !/[A-Z]/.test(next) ? "Add an uppercase letter" : !/\d/.test(next) ? "Add a number" : null;

  async function save() {
    if (problem || (needsCurrent && !current)) return;
    setBusy(true);
    try {
      await accountApi.changePassword(needsCurrent ? current : undefined, next);
      setMessage({ ok: true, text: "Password changed. You've been logged out on your other devices." });
      setCurrent("");
      setNext("");
      setTimeout(onDone, 2500);
    } catch (err) {
      setMessage({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-6 grid max-w-[480px] gap-4 border border-line bg-white/40 p-5 text-xs text-muted">
      {needsCurrent && (
        <label className="block">
          Current password
          <input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} className={`${inputClass} text-ink`} />
        </label>
      )}
      <label className="block">
        New password
        <input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={`${inputClass} text-ink`} />
        <span className="mt-1 block text-[11px]">{next ? (problem ?? "Looks good") : "8+ characters, an uppercase letter and a number"}</span>
      </label>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy || !!problem || (needsCurrent && !current)}
          className="bg-ink px-5 py-3 text-white hover:bg-ink/85 disabled:bg-muted"
        >
          {busy ? "Saving…" : "Save password"}
        </button>
        {message && <span className={message.ok ? "text-success" : "text-accent"}>{message.text}</span>}
      </div>
    </div>
  );
}

/** DPDP (T20): download a copy of the account's data, or delete the account. */
function YourData({ hasPassword }: { hasPassword: boolean }) {
  const router = useRouter();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = typed === "DELETE" && (!hasPassword || password.length > 0);

  async function download() {
    setExporting(true);
    setExportError(null);
    try {
      const blob = await accountApi.exportData();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "swear-my-data.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportError(errorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  async function remove() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    try {
      await accountApi.deleteAccount(hasPassword ? password : undefined);
      setSignedOut();
      router.replace("/");
    } catch (err) {
      const e = toApiError(err);
      setError(e.fields.password ?? e.message);
      setBusy(false);
    }
  }

  return (
    <section className="mt-16 max-w-[720px] border-t border-line pt-10">
      <h2 className="font-serif text-3xl">Your data</h2>
      <p className="mt-3 max-w-[520px] text-xs leading-relaxed text-muted">
        Download a copy of everything we hold about you, or delete your account. Card and UPI details are held
        by Razorpay, never by us.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => void download()}
          disabled={exporting}
          className="border border-line bg-white/60 px-6 py-3.5 hover:border-ink disabled:text-muted"
        >
          {exporting ? "Preparing…" : "Download my data"}
        </button>
        <button
          type="button"
          onClick={() => setDeleting((v) => !v)}
          className="px-4 py-3.5 text-accent hover:underline"
        >
          Delete account
        </button>
        {exportError && <p className="ml-3 text-accent">{exportError}</p>}
      </div>

      {deleting && (
        <div role="dialog" aria-label="Delete account" className="mt-6 grid max-w-[480px] gap-4 border border-accent/40 bg-white/40 p-5 text-xs text-muted">
          <p className="leading-relaxed text-ink">
            This deletes your profile, addresses, wishlist, saved tips and reviews&apos; names, and cancels your
            Refill Plan. Order invoices are kept for tax, without your contact details. It can&apos;t be undone.
          </p>
          <label className="block">
            Type DELETE to confirm
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className={`${inputClass} text-ink`} />
          </label>
          {hasPassword && (
            <label className="block">
              Your password
              <input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={`${inputClass} text-ink`}
              />
            </label>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void remove()}
              disabled={busy || !ready}
              className="bg-accent px-5 py-3 text-white hover:bg-accent/85 disabled:bg-muted"
            >
              {busy ? "Deleting…" : "Delete my account"}
            </button>
            <button type="button" onClick={() => setDeleting(false)} className="text-muted hover:text-ink">
              Cancel
            </button>
          </div>
          {error && <p className="text-accent">{error}</p>}
        </div>
      )}
    </section>
  );
}
