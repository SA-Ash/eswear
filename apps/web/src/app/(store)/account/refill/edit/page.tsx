import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { REFILL_ENABLED } from "@/lib/features";
import EditBox from "./EditBox";

export const metadata: Metadata = { title: "Edit your box | SWEAR" };

export default function RefillPage() {
  // Refill Plan is switched off for now (lib/features.ts).
  if (!REFILL_ENABLED) redirect("/account");
  return <EditBox />;
}
