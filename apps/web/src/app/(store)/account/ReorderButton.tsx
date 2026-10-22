"use client";

import { useState } from "react";
import { errorMessage } from "@/lib/api/client";
import { ordersApi } from "@/lib/api/shop";
import { refreshCart } from "@/lib/store";

// Puts an order's items back in the cart at today's prices (POST /me/orders/:id/reorder).
export default function ReorderButton({ orderId }: { orderId: string }) {
  const [state, setState] = useState<{ kind: "idle" | "busy" | "done" | "partial" | "error"; message?: string }>({ kind: "idle" });
  return (
    <button
      type="button"
      disabled={state.kind === "busy"}
      title={state.message}
      onClick={async () => {
        setState({ kind: "busy" });
        try {
          const res = await ordersApi.reorder(orderId);
          await refreshCart();
          setState(res.skipped.length ? { kind: "partial", message: res.skipped.map((s) => s.reason).join("; ") } : { kind: "done" });
        } catch (err) {
          setState({ kind: "error", message: errorMessage(err) });
        }
      }}
      className="link-underline text-xs text-ink hover:text-ink/70 disabled:opacity-60"
    >
      {{ idle: "Reorder", busy: "Adding…", done: "Added ✓", partial: "Added (some unavailable)", error: "Couldn't add" }[state.kind]}
    </button>
  );
}
