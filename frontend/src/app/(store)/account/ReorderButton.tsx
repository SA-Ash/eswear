"use client";

import { useState } from "react";
import type { Order } from "@/lib/account";
import { addToCart } from "@/lib/store";

export default function ReorderButton({ order }: { order: Order }) {
  const [added, setAdded] = useState(false);

  return (
    <button
      type="button"
      onClick={() => {
        order.lines.forEach(({ qty, ...line }) => addToCart(line, qty));
        setAdded(true);
      }}
      className="link-underline text-xs text-ink hover:text-ink/70"
    >
      {added ? "Added ✓" : "Reorder"}
    </button>
  );
}
