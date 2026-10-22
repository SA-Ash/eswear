import { timingSafeEqual } from "node:crypto";
import { revalidatePath } from "next/cache";

// Called by the API worker (queue `next.revalidate`) when catalog data on a
// public page changes: stock state, a sale starting or ending.
export async function POST(request: Request) {
  const secret = process.env.NEXT_REVALIDATE_SECRET ?? "";
  const given = request.headers.get("x-revalidate-secret") ?? "";
  if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) {
    return Response.json({ code: "FORBIDDEN", message: "Bad revalidation secret" }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as { paths?: unknown } | null;
  const paths = Array.isArray(body?.paths) ? body.paths.filter((p): p is string => typeof p === "string" && p.startsWith("/")) : [];
  for (const path of paths.slice(0, 100)) revalidatePath(path);
  return Response.json({ revalidated: paths.length });
}
