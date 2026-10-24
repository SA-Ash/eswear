"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { REFILL_ENABLED } from "@/lib/features";
import { initials, signOut, useProfile, type Profile } from "@/lib/store";

// Signed-in profile pill. Hover or keyboard focus opens a panel with the
// customer's photo and name, account shortcuts, help and log out (the
// signed-in counterpart of GuestMenu).

function Avatar({ profile, size }: { profile: Profile; size: "sm" | "lg" }) {
  const box = size === "lg" ? "h-12 w-12 text-sm" : "h-7 w-7 text-[10px]";
  return profile.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element -- signed URL from our API / storage
    <img src={profile.avatarUrl} alt="" className={`${box} rounded-full object-cover`} />
  ) : (
    <span className={`${box} flex items-center justify-center rounded-full bg-ink font-medium text-white`}>
      {initials(profile)}
    </span>
  );
}

// 16px line icons, same stroke as the header's.
const ICONS: Record<string, React.ReactNode> = {
  profile: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
    </>
  ),
  orders: (
    <>
      <path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z" />
      <path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" />
    </>
  ),
  wishlist: <path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10Z" />,
  refill: (
    <>
      <path d="M20 12a8 8 0 1 1-2.3-5.6" />
      <path d="M20 4v4h-4" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6M12 17.2h.01" />
    </>
  ),
  signOut: (
    <>
      <path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" />
      <path d="M10 16l-4-4 4-4M6 12h10" />
    </>
  ),
};

function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

export default function ProfileMenu() {
  const profile = useProfile();
  const pathname = usePathname();
  const router = useRouter();
  const name = `${profile.firstName} ${profile.lastName}`.trim() || "Your account";
  const contact = profile.email || profile.phone;

  const links: { label: string; href: string; icon: keyof typeof ICONS }[] = [
    { label: "Profile", href: "/account", icon: "profile" },
    { label: "Orders", href: "/account/orders", icon: "orders" },
    { label: "Wishlist", href: "/account/wishlist", icon: "wishlist" },
    ...(REFILL_ENABLED ? [{ label: "Refill Plan", href: "/account/refill", icon: "refill" as const }] : []),
    { label: "Help & contact", href: "/contact", icon: "help" },
  ];

  function handleSignOut() {
    void signOut();
    router.push("/");
  }

  return (
    <div className="group relative">
      <Link
        href="/account"
        aria-haspopup="true"
        aria-label={`Account: ${name}`}
        className={`flex items-center gap-2 rounded-full border p-0.5 transition-colors sm:pr-3.5 ${
          pathname.startsWith("/account") ? "border-ink" : "border-line hover:border-ink group-focus-within:border-ink"
        }`}
      >
        <Avatar profile={profile} size="sm" />
        <span className="hidden text-xs text-ink sm:inline">{profile.firstName}</span>
      </Link>

      {/* pt-3 bridges the gap so the panel doesn't close on the way down */}
      <div className="invisible absolute right-0 top-full z-50 w-[300px] translate-y-1 pt-3 opacity-0 transition-[opacity,transform,visibility] duration-200 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100">
        <div className="border border-line bg-bg text-ink shadow-xl">
          <Link href="/account/profile" className="flex items-center gap-3.5 p-5 hover:bg-white/70">
            <Avatar profile={profile} size="lg" />
            <span className="min-w-0">
              <span className="block truncate font-serif text-[1.45rem] leading-tight">{name}</span>
              {contact && <span className="mt-0.5 block truncate text-xs text-muted">{contact}</span>}
            </span>
          </Link>
          <ul className="border-t border-line text-[13px]">
            {links.map((l) => (
              <li key={l.label}>
                <Link
                  href={l.href}
                  className="group/link flex items-center gap-3 border-b border-line px-5 py-3 hover:bg-white/70"
                >
                  <span className="text-ink/60 group-hover/link:text-ink">
                    <Icon name={l.icon} />
                  </span>
                  <span className="flex-1">{l.label}</span>
                  <span aria-hidden="true" className="text-muted transition-transform group-hover/link:translate-x-0.5">
                    →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={handleSignOut}
            className="flex w-full items-center gap-3 px-5 py-3 text-left text-[13px] text-accent hover:bg-white/70"
          >
            <Icon name="signOut" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
