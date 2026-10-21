"use client";

import Link from "next/link";
import { useState } from "react";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import {
  REFILL_FREQUENCIES,
  SHIP_NOW_ARRIVAL,
  SKIP_REASONS,
  TODAY,
  addDays,
  boxSummary,
  describeBox,
  addMonths,
  daysBetween,
  formatDay,
} from "@/lib/account";
import { COLORS, getStyle, photoFor } from "@/lib/catalog";
import { updateRefillPlan, useAddresses, useCards, useRefillPlan, type RefillPlan } from "@/lib/store";
import { useTodayIso } from "@/lib/today";
import Modal from "@/components/Modal";
import { Badge, money, panelClass } from "./ui";

const longDay = (iso: string) => `${formatDay(iso)}, ${iso.slice(0, 4)}`;
const range = (from: string, to: string) => `${formatDay(from)} – ${formatDay(to)}`;

// A ship-now box counts as "shipped" until its latest arrival date.
export function activeShipment(plan: RefillPlan, today: string) {
  return plan.shipment && today <= plan.shipment.arrivesTo ? plan.shipment : undefined;
}

/* ---------- Banner shown above the overview while a box is on its way ---------- */

export function ShipmentBanner() {
  const plan = useRefillPlan();
  const today = useTodayIso() ?? TODAY;
  const shipment = activeShipment(plan, today);
  if (!shipment) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 bg-success/10 px-5 py-3.5 text-xs">
      <p className="text-success">
        Your box is on its way. Order #{shipment.orderId} · arrives {range(shipment.arrivesFrom, shipment.arrivesTo)}.
      </p>
      <Link href="/account/orders" className="link-underline text-ink">
        Track order
      </Link>
    </div>
  );
}

/* ---------- Refill Plan card ---------- */

export default function RefillCard() {
  const plan = useRefillPlan();
  const today = useTodayIso() ?? TODAY;
  const [modal, setModal] = useState<"ship" | "skip" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const shipment = activeShipment(plan, today);
  const box = describeBox(plan.box);
  const daysToGo = Math.max(0, daysBetween(today, plan.nextShip));
  const cycle = Math.max(1, daysBetween(plan.lastShip, plan.nextShip));
  const progress = Math.min(100, Math.max(0, (daysBetween(plan.lastShip, today) / cycle) * 100));

  function changeFrequency(months: number) {
    updateRefillPlan((p) => {
      const next = addMonths(p.lastShip, months);
      return { ...p, everyMonths: months, nextShip: next > today ? next : addDays(today, 1) };
    });
    setNotice(`Boxes now ship every ${months} months.`);
  }

  return (
    <section className={`${panelClass} p-7`}>
      <div className="flex items-center justify-between">
        <p className="eyebrow !text-muted">Refill Plan</p>
        {shipment ? (
          <Badge>Box shipped</Badge>
        ) : plan.status === "paused" ? (
          <Badge>Paused</Badge>
        ) : plan.status === "cancelled" ? (
          <Badge>Cancelled</Badge>
        ) : (
          <Badge tone="success">Active</Badge>
        )}
      </div>
      <h2 className="mt-6 font-serif text-[clamp(2.25rem,3.5vw,3rem)] leading-none">
        Next box ships {formatDay(plan.nextShip)}
      </h2>
      <p className="mt-3 text-xs text-ink/80">
        {box.title} · {box.detail} · {money(boxSummary(plan.box).total)}
      </p>

      <div
        role="progressbar"
        aria-label="Time until next box"
        aria-valuenow={Math.round(progress)}
        aria-valuemin={0}
        aria-valuemax={100}
        className="mt-8 h-0.5 bg-line"
      >
        <div className="h-full min-w-1.5 bg-ink" style={{ width: `${progress}%` }} />
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-muted">
        <span>{plan.lastShip === today ? "Shipped today" : `Last box ${formatDay(plan.lastShip)}`}</span>
        <span>{daysToGo === 1 ? "1 day" : `${daysToGo} days`} to go</span>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => setModal("ship")}
          disabled={!!shipment}
          className="bg-ink px-4 py-2.5 text-white hover:bg-ink/85 disabled:cursor-not-allowed disabled:border disabled:border-line disabled:bg-transparent disabled:text-muted"
        >
          Ship now
        </button>
        <Link
          href="/account/refill/edit"
          className="border border-ink px-4 py-2.5 hover:bg-ink hover:text-white"
        >
          Edit box
        </Link>
        <button type="button" onClick={() => setModal("skip")} className="border border-line px-4 py-2.5 hover:border-ink">
          Skip next
        </button>
        <label className="ml-2 flex items-center">
          <span className="sr-only">Delivery frequency</span>
          <select
            value={plan.everyMonths}
            onChange={(e) => changeFrequency(Number(e.target.value))}
            className="cursor-pointer bg-transparent text-xs focus:outline-none"
          >
            {REFILL_FREQUENCIES.map((m) => (
              <option key={m} value={m}>
                Every {m} months
              </option>
            ))}
          </select>
        </label>
      </div>
      {notice && (
        <p role="status" className="mt-4 text-xs text-muted">
          {notice}
        </p>
      )}

      <ShipNowModal
        open={modal === "ship"}
        onClose={() => setModal(null)}
        plan={plan}
        today={today}
        onShipped={() => {
          setModal(null);
          setNotice(null);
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
    </section>
  );
}

/* ---------- Ship now ---------- */

export function ShipNowModal({
  open,
  onClose,
  plan,
  today,
  onShipped,
}: {
  open: boolean;
  onClose: () => void;
  plan: RefillPlan;
  today: string;
  onShipped: () => void;
}) {
  const addresses = useAddresses();
  const cards = useCards();
  const [shipping, setShipping] = useState(false);

  const shipTo = addresses.find((a) => a.refillBox) ?? addresses.find((a) => a.isDefault);
  const card = cards.find((c) => c.isDefault);
  const arrivesFrom = addDays(today, SHIP_NOW_ARRIVAL.from);
  const arrivesTo = addDays(today, SHIP_NOW_ARRIVAL.to);
  const following = addMonths(today, plan.everyMonths);
  const total = boxSummary(plan.box).total;

  const rows = [
    { label: "Ships to", value: shipTo ? `${shipTo.label} · ${shipTo.street}, ${shipTo.city}` : "Add an address first" },
    { label: "Charged to", value: card ? `${card.brand} •••• ${card.last4}` : "Add a card first" },
    { label: "Arrives", value: range(arrivesFrom, arrivesTo) },
    { label: "Following box", value: `Moves to ${longDay(following)}` },
  ];

  async function confirm() {
    setShipping(true);
    // No backend yet: simulate charging the card and creating the order.
    await new Promise((r) => setTimeout(r, 700));
    const orderId = `ES-${20000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 80000)}`;
    updateRefillPlan((p) => ({
      ...p,
      lastShip: today,
      nextShip: addMonths(today, p.everyMonths),
      shipment: { orderId, shippedOn: today, arrivesFrom, arrivesTo },
    }));
    setShipping(false);
    onShipped();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ship your next box now?"
      subtitle="We'll charge your card today and send it out within 1 business day."
    >
      <ul className="border-t border-line">
        {plan.box.map((item) => {
          const color = COLORS.find((c) => c.id === item.color)!;
          const style = getStyle(item.slug)!;
          return (
            <li key={item.id} className="flex items-center gap-4 border-b border-line py-3 text-xs">
              <ImagePlaceholder
                label={color.name}
                src={photoFor(item.color)}
                sizes="40px"
                className="h-10 w-8 shrink-0"
              />
              <div className="flex-1">
                <p>{style.name}</p>
                <p className="mt-0.5 text-muted">
                  {color.name} · {style.inseam}&quot; · {item.size}
                </p>
              </div>
              <span className="h-3.5 w-3.5 rounded-full" style={{ background: color.hex }} aria-hidden="true" />
            </li>
          );
        })}
      </ul>
      <dl className="mt-4 text-xs">
        {rows.map((r) => (
          <div key={r.label} className="flex justify-between gap-6 border-b border-line py-3">
            <dt className="text-ink/80">{r.label}</dt>
            <dd className="text-right">{r.value}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between py-4">
          <dt className="text-[14px] font-medium">Total</dt>
          <dd className="text-[15px]">{money(total)}</dd>
        </div>
      </dl>
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
        <button type="button" onClick={onClose} className="border border-ink py-3.5 hover:bg-ink hover:text-white">
          Cancel
        </button>
        <button
          type="button"
          onClick={confirm}
          disabled={shipping || !shipTo || !card}
          className="bg-ink py-3.5 text-white hover:bg-ink/85 disabled:bg-muted"
        >
          {shipping ? "Shipping…" : `Ship now · ${money(total)}`}
        </button>
      </div>
    </Modal>
  );
}

/* ---------- Skip / delay ---------- */

export function SkipModal({
  open,
  onClose,
  plan,
  today,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  plan: RefillPlan;
  today: string;
  onDone: (message: string) => void;
}) {
  const [choice, setChoice] = useState<"skip" | "delay">("skip");
  const [delayTo, setDelayTo] = useState("");
  const [reason, setReason] = useState<string | null>(null);

  const skippedTo = addMonths(plan.nextShip, plan.everyMonths);
  const minDelay = addDays(plan.nextShip > today ? plan.nextShip : today, 1);
  const maxDelay = addMonths(plan.nextShip, 3);
  const canSubmit = choice === "skip" || (delayTo >= minDelay && delayTo <= maxDelay);

  function close() {
    setChoice("skip");
    setDelayTo("");
    setReason(null);
    onClose();
  }

  function submit() {
    const next = choice === "skip" ? skippedTo : delayTo;
    updateRefillPlan((p) => ({ ...p, nextShip: next }));
    setChoice("skip");
    setDelayTo("");
    setReason(null);
    onDone(
      choice === "skip"
        ? `Skipped. Your next box ships ${longDay(next)}.`
        : `Delayed. Your next box now ships ${longDay(next)}.`,
    );
  }

  const option = (id: "skip" | "delay", title: string, detail: React.ReactNode) => (
    <label
      className={`flex cursor-pointer items-start gap-3 border px-4 py-3.5 text-xs ${
        choice === id ? "border-ink bg-white/60" : "border-line hover:border-ink/60"
      }`}
    >
      <input
        type="radio"
        name="skip-choice"
        checked={choice === id}
        onChange={() => setChoice(id)}
        className="mt-0.5 accent-ink"
      />
      <span className="flex-1">
        <span className="block text-[13px]">{title}</span>
        <span className="mt-0.5 block text-muted">{detail}</span>
      </span>
    </label>
  );

  return (
    <Modal
      open={open}
      onClose={close}
      title={`Skip your ${formatDay(plan.nextShip)} box?`}
      subtitle="You won't be charged for this box. Your plan stays active."
    >
      <div className="space-y-2">
        {option("skip", "Skip this box", `Next box ships ${longDay(skippedTo)}`)}
        {option("delay", "Delay instead", "Pick a new ship date")}
        {choice === "delay" && (
          <label className="block pl-1 pt-1 text-xs text-ink/80">
            New ship date
            <input
              type="date"
              value={delayTo}
              min={minDelay}
              max={maxDelay}
              onChange={(e) => setDelayTo(e.target.value)}
              className="mt-1.5 block w-full border border-line bg-white/60 px-3 py-2.5 text-[13px] focus:border-ink focus:outline-none"
            />
            <span className="mt-1 block text-[11px] text-muted">
              Between {longDay(minDelay)} and {longDay(maxDelay)}
            </span>
          </label>
        )}
      </div>

      <fieldset className="mt-6">
        <legend className="text-xs text-ink/80">Reason (optional)</legend>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {SKIP_REASONS.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={reason === r}
              onClick={() => setReason((cur) => (cur === r ? null : r))}
              className={`border px-3 py-2 text-xs ${
                reason === r ? "border-ink bg-ink text-white" : "border-line bg-white/60 hover:border-ink"
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </fieldset>

      <div className="mt-7 grid grid-cols-2 gap-2 text-xs">
        <button type="button" onClick={close} className="border border-ink py-3.5 hover:bg-ink hover:text-white">
          Keep my box
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={!canSubmit}
          className="bg-ink py-3.5 text-white hover:bg-ink/85 disabled:bg-muted"
        >
          {choice === "skip" ? "Skip box" : "Delay box"}
        </button>
      </div>
    </Modal>
  );
}
