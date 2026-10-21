"use client";

import { useEffect, useId, useRef, useState } from "react";
import type {
  AutocompleteResponse,
  DetailsResponse,
  PlaceAddress,
  PlaceKind,
  PlaceSuggestion,
  Provider,
  ReverseResponse,
} from "@/lib/places";

const KIND_LABEL: Record<PlaceKind, string> = {
  area: "Area",
  landmark: "Landmark",
  street: "Street",
  place: "Place",
};

function PinIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z" />
      <circle cx="12" cy="10" r="2.3" />
    </svg>
  );
}

export function LocateIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <circle cx="12" cy="12" r="6.5" />
      <circle cx="12" cy="12" r="2" />
      <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
    </svg>
  );
}

function Highlight({ text, matches }: { text: string; matches: [number, number][] }) {
  const parts: React.ReactNode[] = [];
  let at = 0;
  for (const [start, end] of matches) {
    if (start < at) continue;
    if (start > at) parts.push(text.slice(at, start));
    parts.push(<strong key={start} className="font-semibold">{text.slice(start, end)}</strong>);
    at = end;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

/* ---------------- Search as you type ---------------- */

// Address search with suggestions. Calls onPick with the resolved address.
export function AddressSearch({
  bias,
  onPick,
}: {
  bias?: { lat: number; lon: number };
  onPick: (address: PlaceAddress, label: string) => void;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [provider, setProvider] = useState<Provider>("osm");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  // Google bills autocomplete + details as one session when they share a token.
  const session = useRef<string>("");

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      if (!session.current) session.current = crypto.randomUUID();
      setStatus("loading");
      try {
        const params = new URLSearchParams({ q, session: session.current });
        if (bias) {
          params.set("lat", String(bias.lat));
          params.set("lon", String(bias.lon));
        }
        const res = await fetch(`/api/places/autocomplete?${params}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error();
        const data = (await res.json()) as AutocompleteResponse;
        setSuggestions(data.suggestions);
        setProvider(data.provider);
        setActive(0);
        setStatus("idle");
      } catch {
        if (!ctrl.signal.aborted) setStatus("error");
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [query, bias]);

  async function pick(s: PlaceSuggestion) {
    setOpen(false);
    setQuery(s.secondary ? `${s.main}, ${s.secondary.split(", ")[0]}` : s.main);
    let address = s.address;
    if (!address) {
      try {
        const res = await fetch(`/api/places/details?${new URLSearchParams({ id: s.id, session: session.current })}`);
        if (!res.ok) throw new Error();
        address = ((await res.json()) as DetailsResponse).address;
      } catch {
        setStatus("error");
        return;
      }
    }
    session.current = "";
    onPick(address, [s.main, s.secondary].filter(Boolean).join(", "));
  }

  function onKeyDown(e: React.KeyboardEvent) {
    // Enter in the search box picks a suggestion; it must never submit the
    // surrounding address form.
    if (e.key === "Enter") e.preventDefault();
    if (!open || !suggestions.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(suggestions[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  const showList = open && query.trim().length >= 2;

  return (
    <div className="relative">
      <label className="block text-xs text-ink/80">
        Search area, street or landmark
        <div className="relative mt-1.5">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
          </span>
          <input
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={showList && suggestions[active] ? `${listId}-${active}` : undefined}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
              if (e.target.value.trim().length < 2) setSuggestions([]);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            onKeyDown={onKeyDown}
            placeholder="Start typing, e.g. Gandipet, Kokapet, Banjara Hills"
            autoComplete="off"
            className={`w-full border bg-white/60 py-3 pl-9 pr-9 text-[13px] text-ink placeholder:text-muted focus:outline-none ${
              showList ? "border-ink" : "border-line focus:border-ink"
            }`}
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => {
                setQuery("");
                setSuggestions([]);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-muted hover:text-ink"
            >
              ✕
            </button>
          )}
        </div>
      </label>

      {showList && (
        <div className="absolute inset-x-0 top-full z-30 border border-t-0 border-ink bg-bg shadow-lg">
          {suggestions.length > 0 ? (
            <ul id={listId} role="listbox">
              {suggestions.map((s, i) => (
                <li
                  key={s.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(s)}
                  className={`flex cursor-pointer items-center gap-3 border-b border-line px-3 py-2.5 text-xs ${
                    i === active ? "bg-surface" : ""
                  }`}
                >
                  <span className="text-muted">
                    <PinIcon />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px]">
                      <Highlight text={s.main} matches={s.matches} />
                    </span>
                    {s.secondary && <span className="block truncate text-[11px] text-muted">{s.secondary}</span>}
                  </span>
                  <span className="font-mono text-[9px] uppercase tracking-[0.12em] text-muted">{KIND_LABEL[s.kind]}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-4 text-xs text-muted">
              {status === "loading"
                ? "Searching…"
                : status === "error"
                  ? "Address search is unavailable. Enter your address manually below."
                  : "No matches. Try a nearby area or landmark, or enter it manually below."}
            </p>
          )}
          <div className="flex justify-between px-3 py-2 text-[10px] text-muted">
            <span>↑↓ to navigate · Enter to select</span>
            <span>powered by {provider === "google" ? "Google" : "OpenStreetMap"}</span>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Current location ---------------- */

export type Detected = { address: PlaceAddress; label: string; accuracy: number; lat: number; lon: number };

// Browser geolocation → reverse geocode. Returns a click handler and status.
export function useCurrentLocation(onDetected: (d: Detected) => void) {
  const [state, setState] = useState<{ status: "idle" | "locating" | "error"; message?: string }>({ status: "idle" });

  function locate() {
    if (!("geolocation" in navigator)) {
      setState({ status: "error", message: "Your browser can't share location. Search or enter it below." });
      return;
    }
    setState({ status: "locating" });
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const params = new URLSearchParams({ lat: String(coords.latitude), lon: String(coords.longitude) });
          const res = await fetch(`/api/places/reverse?${params}`);
          const data = (await res.json()) as ReverseResponse & { error?: string };
          if (!res.ok) throw new Error(data.error);
          setState({ status: "idle" });
          onDetected({
            address: data.address,
            label: data.label,
            accuracy: Math.round(coords.accuracy),
            lat: coords.latitude,
            lon: coords.longitude,
          });
        } catch (err) {
          setState({
            status: "error",
            message: err instanceof Error && err.message ? err.message : "We couldn't look up your address. Try searching instead.",
          });
        }
      },
      (err) =>
        setState({
          status: "error",
          message:
            err.code === err.PERMISSION_DENIED
              ? "Location access is blocked. Allow it in your browser, or search below."
              : "We couldn't get your location. Try again or search below.",
        }),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  }

  return { ...state, locate };
}
