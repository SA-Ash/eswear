import { randomBytes } from "node:crypto";
import type {
  ReturnPickupRequest,
  ServiceabilityResult,
  ShipmentRequest,
  ShipmentResult,
  ShippingProvider,
  TrackingInfo,
} from "./shipping.types";

/** Dev/test rules (documented so testers can try each case). */
export const MOCK_RULES = {
  /** No courier delivers here (e.g. remote north-east, some army post PINs). */
  unserviceablePrefixes: ["79", "19"],
  /** Serviceable but prepaid only. */
  noCodPrefixes: ["18"],
  /** Metros with a next-day/2-day courier: Delhi, Mumbai, Hyderabad, Bengaluru, Chennai, Kolkata. */
  expressPrefixes: ["11", "40", "50", "56", "60", "70"],
};

/** Deterministic stand-in for a courier aggregator (dev/tests). Records shipments in memory. */
export class MockShippingProvider implements ShippingProvider {
  readonly name = "mock";
  static readonly shipments: (ShipmentRequest & ShipmentResult)[] = [];

  async serviceability(input: { deliveryPin: string }): Promise<ServiceabilityResult> {
    const pin = input.deliveryPin;
    if (MOCK_RULES.unserviceablePrefixes.some((p) => pin.startsWith(p)))
      return { serviceable: false, couriers: [] };
    const cod = !MOCK_RULES.noCodPrefixes.some((p) => pin.startsWith(p));
    const couriers = [{ courierId: "1", name: "Mock Surface", days: 4, cod, ratePaise: 6_000 }];
    if (MOCK_RULES.expressPrefixes.some((p) => pin.startsWith(p))) {
      couriers.push({ courierId: "2", name: "Mock Air", days: 2, cod, ratePaise: 11_000 });
    }
    return { serviceable: true, couriers };
  }

  async createShipment(req: ShipmentRequest): Promise<ShipmentResult> {
    const result = {
      providerOrderId: `MOCK-${req.orderNumber}`,
      shipmentId: randomBytes(4).toString("hex"),
      awb: `MOCKAWB${randomBytes(4).toString("hex").toUpperCase()}`,
      courierName: req.courierId === "2" ? "Mock Air" : "Mock Surface",
    };
    MockShippingProvider.shipments.push({ ...req, ...result });
    return result;
  }

  static readonly returns: (ReturnPickupRequest & ShipmentResult)[] = [];

  async createReturn(req: ReturnPickupRequest): Promise<ShipmentResult> {
    const result = {
      providerOrderId: `MOCK-${req.returnNumber}`,
      shipmentId: randomBytes(4).toString("hex"),
      awb: `MOCKRTN${randomBytes(4).toString("hex").toUpperCase()}`,
      courierName: "Mock Reverse",
    };
    MockShippingProvider.returns.push({ ...req, ...result });
    return result;
  }

  async track(awb: string): Promise<TrackingInfo> {
    return {
      awb,
      status: "IN TRANSIT",
      etd: null,
      events: [{ at: new Date().toISOString(), status: "Picked up", location: "Hyderabad" }],
    };
  }
}
