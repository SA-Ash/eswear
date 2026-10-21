import type { Metadata } from "next";
import EditBox from "./EditBox";

export const metadata: Metadata = { title: "Edit your box | SWEAR" };

export default function RefillPage() {
  return <EditBox />;
}
