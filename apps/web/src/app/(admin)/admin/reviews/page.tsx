"use client";

import { useState } from "react";
import { Button, Empty, Loading, Notice, PageHeader, Pager, StatusBadge } from "@/components/admin/ui";
import { adminApi, type Page, useAdmin, when } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

type Review = {
  id: string;
  status: "pending" | "approved" | "rejected";
  rating: number;
  title: string;
  body: string;
  author: { displayName: string; city: string };
  verified: boolean;
  bought: { size: string; color: string };
  reportCount: number;
  photos: number;
  createdAt: string;
};

const TABS = [
  { id: "", label: "All" },
  { id: "approved", label: "Live" },
  { id: "rejected", label: "Hidden" },
  { id: "pending", label: "Waiting" },
];

export default function AdminReviews() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [msg, setMsg] = useState<string | null>(null);
  const qs = new URLSearchParams({ page: String(page), ...(status ? { status } : {}) });
  const { data, error, loading, reload } = useAdmin<Page<Review>>(`/reviews?${qs}`);

  async function act(fn: () => Promise<unknown>) {
    setMsg(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setMsg(errorMessage(e));
    }
  }

  return (
    <>
      <PageHeader
        title="Reviews"
        sub="Reviews go live when posted. Hide spam or abuse; delete test reviews."
      />
      <div className="mb-4 flex gap-1 overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setStatus(t.id);
              setPage(1);
            }}
            className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12px] ${
              status === t.id ? "bg-ink text-white" : "border border-line bg-white hover:border-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {(error || msg) && (
        <div className="mb-4">
          <Notice kind="error">{error ?? msg}</Notice>
        </div>
      )}
      {loading && !data ? (
        <Loading />
      ) : !data?.items.length ? (
        <Empty>No reviews here.</Empty>
      ) : (
        <>
          <ul className="space-y-3">
            {data.items.map((r) => (
              <li key={r.id} className="rounded-xl border border-line bg-white/70 p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="tracking-[0.15em] text-accent" aria-label={`${r.rating} of 5 stars`}>
                    {"★".repeat(r.rating)}
                    <span className="text-line">{"★".repeat(5 - r.rating)}</span>
                  </span>
                  <StatusBadge
                    status={r.status}
                    label={r.status === "approved" ? "Live" : r.status === "rejected" ? "Hidden" : "Waiting"}
                  />
                  {r.verified && <span className="text-[11px] text-success">Verified buyer</span>}
                  {r.reportCount > 0 && (
                    <span className="text-[11px] text-accent">Reported ×{r.reportCount}</span>
                  )}
                  <span className="ml-auto text-[11px] text-muted">{when(r.createdAt)}</span>
                </div>
                <p className="mt-2 text-[15px] font-medium">{r.title}</p>
                <p className="mt-1 whitespace-pre-line text-[13px] text-ink/80">{r.body}</p>
                <p className="mt-2 text-[11px] text-muted">
                  {r.author.displayName}
                  {r.author.city ? `, ${r.author.city}` : ""} · {r.bought.color} · {r.bought.size}
                  {r.photos ? ` · ${r.photos} photo${r.photos > 1 ? "s" : ""}` : ""}
                </p>
                <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                  {r.status !== "approved" && (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        void act(() => adminApi.patch(`/reviews/${r.id}`, { status: "approved" }))
                      }
                    >
                      Show on site
                    </Button>
                  )}
                  {r.status !== "rejected" && (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        const reason = window.prompt("Why hide it? (kept in the log)", "Spam or off-topic");
                        if (reason !== null)
                          void act(() => adminApi.patch(`/reviews/${r.id}`, { status: "rejected", reason }));
                      }}
                    >
                      Hide
                    </Button>
                  )}
                  <Button
                    variant="danger"
                    onClick={() => {
                      if (window.confirm(`Delete "${r.title}" for good?`))
                        void act(() => adminApi.delete(`/reviews/${r.id}`));
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
        </>
      )}
    </>
  );
}
