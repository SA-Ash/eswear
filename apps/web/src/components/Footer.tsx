import Link from "next/link";
import { REFILL_ENABLED } from "@/lib/features";
import Logo from "./Logo";
import NewsletterSignup from "./NewsletterSignup";

const OFFICE = {
  company: "eShieldz Healthcare Technologies Pvt. Ltd.",
  address: "FNO 303, Fortune Greenview apartments, Military Dairy Farm Rd, Mythri Nagar, Old Bowenpally, Hyderabad, Telangana 500011",
  phone: "90521 09991",
  emails: ["sales@eswear.in", "info@eswear.in"],
};

// Google Maps search link for the office (opens the app on phones).
const MAPS_URL = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
  `${OFFICE.company}, ${OFFICE.address}`,
)}`;

// Pages that don't exist yet (shipping, returns, privacy) point to Contact.
const COLUMNS = [
  {
    title: "Shop",
    links: [
      { label: "Boxer briefs", href: "/shop" },
      { label: "3-packs", href: "/shop?pack=3-pack" },
      ...(REFILL_ENABLED ? [{ label: "Refill Plan", href: "/account/refill" }] : []),
      { label: "Sale", href: "/shop" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "Technology", href: "/science" },
      { label: "About", href: "/about" },
      { label: "Reviews", href: "/reviews" },
      { label: "Contact", href: "/contact" },
    ],
  },
  {
    title: "Help",
    links: [
      { label: "Shipping", href: "/contact" },
      { label: "Returns & exchanges", href: "/contact" },
      { label: "Size guide", href: "/products/shield-boxer-brief" },
      { label: "Privacy policy", href: "/contact" },
    ],
  },
];

// TODO: replace with the real profile URLs.
const SOCIALS = [
  { label: "Instagram", href: "https://www.instagram.com/" },
  { label: "LinkedIn", href: "https://www.linkedin.com/" },
  { label: "YouTube", href: "https://www.youtube.com/" },
];

export default function Footer() {
  return (
    <footer className="mt-auto bg-footer text-white">
      <div className="mx-auto max-w-[1440px] px-6 pt-16 md:px-14">
        <div className="grid gap-12 md:grid-cols-[1.6fr_1fr_1fr_1fr]">
          <div className="max-w-sm text-[13px] leading-relaxed text-white/70">
            <Logo light full className="h-8" />
            <p className="mt-8 font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">Office</p>
            <p className="mt-2">{OFFICE.company}</p>
            <address className="mt-2 not-italic">
              <a
                href={MAPS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="transition-colors hover:text-white hover:underline"
              >
                {OFFICE.address}
              </a>
            </address>
            <a
              href={MAPS_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 text-[12px] text-white/80 underline decoration-white/30 underline-offset-4 transition-colors hover:text-white hover:decoration-white"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
                <circle cx="12" cy="10" r="2.3" />
              </svg>
              Open in Google Maps
              <span className="sr-only">(opens in a new tab)</span>
            </a>
            <p className="mt-4 text-white">
              <a href={`tel:+91${OFFICE.phone.replace(/\s/g, "")}`} className="hover:underline">
                {OFFICE.phone}
              </a>
            </p>
            <p className="text-white">
              {OFFICE.emails.map((e, i) => (
                <span key={e}>
                  {i > 0 && " · "}
                  <a href={`mailto:${e}`} className="hover:underline">
                    {e}
                  </a>
                </span>
              ))}
            </p>
          </div>
          {COLUMNS.map((col) => (
            <div key={col.title} className="text-[13px]">
              <p className="mb-4">{col.title}</p>
              <ul className="space-y-3 text-white/60">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link href={l.href} className="transition-colors hover:text-white">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-12 border-t border-white/10 pt-10">
          <NewsletterSignup />
        </div>

        <div className="mt-14 flex flex-col gap-3 border-t border-white/10 py-7 text-[11px] text-white/50 sm:flex-row sm:items-center sm:justify-between">
          <p>© 2026 {OFFICE.company} All rights reserved.</p>
          <p>
            {SOCIALS.map((s, i) => (
              <span key={s.label}>
                {i > 0 && " · "}
                <a href={s.href} target="_blank" rel="noopener noreferrer" className="hover:text-white">
                  {s.label}
                </a>
              </span>
            ))}
          </p>
        </div>
      </div>
    </footer>
  );
}
