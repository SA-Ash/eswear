import { redirect } from "next/navigation";

// Asking for access is now the sales-account application (with documents).
export default function RequestAccess() {
  redirect("/admin/apply");
}
