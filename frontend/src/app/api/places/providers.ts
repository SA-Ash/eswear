// Server-side geocoding. Uses Google Places / Geocoding when GOOGLE_MAPS_API_KEY
// is set (best coverage, including apartment projects like "Frontline Seven"),
// otherwise falls back to OpenStreetMap via Photon (free, no key, coarser data).

import {
  matchState,
  type PlaceAddress,
  type PlaceKind,
  type PlaceSuggestion,
  type Provider,
} from "@/lib/places";

const GOOGLE_KEY = process.env.GOOGLE_MAPS_API_KEY;
export const provider: Provider = GOOGLE_KEY ? "google" : "osm";

// Default search bias: Hyderabad.
const DEFAULT_BIAS = { lat: 17.385, lon: 78.4867 };
const INDIA_BBOX = "68.1,6.5,97.4,35.7";
const USER_AGENT = "EswearCheckout/1.0 (address autocomplete)";

function wordMatches(text: string, query: string): [number, number][] {
  const lower = text.toLowerCase();
  const out: [number, number][] = [];
  for (const w of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const i = lower.indexOf(w);
    if (i >= 0) out.push([i, i + w.length]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

const join = (...parts: (string | undefined)[]) =>
  parts.filter((p, i, all) => p && all.indexOf(p) === i).join(", ");

/* ---------------- Google ---------------- */

type GoogleComponent = { longText?: string; long_name?: string; types: string[] };

function fromGoogleComponents(components: GoogleComponent[]): PlaceAddress {
  // Places API (New) uses `longText`, the Geocoding API uses `long_name`.
  const text = (c?: GoogleComponent) => c?.longText ?? c?.long_name ?? "";
  const get = (...types: string[]) => text(components.find((c) => types.some((t) => c.types.includes(t))));
  const all = (...types: string[]) =>
    components.filter((c) => types.some((t) => c.types.includes(t))).map(text);
  return {
    building: join(get("subpremise"), get("premise"), get("street_number")) || undefined,
    area: join(get("route"), ...all("sublocality_level_2", "sublocality_level_1", "sublocality", "neighborhood")),
    city: get("locality") || get("administrative_area_level_3") || get("administrative_area_level_2"),
    state: matchState(get("administrative_area_level_1")),
    pin: get("postal_code"),
  };
}

function googleKind(types: string[]): PlaceKind {
  if (types.some((t) => ["route", "street_address"].includes(t))) return "street";
  if (types.some((t) => ["sublocality", "sublocality_level_1", "locality", "neighborhood", "political"].includes(t)))
    return "area";
  if (types.some((t) => ["natural_feature", "park", "tourist_attraction", "point_of_interest"].includes(t)))
    return "landmark";
  return "place";
}

async function googleAutocomplete(q: string, bias: { lat: number; lon: number }, session?: string) {
  const res = await fetch("https://places.googleapis.com/v1/places:autocomplete", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": GOOGLE_KEY! },
    body: JSON.stringify({
      input: q,
      includedRegionCodes: ["in"],
      locationBias: { circle: { center: { latitude: bias.lat, longitude: bias.lon }, radius: 50000 } },
      sessionToken: session,
    }),
  });
  if (!res.ok) throw new Error(`Google autocomplete ${res.status}`);
  const data = (await res.json()) as {
    suggestions?: {
      placePrediction?: {
        placeId: string;
        types?: string[];
        structuredFormat: {
          mainText: { text: string; matches?: { startOffset?: number; endOffset: number }[] };
          secondaryText?: { text: string };
        };
      };
    }[];
  };
  return (data.suggestions ?? [])
    .map((s) => s.placePrediction)
    .filter((p) => !!p)
    .map<PlaceSuggestion>((p) => ({
      id: p.placeId,
      main: p.structuredFormat.mainText.text,
      secondary: p.structuredFormat.secondaryText?.text ?? "",
      kind: googleKind(p.types ?? []),
      matches: (p.structuredFormat.mainText.matches ?? []).map((m) => [m.startOffset ?? 0, m.endOffset]),
    }));
}

async function googleDetails(id: string, session?: string): Promise<PlaceAddress> {
  const url = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(id)}`);
  if (session) url.searchParams.set("sessionToken", session);
  const res = await fetch(url, {
    headers: { "X-Goog-Api-Key": GOOGLE_KEY!, "X-Goog-FieldMask": "addressComponents,displayName,types" },
  });
  if (!res.ok) throw new Error(`Google details ${res.status}`);
  const data = (await res.json()) as {
    addressComponents?: GoogleComponent[];
    displayName?: { text: string };
    types?: string[];
  };
  const address = fromGoogleComponents(data.addressComponents ?? []);
  // For a building / complex (e.g. an apartment project), keep its name.
  if (!address.building && data.displayName && googleKind(data.types ?? []) !== "area") {
    address.building = data.displayName.text;
  }
  return address;
}

async function googleReverse(lat: number, lon: number) {
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.searchParams.set("latlng", `${lat},${lon}`);
  url.searchParams.set("key", GOOGLE_KEY!);
  url.searchParams.set("language", "en");
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Google reverse ${res.status}`);
  const data = (await res.json()) as { results?: { address_components: GoogleComponent[] }[] };
  const first = data.results?.[0];
  if (!first) throw new Error("No address found here");
  return fromGoogleComponents(first.address_components);
}

/* ---------------- OpenStreetMap (Photon) ---------------- */

type PhotonProps = {
  osm_id: number;
  osm_type: string;
  osm_key?: string;
  osm_value?: string;
  type?: string;
  name?: string;
  housenumber?: string;
  street?: string;
  locality?: string;
  district?: string;
  city?: string;
  county?: string;
  state?: string;
  postcode?: string;
  countrycode?: string;
};

function fromPhoton(p: PhotonProps): PlaceAddress {
  const isArea = ["suburb", "neighbourhood", "quarter", "village", "hamlet"].includes(p.osm_value ?? "");
  return {
    building: p.housenumber || undefined,
    area: join(
      p.street,
      p.type === "street" ? p.name : undefined,
      isArea ? p.name : undefined,
      p.locality,
      p.district,
    ),
    city: p.city || p.county?.replace(/ mandal$/i, "") || "",
    state: matchState(p.state ?? ""),
    pin: p.postcode ?? "",
  };
}

function photonKind(p: PhotonProps): PlaceKind {
  if (p.type === "street" || p.osm_key === "highway") return "street";
  if (["suburb", "neighbourhood", "quarter", "village", "town", "city", "hamlet", "administrative"].includes(p.osm_value ?? ""))
    return "area";
  if (["lake", "park", "attraction", "monument", "water", "reservoir"].includes(p.osm_value ?? "") || p.osm_key === "natural")
    return "landmark";
  return "place";
}

async function photon(path: string, params: Record<string, string>) {
  const url = new URL(`https://photon.komoot.io/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (!res.ok) throw new Error(`Photon ${res.status}`);
  return (await res.json()) as { features: { properties: PhotonProps }[] };
}

async function osmAutocomplete(q: string, bias: { lat: number; lon: number }) {
  const data = await photon("api/", {
    q,
    limit: "8",
    lang: "en",
    lat: String(bias.lat),
    lon: String(bias.lon),
    bbox: INDIA_BBOX,
  });
  const seen = new Set<string>();
  return data.features
    .map((f) => f.properties)
    .filter((p) => p.countrycode === "IN" && p.name)
    .map<PlaceSuggestion>((p) => {
      const address = fromPhoton(p);
      return {
        id: `${p.osm_type}${p.osm_id}`,
        main: p.name!,
        secondary: join(p.street, p.locality, p.district, address.city, p.state, p.postcode),
        kind: photonKind(p),
        matches: wordMatches(p.name!, q),
        address,
      };
    })
    .filter((s) => {
      const key = `${s.main}|${s.secondary}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 6);
}

async function osmReverse(lat: number, lon: number) {
  const data = await photon("reverse", { lat: String(lat), lon: String(lon), lang: "en" });
  const p = data.features[0]?.properties;
  if (!p) throw new Error("No address found here");
  return fromPhoton(p);
}

/* ---------------- Public API ---------------- */

export function autocomplete(q: string, bias = DEFAULT_BIAS, session?: string) {
  return provider === "google" ? googleAutocomplete(q, bias, session) : osmAutocomplete(q, bias);
}

export function details(id: string, session?: string) {
  if (provider !== "google") throw new Error("Details lookup is only needed for Google results");
  return googleDetails(id, session);
}

export function reverse(lat: number, lon: number) {
  return provider === "google" ? googleReverse(lat, lon) : osmReverse(lat, lon);
}

export function parseBias(lat: string | null, lon: string | null) {
  const la = Number(lat);
  const lo = Number(lon);
  return lat && lon && Number.isFinite(la) && Number.isFinite(lo) ? { lat: la, lon: lo } : DEFAULT_BIAS;
}
