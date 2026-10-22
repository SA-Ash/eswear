import type { RedisService } from "../../infra/redis/redis.module";
import { ShiprocketClient } from "./shiprocket.client";
import { ShiprocketProvider } from "./shiprocket.provider";
import { ShippingProviderError } from "./shipping.types";

/** In-memory stand-in for the Redis bits the client uses. */
function fakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
    redis: {
      key: (...p: string[]) => ["t", ...p].join(":"),
      client: {
        get: async (k: string) => store.get(k) ?? null,
        set: async (k: string, v: string) => void store.set(k, v),
      },
    } as unknown as RedisService,
  };
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("ShiprocketClient", () => {
  const cfg = { baseUrl: "https://sr.test/v1/external", email: "ops@eswear.in", password: "pw" };
  const noSleep = async () => {};

  it("logs in once and reuses the cached token", async () => {
    const { redis } = fakeRedis();
    const calls: string[] = [];
    const fetchImpl = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push(
        `${init?.method} ${String(url).replace(cfg.baseUrl, "")} ${(init?.headers as Record<string, string>)?.Authorization ?? ""}`.trim(),
      );
      return String(url).endsWith("/auth/login") ? json(200, { token: "tok1" }) : json(200, { ok: 1 });
    }) as unknown as typeof fetch;
    const client = new ShiprocketClient(cfg, redis, fetchImpl, noSleep);
    await client.request("GET", "/a");
    await client.request("GET", "/b");
    expect(calls).toEqual(["POST /auth/login", "GET /a Bearer tok1", "GET /b Bearer tok1"]);
  });

  it("re-logs in once on 401 and retries 5xx with backoff", async () => {
    const { redis, store } = fakeRedis();
    store.set("t:shipping:shiprocket:token", "stale");
    const responses = [
      json(401, {}),
      json(200, { token: "fresh" }),
      json(502, {}),
      json(200, { done: true }),
    ];
    const fetchImpl = jest.fn(async () => responses.shift()!) as unknown as typeof fetch;
    const sleeps: number[] = [];
    const client = new ShiprocketClient(cfg, redis, fetchImpl, async (ms) => void sleeps.push(ms));
    await expect(client.request("GET", "/x")).resolves.toEqual({ done: true });
    expect(store.get("t:shipping:shiprocket:token")).toBe("fresh");
    expect(sleeps).toEqual([300]);
  });

  it("gives up after retries and classifies errors", async () => {
    const { redis, store } = fakeRedis();
    store.set("t:shipping:shiprocket:token", "tok");
    const always = (status: number) =>
      jest.fn(async () => json(status, { message: "nope" })) as unknown as typeof fetch;
    const err500 = await new ShiprocketClient(cfg, redis, always(500), noSleep)
      .request("GET", "/x")
      .catch((e) => e);
    expect(err500).toBeInstanceOf(ShippingProviderError);
    expect(err500).toMatchObject({ retryable: true, status: 500 });
    const err400 = await new ShiprocketClient(cfg, redis, always(400), noSleep)
      .request("GET", "/x")
      .catch((e) => e);
    expect(err400).toMatchObject({ retryable: false, status: 400, message: expect.stringContaining("nope") });
  });
});

describe("ShiprocketProvider.serviceability", () => {
  const client = (impl: (path: string) => unknown) =>
    ({ request: jest.fn(async (_m: string, path: string) => impl(path)) }) as unknown as ShiprocketClient;
  const pickup = { pin: "500032", location: "Hyderabad office" };

  it("maps courier companies", async () => {
    const provider = new ShiprocketProvider(
      client((path) => {
        expect(path).toContain("pickup_postcode=500032&delivery_postcode=110001&weight=0.5&cod=1");
        return {
          data: {
            available_courier_companies: [
              {
                courier_company_id: 10,
                courier_name: "Delhivery Surface",
                estimated_delivery_days: "5",
                cod: 1,
                rate: 62.5,
              },
              {
                courier_company_id: 24,
                courier_name: "Xpressbees Air",
                estimated_delivery_days: 2,
                cod: 0,
                rate: 110,
              },
            ],
          },
        };
      }),
      pickup,
    );
    await expect(
      provider.serviceability({ deliveryPin: "110001", weightKg: 0.5, cod: true }),
    ).resolves.toEqual({
      serviceable: true,
      couriers: [
        { courierId: "10", name: "Delhivery Surface", days: 5, cod: true, ratePaise: 6250 },
        { courierId: "24", name: "Xpressbees Air", days: 2, cod: false, ratePaise: 11000 },
      ],
    });
  });

  it("treats 404 as not serviceable", async () => {
    const provider = new ShiprocketProvider(
      client(() => {
        throw new ShippingProviderError("no", false, 404);
      }),
      pickup,
    );
    await expect(
      provider.serviceability({ deliveryPin: "799999", weightKg: 0.5, cod: true }),
    ).resolves.toEqual({ serviceable: false, couriers: [] });
  });
});
