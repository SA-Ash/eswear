"use client";

import Link from "next/link";
import { useState } from "react";
import { CANCEL_REASONS, type RefillBoxView, type RefillPlanView } from "@eswear/shared";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import { REFILL_FREQUENCIES, TODAY, addMonths, boxLines, describeBox, formatDate, formatDay } from "@/lib/account";
import { errorMessage } from "@/lib/api/client";
import { formatPrice, getColor, getStyle, photoFor } from "@/lib/catalog";
import {
  BOX_STATUS_LABEL,
  boxInTransit,
  boxSummary,
  cancelPlan,
  changePlan,
  refillApi,
  toBoxPairs,
  useRefillPlan,
} from "@/lib/refill";
import { useAddresses } from "@/lib/store";
import { useTodayIso } from "@/lib/today";
import Modal from "@/components/Modal";
import { PlanBadge, ShipNowModal, SkipModal } from "../RefillCard";
import { panelClass, money } from "../ui";
import PaymentUpdateButton from "./PaymentUpdateButton";

const FREQUENCY_NOTES: Record<number, string> = { 2: "Heavy rotation", 6: "Light rotation" };
const CANCEL_LABELS: Record<(typeof CANCEL_REASONS)[number], string> = {
  enough_pairs: "I have enough pairs",
  too_expensive: "Too expensive",
  fit: "Fit isn't right",
  quality: "Quality",
  moving: "Moving",
  other: "Other",
};
const memberSince = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

export default function RefillPlan() {
  const state = useRefillPlan();

  if (state.status === "loading") {
    return <div className="h-96 animate-pulse bg-surface/60" aria-busy="true" />;
  }
  if (state.status === "error") {
    return (
      <p role="alert" className="text-[13px] text-accent">
        {state.message}
      </p>
    );
  }
  if (state.status === "none") {
    return (
      <div>
        <h1 className="font-serif text-[clamp(2.75rem,4.5vw,4rem)] leading-none">Refill Plan</h1>
        <section className={`${panelClass} mt-8 p-8 text-center`}>
          <h2 className="font-serif text-3xl">You don&apos;t have a Refill Plan yet</h2>
          <p className="mt-3 text-[13px] text-ink/80">
            Fresh pairs every 2 to 6 months with an extra 15% off. Skip, delay or cancel any time.
          </p>
          <Link href="/shop" className="mt-6 inline-block bg-ink px-6 py-3.5 text-xs text-white hover:bg-ink/85">
            Shop the Refill Plan
          </Link>
        </section>
      </div>
    );
  }
  return <PlanView plan={state.plan} />;
}

function PlanView({ plan }: { plan: RefillPlanView }) {
  const addresses = useAddresses();
  const today = useTodayIso() ?? TODAY;
  const [modal, setModal] = useState<"ship" | "skip" | "pause" | "cancel" | null>(null);
  const [skipBox, setSkipBox] = useState<string | undefined>();
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const status = plan.status;
  const next = plan.nextBox;
  const inTransit = boxInTransit(plan);
  const pairs = toBoxPairs(plan.items);
  const summary = boxSummary(plan);
  const box = describeBox(pairs);
  const lines = boxLines(pairs);
  const a = plan.shippingAddress;
  const canShip = status === "active" && !!next && !inTransit;

  /** Runs a change; shows its message or the API's error. */
  async function run(call: () => Promise<RefillPlanView>, message: (p: RefillPlanView) => string) {
    setBusy(true);
    try {
      const updated = await changePlan(call);
      setNotice({ text: message(updated) });
    } catch (err) {
      setNotice({ text: errorMessage(err), error: true });
    } finally {
      setBusy(false);
    }
  }

  function changeFrequency(months: number) {
    if (months === plan.frequencyMonths || busy) return;
    void run(() => refillApi.frequency(months), () => `Boxes now ship every ${months} months.`);
  }

  function openSkip(boxId?: string) {
    setSkipBox(boxId);
    setModal("skip");
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-serif text-[clamp(2.75rem,4.5vw,4rem)] leading-none">Refill Plan</h1>
            <PlanBadge plan={plan} inTransit={!!inTransit} />
          </div>
          <p className="mt-3 text-[13px] text-ink/80">
            Member since {memberSince(plan.memberSince)} · {plan.items.length} {plan.items.length === 1 ? "pair" : "pairs"} every{" "}
            {plan.frequencyMonths} months
          </p>
        </div>
        {status !== "cancelled" && next && (
          <p className="text-xs text-ink/80">
            Next box ships {formatDay(next.scheduledFor)} ·{" "}
            {next.editable ? `changes lock ${formatDay(next.locksAt)}` : "changes locked"}
          </p>
        )}
      </div>

      {notice && (
        <p
          role="status"
          className={`mt-6 px-4 py-3 text-xs ${notice.error ? "bg-accent/10 text-accent" : "bg-success/10 text-success"}`}
        >
          {notice.text}
        </p>
      )}

      {status === "payment_failed" && (
        <section className="mt-6 flex flex-wrap items-center justify-between gap-4 border border-accent/40 bg-accent/5 p-5 text-xs">
          <div>
            <p className="text-[13px] text-accent">We couldn&apos;t charge your payment method</p>
            <p className="mt-1 text-ink/80">
              {plan.payment?.display ?? "Your saved method"} was declined. Update it and we&apos;ll retry your box.
            </p>
          </div>
          <PaymentUpdateButton onDone={(text) => setNotice({ text })} />
        </section>
      )}

      {status === "cancelled" ? (
        <section className={`${panelClass} mt-8 p-8 text-center`}>
          <h2 className="font-serif text-3xl">Your plan is cancelled</h2>
          <p className="mt-3 text-[13px] text-ink/80">
            No more boxes will ship. Start a new plan any time from the shop and pick Refill.
          </p>
          <Link href="/shop" className="mt-6 inline-block bg-ink px-6 py-3.5 text-xs text-white hover:bg-ink/85">
            Start a new plan
          </Link>
          <PastBoxes boxes={plan.past} box={box.title} />
        </section>
      ) : (
        <div className="mt-8 grid items-start gap-6 lg:grid-cols-[1fr_300px]">
          <div className="space-y-12">
            {/* Next box */}
            <section>
              <div className="flex items-end justify-between gap-4">
                <div>
                  <h2 className="font-serif text-3xl">Your next box</h2>
                  <p className="mt-1.5 text-xs text-ink/70">
                    {next?.editable
                      ? `Swap colours, sizes or inseams for any pair until ${formatDay(next.locksAt)}.`
                      : next
                        ? `Your ${formatDay(next.scheduledFor)} box is locked and being prepared.`
                        : "No box scheduled."}
                  </p>
                </div>
                {next?.editable ? (
                  <Link
                    href="/account/refill/edit"
                    className="border border-ink px-4 py-2.5 text-xs hover:bg-ink hover:text-white"
                  >
                    Edit box
                  </Link>
                ) : (
                  <span className="border border-line px-4 py-2.5 text-xs text-muted">Locked</span>
                )}
              </div>
              <ul className="mt-5 space-y-2">
                {pairs.map((p, i) => {
                  const style = getStyle(p.slug)!;
                  const color = getColor(p.color)!;
                  const line = lines[i];
                  return (
                    <li key={p.id} className={`${panelClass} flex items-center gap-4 p-4`}>
                      <ImagePlaceholder
                        label={color.name}
                        src={photoFor(p.color)}
                        sizes="56px"
                        className="aspect-[4/5] w-14 shrink-0"
                      />
                      <div className="flex-1 text-xs">
                        <p className="text-[13px]">
                          <span className="mr-2 font-mono text-[10px] text-muted">PAIR {i + 1}</span>
                          {style.name} · {color.name}
                        </p>
                        <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
                          <span className="flex items-center gap-1.5">
                            <span className="h-2.5 w-2.5 rounded-full" style={{ background: color.hex }} aria-hidden="true" />
                            {color.name}
                          </span>
                          <span>{style.inseam}&quot; inseam</span>
                          <span>Size {p.size}</span>
                        </p>
                      </div>
                      <div className="text-right text-xs">
                        <p className="text-[13px]">{formatPrice(line.unitPrice)}</p>
                        <s className="text-[11px] text-muted">{formatPrice(line.mrp ?? line.unitPrice)}</s>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Frequency */}
            <section>
              <h2 className="font-serif text-3xl">Delivery frequency</h2>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Delivery frequency">
                {REFILL_FREQUENCIES.map((m) => {
                  const on = plan.frequencyMonths === m;
                  const note = on && m === 4 ? "Current · recommended" : on ? "Current" : m === 4 ? "Recommended" : FREQUENCY_NOTES[m];
                  return (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={busy}
                      onClick={() => changeFrequency(m)}
                      className={`border px-4 py-4 text-left text-xs transition-colors ${
                        on ? "border-ink bg-white/70" : "border-line hover:border-ink/60"
                      }`}
                    >
                      <span className="block text-[13px]">Every {m} months</span>
                      {note && <span className={`mt-1 block text-[11px] ${on ? "text-accent" : "text-muted"}`}>{note}</span>}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Upcoming */}
            <section>
              <h2 className="border-b border-ink/70 pb-3 font-serif text-3xl">Upcoming boxes</h2>
              <ul>
                {plan.upcoming.length === 0 && (
                  <li className="border-b border-line py-3.5 text-xs text-muted">
                    {status === "paused" ? "Boxes resume when your pause ends." : "No upcoming boxes."}
                  </li>
                )}
                {plan.upcoming.map((b) => {
                  const isNext = b.id === next?.id;
                  const isSkipped = b.status === "skipped";
                  const label =
                    status === "paused" && isNext
                      ? "After pause"
                      : isNext && b.status === "scheduled"
                        ? "Next"
                        : BOX_STATUS_LABEL[b.status];
                  return (
                    <li
                      key={b.id}
                      className="grid grid-cols-[110px_1fr_auto] items-center gap-4 border-b border-line py-3.5 text-xs sm:grid-cols-[120px_1fr_100px_auto]"
                    >
                      <span className={`font-mono ${isSkipped ? "text-muted line-through" : ""}`}>
                        {formatDate(b.scheduledFor)}
                      </span>
                      <span className={isSkipped ? "text-muted" : ""}>
                        {describeBox(toBoxPairs(b.items)).title}
                        {b.delayedFrom && <span className="text-muted"> · moved from {formatDay(b.delayedFrom)}</span>}
                      </span>
                      <span
                        className={`hidden sm:block ${
                          status === "paused" ? "text-muted" : isNext ? "text-accent" : isSkipped ? "text-muted" : "text-ink/70"
                        }`}
                      >
                        {label}
                      </span>
                      <span className="flex justify-end gap-4">
                        {isNext && (
                          <button
                            type="button"
                            onClick={() => setModal("ship")}
                            disabled={!canShip}
                            className="link-underline disabled:cursor-not-allowed disabled:no-underline disabled:text-muted"
                          >
                            Ship now
                          </button>
                        )}
                        {isSkipped ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void run(() => refillApi.undo(b.id), () => `${formatDay(b.scheduledFor)} box is back on.`)
                            }
                            className="text-muted hover:text-ink"
                          >
                            Undo
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openSkip(b.id)}
                            disabled={!b.editable}
                            title={b.editable ? undefined : `Locked on ${formatDay(b.locksAt)}`}
                            className="text-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:text-muted"
                          >
                            Skip
                          </button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>

            {/* Past */}
            <section>
              <div className="flex items-end justify-between border-b border-ink/70 pb-3">
                <h2 className="font-serif text-3xl">Past boxes</h2>
                <Link href="/account/orders" className="link-underline text-xs">
                  Order history
                </Link>
              </div>
              <PastBoxes boxes={plan.past} box={box.title} />
            </section>
          </div>

          {/* Sidebar */}
          <aside className="space-y-4 lg:sticky lg:top-24">
            <section className="border border-line bg-surface/70 p-6">
              <h2 className="font-serif text-2xl">Plan summary</h2>
              <dl className="mt-5 space-y-3 text-xs">
                <div className="flex justify-between gap-4">
                  <dt>{box.title}</dt>
                  <dd>{formatPrice(summary.mrpTotal)}</dd>
                </div>
                {summary.rows.slice(1).map((r) => (
                  <div key={r.label} className="flex justify-between gap-4">
                    <dt className="text-ink/80">{r.label}</dt>
                    <dd className={r.amount < 0 ? "text-success" : ""}>
                      {r.amount < 0 ? `−${formatPrice(-r.amount)}` : formatPrice(r.amount)}
                    </dd>
                  </div>
                ))}
                <div className="flex justify-between gap-4 border-b border-line pb-4">
                  <dt className="text-ink/80">Shipping</dt>
                  <dd>{summary.delivery ? formatPrice(summary.delivery) : "Free"}</dd>
                </div>
                <div className="flex items-baseline justify-between pt-1">
                  <dt className="text-[14px] font-medium">Per box</dt>
                  <dd className="font-serif text-3xl">{formatPrice(summary.total)}</dd>
                </div>
              </dl>
              <button
                type="button"
                onClick={() => setModal("ship")}
                disabled={!canShip}
                className="mt-5 w-full bg-ink py-3.5 text-xs text-white hover:bg-ink/85 disabled:cursor-not-allowed disabled:bg-muted"
              >
                {inTransit ? "Box on its way" : "Ship next box now"}
              </button>
              <button
                type="button"
                onClick={() => openSkip()}
                disabled={!next?.editable}
                className="mt-2 w-full border border-ink py-3.5 text-xs hover:bg-ink hover:text-white disabled:cursor-not-allowed disabled:border-line disabled:text-muted disabled:hover:bg-transparent"
              >
                Skip next box
              </button>
            </section>

            <section className={`${panelClass} space-y-3 p-5 text-xs`}>
              <div className="flex justify-between gap-4">
                <span className="whitespace-nowrap text-ink/80">Ships to</span>
                <span className="text-right">
                  {a.name} · {a.line2 ? `${a.line2.split(", ").at(-1)}, ` : ""}
                  {a.city} {a.pin}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="whitespace-nowrap text-ink/80">Charged to</span>
                <span className="text-right">{plan.payment?.display ?? "No payment method"}</span>
              </div>
              <div className="space-y-3 border-t border-line pt-3">
                {addresses.length > 0 && (
                  <label className="block">
                    <span className="sr-only">Ship Refill boxes to</span>
                    <select
                      value={a.addressId ?? ""}
                      disabled={busy}
                      onChange={(e) =>
                        void run(() => refillApi.address(e.target.value), () => "Your boxes ship to the new address.")
                      }
                      className="w-full cursor-pointer border border-line bg-white/60 px-2 py-2 text-xs focus:border-ink focus:outline-none"
                    >
                      {!a.addressId && <option value="">Change address…</option>}
                      {addresses.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.label} · {x.street}, {x.city}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <div className="flex gap-4">
                  <Link href="/account/addresses" className="link-underline">
                    Manage addresses
                  </Link>
                  <PaymentUpdateButton
                    onDone={(text) => setNotice({ text })}
                    label="Change payment"
                    className="link-underline disabled:text-muted"
                  />
                </div>
              </div>
            </section>

            <section className={`${panelClass} p-5`}>
              <p className="text-xs text-ink/80">Saved on your plan so far</p>
              <p className="mt-1 font-serif text-4xl">{money(plan.stats.savedPaise / 100)}</p>
              <p className="mt-1 text-[11px] text-muted">
                Across {plan.stats.boxesDelivered} {plan.stats.boxesDelivered === 1 ? "box" : "boxes"} since{" "}
                {memberSince(plan.memberSince)}
              </p>
            </section>

            <div className="flex justify-center gap-5 pt-1 text-xs">
              {status === "paused" ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void run(() => refillApi.resume(), () => "Your plan is active again.")}
                  className="link-underline"
                >
                  Resume plan
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setModal("pause")}
                  disabled={status !== "active"}
                  className="link-underline text-ink/80 hover:text-ink disabled:text-muted disabled:no-underline"
                >
                  Pause plan
                </button>
              )}
              <button type="button" onClick={() => setModal("cancel")} className="link-underline text-ink/80 hover:text-ink">
                Cancel plan
              </button>
            </div>
          </aside>
        </div>
      )}

      <ShipNowModal
        open={modal === "ship"}
        onClose={() => setModal(null)}
        plan={plan}
        today={today}
        onShipped={(text) => {
          setModal(null);
          setNotice({ text });
        }}
      />
      <SkipModal
        open={modal === "skip"}
        onClose={() => setModal(null)}
        plan={plan}
        boxId={skipBox}
        onDone={(text) => {
          setModal(null);
          setNotice({ text });
        }}
      />
      <PauseModal
        open={modal === "pause"}
        onClose={() => setModal(null)}
        nextShip={next?.scheduledFor ?? today}
        onPause={async (months) => {
          await run(
            () => refillApi.pause(months),
            (p) => `Plan paused.${p.pausedUntil ? ` Boxes resume ${formatDay(p.pausedUntil)}.` : ""}`,
          );
          setModal(null);
        }}
      />
      <CancelModal
        open={modal === "cancel"}
        onClose={() => setModal(null)}
        nextShip={next?.scheduledFor ?? null}
        onPause={() => setModal("pause")}
        onCancelled={(text, error) => {
          if (!error) setModal(null);
          setNotice({ text, error });
        }}
      />
    </div>
  );
}

function PastBoxes({ boxes, box }: { boxes: RefillBoxView[]; box: string }) {
  if (boxes.length === 0) return <p className="border-b border-line py-3.5 text-left text-xs text-muted">No boxes yet.</p>;
  return (
    <ul className="text-left">
      {boxes.map((b) => (
        <li
          key={b.id}
          className="grid grid-cols-[110px_1fr_auto] items-center gap-4 border-b border-line py-3.5 text-xs sm:grid-cols-[120px_1fr_100px_auto]"
        >
          <span className={`font-mono ${b.status === "skipped" ? "text-muted line-through" : ""}`}>{formatDate(b.scheduledFor)}</span>
          <span>{b.items.length ? describeBox(toBoxPairs(b.items)).title : box}</span>
          <span
            className={`hidden sm:block ${
              b.status === "delivered" ? "text-success" : b.status === "failed" ? "text-accent" : "text-ink/70"
            }`}
          >
            {BOX_STATUS_LABEL[b.status]}
          </span>
          {b.orderId ? (
            <Link href={`/account/orders?order=${b.orderId}`} className="link-underline justify-self-end">
              {b.status === "delivered" ? "Invoice" : "Track"}
            </Link>
          ) : (
            <span />
          )}
        </li>
      ))}
    </ul>
  );
}

function CancelModal({
  open,
  onClose,
  nextShip,
  onPause,
  onCancelled,
}: {
  open: boolean;
  onClose: () => void;
  nextShip: string | null;
  onPause: () => void;
  onCancelled: (message: string, error?: boolean) => void;
}) {
  const [reason, setReason] = useState<(typeof CANCEL_REASONS)[number]>("other");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  async function cancel() {
    setBusy(true);
    try {
      await cancelPlan(reason, comment.trim() || undefined);
      onCancelled("Your Refill Plan is cancelled.");
    } catch (err) {
      onCancelled(errorMessage(err), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Cancel your Refill Plan?"
      subtitle={`You'll lose the extra 15% off${nextShip ? ` and your ${formatDay(nextShip)} box won't ship` : ""}.`}
    >
      <p className="text-xs text-ink/80">
        Not ready to leave? You can{" "}
        <button type="button" onClick={onPause} className="link-underline text-ink">
          pause instead
        </button>{" "}
        and keep your price.
      </p>
      <fieldset className="mt-5">
        <legend className="text-xs text-ink/80">Why are you cancelling? (optional)</legend>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {CANCEL_REASONS.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={reason === r}
              onClick={() => setReason(r)}
              className={`border px-3 py-2 text-xs ${
                reason === r ? "border-ink bg-ink text-white" : "border-line bg-white/60 hover:border-ink"
              }`}
            >
              {CANCEL_LABELS[r]}
            </button>
          ))}
        </div>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={500}
          rows={2}
          placeholder="Anything we could do better?"
          className="mt-3 w-full border border-line bg-white/60 px-3 py-2 text-xs focus:border-ink focus:outline-none"
        />
      </fieldset>
      <div className="mt-6 grid grid-cols-2 gap-2 text-xs">
        <button type="button" onClick={onClose} className="border border-ink py-3.5 hover:bg-ink hover:text-white">
          Keep my plan
        </button>
        <button
          type="button"
          onClick={() => void cancel()}
          disabled={busy}
          className="bg-ink py-3.5 text-white hover:bg-ink/85 disabled:bg-muted"
        >
          {busy ? "Cancelling…" : "Cancel plan"}
        </button>
      </div>
    </Modal>
  );
}

function PauseModal({
  open,
  onClose,
  nextShip,
  onPause,
}: {
  open: boolean;
  onClose: () => void;
  nextShip: string;
  onPause: (months: number) => Promise<void>;
}) {
  const [months, setMonths] = useState(1);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onClose={onClose} title="Pause your plan?" subtitle="No boxes ship and nothing is charged while paused.">
      <div className="space-y-2" role="radiogroup" aria-label="Pause length">
        {[1, 2, 3].map((m) => (
          <label
            key={m}
            className={`flex cursor-pointer items-center gap-3 border px-4 py-3.5 text-xs ${
              months === m ? "border-ink bg-white/60" : "border-line hover:border-ink/60"
            }`}
          >
            <input type="radio" name="pause" checked={months === m} onChange={() => setMonths(m)} className="accent-ink" />
            <span className="flex-1 text-[13px]">
              {m} {m === 1 ? "month" : "months"}
            </span>
            <span className="text-muted">Next box about {formatDay(addMonths(nextShip, m))}</span>
          </label>
        ))}
      </div>
      <div className="mt-6 grid grid-cols-2 gap-2 text-xs">
        <button type="button" onClick={onClose} className="border border-ink py-3.5 hover:bg-ink hover:text-white">
          Keep shipping
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onPause(months);
            setBusy(false);
          }}
          className="bg-ink py-3.5 text-white hover:bg-ink/85 disabled:bg-muted"
        >
          {busy ? "Pausing…" : "Pause plan"}
        </button>
      </div>
    </Modal>
  );
}
