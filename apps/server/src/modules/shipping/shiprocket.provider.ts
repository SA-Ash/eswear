import type { ShiprocketClient } from "./shiprocket.client";
import type {
  CourierOption,
  ReturnPickupRequest,
  ServiceabilityResult,
  ShipmentRequest,
  ShipmentResult,
  ShippingProvider,
  TrackingInfo,
} from "./shipping.types";
import { ShippingProviderError } from "./shipping.types";

interface ServiceabilityResponse {
  status?: number;
  data?: {
    available_courier_companies?: {
      courier_company_id: number;
      courier_name: string;
      estimated_delivery_days?: string | number;
      cod: number;
      rate?: number;
      freight_charge?: number;
    }[];
  };
}

/**
 * Shiprocket adapter (API v1 "external"). Payload field names follow the
 * Shiprocket API docs; **check them against a test-mode account** before
 * launch (decisions §8: account pending).
 */
export class ShiprocketProvider implements ShippingProvider {
  readonly name = "shiprocket";

  constructor(
    private readonly client: ShiprocketClient,
    private readonly pickup: { pin: string; location: string },
  ) {}

  async serviceability(input: {
    deliveryPin: string;
    weightKg: number;
    cod: boolean;
  }): Promise<ServiceabilityResult> {
    const qs = new URLSearchParams({
      pickup_postcode: this.pickup.pin,
      delivery_postcode: input.deliveryPin,
      weight: String(input.weightKg),
      cod: input.cod ? "1" : "0",
    });
    let res: ServiceabilityResponse;
    try {
      res = await this.client.request<ServiceabilityResponse>("GET", `/courier/serviceability/?${qs}`);
    } catch (err) {
      // Shiprocket answers 404 / 422 for PINs it can't reach.
      if (err instanceof ShippingProviderError && (err.status === 404 || err.status === 422))
        return { serviceable: false, couriers: [] };
      throw err;
    }
    const couriers: CourierOption[] = (res.data?.available_courier_companies ?? []).map((c) => ({
      courierId: String(c.courier_company_id),
      name: c.courier_name,
      days: Number(c.estimated_delivery_days) || 5,
      cod: c.cod === 1,
      ratePaise: Math.round((c.rate ?? c.freight_charge ?? 0) * 100),
    }));
    return { serviceable: couriers.length > 0, couriers };
  }

  async createShipment(req: ShipmentRequest): Promise<ShipmentResult> {
    const order = await this.client.request<{ order_id: number; shipment_id: number }>(
      "POST",
      "/orders/create/adhoc",
      {
        order_id: req.orderNumber,
        order_date: istDateTime(req.orderDate),
        pickup_location: this.pickup.location,
        ...shiprocketParties(req),
        order_items: req.items.map((i) => ({
          name: i.name,
          sku: i.sku,
          units: i.units,
          selling_price: i.sellingPricePaise / 100,
          hsn: i.hsn,
        })),
        payment_method: req.paymentMethod === "cod" ? "COD" : "Prepaid",
        sub_total: req.totalPaise / 100,
        length: req.package.lengthCm,
        breadth: req.package.breadthCm,
        height: req.package.heightCm,
        weight: req.package.weightKg,
      },
    );
    const awb = await this.client.request<{
      response?: { data?: { awb_code?: string; courier_name?: string } };
    }>("POST", "/courier/assign/awb", {
      shipment_id: order.shipment_id,
      ...(req.courierId ? { courier_id: Number(req.courierId) } : {}),
    });
    return {
      providerOrderId: String(order.order_id),
      shipmentId: String(order.shipment_id),
      awb: awb.response?.data?.awb_code ?? null,
      courierName: awb.response?.data?.courier_name ?? null,
    };
  }

  /** Reverse pickup (Shiprocket "return order"), then AWB assignment for it. */
  async createReturn(req: ReturnPickupRequest): Promise<ShipmentResult> {
    const [first, ...rest] = req.pickup.name.split(" ");
    const order = await this.client.request<{ order_id: number; shipment_id: number }>(
      "POST",
      "/orders/create/return",
      {
        order_id: req.returnNumber,
        order_date: istDateTime(req.requestedAt),
        pickup_customer_name: first,
        pickup_last_name: rest.join(" "),
        pickup_address: req.pickup.line1,
        pickup_address_2: req.pickup.line2,
        pickup_city: req.pickup.city,
        pickup_state: req.pickup.state,
        pickup_country: "India",
        pickup_pincode: req.pickup.pin,
        pickup_email: req.pickup.email ?? "",
        pickup_phone: req.pickup.phone.replace(/^\+91/, ""),
        // Back to our pickup location (the warehouse).
        shipping_customer_name: this.pickup.location,
        shipping_pincode: this.pickup.pin,
        shipping_country: "India",
        order_items: req.items.map((i) => ({
          name: i.name,
          sku: i.sku,
          units: i.units,
          selling_price: i.sellingPricePaise / 100,
          hsn: i.hsn,
        })),
        payment_method: "Prepaid",
        sub_total: req.totalPaise / 100,
        length: req.package.lengthCm,
        breadth: req.package.breadthCm,
        height: req.package.heightCm,
        weight: req.package.weightKg,
      },
    );
    const awb = await this.client.request<{
      response?: { data?: { awb_code?: string; courier_name?: string } };
    }>("POST", "/courier/assign/awb", {
      shipment_id: order.shipment_id,
      is_return: 1,
    });
    return {
      providerOrderId: String(order.order_id),
      shipmentId: String(order.shipment_id),
      awb: awb.response?.data?.awb_code ?? null,
      courierName: awb.response?.data?.courier_name ?? null,
    };
  }

  async track(awb: string): Promise<TrackingInfo> {
    const res = await this.client.request<{
      tracking_data?: {
        shipment_track?: { current_status?: string; edd?: string }[];
        shipment_track_activities?: { date: string; activity: string; location?: string }[];
        etd?: string;
      };
    }>("GET", `/courier/track/awb/${encodeURIComponent(awb)}`);
    const data = res.tracking_data ?? {};
    return {
      awb,
      status: data.shipment_track?.[0]?.current_status ?? "UNKNOWN",
      etd: data.etd ?? data.shipment_track?.[0]?.edd ?? null,
      events: (data.shipment_track_activities ?? []).map((a) => ({
        at: a.date,
        status: a.activity,
        location: a.location ?? null,
      })),
    };
  }
}

/** "2026-10-22 14:05" in IST, the format Shiprocket expects. */
function istDateTime(d: Date): string {
  const p = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

const digits10 = (phone: string) => phone.replace(/^\+91/, "");

/**
 * Billing = the buyer, so Shiprocket's WhatsApp/SMS tracking updates reach the
 * number the order was placed with. When the delivery address has a different
 * phone, it goes in separate shipping fields so the courier calls the recipient.
 */
export function shiprocketParties(req: Pick<ShipmentRequest, "address" | "buyerPhone">) {
  const a = req.address;
  const first = a.name.split(" ")[0];
  const last = a.name.split(" ").slice(1).join(" ");
  const buyer = digits10(req.buyerPhone ?? a.phone);
  const place = {
    address: a.line1,
    address_2: a.line2,
    city: a.city,
    state: a.state,
    pincode: a.pin,
    country: "India",
  };
  const billing = {
    billing_customer_name: first,
    billing_last_name: last,
    ...Object.fromEntries(Object.entries(place).map(([k, v]) => [`billing_${k}`, v])),
    billing_email: a.email ?? "",
    billing_phone: buyer,
  };
  if (buyer === digits10(a.phone)) return { ...billing, shipping_is_billing: true };
  return {
    ...billing,
    shipping_is_billing: false,
    shipping_customer_name: first,
    shipping_last_name: last,
    ...Object.fromEntries(Object.entries(place).map(([k, v]) => [`shipping_${k}`, v])),
    shipping_email: a.email ?? "",
    shipping_phone: digits10(a.phone),
  };
}
