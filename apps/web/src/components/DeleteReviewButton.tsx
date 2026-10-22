"use client";

import { useState } from "react";
import { errorMessage } from "@/lib/api/client";
import { reloadReviews, reviewsApi } from "@/lib/reviews";
import Modal from "./Modal";

// "Delete" link for the author's own review, with a confirmation step.
export default function DeleteReviewButton({
  id,
  title,
  className = "",
  onDeleted,
}: {
  id: string;
  title: string;
  className?: string;
  onDeleted?: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await reviewsApi.remove(id);
      setConfirming(false);
      reloadReviews();
      onDeleted?.();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setConfirming(true)}
        className={`link-underline text-accent hover:text-ink ${className}`}
      >
        Delete
      </button>
      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Delete your review?"
        subtitle={`“${title}” will be removed for good. This can't be undone.`}
      >
        {error && (
          <p role="alert" className="mb-3 text-xs text-accent">
            {error}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2 text-xs">
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className="border border-ink py-3.5 hover:bg-ink hover:text-white"
          >
            Keep review
          </button>
          <button
            type="button"
            onClick={remove}
            disabled={busy}
            className="bg-ink py-3.5 text-white hover:bg-ink/85 disabled:opacity-60"
          >
            {busy ? "Deleting…" : "Delete review"}
          </button>
        </div>
      </Modal>
    </>
  );
}
