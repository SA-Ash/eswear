import { timingSafeEqual } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { CATALOG_TAG } from "@/lib/catalog-server";

// Called by the API worker (queue `next.revalidate`) when catalog data on a
// public page changes: stock state, a sale starting or ending, admin product edits.
export async function POST(request: Request) {
  const secret = process.env.NEXT_REVALIDATE_SECRET ?? "";
  const given = request.headers.get("x-revalidate-secret") ?? "";
  if (!secret || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) {
    return Response.json({ code: "FORBIDDEN", message: "Bad revalidation secret" }, { status: 403 });
  }
  const body = (await request.json().catch(() => null)) as { paths?: unknown } | null;
  const paths = Array.isArray(body?.paths) ? body.paths.filter((p): p is string => typeof p === "string" && p.startsWith("/")) : [];
  for (const path of paths.slice(0, 100)) revalidatePath(path);
  // Catalog changes (admin edits, stock, sales) also refresh the cached product list.
  if (paths.some((p) => p === "/shop" || p.startsWith("/shop/"))) revalidateTag(CATALOG_TAG, "max");
  return Response.json({ revalidated: paths.length });
}
