import { Inject, Injectable } from "@nestjs/common";
import { InjectModel } from "@nestjs/mongoose";
import { type Model, Types } from "mongoose";
import {
  DRAWER_REPLACE_MONTHS,
  ErrorCode,
  type Overview,
  type OverviewRefill,
  type RefillPlanView,
} from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { CLOCK, type Clock } from "../../infra/clock/clock";
import { istDate } from "../../infra/clock/ist";
import { ContentService } from "../content/content.service";
import { OrderViewsService } from "../orders/order-views.service";
import { OrdersService } from "../orders/orders.service";
import { RefillService } from "../refill/refill.service";
import { ReturnDoc, type ReturnRecord } from "../returns/return.schema";
import { UsersService } from "../users/users.service";

const DAY_MS = 24 * 3600 * 1000;

/** The customer portal home (06): Refill card, "Your drawer", recent orders, tips. */
@Injectable()
export class OverviewService {
  constructor(
    private readonly refill: RefillService,
    private readonly orders: OrdersService,
    private readonly orderViews: OrderViewsService,
    private readonly content: ContentService,
    private readonly users: UsersService,
    @InjectModel(ReturnDoc.name) private readonly returns: Model<ReturnDoc>,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(userId: string): Promise<Overview> {
    const now = this.clock.now();
    const [user, plan, delivered, returned, recent, tips] = await Promise.all([
      this.users.findById(userId),
      this.refill.view(userId).catch((err: unknown) => {
        if (err instanceof AppException && err.code === ErrorCode.REFILL_PLAN_NOT_FOUND) return null;
        throw err;
      }),
      this.orders.deliveredPairs(userId),
      this.returns
        .find({ userId: new Types.ObjectId(userId), status: { $in: ["received", "refunded"] } }, { items: 1 })
        .lean<Pick<ReturnRecord, "items">[]>(),
      this.orderViews.list(userId, "all", 1, 3),
      this.content.listTips(userId, {}),
    ]);

    const cutoff = new Date(now);
    cutoff.setMonth(cutoff.getMonth() - DRAWER_REPLACE_MONTHS);
    const returnedPairs = returned.reduce((n, r) => n + r.items.reduce((m, i) => m + i.qty, 0), 0);
    const last = delivered.reduce<Date | null>((d, o) => (!d || o.deliveredAt > d ? o.deliveredAt : d), null);

    return {
      firstName: user?.firstName ?? "",
      refill: plan ? refillCard(plan, now) : null,
      drawer: {
        pairsOwned: Math.max(0, delivered.reduce((n, o) => n + o.pairs, 0) - returnedPairs),
        savedOnPlan: plan?.stats.savedPaise ?? 0,
        pairsOverAYear: delivered.filter((o) => o.deliveredAt < cutoff).reduce((n, o) => n + o.pairs, 0),
        lastDeliveredAt: last?.toISOString() ?? null,
      },
      recentOrders: recent.items,
      tips: tips.slice(0, 3),
    };
  }
}

function refillCard(plan: RefillPlanView, now: Date): OverviewRefill {
  const next = plan.nextBox;
  const active = plan.status === "active";
  const inTransit = plan.upcoming.some((b) => ["charging", "charged", "shipped"].includes(b.status));
  const daysToGo = next
    ? Math.max(0, Math.round((Date.parse(next.scheduledFor) - Date.parse(istDate(now))) / DAY_MS))
    : null;
  return {
    planId: plan.id,
    status: plan.status,
    frequencyMonths: plan.frequencyMonths,
    nextShipDate: next?.scheduledFor ?? null,
    locksAt: next?.locksAt ?? null,
    daysToGo,
    nextBox: next ? { pairs: next.items.length, total: next.total ?? plan.boxQuote.totals.total } : null,
    payment: plan.payment,
    actions: {
      editBox: active && !!next?.editable,
      skip: active && !!next?.editable,
      delay: active && !!next?.editable,
      shipNow: active && !!next && !inTransit,
      pause: active,
      resume: plan.status === "paused",
      updatePayment: plan.status !== "cancelled",
    },
  };
}
