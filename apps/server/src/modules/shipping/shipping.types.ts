/** A courier that can deliver to a PIN, as the provider reports it. */
export interface CourierOption {
  courierId: string;
  name: string;
  /** Estimated transit days from pickup. */
  days: number;
  cod: boolean;
  /** What the courier charges us (not the customer's fee). */
  ratePaise: number;
}

export interface ServiceabilityResult {
  serviceable: boolean;
  couriers: CourierOption[];
}

export interface PackageSize {
  weightKg: number;
  lengthCm: number;
  breadthCm: number;
  heightCm: number;
}

export interface ShipmentAddress {
  name: string;
  phone: string;
  email?: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  pin: string;
}

export interface ShipmentRequest {
  /** Our order number (shown on the label). */
  orderNumber: string;
  orderDate: Date;
  address: ShipmentAddress;
  /** The number the order was placed with; Shiprocket's WhatsApp/SMS updates go here. Defaults to the address phone. */
  buyerPhone?: string;
  items: { name: string; sku: string; units: number; sellingPricePaise: number; hsn: string }[];
  paymentMethod: "prepaid" | "cod";
  /** Order total; for COD the courier collects this. */
  totalPaise: number;
  package: PackageSize;
  /** Preferred courier from serviceability (express picks the fastest). */
  courierId?: string;
}

export interface ReturnPickupRequest {
  /** Our return number. */
  returnNumber: string;
  orderNumber: string;
  requestedAt: Date;
  /** Where the courier collects from. */
  pickup: ShipmentAddress;
  items: { name: string; sku: string; units: number; sellingPricePaise: number; hsn: string }[];
  totalPaise: number;
  package: PackageSize;
}

export interface ShipmentResult {
  providerOrderId: string;
  shipmentId: string;
  awb: string | null;
  courierName: string | null;
}

export interface TrackingEvent {
  at: string;
  status: string;
  location: string | null;
}

export interface TrackingInfo {
  awb: string;
  status: string;
  /** Courier's expected delivery date, if any. */
  etd: string | null;
  events: TrackingEvent[];
}

/** Courier aggregator (Shiprocket in staging/production, a mock in dev/tests). */
export interface ShippingProvider {
  readonly name: string;
  serviceability(input: {
    deliveryPin: string;
    weightKg: number;
    cod: boolean;
  }): Promise<ServiceabilityResult>;
  createShipment(req: ShipmentRequest): Promise<ShipmentResult>;
  /** Reverse pickup from the customer back to the warehouse (returns, T14). */
  createReturn(req: ReturnPickupRequest): Promise<ShipmentResult>;
  track(awb: string): Promise<TrackingInfo>;
}

export const SHIPPING_PROVIDER = Symbol("SHIPPING_PROVIDER");

export class ShippingProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ShippingProviderError";
  }
}
