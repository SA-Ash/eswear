import type { AutocompleteResponse } from "@/lib/places";
import { autocomplete, parseBias, provider } from "../providers";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const q = params.get("q")?.trim() ?? "";
  if (q.length < 2) return Response.json({ provider, suggestions: [] } satisfies AutocompleteResponse);

  try {
    const suggestions = await autocomplete(
      q.slice(0, 120),
      parseBias(params.get("lat"), params.get("lon")),
      params.get("session") ?? undefined,
    );
    return Response.json({ provider, suggestions } satisfies AutocompleteResponse);
  } catch (err) {
    console.error("[places/autocomplete]", err);
    return Response.json({ error: "Address search is unavailable right now." }, { status: 502 });
  }
}
