import { Inject, Injectable, Logger } from "@nestjs/common";
import { APP_CONFIG, type AppConfig } from "../../config/app-config";
import { type DeliveryOption, PRICING_RULES, type Serviceability } from "@eswear/shared";
import { RedisService } from "../../infra/redis/redis.module";
import { CartService } from "../cart/cart.service";
import { PricingService } from "../pricing/pricing.service";
import { addDays, dispatchDate, etaLabel } from "./eta";
import {
  type CourierOption,
  SHIPPING_PROVIDER,
  type ReturnPickupRequest,
  type ServiceabilityResult,
  type ShipmentRequest,
  type ShipmentResult,
  type ShippingProvider,
  ShippingProviderError,
  type TrackingInfo,
} from "./shipping.types";

/** Serviceability per PIN is cached this long (couriers change rarely). */
export const SERVICEABILITY_TTL_SEC = 6 * 3600;
/** Standard delivery is quoted as a range: courier estimate … +2 days. */
const STANDARD_SPREAD_DAYS = 2;
/** Express is only offered when a courier can do it in this many days. */
const EXPRESS_MAX_DAYS = 3;
/** Typical parcel weight for serviceability checks (one small box). */
const CHECK_WEIGHT_KG = 0.5;
/**
 * We ship to every PIN in India. When the provider lists no courier for a PIN
 * or can't be reached, checkout still goes ahead with this estimate (prepaid only).
 */
export const FALLBACK_COURIER: CourierOption = {
  courierId: "",
  name: "Standard",
  days: 5,
  cod: false,
  ratePaise: 0,
};

@Injectable()
export class ShippingService {
  private readonly logger = new Logger(ShippingService.name);

  constructor(
    @Inject(SHIPPING_PROVIDER) private readonly provider: ShippingProvider,
    private readonly redis: RedisService,
    private readonly cart: CartService,
    private readonly pricing: PricingService,
    @Inject(APP_CONFIG) private readonly cfg: AppConfig,
  ) {}

  /** PIN check on the product page / checkout (public). Fees are the base rule. */
  async serviceability(pin: string, now = new Date()): Promise<Serviceability> {
    const svc = await this.check(pin);
    return this.present(pin, svc, now, {
      standardFee: this.cfg.FREE_DELIVERY ? 0 : PRICING_RULES.standardDeliveryPaise,
      freeOverPaise: this.cfg.FREE_DELIVERY ? null : PRICING_RULES.freeDeliveryMinPaise,
      codAllowedForCart: this.cfg.COD_ENABLED,
    });
  }

  /**
   * Checkout (04b): options with this cart's fees. Pass the chosen method into
   * PricingService.quote; `codAvailable` already includes the no-COD-on-Refill rule.
   */
  async deliveryOptions(userId: string, pin: string, now = new Date()): Promise<Serviceability> {
    const svc = await this.check(pin);
    const { lines, couponCode } = await this.cart.toCheckoutLines(userId);
    const quote = await this.pricing.quote({ userId, lines, couponCode });
    return this.present(pin, svc, now, {
      standardFee:
        lines.length || this.cfg.FREE_DELIVERY ? quote.totals.delivery : PRICING_RULES.standardDeliveryPaise,
      freeOverPaise: null,
      codAllowedForCart: quote.codAllowed,
    });
  }

  /** Books the shipment and AWB (T13 calls this from the `shipments.create` queue). */
  async createShipment(req: ShipmentRequest): Promise<ShipmentResult> {
    return this.provider.createShipment(req);
  }

  /** Books a reverse pickup (T14). */
  async createReturn(req: ReturnPickupRequest): Promise<ShipmentResult> {
    return this.provider.createReturn(req);
  }

  async track(awb: string): Promise<TrackingInfo> {
    return this.provider.track(awb);
  }

  /**
   * Couriers for a PIN, cached per PIN for 6 hours. Never "unserviceable":
   * unknown PINs and provider outages get FALLBACK_COURIER (we deliver all over India).
   */
  async check(pin: string): Promise<ServiceabilityResult> {
    const key = this.redis.key("shipping", "svc", this.provider.name, pin);
    const cached = await this.redis.client.get(key).catch(() => null);
    if (cached) return withFallback(JSON.parse(cached) as ServiceabilityResult);
    let result: ServiceabilityResult;
    try {
      result = await this.provider.serviceability({ deliveryPin: pin, weightKg: CHECK_WEIGHT_KG, cod: true });
    } catch (err) {
      this.logger.warn({ err, pin }, "Serviceability check failed; using the fallback estimate");
      return withFallback({ serviceable: false, couriers: [] });
    }
    await this.redis.client.set(key, JSON.stringify(result), "EX", SERVICEABILITY_TTL_SEC).catch(() => {});
    if (!result.serviceable || !result.couriers.length)
      this.logger.warn({ pin }, "No courier listed for this PIN; using the fallback estimate");
    return withFallback(result);
  }

  private present(
    pin: string,
    svc: ServiceabilityResult,
    now: Date,
    fees: { standardFee: number; freeOverPaise: number | null; codAllowedForCart: boolean },
  ): Serviceability {
    if (!svc.serviceable || !svc.couriers.length) {
      return {
        pin,
        serviceable: false,
        codAvailable: false,
        options: [],
        message: `We don't deliver to ${pin} yet`,
      };
    }
    const start = dispatchDate(now);
    const standard = cheapest(svc.couriers);
    const fast = fastest(svc.couriers);
    const codAvailable = svc.couriers.some((c) => c.cod) && fees.codAllowedForCart;
    const option = (
      method: "standard" | "express",
      c: CourierOption,
      fee: number,
      spread: number,
    ): DeliveryOption => {
      const etaFrom = addDays(start, c.days);
      const etaTo = addDays(etaFrom, spread);
      return {
        method,
        fee,
        freeOverPaise: method === "standard" ? fees.freeOverPaise : null,
        etaFrom,
        etaTo,
        etaLabel: etaLabel(etaFrom, etaTo),
        codAvailable: c.cod && fees.codAllowedForCart,
      };
    };
    const options = [option("standard", standard, fees.standardFee, STANDARD_SPREAD_DAYS)];
    if (this.cfg.EXPRESS_DELIVERY_ENABLED && fast.days <= EXPRESS_MAX_DAYS && fast.days < standard.days) {
      options.push(
        option("express", fast, this.cfg.FREE_DELIVERY ? 0 : PRICING_RULES.expressDeliveryPaise, 0),
      );
    }
    return {
      pin,
      serviceable: true,
      codAvailable,
      options,
      message: codAvailable
        ? null
        : fees.codAllowedForCart
          ? "Cash on delivery isn't available for this PIN"
          : null,
    };
  }
}

const withFallback = (r: ServiceabilityResult): ServiceabilityResult =>
  r.serviceable && r.couriers.length ? r : { serviceable: true, couriers: [FALLBACK_COURIER] };

const cheapest = (cs: CourierOption[]) =>
  [...cs].sort((a, b) => a.ratePaise - b.ratePaise || a.days - b.days)[0]!;
const fastest = (cs: CourierOption[]) =>
  [...cs].sort((a, b) => a.days - b.days || a.ratePaise - b.ratePaise)[0]!;

export { ShippingProviderError };
