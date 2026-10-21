import type { Metadata } from "next";
import Overview from "./Overview";

export const metadata: Metadata = { title: "Account — Eswear" };

export default function AccountOverviewPage() {
  return <Overview />;
}
