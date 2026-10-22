import type { Metadata } from "next";
import AllReviews from "./AllReviews";

export const metadata: Metadata = { title: "Reviews | SWEAR" };

export default function ReviewsPage() {
  return <AllReviews />;
}
