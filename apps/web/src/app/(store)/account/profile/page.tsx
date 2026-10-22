import type { Metadata } from "next";
import AccountProfile from "./AccountProfile";

export const metadata: Metadata = { title: "Profile | Eswear" };

export default function ProfilePage() {
  return <AccountProfile />;
}
