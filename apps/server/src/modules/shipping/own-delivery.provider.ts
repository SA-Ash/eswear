import type {
  ReturnPickupRequest,
  ServiceabilityResult,
  ShipmentRequest,
  ShipmentResult,
  ShippingProvider,
  TrackingInfo,
} from "./shipping.types";

/**
 * We deliver ourselves, all over India: every PIN is deliverable with one
 * standard estimate, and nothing is booked with an outside courier. Orders and
 * returns move along from the admin portal (mark shipped / delivered / received).
 */
export class OwnDeliveryProvider implements ShippingProvider {
  readonly name = "own";

  constructor(private readonly days: number) {}

  async serviceability(): Promise<ServiceabilityResult> {
    return {
      serviceable: true,
      couriers: [{ courierId: "own", name: "SWEAR delivery", days: this.days, cod: true, ratePaise: 0 }],
    };
  }

  async createShipment(req: ShipmentRequest): Promise<ShipmentResult> {
    return { providerOrderId: req.orderNumber, shipmentId: req.orderNumber, awb: null, courierName: null };
  }

  async createReturn(req: ReturnPickupRequest): Promise<ShipmentResult> {
    return { providerOrderId: req.returnNumber, shipmentId: req.returnNumber, awb: null, courierName: null };
  }

  async track(awb: string): Promise<TrackingInfo> {
    return { awb, status: "UNKNOWN", etd: null, events: [] };
  }
}
