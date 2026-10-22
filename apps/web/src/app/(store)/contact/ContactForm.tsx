"use client";

import { REFILL_ENABLED } from "@/lib/features";
import Link from "next/link";
import { useLayoutEffect, useState } from "react";
import { ApiError, errorMessage } from "@/lib/api/client";
import { contentApi } from "@/lib/content";

const CONTACT = {
  phone: "90521 09991",
  emails: ["sales@eswear.in", "info@eswear.in"],
  address:
    "FNO 303, Fortune Greenview apartments, Military Dairy Farm Rd, Mythri Nagar, Old Bowenpally, Hyderabad, Telangana 500011",
  company: "eShieldz Healthcare Technologies Pvt. Ltd.",
};

// TODO: replace with the real profile URLs.
const SOCIALS = [
  { label: "Instagram", href: "https://www.instagram.com/" },
  { label: "X", href: "https://x.com/" },
  { label: "LinkedIn", href: "https://www.linkedin.com/" },
];

const inputClass =
  "mt-2 w-full border border-line bg-white/60 px-3 py-3.5 text-[13px] text-ink placeholder:text-muted/70 focus:border-ink focus:outline-none";

type Sent = { firstName: string; email: string };

export default function ContactForm() {
  const [sent, setSent] = useState<Sent | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Record<string, string>>({});

  // Show a fresh form if the visitor navigates away and comes back
  // (Activity keeps this page's state alive while it's hidden).
  useLayoutEffect(() => () => setSent(null), []);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const value = (k: string) => String(data.get(k) ?? "").trim();
    setSending(true);
    setError("");
    setFields({});
    try {
      await contentApi.contact({
        firstName: value("firstName"),
        lastName: value("lastName"),
        email: value("email"),
        phone: value("phone"),
        message: value("message"),
        website: value("website") || undefined,
      });
      setSent({ firstName: value("firstName"), email: value("email") });
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fields).length) {
        // The optional-phone union reports a generic message.
        const f = { ...err.fields };
        if (f.phone) f.phone = "Enter a 10-digit mobile number";
        setFields(f);
      }
      else setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-6 py-24 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full border border-ink/70">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
        </span>
        <h1 className="mt-6 font-serif text-[clamp(3rem,6vw,4.5rem)] leading-none">Thanks, {sent.firstName}.</h1>
        <p role="status" className="mt-5 text-[13px] leading-relaxed text-ink/80">
          We&apos;ve received your message and sent a copy to {sent.email}. Expect a reply within one business
          day.
        </p>
        <Link href="/shop" className="mt-8 border border-ink px-6 py-3.5 text-xs hover:bg-ink hover:text-white">
          Back to shop
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto grid max-w-[1440px] gap-12 px-6 pb-24 pt-16 md:px-14 lg:grid-cols-[1.1fr_1fr] lg:gap-14 lg:pt-20">
      <div>
        <p className="eyebrow">Contact us</p>
        <h1 className="mt-4 font-serif text-[clamp(3rem,6vw,4.5rem)] leading-none">Get in touch.</h1>
        <p className="mt-5 max-w-[420px] text-[13px] leading-relaxed text-ink/80">
          Sizing, orders{REFILL_ENABLED ? ", your Refill Plan" : ""} or the science. Send us a message and we&apos;ll reply within one
          business day.
        </p>

        <form onSubmit={submit} className="mt-8 space-y-5 text-xs">
          {/* Honeypot: hidden from people, bots fill it in. */}
          <div aria-hidden="true" className="absolute left-[-9999px] h-px w-px overflow-hidden">
            <label>
              Website
              <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
          <div className="grid gap-5 sm:grid-cols-2 sm:gap-3">
            <label className="block">
              First name
              <input name="firstName" required autoComplete="given-name" placeholder="Marcus" className={inputClass} />
              <FieldError msg={fields.firstName} />
            </label>
            <label className="block">
              Last name
              <input name="lastName" autoComplete="family-name" placeholder="Kade" className={inputClass} />
              <FieldError msg={fields.lastName} />
            </label>
          </div>
          <label className="block">
            Email
            <input
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="you@email.com"
              className={inputClass}
            />
            <FieldError msg={fields.email} />
          </label>
          <label className="block">
            Phone number
            <input
              name="phone"
              type="tel"
              autoComplete="tel"
              placeholder="+91 00000 00000"
              pattern="[+0-9 ()\-]{7,20}"
              title="Digits, spaces and + only"
              className={inputClass}
            />
            <FieldError msg={fields.phone} />
          </label>
          <label className="block">
            Message
            <textarea
              name="message"
              required
              rows={6}
              placeholder="How can we help?"
              minLength={10}
              className={`${inputClass} resize-y`}
            />
            <FieldError msg={fields.message} />
          </label>
          {error && (
            <p role="alert" className="text-accent">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={sending}
            className="bg-ink px-9 py-4 text-[13px] text-white hover:bg-ink/85 disabled:bg-muted"
          >
            {sending ? "Sending…" : "Submit"}
          </button>
        </form>
      </div>

      <aside className="self-start bg-surface p-8 lg:p-10">
        <h2 className="font-serif text-3xl">Contact info</h2>
        <dl className="mt-6 text-[13px]">
          <div className="border-b border-line pb-5">
            <dt className="eyebrow !text-muted">Phone</dt>
            <dd className="mt-2">
              <a href={`tel:+91${CONTACT.phone.replace(/\s/g, "")}`} className="hover:underline">
                {CONTACT.phone}
              </a>
            </dd>
          </div>
          <div className="border-b border-line py-5">
            <dt className="eyebrow !text-muted">Email</dt>
            {CONTACT.emails.map((e) => (
              <dd key={e} className="mt-2">
                <a href={`mailto:${e}`} className="hover:underline">
                  {e}
                </a>
              </dd>
            ))}
          </div>
          <div className="border-b border-line py-5">
            <dt className="eyebrow !text-muted">Address</dt>
            <dd className="mt-2 leading-relaxed">{CONTACT.address}</dd>
          </div>
          <div className="border-b border-line py-5">
            <dt className="eyebrow !text-muted">Company</dt>
            <dd className="mt-2">{CONTACT.company}</dd>
          </div>
        </dl>
        <ul className="mt-6 flex gap-5 text-xs">
          {SOCIALS.map((s) => (
            <li key={s.label}>
              <a href={s.href} target="_blank" rel="noopener noreferrer" className="link-underline">
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <span className="mt-1.5 block text-accent">{msg}</span>;
}
