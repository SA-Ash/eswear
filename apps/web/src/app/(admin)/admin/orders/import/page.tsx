"use client";

import Link from "next/link";
import { useState } from "react";
import { useMe } from "@/components/admin/AdminShell";
import {
  Button,
  Card,
  Empty,
  Field,
  inputClass,
  Loading,
  Notice,
  PageHeader,
  Pager,
} from "@/components/admin/ui";
import { adminApi, type Page, useAdmin, when } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

type ArchiveRow = {
  id: string;
  source: string;
  number: string;
  fields: Record<string, string>;
  importedAt: string;
};
type ImportResult = {
  rows: number;
  matched: string[];
  archived: string[];
  skipped: { row: number; reason: string }[];
};

/** Rows per request (the API takes ≤ 500 rows and ~95 KB per call). */
const BATCH_ROWS = 200;

/** Splits a CSV into header + record lines without breaking quoted newlines. */
function splitRecords(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (const ch of text.replace(/^﻿/, "")) {
    if (ch === '"') quoted = !quoted;
    if ((ch === "\n" || ch === "\r") && !quoted) {
      if (cur.trim()) out.push(cur);
      cur = "";
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export default function ImportOrders() {
  const me = useMe();
  const isSuper = me.role === "super_admin";
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useAdmin<Page<ArchiveRow>>(`/orders/archive?page=${page}`);
  const [source, setSource] = useState("shiprocket");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setMsg(null);
    setResult(null);
    try {
      const [header, ...records] = splitRecords(await file.text());
      if (!header || !records.length) throw new Error("The file has no rows under its header.");
      const total: ImportResult = { rows: 0, matched: [], archived: [], skipped: [] };
      for (let i = 0; i < records.length; i += BATCH_ROWS) {
        const csv = [header, ...records.slice(i, i + BATCH_ROWS)].join("\n");
        const r = (await adminApi.post<ImportResult>("/orders/import", { source, csv })).data;
        total.rows += r.rows;
        total.matched.push(...r.matched);
        total.archived.push(...r.archived);
        total.skipped.push(...r.skipped.map((s) => ({ ...s, row: s.row + i })));
      }
      setResult(total);
      setMsg({
        kind: "ok",
        text: `Imported ${total.rows} row(s): ${total.matched.length} added to existing orders, ${total.archived.length} kept as history.`,
      });
      reload();
    } catch (err) {
      setMsg({ kind: "error", text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const columns = data?.items.length
    ? [...new Set(data.items.flatMap((r) => Object.keys(r.fields)))].slice(0, 8)
    : [];

  return (
    <>
      <Link href="/admin/orders" className="text-[12px] text-muted hover:text-ink">
        ← All orders
      </Link>
      <PageHeader
        title="Order history"
        sub="Import orders from a CSV (e.g. an export from another system) and download what's been imported."
        action={
          <a
            href="/api/v1/admin/orders/archive/export"
            className="inline-flex items-center rounded-lg border border-line bg-white px-3.5 py-2 text-[13px] transition-colors hover:border-ink"
          >
            Download imported CSV
          </a>
        }
      />
      {msg && (
        <div className="mb-4">
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      )}

      {isSuper && (
        <Card title="Import a CSV" className="mb-4">
          <form onSubmit={upload} className="space-y-3">
            <p className="text-[12px] text-muted">
              Needs a header row and an order number column (<code>order_number</code> or{" "}
              <code>channel_order_id</code>). Rows for orders we already have are added to that order (shown
              on its page); the rest are kept here. Our own order data is never changed. Importing the same
              source again replaces its rows.
            </p>
            <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
              <Field label="Source">
                <input
                  required
                  value={source}
                  onChange={(e) => setSource(e.target.value)}
                  className={inputClass}
                  maxLength={40}
                />
              </Field>
              <Field label="CSV file">
                <input
                  type="file"
                  accept=".csv,text/csv"
                  required
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                  className={`${inputClass} py-1.5`}
                />
              </Field>
            </div>
            <Button type="submit" disabled={busy || !file}>
              {busy ? "Importing…" : "Import"}
            </Button>
          </form>
          {result && (
            <div className="mt-4 space-y-1 border-t border-line pt-3 text-[12px]">
              {result.matched.length > 0 && (
                <p>
                  <span className="text-muted">Added to orders:</span> {result.matched.join(", ")}
                </p>
              )}
              {result.archived.length > 0 && (
                <p>
                  <span className="text-muted">Kept as history:</span> {result.archived.join(", ")}
                </p>
              )}
              {result.skipped.map((s) => (
                <p key={s.row} className="text-accent">
                  Row {s.row}: {s.reason}
                </p>
              ))}
            </div>
          )}
        </Card>
      )}

      <Card title="Imported orders not in this shop">
        {error && <Notice kind="error">{error}</Notice>}
        {loading && !data ? (
          <Loading />
        ) : !data?.items.length ? (
          <Empty>
            Nothing here. Imported rows that match one of our orders show on that order&apos;s page instead.
          </Empty>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="border-b border-line text-[10px] uppercase tracking-[0.1em] text-muted">
                  <tr>
                    <th className="px-2 py-2 font-normal">Order</th>
                    <th className="px-2 py-2 font-normal">Source</th>
                    {columns.map((c) => (
                      <th key={c} className="whitespace-nowrap px-2 py-2 font-normal">
                        {c}
                      </th>
                    ))}
                    <th className="px-2 py-2 font-normal">Imported</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.items.map((r) => (
                    <tr key={r.id}>
                      <td className="px-2 py-2 font-mono">{r.number}</td>
                      <td className="px-2 py-2">{r.source}</td>
                      {columns.map((c) => (
                        <td key={c} className="max-w-[200px] truncate px-2 py-2" title={r.fields[c]}>
                          {r.fields[c]}
                        </td>
                      ))}
                      <td className="whitespace-nowrap px-2 py-2 text-muted">{when(r.importedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
