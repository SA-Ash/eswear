import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import {
  type DeliveryMethod,
  ErrorCode,
  type PaymentMethod,
  type PurchaseType,
  type Quote,
  type QuoteLineInput,
} from "@eswear/shared";
import { AppException } from "../../common/errors/app.exception";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { CatalogService, type VariantInfo } from "../catalog/catalog.service";
import { SaleService } from "../catalog/sale.service";
import { CouponsService } from "./coupons.service";
import { parseGstRules } from "./gst";
import { finishQuote, type PickInfo, priceLine } from "./pricing.engine";
import { StoreCreditService } from "./store-credit.service";

export interface QuoteInput {
  userId?: string;
  lines: QuoteLineInput[];
  couponCode?: string | null;
  /** Checkout: a bad coupon is an error. Cart: it's reported in `couponError` and ignored. */
  strictCoupon?: boolean;
  delivery?: DeliveryMethod;
  paymentMethod?: PaymentMethod;
  useStoreCredit?: boolean;
  at?: Date;
}

/** How many picks each purchase type takes. */
const PICKS: Record<PurchaseType, number[]> = { single: [1], pack3: [3], refill: [1, 3] };

/**
 * **The only place prices are computed.** Product page, cart, checkout,
 * wishlist, Refill boxes and reorder all call `quote`; orders store the
 * returned lines and totals as their price snapshot.
 */
@Injectable()
export class PricingService {
  private readonly gstRules;

  constructor(
    private readonly catalog: CatalogService,
    private readonly sales: SaleService,
    private readonly coupons: CouponsService,
    private readonly storeCredit: StoreCreditService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {
    this.gstRules = parseGstRules(cfg.GST_RULES_JSON);
  }

  async quote(input: QuoteInput): Promise<Quote> {
    const at = input.at ?? new Date();
    const variants = await this.catalog.getVariants([...new Set(input.lines.flatMap((l) => l.picks))]);
    const resolved = input.lines.map((l, i) => this.resolve(l, i, variants));
    const sales = await this.sales.activeSalesFor(
      [...new Set(resolved.map((r) => r.picks[0]!.productId))],
      at,
    );

    const lines = resolved.map((r) => ({
      ...priceLine({
        ...r,
        salePercent: sales.get(r.picks[0]!.productId)?.percentOff ?? 0,
        saleAmountPaise: sales.get(r.picks[0]!.productId)?.amountOffPaise,
      }),
      hsn: r.picks[0]!.hsn,
    }));

    let coupon = null;
    let couponError = null;
    if (input.couponCode) {
      const itemsPaise = lines.reduce((n, l) => n + l.itemsTotal, 0);
      const nonRefillPaise = lines.reduce((n, l) => n + (l.purchaseType === "refill" ? 0 : l.itemsTotal), 0);
      try {
        coupon = await this.coupons.validate(input.couponCode, {
          userId: input.userId,
          itemsPaise,
          nonRefillPaise,
          at,
        });
      } catch (err) {
        if (input.strictCoupon || !(err instanceof AppException)) throw err;
        couponError = { code: err.code, message: err.message };
      }
    }

    const paymentMethod = input.paymentMethod ?? "prepaid";
    if (paymentMethod === "cod" && lines.some((l) => l.purchaseType === "refill")) {
      throw new AppException(
        ErrorCode.COD_NOT_ALLOWED,
        HttpStatus.BAD_REQUEST,
        "Cash on delivery isn't available with a Refill Plan. Pay online to start your plan.",
        { paymentMethod: "Not available with a Refill Plan" },
      );
    }

    return finishQuote({
      lines,
      coupon: coupon && {
        code: coupon.code,
        label: coupon.label,
        discountPaise: coupon.discountPaise,
        excludesRefill: coupon.excludesRefill,
      },
      couponError,
      delivery: input.delivery ?? "standard",
      paymentMethod,
      rules: { freeDelivery: this.cfg.FREE_DELIVERY, codEnabled: this.cfg.COD_ENABLED },
      storeCreditBalance: input.userId ? await this.storeCredit.balance(input.userId) : 0,
      useStoreCredit: !!input.useStoreCredit && !!input.userId,
      gstRules: this.gstRules,
    });
  }

  /** Product page price box: every way to buy `sku`, priced now (no coupon, no delivery). */
  async preview(sku: string, at = new Date()) {
    const v = (await this.catalog.getVariants([sku])).get(sku);
    if (!v || !v.active) throw unavailable(sku);
    const sale = await this.sales.activeSaleFor(v.productId, at);
    const options: { purchaseType: PurchaseType; pairs: number }[] = v.sellsInPacks
      ? [
          { purchaseType: "single", pairs: 1 },
          { purchaseType: "pack3", pairs: 3 },
          { purchaseType: "refill", pairs: 1 },
          { purchaseType: "refill", pairs: 3 },
        ]
      : [{ purchaseType: "single", pairs: 1 }];
    return {
      sku,
      sale: sale ? { percentOff: sale.percentOff, endsAt: sale.endsAt.toISOString() } : null,
      options: options.map(({ purchaseType, pairs }) => {
        const l = priceLine({
          purchaseType,
          qty: 1,
          slug: v.slug,
          picks: Array.from({ length: pairs }, () => toPick(v)),
          salePercent: sale?.percentOff ?? 0,
          saleAmountPaise: sale?.amountOffPaise,
        });
        const youSave = l.unit.mrp - l.unit.price;
        return {
          purchaseType,
          pairs,
          mrp: l.unit.mrp,
          price: l.unit.price,
          pricePerPair: Math.round(l.unit.price / pairs),
          youSave,
          youSavePercent: Math.round((youSave * 100) / l.unit.mrp),
          badge: l.badge,
        };
      }),
    };
  }

  private resolve(line: QuoteLineInput, index: number, variants: Map<string, VariantInfo>) {
    const key = line.id ?? String(index);
    const picks = line.picks.map((sku) => {
      const v = variants.get(sku);
      if (!v || !v.active) throw unavailable(sku, key);
      return v;
    });
    const first = picks[0]!;
    const bad = (message: string) =>
      new AppException(ErrorCode.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, message, {
        [`lines.${key}`]: message,
      });
    if (!PICKS[line.purchaseType].includes(picks.length)) {
      throw bad(
        line.purchaseType === "pack3"
          ? "Pick 3 pairs for a 3-pack"
          : line.purchaseType === "refill"
            ? "A Refill box has 1 or 3 pairs"
            : "Pick one item",
      );
    }
    if (picks.some((p) => p.productId !== first.productId))
      throw bad("All pairs in a pack must be the same style");
    if (line.purchaseType !== "single" && !first.sellsInPacks)
      throw bad(`${first.name} is only sold on its own`);
    return {
      id: line.id,
      purchaseType: line.purchaseType,
      qty: line.qty,
      slug: first.slug,
      picks: picks.map(toPick),
    };
  }
}

function toPick(v: VariantInfo): PickInfo {
  return {
    sku: v.sku,
    productId: v.productId,
    name: v.name,
    kind: v.kind,
    hsn: v.hsn,
    mrpPaise: v.mrpPaise,
    color: v.color,
    colorName: v.colorName,
    size: v.size,
    inseam: v.inseam,
  };
}

const unavailable = (sku: string, line?: string) =>
  new AppException(
    ErrorCode.VARIANT_UNAVAILABLE,
    HttpStatus.BAD_REQUEST,
    "This item is no longer available",
    {
      [line ? `lines.${line}` : "sku"]: `${sku} is no longer available`,
    },
  );
