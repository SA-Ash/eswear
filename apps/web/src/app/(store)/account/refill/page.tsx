import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { REFILL_ENABLED } from "@/lib/features";
import RefillPlan from "./RefillPlan";

export const metadata: Metadata = { title: "Refill Plan | SWEAR" };

export default function RefillPlanPage() {
  // Refill Plan is switched off for now (lib/features.ts).
  if (!REFILL_ENABLED) redirect("/account");
  return <RefillPlan />;
}
