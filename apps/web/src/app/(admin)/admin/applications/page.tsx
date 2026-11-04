"use client";

import { useState } from "react";
import {
  Button,
  Card,
  Empty,
  Field,
  inputClass,
  Loading,
  Notice,
  PageHeader,
  StatusBadge,
} from "@/components/admin/ui";
import { adminApi, useAdmin, when } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

type Status = "unverified" | "documents" | "pending" | "approved" | "declined";
type Application = {
  id: string;
  name: string;
  email: string;
  phone: string;
  about: string;
  role: "sales";
  status: Status;
  emailVerified: boolean;
  documents: {
    id: string;
    type: "id_proof" | "address_proof" | "other";
    fileName: string;
    contentType: string;
    size: number;
  }[];
  submittedAt: string | null;
  decidedByEmail: string | null;
  decidedAt: string | null;
  declineReason: string | null;
  createdAt: string;
};

const TABS: { id: Status | "open"; label: string }[] = [
  { id: "pending", label: "To review" },
  { id: "approved", label: "Approved" },
  { id: "declined", label: "Declined" },
  { id: "open", label: "Not sent yet" },
];
const STATUS: Record<Status, { tone: string; label: string }> = {
  unverified: { tone: "pending", label: "Email not verified" },
  documents: { tone: "pending", label: "Uploading documents" },
  pending: { tone: "processing", label: "To review" },
  approved: { tone: "delivered", label: "Approved" },
  declined: { tone: "cancelled", label: "Declined" },
};
const DOC: Record<string, string> = { id_proof: "ID proof", address_proof: "Address proof", other: "Other" };

/** Admins and super admins: people who applied for a Sales account, with their documents. */
export default function Applications() {
  const [tab, setTab] = useState<Status | "open">("pending");
  const { data, error, loading, reload } = useAdmin<{ items: Application[] }>(`/applications?status=${tab}`);
  const [openId, setOpenId] = useState<string | null>(null);
  const open = data?.items.find((a) => a.id === openId) ?? null;

  return (
    <>
      <PageHeader
        title="Applications"
        sub="People applying for a Sales account. Check their documents, then approve (the account is created) or decline."
      />
      <div className="-mx-1 mb-4 flex gap-1 overflow-x-auto px-1 pb-1">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setTab(t.id);
              setOpenId(null);
            }}
            className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[12px] transition-colors ${
              tab === t.id ? "bg-ink text-white" : "border border-line bg-white hover:border-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {loading && !data ? (
        <Loading />
      ) : !data?.items.length ? (
        <Empty>Nothing here.</Empty>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
          <ul className="space-y-2">
            {data.items.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  onClick={() => setOpenId(a.id)}
                  className={`block w-full rounded-xl border p-4 text-left transition-colors ${
                    a.id === openId ? "border-ink bg-white" : "border-line bg-white/70 hover:border-ink/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[14px]">{a.name}</span>
                    <StatusBadge status={STATUS[a.status].tone} label={STATUS[a.status].label} />
                  </div>
                  <p className="mt-1 truncate text-[12px] text-muted">
                    {a.email} · {a.documents.length} document{a.documents.length === 1 ? "" : "s"}
                  </p>
                  <p className="mt-1 text-[11px] text-muted">{when(a.submittedAt ?? a.createdAt)}</p>
                </button>
              </li>
            ))}
          </ul>
          <div>
            {open ? (
              <Review key={open.id} a={open} onChange={reload} />
            ) : (
              <p className="rounded-xl border border-dashed border-line p-8 text-center text-[13px] text-muted">
                Pick an application to review it.
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Review({ a, onChange }: { a: Application; onChange: () => void }) {
  const [reason, setReason] = useState("");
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
    <Card title={a.name}>
      <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 text-[13px]">
        <dt className="text-muted">Email</dt>
        <dd>
          {a.email}{" "}
          {a.emailVerified ? (
            <span className="text-[11px] text-emerald-700">· verified</span>
          ) : (
            <span className="text-[11px] text-accent">· not verified</span>
          )}
        </dd>
        <dt className="text-muted">Mobile</dt>
        <dd>
          <a href={`tel:${a.phone}`} className="underline-offset-2 hover:underline">
            {a.phone}
          </a>
        </dd>
        <dt className="text-muted">Account</dt>
        <dd>Sales</dd>
        <dt className="text-muted">Applied</dt>
        <dd>{when(a.submittedAt ?? a.createdAt)}</dd>
      </dl>
      {a.about && (
        <p className="mt-4 whitespace-pre-wrap rounded-lg bg-surface/60 p-3 text-[13px]">{a.about}</p>
      )}

      <p className="mb-2 mt-5 text-[12px] font-medium">Documents</p>
      {a.documents.length === 0 ? (
        <p className="text-[13px] text-muted">None uploaded.</p>
      ) : (
        <ul className="space-y-2">
          {a.documents.map((d) => (
            <li
              key={d.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-line bg-white px-3 py-2 text-[13px]"
            >
              <div className="min-w-0">
                <p className="truncate">{d.fileName}</p>
                <p className="text-[11px] text-muted">
                  {DOC[d.type]} · {Math.ceil(d.size / 1024)} KB
                </p>
              </div>
              <a
                href={`/api/v1/admin/applications/${a.id}/documents/${d.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="whitespace-nowrap text-[12px] underline"
              >
                Open
              </a>
            </li>
          ))}
        </ul>
      )}

      {msg && (
        <div className="mt-4">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      )}

      {a.status === "pending" ? (
        <div className="mt-5 space-y-3 border-t border-line pt-4">
          <Button
            disabled={busy}
            onClick={() => {
              if (
                !window.confirm(`Approve ${a.name} as Sales? Their account is created and they're emailed.`)
              )
                return;
              void act(
                () => adminApi.post(`/applications/${a.id}/approve`),
                `${a.name} is approved. They can sign in now.`,
              );
            }}
          >
            Approve as Sales
          </Button>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              void act(
                () => adminApi.post(`/applications/${a.id}/decline`, { reason }),
                "Declined. They've been emailed the reason.",
              );
            }}
          >
            <Field label="Or decline, with the reason (sent to them)">
              <input
                required
                minLength={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className={inputClass}
                placeholder="The ID proof is unreadable"
              />
            </Field>
            <Button type="submit" variant="danger" disabled={busy}>
              Decline
            </Button>
          </form>
        </div>
      ) : (
        (a.status === "approved" || a.status === "declined") && (
          <p className="mt-5 border-t border-line pt-4 text-[12px] text-muted">
            {a.status === "approved" ? "Approved" : "Declined"} by {a.decidedByEmail} · {when(a.decidedAt)}
            {a.declineReason && ` · "${a.declineReason}"`}
          </p>
        )
      )}
    </Card>
  );
}
