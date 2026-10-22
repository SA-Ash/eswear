import { ConfigError, loadConfig } from "./app-config";

const valid = {
  MONGO_URL: "mongodb://localhost:27017/eswear?replicaSet=rs0",
  REDIS_URL: "redis://localhost:6379",
};

describe("loadConfig", () => {
  it("applies defaults", () => {
    const cfg = loadConfig(valid);
    expect(cfg.API_PORT).toBe(4000);
    expect(cfg.NODE_ENV).toBe("development");
    expect(cfg.WEB_ORIGINS).toEqual(["http://localhost:3000"]);
    expect(cfg.mongoDbName).toBe("eswear");
    expect(cfg.openApiUi).toBe(true);
  });

  const prodNotifications = {
    JWT_ACCESS_SECRET: "a".repeat(40),
    JWT_SIGNUP_SECRET: "b".repeat(40),
    SMS_PROVIDER: "msg91",
    WHATSAPP_PROVIDER: "msg91",
    MSG91_AUTH_KEY: "key",
    MSG91_OTP_TEMPLATE_ID: "tmpl",
    MSG91_WHATSAPP_NUMBER: "919000000000",
    STORAGE_DRIVER: "s3",
    S3_BUCKET: "eswear-prod",
    SHIPPING_PROVIDER: "shiprocket",
    SHIPROCKET_EMAIL: "ops@eswear.in",
    SHIPROCKET_PASSWORD: "secret",
    SHIPROCKET_PICKUP_LOCATION: "Hyderabad office",
    PAYMENTS_PROVIDER: "razorpay",
    RAZORPAY_KEY_ID: "rzp_live_x",
    RAZORPAY_KEY_SECRET: "secret",
    RAZORPAY_WEBHOOK_SECRET: "whsecret123",
  };

  it("turns the OpenAPI UI off in production by default", () => {
    expect(loadConfig({ ...valid, ...prodNotifications, NODE_ENV: "production" }).openApiUi).toBe(false);
  });

  it("refuses console/memory notification providers in production", () => {
    expect(() => loadConfig({ ...valid, NODE_ENV: "production" })).toThrow(/SMS_PROVIDER: must be msg91/);
    expect(() =>
      loadConfig({ ...valid, ...prodNotifications, EMAIL_PROVIDER: "memory", NODE_ENV: "production" }),
    ).toThrow(/EMAIL_PROVIDER/);
  });

  it("allows dev providers in a production build only when explicitly opted in (staging)", () => {
    const cfg = loadConfig({
      ...valid,
      NODE_ENV: "production",
      NOTIFICATIONS_ALLOW_DEV_PROVIDERS: "true",
      JWT_ACCESS_SECRET: "a".repeat(40),
      JWT_SIGNUP_SECRET: "b".repeat(40),
      STORAGE_DRIVER: "s3",
      S3_BUCKET: "eswear-staging",
      SHIPPING_ALLOW_MOCK: "true",
      PAYMENTS_ALLOW_MOCK: "true",
    });
    expect(cfg.SMS_PROVIDER).toBe("console");
  });

  it("requires provider credentials for the selected providers", () => {
    expect(() => loadConfig({ ...valid, EMAIL_PROVIDER: "resend" })).toThrow(/RESEND_API_KEY/);
    expect(() => loadConfig({ ...valid, SMS_PROVIDER: "msg91" })).toThrow(/MSG91_AUTH_KEY/);
    expect(() => loadConfig({ ...valid, SMS_PROVIDER: "msg91", MSG91_AUTH_KEY: "k" })).toThrow(
      /MSG91_OTP_TEMPLATE_ID/,
    );
  });

  it("parses comma-separated origins", () => {
    const cfg = loadConfig({ ...valid, WEB_ORIGINS: "https://eswear.in, https://staging.eswear.in" });
    expect(cfg.WEB_ORIGINS).toEqual(["https://eswear.in", "https://staging.eswear.in"]);
  });

  it("refuses missing or invalid values and lists every problem", () => {
    try {
      loadConfig({ API_PORT: "abc" });
      fail("expected ConfigError");
    } catch (err) {
      expect(err).toBeInstanceOf(ConfigError);
      const issues = (err as ConfigError).issues.join("\n");
      expect(issues).toMatch(/MONGO_URL/);
      expect(issues).toMatch(/REDIS_URL/);
      expect(issues).toMatch(/API_PORT/);
    }
  });

  it("requires a database name in MONGO_URL", () => {
    expect(() => loadConfig({ ...valid, MONGO_URL: "mongodb://localhost:27017" })).toThrow(/database name/);
  });

  it("treats empty strings as unset", () => {
    expect(loadConfig({ ...valid, API_PORT: "" }).API_PORT).toBe(4000);
  });

  it("requires distinct JWT secrets in production, with dev fallbacks elsewhere", () => {
    expect(() =>
      loadConfig({ ...valid, ...prodNotifications, JWT_ACCESS_SECRET: undefined, NODE_ENV: "production" }),
    ).toThrow(/JWT_ACCESS_SECRET: required in production/);
    expect(() =>
      loadConfig({
        ...valid,
        ...prodNotifications,
        JWT_SIGNUP_SECRET: "a".repeat(40),
        NODE_ENV: "production",
      }),
    ).toThrow(/must differ/);
    expect(() => loadConfig({ ...valid, JWT_ACCESS_SECRET: "short" })).toThrow(/JWT_ACCESS_SECRET/);
    const dev = loadConfig(valid);
    expect(dev.JWT_ACCESS_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(dev.JWT_ACCESS_SECRET).not.toBe(dev.JWT_SIGNUP_SECRET);
  });

  it("requires S3 storage in production and a bucket for s3", () => {
    expect(() =>
      loadConfig({ ...valid, ...prodNotifications, STORAGE_DRIVER: "local", NODE_ENV: "production" }),
    ).toThrow(/STORAGE_DRIVER: must be s3 in production/);
    expect(() => loadConfig({ ...valid, STORAGE_DRIVER: "s3" })).toThrow(/S3_BUCKET: required/);
    expect(loadConfig(valid).STORAGE_DRIVER).toBe("local");
  });

  it("requires Shiprocket credentials, and Shiprocket in production unless the mock is allowed", () => {
    expect(() => loadConfig({ ...valid, SHIPPING_PROVIDER: "shiprocket" })).toThrow(
      /SHIPROCKET_EMAIL: required/,
    );
    expect(() =>
      loadConfig({ ...valid, ...prodNotifications, SHIPPING_PROVIDER: "mock", NODE_ENV: "production" }),
    ).toThrow(/SHIPPING_PROVIDER: must be shiprocket in production/);
    expect(loadConfig(valid).SHIPPING_PROVIDER).toBe("mock");
  });
});
