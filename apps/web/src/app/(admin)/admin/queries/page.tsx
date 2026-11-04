"use client";

import { useEffect, useState } from "react";
import {
  Button,
  Card,
  Empty,
  inputClass,
  Loading,
  Notice,
  PageHeader,
  Pager,
  StatusBadge,
} from "@/components/admin/ui";
import { adminApi, type Page, useAdmin, when } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

type QueryStatus = "new" | "replied" | "closed" | "spam";
type Query = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  message: string;
  status: QueryStatus;
  customer: boolean;
  replies: { message: string; by: string; at: string }[];
  createdAt: string;
};

const TABS: { id: QueryStatus | "open" | ""; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "new", label: "New" },
  { id: "replied", label: "Replied" },
  { id: "closed", label: "Closed" },
  { id: "spam", label: "Spam" },
  { id: "", label: "All" },
];

const LABEL: Record<QueryStatus, string> = { new: "New", replied: "Replied", closed: "Closed", spam: "Spam" };

/** The contact form inbox: sales and up answer by email, then close (or mark spam). */
export default function Queries() {
  const [status, setStatus] = useState<(typeof TABS)[number]["id"]>("open");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(q);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const qs = new URLSearchParams({
    page: String(page),
    ...(status ? { status } : {}),
    ...(search ? { q: search } : {}),
  });
  const { data, error, loading, reload } = useAdmin<
    Page<Query> & { counts: Partial<Record<QueryStatus, number>> }
  >(`/queries?${qs}`);
  const open = data?.items.find((i) => i.id === openId) ?? null;

  return (
    <>
      <PageHeader
        title="Customer queries"
        sub="Messages from the contact form. Your reply is emailed to the customer."
      />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
          {TABS.map((t) => (
            <button
              key={t.id || "all"}
              type="button"
              onClick={() => {
                setStatus(t.id);
                setPage(1);
                setOpenId(null);
              }}
              className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12px] transition-colors ${
                status === t.id ? "bg-ink text-white" : "border border-line bg-white hover:border-ink"
              }`}
            >
              {t.label}
              {t.id === "new" && !!data?.counts.new && ` (${data.counts.new})`}
            </button>
          ))}
        </div>
        <input
          type="search"
          placeholder="Name, email, phone or words"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className={`${inputClass} sm:w-72`}
          aria-label="Search queries"
        />
      </div>

      {error && <Notice kind="error">{error}</Notice>}
      {loading && !data ? (
        <Loading />
      ) : !data?.items.length ? (
        <Empty>No messages here.</Empty>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_1.2fr]">
          <div>
            <ul className="space-y-2">
              {data.items.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => setOpenId(m.id)}
                    className={`block w-full rounded-xl border p-4 text-left transition-colors ${
                      m.id === openId ? "border-ink bg-white" : "border-line bg-white/70 hover:border-ink/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[14px]">{m.name}</span>
                      <StatusBadge
                        status={m.status === "new" ? "pending" : m.status}
                        label={LABEL[m.status]}
                      />
                    </div>
                    <p className="mt-1 line-clamp-2 text-[12px] text-muted">{m.message}</p>
                    <p className="mt-2 text-[11px] text-muted">{when(m.createdAt)}</p>
                  </button>
                </li>
              ))}
            </ul>
            <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </div>
          <div>
            {open ? (
              <QueryDetail key={open.id} query={open} onChange={reload} />
            ) : (
              <p className="rounded-xl border border-dashed border-line p-8 text-center text-[13px] text-muted">
                Pick a message to read and answer it.
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function QueryDetail({ query: m, onChange }: { query: Query; onChange: () => void }) {
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  async function act(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ kind: "ok", text: ok });
      onChange();
    } catch (e) {
      setMsg({ kind: "error", text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={m.name}>
      <p className="text-[12px] text-muted">
        <a href={`mailto:${m.email}`} className="underline-offset-2 hover:underline">
          {m.email}
        </a>
        {m.phone && (
          <>
            {" · "}
            <a href={`tel:${m.phone}`} className="underline-offset-2 hover:underline">
              {m.phone}
            </a>
          </>
        )}
        {" · "}
        {m.customer ? "customer account" : "guest"} · {when(m.createdAt)}
      </p>
      <p className="mt-4 whitespace-pre-wrap rounded-lg bg-surface/60 p-4 text-[14px] leading-relaxed">
        {m.message}
      </p>

      {m.replies.map((r, i) => (
        <div key={i} className="mt-3 rounded-lg border-l-2 border-ink/30 pl-4">
          <p className="text-[11px] text-muted">
            {r.by} replied · {when(r.at)}
          </p>
          <p className="mt-1 whitespace-pre-wrap text-[13px]">{r.message}</p>
        </div>
      ))}

      {msg && (
        <div className="mt-4">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      )}

      {m.status !== "spam" && (
        <form
          className="mt-5 space-y-3 border-t border-line pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              await adminApi.post(`/queries/${m.id}/reply`, { message: reply });
              setReply("");
            }, `Reply emailed to ${m.email}. Their answer comes back to the team inbox.`);
          }}
        >
          <label className="block text-[12px] font-medium" htmlFor={`reply-${m.id}`}>
            Reply to {m.name.split(" ")[0]}
          </label>
          <textarea
            id={`reply-${m.id}`}
            required
            minLength={2}
            rows={5}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            className={inputClass}
            placeholder="Hi! …"
          />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy || reply.trim().length < 2}>
              {busy ? "Sending…" : "Send reply"}
            </Button>
            {m.status !== "closed" && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  void act(() => adminApi.patch(`/queries/${m.id}`, { status: "closed" }), "Closed.")
                }
              >
                Close
              </Button>
            )}
            <Button
              variant="danger"
              disabled={busy}
              onClick={() =>
                void act(() => adminApi.patch(`/queries/${m.id}`, { status: "spam" }), "Marked as spam.")
              }
            >
              Spam
            </Button>
          </div>
        </form>
      )}
      {(m.status === "spam" || m.status === "closed") && (
        <Button
          variant="ghost"
          className="mt-4"
          disabled={busy}
          onClick={() => void act(() => adminApi.patch(`/queries/${m.id}`, { status: "new" }), "Reopened.")}
        >
          Reopen
        </Button>
      )}
    </Card>
  );
}
