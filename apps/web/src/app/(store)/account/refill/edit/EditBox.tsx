"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import type { RefillPlanView } from "@eswear/shared";
import { REFILL_FREQUENCIES, describeBox, formatDay } from "@/lib/account";
import { errorMessage } from "@/lib/api/client";
import {
  COLORS,
  INSEAMS,
  SIZES,
  formatPrice,
  getColor,
  getStyle,
  getStyleByInseam,
  photoFor,
  type Inseam,
} from "@/lib/catalog";
import { useBoxSummary, useStockAll, useStylePrices } from "@/lib/live";
import { EMPTY_SUMMARY } from "@/lib/pricing";
import { changePlan, pairSku, refillApi, toBoxPairs, useRefillPlan } from "@/lib/refill";
import { setFlash, type BoxPair } from "@/lib/store";
import { REFILL_MAX_PAIRS as MAX_PAIRS } from "@eswear/shared";

const FREQUENCY_NOTES: Record<number, string> = {
  2: "Heavy rotation",
  6: "Light rotation",
};

const describePair = (p: BoxPair) => {
  const style = getStyle(p.slug)!;
  return `${getColor(p.color)!.name} · ${style.inseam}" · ${p.size}`;
};

// Human-readable list of what changed between the saved box and the draft.
function changesBetween(saved: BoxPair[], draft: BoxPair[], savedEvery: number, draftEvery: number) {
  const out: string[] = [];
  draft.forEach((p, i) => {
    const before = saved.find((s) => s.id === p.id);
    const n = i + 1;
    if (!before) {
      out.push(`Pair ${n} added (${describePair(p)}).`);
      return;
    }
    const a = getStyle(before.slug)!;
    const b = getStyle(p.slug)!;
    if (a.inseam !== b.inseam) out.push(`Pair ${n} changed from ${a.inseam}" to ${b.inseam}".`);
    if (before.color !== p.color)
      out.push(`Pair ${n} changed from ${getColor(before.color)!.name} to ${getColor(p.color)!.name}.`);
    if (before.size !== p.size) out.push(`Pair ${n} changed from size ${before.size} to ${p.size}.`);
  });
  const removed = saved.filter((s) => !draft.some((p) => p.id === s.id)).length;
  if (removed) out.push(`${removed} ${removed === 1 ? "pair" : "pairs"} removed.`);
  if (savedEvery !== draftEvery) out.push(`Boxes every ${draftEvery} months instead of ${savedEvery}.`);
  return out;
}

const chip = (active: boolean, disabled = false) =>
  `border px-2.5 py-1.5 text-xs transition-colors ${
    disabled
      ? "cursor-not-allowed border-line text-muted/60 line-through"
      : active
        ? "border-ink bg-ink text-white"
        : "border-line bg-white/60 hover:border-ink"
  }`;

export default function EditBox() {
  const getStock = useStockAll();
  const refillPrice = useStylePrices()("shield-boxer-brief").refill1;
  const router = useRouter();
  const state = useRefillPlan();
  const plan: RefillPlanView | null = state.status === "ready" ? state.plan : null;

  // Draft edits; reset whenever the loaded plan changes (first load, save).
  const [base, setBase] = useState<RefillPlanView | null>(null);
  const [draft, setDraft] = useState<BoxPair[]>([]);
  const [every, setEvery] = useState(4);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (plan !== base) {
    setBase(plan);
    if (plan) {
      setDraft(toBoxPairs(plan.items));
      setEvery(plan.frequencyMonths);
    }
  }

  const live = useBoxSummary(draft);

  if (!plan || plan.status === "cancelled") {
    return (
      <div>
        <h1 className="font-serif text-[clamp(2.5rem,4.5vw,3.5rem)] leading-none">Edit your next box</h1>
        {state.status === "loading" ? (
          <div className="mt-8 h-72 animate-pulse bg-surface/60" aria-busy="true" />
        ) : (
          <p className="mt-6 text-[13px] text-ink/80">
            {state.status === "error" ? state.message : "You don't have an active Refill Plan."}{" "}
            <Link href="/account/refill" className="link-underline">
              Back to Refill Plan
            </Link>
          </p>
        )}
      </div>
    );
  }

  const saved = toBoxPairs(plan.items);
  const next = plan.nextBox;
  const locked = !!next && !next.editable;
  // Faded until the API price arrives.
  const summary = live ?? EMPTY_SUMMARY;
  const box = describeBox(draft);
  const changes = changesBetween(saved, draft, plan.frequencyMonths, every);
  const soldOut = draft.filter((p) => getStock(p.slug, p.color, p.size).status === "out");
  const pairsChanged = draft.map(pairSku).join() !== saved.map(pairSku).join();

  function updatePair(id: string, patch: Partial<BoxPair>) {
    setDraft((cur) =>
      cur.map((p) => {
        if (p.id !== id) return p;
        const next = { ...p, ...patch };
        // Like the product page: if the size isn't available in the new
        // colour/style, fall back to M.
        if (getStock(next.slug, next.color, next.size).status === "out") next.size = "M";
        return next;
      }),
    );
  }

  function addPair() {
    const last = draft.at(-1) ?? { slug: "shield-boxer-brief", color: "black" as const, size: "M" as const };
    setDraft((cur) => [...cur, { ...last, id: `p${Date.now()}` }]);
  }

  async function save() {
    if (!plan) return;
    setSaving(true);
    setError(null);
    try {
      let updated = plan;
      if (pairsChanged) updated = await changePlan(() => refillApi.nextBox(draft.map(pairSku)));
      if (every !== plan.frequencyMonths) updated = await changePlan(() => refillApi.frequency(every));
      const from = updated.nextBox?.scheduledFor;
      setFlash(`Box updated.${from ? ` Changes apply to your ${formatDay(from)} box and every box after.` : ""}`);
      router.push("/account/refill");
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <div>
      <nav className="text-xs text-muted">
        <Link href="/account/refill" className="hover:text-ink">
          Refill Plan
        </Link>{" "}
        / <span className="text-ink">Edit box</span>
      </nav>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <h1 className="font-serif text-[clamp(2.5rem,4.5vw,3.5rem)] leading-none">Edit your next box</h1>
        <p className="text-xs text-ink/80">
          {next
            ? `Ships ${formatDay(next.scheduledFor)} · ${locked ? "changes locked" : `changes lock ${formatDay(next.locksAt)}`}`
            : "No box scheduled"}
        </p>
      </div>

      <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1fr_300px]">
        <div className="space-y-3">
          {draft.map((p, i) => {
            const style = getStyle(p.slug)!;
            const color = getColor(p.color)!;
            return (
              <section key={p.id} className="grid gap-5 border border-line bg-white/50 p-5 sm:grid-cols-[96px_1fr]">
                <ImagePlaceholder
                  label={color.name}
                  src={photoFor(p.color)}
                  sizes="96px"
                  className="aspect-[4/5] w-24 sm:w-full"
                />
                <div>
                  <div className="flex items-start justify-between gap-4">
                    <h2 className="text-[13px]">
                      <span className="mr-2 font-mono text-[10px] text-muted">PAIR {i + 1}</span>
                      {style.name} · {color.name}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setDraft((cur) => cur.filter((x) => x.id !== p.id))}
                      disabled={draft.length === 1}
                      title={draft.length === 1 ? "A box needs at least one pair" : undefined}
                      className="link-underline text-xs text-muted hover:text-ink disabled:cursor-not-allowed disabled:no-underline disabled:opacity-40"
                    >
                      Remove
                    </button>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-x-10 gap-y-4 text-xs">
                    <div>
                      <p className="text-muted">Colour</p>
                      <div className="mt-2 flex gap-2.5">
                        {COLORS.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            aria-label={c.name}
                            aria-pressed={c.id === p.color}
                            title={c.name}
                            onClick={() => updatePair(p.id, { color: c.id })}
                            className={`h-5 w-5 rounded-full ring-offset-2 ring-offset-bg transition ${
                              c.id === p.color ? "ring-1 ring-ink" : "hover:ring-1 hover:ring-line"
                            }`}
                            style={{ background: c.hex }}
                          />
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="text-muted">Inseam</p>
                      <div className="mt-2 flex gap-1.5">
                        {INSEAMS.map((n: Inseam) => (
                          <button
                            key={n}
                            type="button"
                            aria-pressed={n === style.inseam}
                            onClick={() => updatePair(p.id, { slug: getStyleByInseam(n).slug })}
                            className={chip(n === style.inseam)}
                          >
                            {n}&quot;
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <p className="mt-4 text-xs text-muted">Size</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {SIZES.map((s) => {
                      const out = getStock(p.slug, p.color, s).status === "out";
                      return (
                        <button
                          key={s}
                          type="button"
                          disabled={out}
                          aria-pressed={s === p.size}
                          title={out ? "Out of stock" : undefined}
                          onClick={() => updatePair(p.id, { size: s })}
                          className={`min-w-10 ${chip(s === p.size, out)}`}
                        >
                          {s}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            );
          })}

          <div className="flex items-center justify-between border border-line bg-white/50 px-5 py-3.5 text-xs">
            <p>
              <span className="text-ink">+ Add another pair</span>
              <span className="text-muted"> · {formatPrice(refillPrice)} each on plan</span>
            </p>
            <button
              type="button"
              onClick={addPair}
              disabled={draft.length >= MAX_PAIRS}
              className="border border-ink/70 px-4 py-2 hover:border-ink hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {draft.length >= MAX_PAIRS ? `Max ${MAX_PAIRS} pairs` : "Add pair"}
            </button>
          </div>

          <section className="pt-8">
            <h2 className="font-serif text-3xl">Delivery frequency</h2>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Delivery frequency">
              {REFILL_FREQUENCIES.map((m) => {
                const on = every === m;
                const note =
                  m === plan.frequencyMonths && m === 4
                    ? "Current · recommended"
                    : m === plan.frequencyMonths
                      ? "Current"
                      : m === 4
                        ? "Recommended"
                        : FREQUENCY_NOTES[m];
                return (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setEvery(m)}
                    className={`border px-4 py-4 text-left text-xs transition-colors ${
                      on ? "border-ink bg-white/70" : "border-line hover:border-ink/60"
                    }`}
                  >
                    <span className="block text-[13px]">Every {m} months</span>
                    {note && (
                      <span className={`mt-1 block text-[11px] ${m === plan.frequencyMonths ? "text-accent" : "text-muted"}`}>
                        {note}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        <aside className="border border-line bg-surface/70 p-6 lg:sticky lg:top-24">
          <h2 className="font-serif text-2xl">Box summary</h2>
          <dl className={`mt-5 space-y-3 text-xs ${live ? "" : "opacity-40"}`} aria-busy={!live}>
            <div className="flex justify-between gap-4">
              <dt>{box.title}</dt>
              <dd>{formatPrice(summary.mrpTotal)}</dd>
            </div>
            {summary.rows.slice(1).map((r: { label: string; amount: number }) => (
              <div key={r.label} className="flex justify-between gap-4">
                <dt className="text-ink/80">{r.label}</dt>
                <dd>{r.amount < 0 ? `−${formatPrice(-r.amount)}` : formatPrice(r.amount)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 border-b border-line pb-4">
              <dt className="text-ink/80">Shipping</dt>
              <dd>{summary.delivery ? formatPrice(summary.delivery) : "Free"}</dd>
            </div>
            <div className="flex items-baseline justify-between pt-1">
              <dt className="text-[14px] font-medium">Per box</dt>
              <dd className="font-serif text-2xl">{formatPrice(summary.total)}</dd>
            </div>
          </dl>
          <button
            type="button"
            onClick={() => void save()}
            disabled={changes.length === 0 || soldOut.length > 0 || saving || (locked && pairsChanged)}
            className="mt-5 w-full bg-ink py-3.5 text-xs text-white hover:bg-ink/85 disabled:cursor-not-allowed disabled:bg-muted"
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
          {error && (
            <p role="alert" className="mt-3 text-xs text-accent">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={() => {
              setDraft(saved);
              setEvery(plan.frequencyMonths);
            }}
            disabled={changes.length === 0}
            className="mt-2 w-full py-2 text-xs text-ink/80 hover:text-ink disabled:opacity-40"
          >
            Discard
          </button>
          <div className="mt-4 border-t border-line pt-4 text-[11px] leading-relaxed text-muted">
            <p>
              {locked
                ? `Your ${formatDay(next!.scheduledFor)} box is locked and being packed, so its pairs can't change now. You can still change how often boxes ship.`
                : next
                  ? `Changes apply to ${formatDay(next.scheduledFor)} and every box after.`
                  : "Changes apply to your next box and every box after."}
            </p>
            {changes.length > 0 && (
              <ul className="mt-1.5 text-ink/80">
                {changes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
