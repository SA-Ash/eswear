import type { AppConfig } from "../../config/app-config";
import { Msg91WidgetVerifier } from "./msg91.verifier";

const cfg = { MSG91_AUTH_KEY: "auth-key" } as AppConfig;
const reply = (body: unknown) =>
  jest.spyOn(global, "fetch").mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));

describe("Msg91WidgetVerifier", () => {
  afterEach(() => jest.restoreAllMocks());

  it("posts the auth key and token, and returns the verified number (message)", async () => {
    const f = reply({ type: "success", message: "919876543210" });
    await expect(new Msg91WidgetVerifier(cfg).verify("jwt-token")).resolves.toEqual({
      phone: "+919876543210",
    });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("https://control.msg91.com/api/v5/widget/verifyAccessToken");
    expect(JSON.parse((init as RequestInit).body as string)).toEqual({
      authkey: "auth-key",
      "access-token": "jwt-token",
    });
  });

  it("finds the number under data.* too", async () => {
    reply({ type: "success", data: { identifier: "919811122233" } });
    await expect(new Msg91WidgetVerifier(cfg).verify("t-1234567890")).resolves.toEqual({
      phone: "+919811122233",
    });
  });

  it("rejects an error body (even with HTTP 200), and success without a number", async () => {
    reply({ type: "error", code: 201, message: "invalid token" });
    await expect(new Msg91WidgetVerifier(cfg).verify("t-1234567890")).rejects.toMatchObject({
      code: "OTP_INVALID",
    });
    reply({ type: "success", message: "verified" });
    await expect(new Msg91WidgetVerifier(cfg).verify("t-1234567890")).rejects.toMatchObject({
      code: "OTP_INVALID",
    });
  });

  it("is unavailable without an auth key", async () => {
    await expect(new Msg91WidgetVerifier({} as AppConfig).verify("t-1234567890")).rejects.toMatchObject({
      code: "SERVICE_UNAVAILABLE",
    });
  });
});
