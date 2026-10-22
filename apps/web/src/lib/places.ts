// Shared types for the address search / location API (src/app/api/places/*).

export type PlaceAddress = {
  building?: string; // flat / house / building, when the provider knows it
  area: string; // street, locality, landmark
  city: string;
  state: string;
  pin: string;
};

export type PlaceKind = "area" | "landmark" | "street" | "place";

export type PlaceSuggestion = {
  id: string;
  main: string;
  secondary: string;
  kind: PlaceKind;
  // [start, end) ranges in `main` that match the query, for bolding.
  matches: [number, number][];
  // Present when the provider returns the full address with the suggestion
  // (OpenStreetMap); Google needs a details lookup by `id`.
  address?: PlaceAddress;
};

export type Provider = "google" | "osm";

export type AutocompleteResponse = { provider: Provider; suggestions: PlaceSuggestion[] };
export type DetailsResponse = { address: PlaceAddress };
export type ReverseResponse = { provider: Provider; address: PlaceAddress; label: string };

export const INDIAN_STATES = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
];

// Map a provider's state name onto our list ("NCT of Delhi" → "Delhi").
export function matchState(name: string) {
  const n = name.toLowerCase();
  return INDIAN_STATES.find((s) => n === s.toLowerCase() || n.includes(s.toLowerCase())) ?? "";
}
