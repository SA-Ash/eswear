import type { ReverseResponse } from "@/lib/places";
import { provider, reverse } from "../providers";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const lat = Number(params.get("lat"));
  const lon = Number(params.get("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return Response.json({ error: "Invalid coordinates" }, { status: 400 });
  }

  try {
    const address = await reverse(lat, lon);
    // "Old Bowenpally, Hyderabad" — locality + city, skipping repeats.
    const label = [...new Set([address.area.split(", ").at(-1), address.city].filter(Boolean))].join(", ");
    return Response.json({
      provider,
      address,
      label: `${label}${address.pin ? ` ${address.pin}` : ""}`,
    } satisfies ReverseResponse);
  } catch (err) {
    console.error("[places/reverse]", err);
    return Response.json({ error: "We couldn't find an address for your location." }, { status: 502 });
  }
}
