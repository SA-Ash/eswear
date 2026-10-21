import type { Metadata } from "next";
import ExposureTips from "./ExposureTips";

export const metadata: Metadata = { title: "Exposure tips | Eswear" };

export default function TipsPage() {
  return <ExposureTips />;
}
