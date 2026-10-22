import type { DetailsResponse } from "@/lib/places";
import { details } from "../providers";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  if (!id) return Response.json({ error: "Missing id" }, { status: 400 });

  try {
    const address = await details(id, params.get("session") ?? undefined);
    return Response.json({ address } satisfies DetailsResponse);
  } catch (err) {
    console.error("[places/details]", err);
    return Response.json({ error: "Couldn't load that address." }, { status: 502 });
  }
}
