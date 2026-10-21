"use client";

import { useState } from "react";
import { deleteReview } from "@/lib/store";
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
            onClick={() => {
              setConfirming(false);
              deleteReview(id);
              onDeleted?.();
            }}
            className="bg-ink py-3.5 text-white hover:bg-ink/85"
          >
            Delete review
          </button>
        </div>
      </Modal>
    </>
  );
}
