import type { Metadata } from "next";
import EditBox from "./EditBox";

export const metadata: Metadata = { title: "Edit your box — ØSwear" };

export default function RefillPage() {
  return <EditBox />;
}
