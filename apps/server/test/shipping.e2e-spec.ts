import type { TestingModule } from "@nestjs/testing";
import { briefSku } from "@eswear/shared";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { addDays, dispatchDate, etaLabel } from "../src/modules/shipping/eta";
import { MockShippingProvider } from "../src/modules/shipping/mock.provider";
import { OwnDeliveryProvider } from "../src/modules/shipping/own-delivery.provider";
import { packageFor } from "../src/modules/shipping/package";
import { ShippingService } from "../src/modules/shipping/shipping.service";
import { SHIPPING_PROVIDER, type ShippingProvider } from "../src/modules/shipping/shipping.types";
import { seed } from "./support/catalog";
import { createTestApp, createTestWorker, type TestApp, useTestEnv } from "./support/create-test-app";
import { client, signedInClient } from "./support/users";

describe("T11 shipping & serviceability", () => {
  let t: TestApp;
  let worker: TestingModule;
  let n = 0;
  const svc = (pin: string) => client(t).get(`/shipping/serviceability?pin=${pin}`);

  beforeAll(async () => {
    await useTestEnv({
      EMAIL_PROVIDER: "memory",
      SMS_PROVIDER: "memory",
      WHATSAPP_PROVIDER: "memory",
    });
    t = await createTestApp();
    worker = await createTestWorker();
    await seed(t.moduleRef);
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
  });
  beforeEach(() => MemoryInbox.reset());

  describe("serviceability", () => {
    it("offers Standard and Express with screen-04b dates in a metro", async () => {
      const { body } = await svc("500032").expect(200);
      const start = dispatchDate();
      expect(body).toEqual({
        pin: "500032",
        serviceable: true,
        codAvailable: true,
        message: null,
        options: [
          {
            method: "standard",
            fee: 7_900,
            freeOverPaise: 99_900,
            etaFrom: addDays(start, 4),
            etaTo: addDays(start, 6),
            etaLabel: etaLabel(addDays(start, 4), addDays(start, 6)),
            codAvailable: true,
          },
          {
            method: "express",
            fee: 9_900,
            freeOverPaise: null,
            etaFrom: addDays(start, 2),
            etaTo: addDays(start, 2),
            etaLabel: etaLabel(addDays(start, 2), addDays(start, 2)),
            codAvailable: true,
          },
        ],
      });
      expect(body.options[0].etaLabel).toMatch(/^[A-Z][a-z]{2} \d{1,2} – [A-Z][a-z]{2} \d{1,2}$/);
    });

    it("handles standard-only, prepaid-only and unknown PINs (we deliver everywhere)", async () => {
      const jaipur = (await svc("302001").expect(200)).body;
      expect(jaipur.options.map((o: { method: string }) => o.method)).toEqual(["standard"]);
      const noCod = (await svc("180001").expect(200)).body;
      expect(noCod).toMatchObject({
        serviceable: true,
        codAvailable: false,
        message: "Cash on delivery isn't available for this PIN",
      });
      // No courier listed: still deliverable, standard + prepaid, with the fallback estimate.
      const none = (await svc("799001").expect(200)).body;
      expect(none).toMatchObject({ pin: "799001", serviceable: true, codAvailable: false });
      expect(none.options.map((o: { method: string }) => o.method)).toEqual(["standard"]);
      await svc("050001").expect(400);
      await svc("12345").expect(400);
    });

    it("caches per PIN and falls back to a standard estimate when the provider is down", async () => {
      const provider = t.moduleRef.get<ShippingProvider>(SHIPPING_PROVIDER);
      const spy = jest.spyOn(provider, "serviceability");
      await svc("560001").expect(200);
      await svc("560001").expect(200);
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRejectedValueOnce(new Error("Shiprocket down"));
      const down = (await svc("600001").expect(200)).body;
      expect(down).toMatchObject({ serviceable: true, codAvailable: false });
      expect(down.options).toHaveLength(1);
      spy.mockRestore();
    });
  });

  describe("checkout delivery options", () => {
    it("uses this cart's fees and turns COD off for Refill", async () => {
      const c = await signedInClient(t, `ship${++n}@example.com`);
      await client(t).get("/checkout/delivery-options?pin=500032").expect(401);

      await c.post("/cart/items", { purchaseType: "single", picks: [briefSku(5, "black", "M")] }).expect(201);
      let opts = (await c.get("/checkout/delivery-options?pin=500032").expect(200)).body;
      expect(
        opts.options.map((o: { method: string; fee: number; freeOverPaise: number | null }) => [
          o.method,
          o.fee,
          o.freeOverPaise,
        ]),
      ).toEqual([
        ["standard", 7_900, null],
        ["express", 9_900, null],
      ]);

      await c.post("/cart/items", { purchaseType: "single", picks: [briefSku(5, "navy", "M")] }).expect(201); // ₹1,798
      opts = (await c.get("/checkout/delivery-options?pin=500032").expect(200)).body;
      expect(opts.options[0].fee).toBe(0);
      expect(opts.codAvailable).toBe(true);

      await c.post("/cart/items", { purchaseType: "refill", picks: [briefSku(5, "black", "L")] }).expect(201);
      opts = (await c.get("/checkout/delivery-options?pin=500032").expect(200)).body;
      expect(opts.codAvailable).toBe(false);
      expect(opts.options.every((o: { codAvailable: boolean }) => !o.codAvailable)).toBe(true);
      expect(opts.message).toBeNull();
    });
  });

  describe("shipments", () => {
    it("creates and tracks through the provider (mock)", async () => {
      const shipping = t.moduleRef.get(ShippingService);
      const res = await shipping.createShipment({
        orderNumber: "ES-10001",
        orderDate: new Date(),
        address: {
          name: "Marcus Kade",
          phone: "+919876543210",
          line1: "FNO 303",
          line2: "Military Dairy Farm Rd",
          city: "Hyderabad",
          state: "Telangana",
          pin: "500010",
        },
        items: [
          {
            name: "Shielded Boxer Brief · 3-pack",
            sku: briefSku(5, "black", "M"),
            units: 3,
            sellingPricePaise: 76_400,
            hsn: "6107",
          },
        ],
        paymentMethod: "prepaid",
        totalPaise: 229_200,
        package: packageFor([{ kind: "brief", units: 3 }]),
      });
      expect(res.awb).toMatch(/^MOCKAWB/);
      expect(MockShippingProvider.shipments.at(-1)).toMatchObject({
        orderNumber: "ES-10001",
        package: { weightKg: 0.5 },
      });
      await expect(shipping.track(res.awb!)).resolves.toMatchObject({ awb: res.awb, status: "IN TRANSIT" });
    });
  });

  describe("own delivery (production)", () => {
    it("delivers to every PIN with one standard estimate and books nothing outside", async () => {
      const own = new OwnDeliveryProvider(5);
      await expect(own.serviceability()).resolves.toEqual({
        serviceable: true,
        couriers: [{ courierId: "own", name: "SWEAR delivery", days: 5, cod: true, ratePaise: 0 }],
      });
      const res = await own.createShipment({
        orderNumber: "ES-20021",
        orderDate: new Date(),
        address: {
          name: "A B",
          phone: "+919876543210",
          line1: "1",
          line2: "",
          city: "Hyderabad",
          state: "Telangana",
          pin: "502034",
        },
        items: [],
        paymentMethod: "prepaid",
        totalPaise: 89_900,
        package: packageFor([{ kind: "brief", units: 1 }]),
      });
      expect(res).toEqual({
        providerOrderId: "ES-20021",
        shipmentId: "ES-20021",
        awb: null,
        courierName: null,
      });
    });
  });
});
