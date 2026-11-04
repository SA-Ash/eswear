"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import AuthFrame, { AuthHeading } from "@/components/admin/AuthFrame";
import { Button, Field, inputClass, Loading, Notice } from "@/components/admin/ui";
import { adminApi } from "@/lib/admin/api";
import { errorMessage } from "@/lib/api/client";

type DocType = "id_proof" | "address_proof" | "other";
type Application = {
  id: string;
  name: string;
  email: string;
  status: "unverified" | "documents" | "pending" | "approved" | "declined";
  documents: { id: string; type: DocType; fileName: string; size: number }[];
};

const DOC_LABEL: Record<DocType, string> = {
  id_proof: "ID proof (Aadhaar, PAN, passport or driving licence)",
  address_proof: "Address proof",
  other: "Other (offer letter, certificates…)",
};
const kb = (n: number) =>
  n > 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`;

/** From the emailed link: verify the email, upload documents, send for review. */
export default function ContinueApplication() {
  const [token] = useState(useSearchParams().get("token") ?? "");
  const [app, setApp] = useState<Application | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [type, setType] = useState<DocType>("id_proof");
  const once = useRef(false);

  useEffect(() => {
    if (once.current) return;
    once.current = true;
    window.history.replaceState(null, "", "/admin/apply/continue");
    // A token opens it (and verifies the email); without one, carry on in this browser.
    const load = token
      ? adminApi.post<Application>("/auth/apply/link", { token })
      : adminApi.get<Application>("/auth/apply/me");
    load.then(
      (r) => setApp(r.data),
      (e) => setError(errorMessage(e)),
    );
  }, [token]);

  async function act(fn: () => Promise<{ data: Application }>, ok = "") {
    setBusy(true);
    setError("");
    setMsg("");
    try {
      setApp((await fn()).data);
      setMsg(ok);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    await act(async () => {
      const pre = (
        await adminApi.post<{
          key: string;
          uploadUrl: string;
          method: "PUT";
          headers: Record<string, string>;
        }>("/auth/apply/documents/presign", { contentType: file.type, size: file.size })
      ).data;
      const res = await fetch(pre.uploadUrl, {
        method: pre.method,
        headers: pre.headers,
        body: file,
        credentials: "include",
      });
      if (!res.ok) throw new Error("Upload failed. Use a PDF, JPEG, PNG or WebP under 10 MB.");
      return adminApi.post<Application>("/auth/apply/documents", { key: pre.key, type, fileName: file.name });
    }, `${file.name} uploaded.`);
  }

  if (!app && !error) {
    return (
      <AuthFrame>
        <Loading />
      </AuthFrame>
    );
  }
  if (!app) {
    return (
      <AuthFrame>
        <AuthHeading title="Can't open the application" />
        <Notice kind="error">{error}</Notice>
        <Link href="/admin/apply" className="text-[13px] underline">
          Apply again
        </Link>
      </AuthFrame>
    );
  }

  if (app.status === "pending") {
    return (
      <AuthFrame>
        <AuthHeading
          title="Application sent"
          sub={`Thanks, ${app.name.split(" ")[0]}. An admin is reviewing your documents. We'll email ${app.email} when it's decided; once approved, sign in with the password you chose.`}
        />
        <Link href="/admin/login" className="text-[13px] underline">
          Go to sign in
        </Link>
      </AuthFrame>
    );
  }
  if (app.status !== "documents") {
    return (
      <AuthFrame>
        <AuthHeading
          title="This application is closed"
          sub="Check your email for the decision, or apply again."
        />
        <Link href="/admin/apply" className="text-[13px] underline">
          Apply again
        </Link>
      </AuthFrame>
    );
  }

  const hasId = app.documents.some((d) => d.type === "id_proof");
  return (
    <AuthFrame>
      <AuthHeading
        title="Upload your documents"
        sub={`Email verified: ${app.email}. Add an ID proof (required) and anything else that helps, then send the application.`}
      />
      {error && <Notice kind="error">{error}</Notice>}
      {msg && <Notice kind="ok">{msg}</Notice>}

      {app.documents.length > 0 && (
        <ul className="space-y-2">
          {app.documents.map((d) => (
            <li
              key={d.id}
              className="flex items-center justify-between gap-3 rounded-lg border border-line bg-white px-3 py-2 text-[13px]"
            >
              <div className="min-w-0">
                <p className="truncate">{d.fileName}</p>
                <p className="text-[11px] text-muted">
                  {DOC_LABEL[d.type].split(" (")[0]} · {kb(d.size)}
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                className="text-[12px] text-accent"
                onClick={() =>
                  void act(() => adminApi.delete<Application>(`/auth/apply/documents/${d.id}`), "Removed.")
                }
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="space-y-3 rounded-lg border border-dashed border-line p-4">
        <Field label="Document type">
          <select value={type} onChange={(e) => setType(e.target.value as DocType)} className={inputClass}>
            {(Object.keys(DOC_LABEL) as DocType[]).map((t) => (
              <option key={t} value={t}>
                {DOC_LABEL[t]}
              </option>
            ))}
          </select>
        </Field>
        <label
          className={`inline-flex cursor-pointer items-center rounded-lg border border-ink px-3.5 py-2 text-[13px] ${busy ? "pointer-events-none opacity-50" : ""}`}
        >
          {busy ? "Uploading…" : "Choose file"}
          <input
            type="file"
            accept="application/pdf,image/jpeg,image/png,image/webp"
            className="sr-only"
            disabled={busy || app.documents.length >= 6}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
              e.target.value = "";
            }}
          />
        </label>
        <p className="text-[11px] text-muted">PDF, JPEG, PNG or WebP, up to 10 MB each, 6 files at most.</p>
      </div>

      <Button
        className="w-full py-2.5"
        disabled={busy || !hasId}
        onClick={() => void act(() => adminApi.post<Application>("/auth/apply/submit"))}
      >
        Send application for review
      </Button>
      {!hasId && <p className="text-[12px] text-muted">Add an ID proof to send it.</p>}
    </AuthFrame>
  );
}
