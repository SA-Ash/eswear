"use client";

import Link from "next/link";
import { useState } from "react";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import {
  BOX_LOCK_DAYS,
  DRAWER,
  ORDERS,
  PLAN_BOXES_DELIVERED,
  PLAN_SINCE,
  REFILL_FREQUENCIES,
  TODAY,
  addDays,
  addMonths,
  boxLines,
  boxSummary,
  describeBox,
  formatDate,
  formatDay,
} from "@/lib/account";
import { formatPrice, getColor, getStyle, photoFor } from "@/lib/catalog";
import { updateRefillPlan, useAddresses, useCards, useRefillPlan } from "@/lib/store";
import { useTodayIso } from "@/lib/today";
import Modal from "@/components/Modal";
import { ShipNowModal, SkipModal, activeShipment } from "../RefillCard";
import { Badge, money, panelClass } from "../ui";

const FREQUENCY_NOTES: Record<number, string> = { 2: "Heavy rotation", 6: "Light rotation" };
const PAST_BOXES = ORDERS.filter((o) => o.kind === "refill");
const UPCOMING_COUNT = 3;

export default function RefillPlan() {
  const plan = useRefillPlan();
  const addresses = useAddresses();
  const cards = useCards();
  const today = useTodayIso() ?? TODAY;
  const [modal, setModal] = useState<"ship" | "skip" | "pause" | "cancel" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const status = plan.status ?? "active";
  const shipment = activeShipment(plan, today);
  const lockOn = addDays(plan.nextShip, -BOX_LOCK_DAYS);
  const summary = boxSummary(plan.box);
  const box = describeBox(plan.box);
  const lines = boxLines(plan.box);
  const shipTo = addresses.find((a) => a.refillBox) ?? addresses.find((a) => a.isDefault);
  const card = cards.find((c) => c.isDefault);
  const skipped = plan.skipped ?? [];

  const upcoming = Array.from({ length: UPCOMING_COUNT }, (_, i) => addMonths(plan.nextShip, plan.everyMonths * i));

  function changeFrequency(months: number) {
    if (months === plan.everyMonths) return;
    updateRefillPlan((p) => {
      const next = addMonths(p.lastShip, months);
      return { ...p, everyMonths: months, nextShip: next > today ? next : addDays(today, 1), skipped: [] };
    });
    setNotice(`Boxes now ship every ${months} months.`);
  }

  function toggleSkip(date: string) {
    const isSkipped = skipped.includes(date);
    updateRefillPlan((p) => ({
      ...p,
      skipped: isSkipped ? (p.skipped ?? []).filter((d) => d !== date) : [...(p.skipped ?? []), date],
    }));
    setNotice(isSkipped ? `${formatDay(date)} box is back on.` : `Skipped your ${formatDay(date)} box.`);
  }

  const statusBadge =
    status === "cancelled" ? (
      <Badge>Cancelled</Badge>
    ) : status === "paused" ? (
      <Badge>Paused until {formatDay(plan.pausedUntil ?? plan.nextShip)}</Badge>
    ) : shipment ? (
      <Badge>Box shipped</Badge>
    ) : (
      <Badge tone="success">Active</Badge>
    );

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-serif text-[clamp(2.75rem,4.5vw,4rem)] leading-none">Refill Plan</h1>
            {statusBadge}
          </div>
          <p className="mt-3 text-[13px] text-ink/80">
            Member since {PLAN_SINCE} · {plan.box.length} {plan.box.length === 1 ? "pair" : "pairs"} every{" "}
            {plan.everyMonths} months
          </p>
        </div>
        {status !== "cancelled" && (
          <p className="text-xs text-ink/80">
            Next box ships {formatDay(plan.nextShip)} · changes lock {formatDay(lockOn)}
          </p>
        )}
      </div>

      {notice && (
        <p role="status" className="mt-6 bg-success/10 px-4 py-3 text-xs text-success">
          {notice}
        </p>
      )}

      {status === "cancelled" ? (
        <section className={`${panelClass} mt-8 p-8 text-center`}>
          <h2 className="font-serif text-3xl">Your plan is cancelled</h2>
          <p className="mt-3 text-[13px] text-ink/80">
            No more boxes will ship. Restart anytime and keep your {box.title.toLowerCase()} box.
          </p>
          <button
            type="button"
            onClick={() => {
              updateRefillPlan((p) => ({
                ...p,
                status: "active",
                nextShip: p.nextShip > today ? p.nextShip : addDays(today, 7),
              }));
              setNotice("Welcome back. Your Refill Plan is active again.");
            }}
            className="mt-6 bg-ink px-6 py-3.5 text-xs text-white hover:bg-ink/85"
          >
            Restart plan
          </button>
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
                    Swap colours, sizes or inseams for any pair until {formatDay(lockOn)}.
                  </p>
                </div>
                <Link
                  href="/account/refill/edit"
                  className="border border-ink px-4 py-2.5 text-xs hover:bg-ink hover:text-white"
                >
                  Edit box
                </Link>
              </div>
              <ul className="mt-5 space-y-2">
                {plan.box.map((p, i) => {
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
                  const on = plan.everyMonths === m;
                  const note = on && m === 4 ? "Current · recommended" : on ? "Current" : m === 4 ? "Recommended" : FREQUENCY_NOTES[m];
                  return (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={on}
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
                {upcoming.map((date, i) => {
                  const isNext = i === 0;
                  const isSkipped = !isNext && skipped.includes(date);
                  return (
                    <li
                      key={date}
                      className="grid grid-cols-[110px_1fr_auto] items-center gap-4 border-b border-line py-3.5 text-xs sm:grid-cols-[120px_1fr_100px_auto]"
                    >
                      <span className={`font-mono ${isSkipped ? "text-muted line-through" : ""}`}>{formatDate(date)}</span>
                      <span className={isSkipped ? "text-muted" : ""}>{box.title}</span>
                      <span
                        className={`hidden sm:block ${
                          status === "paused" ? "text-muted" : isNext ? "text-accent" : isSkipped ? "text-muted" : "text-ink/70"
                        }`}
                      >
                        {status === "paused" && isNext ? "After pause" : isNext ? "Next" : isSkipped ? "Skipped" : "Scheduled"}
                      </span>
                      <span className="flex justify-end gap-4">
                        {isNext && (
                          <button
                            type="button"
                            onClick={() => setModal("ship")}
                            disabled={!!shipment || status === "paused"}
                            className="link-underline disabled:cursor-not-allowed disabled:no-underline disabled:text-muted"
                          >
                            Ship now
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => (isNext ? setModal("skip") : toggleSkip(date))}
                          className="text-muted hover:text-ink"
                        >
                          {isSkipped ? "Undo" : "Skip"}
                        </button>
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
              <ul>
                {plan.shipment && (
                  <li className="grid grid-cols-[110px_1fr_auto] items-center gap-4 border-b border-line py-3.5 text-xs sm:grid-cols-[120px_1fr_100px_auto]">
                    <span className="font-mono">{formatDate(plan.shipment.shippedOn)}</span>
                    <span>{box.title}</span>
                    <span className="hidden text-ink sm:block">{shipment ? "On its way" : "Delivered"}</span>
                    <Link href="/account/orders" className="link-underline justify-self-end">
                      Track
                    </Link>
                  </li>
                )}
                {PAST_BOXES.map((o) => (
                  <li
                    key={o.id}
                    className="grid grid-cols-[110px_1fr_auto] items-center gap-4 border-b border-line py-3.5 text-xs sm:grid-cols-[120px_1fr_100px_auto]"
                  >
                    <span className="font-mono">{formatDate(o.date)}</span>
                    <span>{o.summary.replace("Refill box · ", "")}</span>
                    <span className="hidden text-success sm:block">Delivered</span>
                    <Link href="/account/orders" className="link-underline justify-self-end">
                      Invoice
                    </Link>
                  </li>
                ))}
              </ul>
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
                    <dd className="text-success">−{formatPrice(-r.amount)}</dd>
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
                disabled={!!shipment || status === "paused"}
                className="mt-5 w-full bg-ink py-3.5 text-xs text-white hover:bg-ink/85 disabled:cursor-not-allowed disabled:bg-muted"
              >
                {shipment ? "Box on its way" : "Ship next box now"}
              </button>
              <button
                type="button"
                onClick={() => setModal("skip")}
                className="mt-2 w-full border border-ink py-3.5 text-xs hover:bg-ink hover:text-white"
              >
                Skip next box
              </button>
            </section>

            <section className={`${panelClass} space-y-3 p-5 text-xs`}>
              <div className="flex justify-between gap-4">
                <span className="whitespace-nowrap text-ink/80">Ships to</span>
                <span className="text-right">
                  {shipTo ? `${shipTo.label} · ${shipTo.area.split(", ").at(-1)}, ${shipTo.city} ${shipTo.pin}` : "No address"}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="whitespace-nowrap text-ink/80">Charged to</span>
                <span className="text-right">{card ? `${card.brand} •••• ${card.last4}` : "No card"}</span>
              </div>
              <div className="flex gap-4 border-t border-line pt-3">
                <Link href="/account/addresses" className="link-underline">
                  Change address
                </Link>
                <Link href="/account/payment" className="link-underline">
                  Change payment
                </Link>
              </div>
            </section>

            <section className={`${panelClass} p-5`}>
              <p className="text-xs text-ink/80">Saved on your plan so far</p>
              <p className="mt-1 font-serif text-4xl">{money(DRAWER.savedOnPlan)}</p>
              <p className="mt-1 text-[11px] text-muted">
                Across {PLAN_BOXES_DELIVERED} boxes since {PLAN_SINCE}
              </p>
            </section>

            <div className="flex justify-center gap-5 pt-1 text-xs">
              {status === "paused" ? (
                <button
                  type="button"
                  onClick={() => {
                    updateRefillPlan((p) => ({ ...p, status: "active", pausedUntil: undefined }));
                    setNotice("Your plan is active again.");
                  }}
                  className="link-underline"
                >
                  Resume plan
                </button>
              ) : (
                <button type="button" onClick={() => setModal("pause")} className="link-underline text-ink/80 hover:text-ink">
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
        onShipped={() => {
          setModal(null);
          setNotice("Your box is on its way.");
        }}
      />
      <SkipModal
        open={modal === "skip"}
        onClose={() => setModal(null)}
        plan={plan}
        today={today}
        onDone={(message) => {
          setModal(null);
          setNotice(message);
        }}
      />
      <PauseModal
        open={modal === "pause"}
        onClose={() => setModal(null)}
        nextShip={plan.nextShip}
        onPause={(months) => {
          const until = addMonths(plan.nextShip, months);
          updateRefillPlan((p) => ({ ...p, status: "paused", pausedUntil: until, nextShip: until }));
          setModal(null);
          setNotice(`Plan paused. Your next box ships ${formatDay(until)}.`);
        }}
      />
      <Modal
        open={modal === "cancel"}
        onClose={() => setModal(null)}
        title="Cancel your Refill Plan?"
        subtitle={`You'll lose the extra 15% off and your ${formatDay(plan.nextShip)} box won't ship.`}
      >
        <p className="text-xs text-ink/80">
          Not ready to leave? You can{" "}
          <button
            type="button"
            onClick={() => setModal("pause")}
            className="link-underline text-ink"
          >
            pause instead
          </button>{" "}
          and keep your price.
        </p>
        <div className="mt-6 grid grid-cols-2 gap-2 text-xs">
          <button type="button" onClick={() => setModal(null)} className="border border-ink py-3.5 hover:bg-ink hover:text-white">
            Keep my plan
          </button>
          <button
            type="button"
            onClick={() => {
              updateRefillPlan((p) => ({ ...p, status: "cancelled" }));
              setModal(null);
              setNotice("Your Refill Plan is cancelled.");
            }}
            className="bg-ink py-3.5 text-white hover:bg-ink/85"
          >
            Cancel plan
          </button>
        </div>
      </Modal>
    </div>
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
  onPause: (months: number) => void;
}) {
  const [months, setMonths] = useState(1);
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
            <span className="text-muted">Next box {formatDay(addMonths(nextShip, m))}</span>
          </label>
        ))}
      </div>
      <div className="mt-6 grid grid-cols-2 gap-2 text-xs">
        <button type="button" onClick={onClose} className="border border-ink py-3.5 hover:bg-ink hover:text-white">
          Keep shipping
        </button>
        <button type="button" onClick={() => onPause(months)} className="bg-ink py-3.5 text-white hover:bg-ink/85">
          Pause plan
        </button>
      </div>
    </Modal>
  );
}
