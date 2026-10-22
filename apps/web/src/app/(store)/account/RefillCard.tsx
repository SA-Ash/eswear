"use client";

import Link from "next/link";
import { useState } from "react";
import type { RefillPlanView } from "@eswear/shared";
import ImagePlaceholder from "@/components/ImagePlaceholder";
import {
  REFILL_FREQUENCIES,
  SHIP_NOW_ARRIVAL,
  TODAY,
  addDays,
  describeBox,
  addMonths,
  daysBetween,
  formatDay,
} from "@/lib/account";
import { errorMessage } from "@/lib/api/client";
import { getColor, getStyleByInseam, photoFor, type ColorId, type Inseam } from "@/lib/catalog";
import {
  SKIP_REASON_OPTIONS,
  boxInTransit,
  boxSummary,
  changePlan,
  refillApi,
  toBoxPairs,
  useRefillPlan,
} from "@/lib/refill";
import { useTodayIso } from "@/lib/today";
import Modal from "@/components/Modal";
import PaymentUpdateButton from "./refill/PaymentUpdateButton";
import { Badge, money, panelClass } from "./ui";

const longDay = (iso: string) => `${formatDay(iso)}, ${iso.slice(0, 4)}`;
const range = (from: string, to: string) => `${formatDay(from)} – ${formatDay(to)}`;
const DELAY_WEEKS = [1, 2, 3, 4, 6, 8];

/* ---------- Banner shown above the overview while a box is on its way ---------- */

export function ShipmentBanner() {
  const state = useRefillPlan();
  if (state.status !== "ready") return null;
  const box = boxInTransit(state.plan);
  if (!box) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 bg-success/10 px-5 py-3.5 text-xs">
      <p className="text-success">
        {box.status === "shipped" ? "Your box is on its way." : "Your box is being packed."}
        {box.orderNumber && ` Order #${box.orderNumber}.`}
      </p>
      <Link href={box.orderId ? `/account/orders?order=${box.orderId}` : "/account/orders"} className="link-underline text-ink">
        Track order
      </Link>
    </div>
  );
}

/* ---------- Refill Plan card ---------- */

export function PlanBadge({ plan, inTransit }: { plan: RefillPlanView; inTransit: boolean }) {
  if (plan.status === "cancelled") return <Badge>Cancelled</Badge>;
  if (plan.status === "payment_failed") return <Badge>Payment failed</Badge>;
  if (plan.status === "paused")
    return <Badge>{plan.pausedUntil ? `Paused until ${formatDay(plan.pausedUntil)}` : "Paused"}</Badge>;
  if (inTransit) return <Badge>Box shipped</Badge>;
  return <Badge tone="success">Active</Badge>;
}

export default function RefillCard() {
  const state = useRefillPlan();
  const today = useTodayIso() ?? TODAY;
  const [modal, setModal] = useState<"ship" | "skip" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (state.status === "loading") return <section className={`${panelClass} min-h-64 animate-pulse p-7`} aria-busy="true" />;
  if (state.status !== "ready" || state.plan.status === "cancelled") {
    return (
      <section className={`${panelClass} p-7`}>
        <p className="eyebrow !text-muted">Refill Plan</p>
        <h2 className="mt-6 font-serif text-[clamp(2rem,3vw,2.5rem)] leading-none">
          {state.status === "ready" ? "Your plan is cancelled" : "Never run out of pairs"}
        </h2>
        <p className="mt-3 max-w-md text-xs text-ink/80">
          {state.status === "error"
            ? state.message
            : "Fresh pairs every few months with an extra 15% off. Skip, delay or cancel any time."}
        </p>
        <Link href="/shop" className="mt-6 inline-block bg-ink px-4 py-2.5 text-xs text-white hover:bg-ink/85">
          {state.status === "ready" ? "Start a new plan" : "Shop the Refill Plan"}
        </Link>
      </section>
    );
  }

  const plan = state.plan;
  const next = plan.nextBox;
  const inTransit = boxInTransit(plan);
  const box = describeBox(toBoxPairs(plan.items));
  const total = boxSummary(plan).total;
  const lastShip = plan.past.find((b) => b.status !== "skipped")?.scheduledFor ?? plan.memberSince.slice(0, 10);
  const nextShip = next?.scheduledFor;
  const daysToGo = nextShip ? Math.max(0, daysBetween(today, nextShip)) : 0;
  const cycle = nextShip ? Math.max(1, daysBetween(lastShip, nextShip)) : 1;
  const progress = nextShip ? Math.min(100, Math.max(0, (daysBetween(lastShip, today) / cycle) * 100)) : 0;
  const active = plan.status === "active";

  async function changeFrequency(months: number) {
    try {
      await changePlan(() => refillApi.frequency(months));
      setNotice(`Boxes now ship every ${months} months.`);
    } catch (err) {
      setNotice(errorMessage(err));
    }
  }

  return (
    <section className={`${panelClass} p-7`}>
      <div className="flex items-center justify-between">
        <p className="eyebrow !text-muted">Refill Plan</p>
        <PlanBadge plan={plan} inTransit={!!inTransit} />
      </div>
      <h2 className="mt-6 font-serif text-[clamp(2.25rem,3.5vw,3rem)] leading-none">
        {nextShip ? `Next box ships ${formatDay(nextShip)}` : "No box scheduled"}
      </h2>
      <p className="mt-3 text-xs text-ink/80">
        {box.title} · {box.detail} · {money(total)}
      </p>

      {plan.status === "payment_failed" && (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 bg-accent/10 px-4 py-3 text-xs">
          <p className="text-accent">We couldn&apos;t charge {plan.payment?.display ?? "your payment method"} for your box.</p>
          <PaymentUpdateButton onDone={setNotice} />
        </div>
      )}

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
        <span>{lastShip === today ? "Shipped today" : `Last box ${formatDay(lastShip)}`}</span>
        <span>{nextShip ? (daysToGo === 1 ? "1 day to go" : `${daysToGo} days to go`) : ""}</span>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => setModal("ship")}
          disabled={!!inTransit || !active || !next}
          className="bg-ink px-4 py-2.5 text-white hover:bg-ink/85 disabled:cursor-not-allowed disabled:border disabled:border-line disabled:bg-transparent disabled:text-muted"
        >
          Ship now
        </button>
        <Link href="/account/refill/edit" className="border border-ink px-4 py-2.5 hover:bg-ink hover:text-white">
          Edit box
        </Link>
        <button
          type="button"
          onClick={() => setModal("skip")}
          disabled={!next?.editable}
          title={next && !next.editable ? `Locked on ${formatDay(next.locksAt)}` : undefined}
          className="border border-line px-4 py-2.5 hover:border-ink disabled:cursor-not-allowed disabled:text-muted disabled:hover:border-line"
        >
          Skip next
        </button>
        <label className="ml-2 flex items-center">
          <span className="sr-only">Delivery frequency</span>
          <select
            value={plan.frequencyMonths}
            onChange={(e) => void changeFrequency(Number(e.target.value))}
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
        onShipped={(message) => {
          setModal(null);
          setNotice(message);
        }}
      />
      <SkipModal
        open={modal === "skip"}
        onClose={() => setModal(null)}
        plan={plan}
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
  plan: RefillPlanView;
  today: string;
  onShipped: (message: string) => void;
}) {
  const [shipping, setShipping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const a = plan.shippingAddress;
  const arrivesFrom = addDays(today, SHIP_NOW_ARRIVAL.from);
  const arrivesTo = addDays(today, SHIP_NOW_ARRIVAL.to);
  const following = addMonths(today, plan.frequencyMonths);
  const total = boxSummary(plan).total;

  const rows = [
    { label: "Ships to", value: `${a.name} · ${a.line1}, ${a.city} ${a.pin}` },
    { label: "Charged to", value: plan.payment?.display ?? "Add a payment method first" },
    { label: "Arrives", value: range(arrivesFrom, arrivesTo) },
    { label: "Following box", value: `Moves to ${longDay(following)}` },
  ];

  function close() {
    setError(null);
    onClose();
  }

  async function confirm() {
    setShipping(true);
    setError(null);
    try {
      const updated = await changePlan(() => refillApi.shipNow());
      const box = boxInTransit(updated);
      onShipped(
        box?.status === "charging"
          ? "Charging your payment method. Your box ships as soon as it goes through."
          : `Your box is on its way${box?.orderNumber ? `: order #${box.orderNumber}` : ""}.`,
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setShipping(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Ship your next box now?"
      subtitle="We'll charge your saved payment method today and send it out within 1 business day."
    >
      <ul className="border-t border-line">
        {plan.items.map((item, i) => {
          const color = getColor(item.color);
          return (
            <li key={`${item.sku}-${i}`} className="flex items-center gap-4 border-b border-line py-3 text-xs">
              <ImagePlaceholder
                label={item.colorName}
                src={photoFor(item.color as ColorId)}
                sizes="40px"
                className="h-10 w-8 shrink-0"
              />
              <div className="flex-1">
                <p>{getStyleByInseam((item.inseam ?? 5) as Inseam).name}</p>
                <p className="mt-0.5 text-muted">
                  {item.colorName} · {item.inseam}&quot; · {item.size}
                </p>
              </div>
              {color && <span className="h-3.5 w-3.5 rounded-full" style={{ background: color.hex }} aria-hidden="true" />}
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
      {error && (
        <p role="alert" className="mb-3 text-xs text-accent">
          {error}
        </p>
      )}
      <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
        <button type="button" onClick={close} className="border border-ink py-3.5 hover:bg-ink hover:text-white">
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void confirm()}
          disabled={shipping || !plan.payment}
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
  boxId,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  plan: RefillPlanView;
  /** Defaults to the next box. */
  boxId?: string;
  onDone: (message: string) => void;
}) {
  const [choice, setChoice] = useState<"skip" | "delay">("skip");
  const [weeks, setWeeks] = useState<number | null>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const box = (boxId && plan.upcoming.find((b) => b.id === boxId)) || plan.nextBox;
  if (!box) return null;
  const canSubmit = !busy && (choice === "skip" || weeks !== null);

  function reset() {
    setChoice("skip");
    setWeeks(null);
    setReason(null);
    setError(null);
  }

  function close() {
    reset();
    onClose();
  }

  async function submit() {
    if (!box) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await changePlan(() =>
        choice === "skip" ? refillApi.skip(box.id, reason ?? "other") : refillApi.delay(box.id, weeks!),
      );
      const next = updated.nextBox?.scheduledFor;
      reset();
      onDone(
        choice === "skip"
          ? `Skipped.${next ? ` Your next box ships ${longDay(next)}.` : ""}`
          : `Delayed.${next ? ` Your next box now ships ${longDay(next)}.` : ""}`,
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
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

  const following = plan.upcoming.find((b) => b.scheduledFor > box.scheduledFor && b.status !== "skipped");

  return (
    <Modal
      open={open}
      onClose={close}
      title={`Skip your ${formatDay(box.scheduledFor)} box?`}
      subtitle="You won't be charged for this box. Your plan stays active."
    >
      <div className="space-y-2">
        {option(
          "skip",
          "Skip this box",
          following ? `Next box ships ${longDay(following.scheduledFor)}` : "The box after it ships as planned",
        )}
        {option("delay", "Delay instead", "Push this box back a few weeks")}
        {choice === "delay" && (
          <div className="pl-1 pt-1 text-xs text-ink/80">
            <p>Delay by</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {DELAY_WEEKS.map((w) => (
                <button
                  key={w}
                  type="button"
                  aria-pressed={weeks === w}
                  onClick={() => setWeeks(w)}
                  className={`border px-3 py-2 text-xs ${
                    weeks === w ? "border-ink bg-ink text-white" : "border-line bg-white/60 hover:border-ink"
                  }`}
                >
                  {w} {w === 1 ? "week" : "weeks"}
                </button>
              ))}
            </div>
            {weeks !== null && (
              <span className="mt-2 block text-[11px] text-muted">
                Ships {longDay(addDays(box.scheduledFor, weeks * 7))}; later boxes move with it.
              </span>
            )}
          </div>
        )}
      </div>

      {choice === "skip" && (
        <fieldset className="mt-6">
          <legend className="text-xs text-ink/80">Reason (optional)</legend>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {SKIP_REASON_OPTIONS.map((r) => (
              <button
                key={r.value}
                type="button"
                aria-pressed={reason === r.value}
                onClick={() => setReason((cur) => (cur === r.value ? null : r.value))}
                className={`border px-3 py-2 text-xs ${
                  reason === r.value ? "border-ink bg-ink text-white" : "border-line bg-white/60 hover:border-ink"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {error && (
        <p role="alert" className="mt-4 text-xs text-accent">
          {error}
        </p>
      )}

      <div className="mt-7 grid grid-cols-2 gap-2 text-xs">
        <button type="button" onClick={close} className="border border-ink py-3.5 hover:bg-ink hover:text-white">
          Keep my box
        </button>
        <button
          type="button"
          onClick={() => void submit()}
          disabled={!canSubmit}
          className="bg-ink py-3.5 text-white hover:bg-ink/85 disabled:bg-muted"
        >
          {busy ? "Saving…" : choice === "skip" ? "Skip box" : "Delay box"}
        </button>
      </div>
    </Modal>
  );
}
