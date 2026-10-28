import type { TestingModule } from "@nestjs/testing";
import { briefSku } from "@eswear/shared";
import { QueueName } from "../src/infra/queue/queue-names";
import { QueueService } from "../src/infra/queue/queue.service";
import { WebhookEventDoc } from "../src/infra/webhooks/webhook-event.schema";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { addDays, dispatchDate, etaLabel } from "../src/modules/shipping/eta";
import { MockShippingProvider } from "../src/modules/shipping/mock.provider";
import { packageFor } from "../src/modules/shipping/package";
import { ShippingService } from "../src/modules/shipping/shipping.service";
import { SHIPPING_PROVIDER, type ShippingProvider } from "../src/modules/shipping/shipping.types";
import { model, seed } from "./support/catalog";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { client, signedInClient } from "./support/users";

const TOKEN = "shiprocket-test-token-1234";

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
      SHIPROCKET_WEBHOOK_TOKEN: TOKEN,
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

    it("handles standard-only, prepaid-only and unserviceable PINs", async () => {
      const jaipur = (await svc("302001").expect(200)).body;
      expect(jaipur.options.map((o: { method: string }) => o.method)).toEqual(["standard"]);
      const noCod = (await svc("180001").expect(200)).body;
      expect(noCod).toMatchObject({
        serviceable: true,
        codAvailable: false,
        message: "Cash on delivery isn't available for this PIN",
      });
      const none = (await svc("799001").expect(200)).body;
      expect(none).toEqual({
        pin: "799001",
        serviceable: false,
        codAvailable: false,
        options: [],
        message: "We don't deliver to 799001 yet",
      });
      await svc("050001").expect(400);
      await svc("12345").expect(400);
    });

    it("caches per PIN and reports provider outages as 503", async () => {
      const provider = t.moduleRef.get<ShippingProvider>(SHIPPING_PROVIDER);
      const spy = jest.spyOn(provider, "serviceability");
      await svc("560001").expect(200);
      await svc("560001").expect(200);
      expect(spy).toHaveBeenCalledTimes(1);
      spy.mockRejectedValueOnce(new Error("Shiprocket down"));
      const down = await svc("600001").expect(503);
      expect(down.body.code).toBe("SHIPPING_UNAVAILABLE");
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

  describe("Shiprocket webhook", () => {
    const update = {
      awb: "1091188857722",
      current_status: "IN TRANSIT",
      current_status_id: 18,
      shipment_status: "IN TRANSIT",
      current_timestamp: "22 10 2026 15:46:09",
    };
    const post = (path: string, body: object, token?: string) => {
      const r = t.http().post(`/v1/webhooks/${path}`);
      return (token ? r.set("x-api-key", token) : r).send(body);
    };

    it("checks the token, stores the event once and queues it", async () => {
      await post("shiprocket", update).expect(401);
      await post("shiprocket", update, "wrong-token-wrong-token").expect(401);
      await post("shiprocket", update, TOKEN).expect(200);
      await post("courier-updates", update, TOKEN).expect(200); // the URL to register in the dashboard; same event → deduped
      await post("courier-updates", {}, TOKEN).expect(200); // dashboard test ping
      const events = await model<WebhookEventDoc>(t.moduleRef, WebhookEventDoc.name)
        .find({ provider: "shiprocket" })
        .lean();
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        type: "IN TRANSIT",
        payload: expect.objectContaining({ awb: "1091188857722" }),
      });

      const queue = worker.get(QueueService).queue(QueueName.WebhooksShiprocket);
      await waitFor(async () => (await queue.getJobs(["completed"])).length === 1);
      // Processed by the tracking processor (T13); this AWB matches no order, so nothing else changes.
      await waitFor(
        async () =>
          !!(await model<WebhookEventDoc>(t.moduleRef, WebhookEventDoc.name).findById(events[0]!._id).lean())!
            .processedAt,
      );
    });
  });
});
