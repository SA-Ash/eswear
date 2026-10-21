import type { Metadata } from "next";
import RefillPlan from "./RefillPlan";

export const metadata: Metadata = { title: "Refill Plan | SWEAR" };

export default function RefillPlanPage() {
  return <RefillPlan />;
}
