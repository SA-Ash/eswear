import { getModelToken } from "@nestjs/mongoose";
import type { TestingModule } from "@nestjs/testing";
import type { Model } from "mongoose";
import request from "supertest";
import { RefreshTokenDoc } from "../src/modules/auth/refresh-token.schema";
import { GOOGLE_VERIFIER, type GoogleIdentity } from "../src/modules/auth/google.verifier";
import { MSG91_VERIFIER } from "../src/modules/auth/msg91.verifier";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";

const PASSWORD = "Shield2026!";

/** Google ID tokens in tests: "google:<sub>:<email>:<verified>". */
const fakeGoogle = {
  async verify(idToken: string): Promise<GoogleIdentity> {
    const [, sub, email, verified] = idToken.split(":");
    return {
      sub: sub!,
      email: email || undefined,
      emailVerified: verified === "1",
      firstName: "Gio",
      lastName: "Gmail",
    };
  },
};

describe("T06 authentication", () => {
  let t: TestApp;
  let worker: TestingModule;
  let ip = 0;

  // Each test gets its own client IP so per-IP route limits don't leak between tests.
  const client = () => {
    const agent = request.agent(t.app.getHttpServer());
    const addr = `10.0.0.${++ip}`;
    return {
      agent,
      post: (path: string, body?: object) => agent.post(`/v1${path}`).set("X-Forwarded-For", addr).send(body),
      get: (path: string) => agent.get(`/v1${path}`).set("X-Forwarded-For", addr),
    };
  };

  /** Waits for the OTP the worker delivered to `to`. */
  const codeFor = async (to: string): Promise<string> => {
    await waitFor(() => !!MemoryInbox.lastTo(to));
    const msg = MemoryInbox.lastTo(to)!.message as {
      vars?: { otp?: string };
      params?: string[];
      text?: string;
    };
    const code = msg.vars?.otp ?? msg.params?.[0] ?? msg.text?.match(/\b\d{6}\b/)?.[0];
    if (!code) throw new Error(`no code in message to ${to}`);
    MemoryInbox.sent = MemoryInbox.sent.filter((s) => s.message.to !== to);
    return code;
  };

  const signUp = async (c: ReturnType<typeof client>, target: string, sentTo: string, extra: object = {}) => {
    await c.post("/auth/otp/send", { purpose: "signup", target }).expect(200);
    const code = await codeFor(sentTo);
    const verify = await c.post("/auth/otp/verify", { purpose: "signup", target, code }).expect(200);
    return c
      .post("/auth/signup", { signupToken: verify.body.token, password: PASSWORD, ...extra })
      .expect(201);
  };

  const cookies = (res: request.Response): string[] =>
    ([] as string[]).concat(res.headers["set-cookie"] ?? []);
  const cookie = (res: request.Response, name: string) => cookies(res).find((c) => c.startsWith(`${name}=`));

  beforeAll(async () => {
    await useTestEnv({ EMAIL_PROVIDER: "memory", SMS_PROVIDER: "memory", WHATSAPP_PROVIDER: "memory" });
    worker = await createTestWorker();
    t = await createTestApp({
      overrides: [
        { provide: GOOGLE_VERIFIER, useValue: fakeGoogle },
        // "msg91:<E.164>" proves that number; anything else is rejected like MSG91 would.
        {
          provide: MSG91_VERIFIER,
          useValue: {
            verify: async (token: string) => {
              if (!token.startsWith("msg91:"))
                throw Object.assign(new Error("bad"), { getStatus: () => 400 });
              return { phone: token.slice(6) };
            },
          },
        },
      ],
    });
  });
  afterAll(async () => {
    await t.close();
    await worker.close();
  });
  beforeEach(() => MemoryInbox.reset());

  it("signs up with email: OTP → signup → session cookies → /me", async () => {
    const c = client();
    const res = await signUp(c, "Marcus.Reed@Example.com", "marcus.reed@example.com");
    expect(res.body).toMatchObject({
      isNew: true,
      user: {
        email: "marcus.reed@example.com",
        emailVerified: true,
        hasPassword: true,
        firstName: "Marcus",
        lastName: "Reed",
        initials: "MR",
      },
      namePrefill: { firstName: "Marcus", lastName: "Reed" },
    });
    expect(cookie(res, "es_at")).toMatch(/HttpOnly/);
    expect(cookie(res, "es_at")).toMatch(/SameSite=Lax/);
    expect(cookie(res, "es_rt")).toMatch(/Expires=/); // keepLoggedIn defaults to true
    const me = await c.get("/me").expect(200);
    expect(me.body.email).toBe("marcus.reed@example.com");
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|scrypt/);
  });

  it("signs up with a phone in any format and refuses a second account for it", async () => {
    const c = client();
    const res = await signUp(c, "98765 43210", "+919876543210", { firstName: "Arjun" });
    expect(res.body.user).toMatchObject({
      phone: "+919876543210",
      phoneVerified: true,
      firstName: "Arjun",
      email: null,
    });

    const again = await client()
      .post("/auth/otp/send", { purpose: "signup", target: "+91 98765-43210" })
      .expect(409);
    expect(again.body).toMatchObject({
      code: "ACCOUNT_EXISTS",
      message: expect.stringContaining("already registered"),
    });
  });

  it("sends the code on WhatsApp when asked", async () => {
    const c = client();
    const res = await c
      .post("/auth/otp/send", { purpose: "signup", target: "9811122233", via: "whatsapp" })
      .expect(200);
    expect(res.body).toMatchObject({ sentTo: "+919811122233", channel: "whatsapp", expiresInSec: 600 });
    await waitFor(() => MemoryInbox.lastTo("+919811122233")?.channel === "whatsapp");
  });

  it("rejects an invalid target", async () => {
    const res = await client().post("/auth/otp/send", { purpose: "signup", target: "12345" }).expect(400);
    expect(res.body.code).toBe("INVALID_TARGET");
  });

  it("locks the code after 3 wrong attempts", async () => {
    const c = client();
    await c.post("/auth/otp/send", { purpose: "signup", target: "lock@example.com" }).expect(200);
    const real = await codeFor("lock@example.com");
    const wrong = real === "000000" ? "111111" : "000000";
    const a1 = await c
      .post("/auth/otp/verify", { purpose: "signup", target: "lock@example.com", code: wrong })
      .expect(400);
    expect(a1.body).toMatchObject({ code: "OTP_INVALID", message: "Incorrect code, 2 attempts left" });
    await c
      .post("/auth/otp/verify", { purpose: "signup", target: "lock@example.com", code: wrong })
      .expect(400);
    const a3 = await c
      .post("/auth/otp/verify", { purpose: "signup", target: "lock@example.com", code: wrong })
      .expect(400);
    expect(a3.body.code).toBe("OTP_TOO_MANY_ATTEMPTS");
    const after = await c
      .post("/auth/otp/verify", { purpose: "signup", target: "lock@example.com", code: real })
      .expect(400);
    expect(after.body.code).toBe("OTP_EXPIRED");
  });

  it("limits OTP sends to 3 per 10 minutes per target, across formats", async () => {
    const c = client();
    for (const target of ["9800000001", "+919800000001", "098000 00001"]) {
      await c.post("/auth/otp/send", { purpose: "signup", target }).expect(200);
    }
    const res = await client()
      .post("/auth/otp/send", { purpose: "signup", target: "9800000001" })
      .expect(429);
    expect(res.body.code).toBe("RATE_LIMITED");
  });

  it("uses a sign-up token only once", async () => {
    const c = client();
    await c.post("/auth/otp/send", { purpose: "signup", target: "once@example.com" }).expect(200);
    const code = await codeFor("once@example.com");
    const { body } = await c
      .post("/auth/otp/verify", { purpose: "signup", target: "once@example.com", code })
      .expect(200);
    await c.post("/auth/signup", { signupToken: body.token, password: PASSWORD }).expect(201);
    const again = await c.post("/auth/signup", { signupToken: body.token, password: PASSWORD }).expect(401);
    expect(again.body.code).toBe("TOKEN_INVALID");
  });

  it("validates the password rules", async () => {
    const res = await client()
      .post("/auth/signup", { signupToken: "x".repeat(20), password: "short" })
      .expect(400);
    expect(res.body.code).toBe("VALIDATION_FAILED");
  });

  it("logs in with email or phone; a wrong password and an unregistered account get their own messages", async () => {
    await signUp(client(), "login@example.com", "login@example.com");
    await signUp(client(), "9822233344", "+919822233344");

    const byEmail = await client()
      .post("/auth/login", { identifier: "LOGIN@example.com", password: PASSWORD })
      .expect(200);
    expect(byEmail.body).toMatchObject({ isNew: false, user: { email: "login@example.com" } });
    await client().post("/auth/login", { identifier: "+91 98222 33344", password: PASSWORD }).expect(200);

    const wrong = await client()
      .post("/auth/login", { identifier: "login@example.com", password: "Wrong2026!" })
      .expect(401);
    expect(wrong.body).toMatchObject({ code: "INVALID_CREDENTIALS", message: "Incorrect email or password" });
    const wrongPhone = await client()
      .post("/auth/login", { identifier: "9822233344", password: "Wrong2026!" })
      .expect(401);
    expect(wrongPhone.body.message).toBe("Incorrect mobile number or password");
    const unknown = await client()
      .post("/auth/login", { identifier: "nobody@example.com", password: PASSWORD })
      .expect(404);
    expect(unknown.body).toMatchObject({
      code: "ACCOUNT_NOT_FOUND",
      message: "This email isn't registered. Sign up to create an account.",
    });
    const unknownPhone = await client()
      .post("/auth/login", { identifier: "9000000001", password: PASSWORD })
      .expect(404);
    expect(unknownPhone.body.message).toBe(
      "This mobile number isn't registered. Sign up to create an account.",
    );
  });

  it("limits password attempts per account", async () => {
    await signUp(client(), "brute@example.com", "brute@example.com");
    for (let i = 0; i < 5; i++) {
      await client()
        .post("/auth/login", { identifier: "brute@example.com", password: "Wrong2026!" })
        .expect(401);
    }
    const res = await client()
      .post("/auth/login", { identifier: "brute@example.com", password: PASSWORD })
      .expect(429);
    expect(res.body.code).toBe("RATE_LIMITED");
  });

  it("keepLoggedIn=false gives a browser-session refresh cookie", async () => {
    await signUp(client(), "brief@example.com", "brief@example.com");
    const res = await client()
      .post("/auth/login", { identifier: "brief@example.com", password: PASSWORD, keepLoggedIn: false })
      .expect(200);
    expect(cookie(res, "es_rt")).toBeDefined();
    expect(cookie(res, "es_rt")).not.toMatch(/Expires=|Max-Age=/);
  });

  it("refresh rotates the token; replaying an old one revokes the login", async () => {
    const c = client();
    const login = await signUp(c, "rotate@example.com", "rotate@example.com");
    const first = cookie(login, "es_rt")!.split(";")[0]!;

    const r1 = await c.post("/auth/refresh").expect(204);
    const second = cookie(r1, "es_rt")!.split(";")[0]!;
    expect(second).not.toBe(first);
    expect(cookie(r1, "es_at")).toBeDefined();
    await c.get("/me").expect(200);

    // Pretend the rotation happened a while ago so it's outside the two-tab grace window.
    const tokens = t.moduleRef.get<Model<RefreshTokenDoc>>(getModelToken(RefreshTokenDoc.name));
    await tokens.updateMany(
      { revokedAt: { $exists: true } },
      { $set: { revokedAt: new Date(Date.now() - 60_000) } },
    );

    const stolen = await request(t.app.getHttpServer())
      .post("/v1/auth/refresh")
      .set("Cookie", first)
      .expect(401);
    expect(stolen.body.code).toBe("SESSION_REUSED");
    // The legitimate holder of the newest token is logged out too.
    const after = await request(t.app.getHttpServer())
      .post("/v1/auth/refresh")
      .set("Cookie", second)
      .expect(401);
    expect(after.body.code).toBe("SESSION_EXPIRED");
  });

  it("a concurrent refresh with the just-rotated token doesn't revoke the login", async () => {
    const c = client();
    const login = await signUp(c, "tabs@example.com", "tabs@example.com");
    const first = cookie(login, "es_rt")!.split(";")[0]!;
    await c.post("/auth/refresh").expect(204);
    const loser = await request(t.app.getHttpServer())
      .post("/v1/auth/refresh")
      .set("Cookie", first)
      .expect(401);
    expect(loser.body.code).toBe("SESSION_EXPIRED");
    await c.post("/auth/refresh").expect(204); // the newest token still works
  });

  it("logout revokes the refresh token and clears cookies", async () => {
    const c = client();
    const login = await signUp(c, "bye@example.com", "bye@example.com");
    const rt = cookie(login, "es_rt")!.split(";")[0]!;
    const out = await c.post("/auth/logout").expect(204);
    expect(cookie(out, "es_at")).toMatch(/Expires=Thu, 01 Jan 1970/);
    await c.get("/me").expect(401);
    await request(t.app.getHttpServer()).post("/v1/auth/refresh").set("Cookie", rt).expect(401);
  });

  it("/me without a session is 401; a forged access token too", async () => {
    const res = await client().get("/me").expect(401);
    expect(res.body.code).toBe("UNAUTHORIZED");
    await request(t.app.getHttpServer())
      .get("/v1/me")
      .set("Cookie", "es_at=eyJhbGciOiJub25lIn0.e30.")
      .expect(401);
  });

  it("resets a password: code → token (single use) → logged out everywhere → new password works", async () => {
    const device = client();
    await signUp(device, "reset@example.com", "reset@example.com");

    const c = client();
    const sent = await c.post("/auth/password/forgot", { target: "reset@example.com" }).expect(200);
    expect(sent.body.channel).toBe("email");
    const code = await codeFor("reset@example.com");
    const { body } = await c
      .post("/auth/otp/verify", { purpose: "reset", target: "reset@example.com", code })
      .expect(200);
    await c.post("/auth/password/reset", { resetToken: body.token, password: "NewShield2026" }).expect(204);
    const reused = await c
      .post("/auth/password/reset", { resetToken: body.token, password: "Other2026xx" })
      .expect(401);
    expect(reused.body.code).toBe("TOKEN_INVALID");

    await device.post("/auth/refresh").expect(401); // old sessions revoked
    await client().post("/auth/login", { identifier: "reset@example.com", password: PASSWORD }).expect(401);
    await client()
      .post("/auth/login", { identifier: "reset@example.com", password: "NewShield2026" })
      .expect(200);
  });

  it("forgot password for an unknown account answers the same and sends nothing", async () => {
    const res = await client().post("/auth/password/forgot", { target: "ghost@example.com" }).expect(200);
    expect(res.body).toMatchObject({ sentTo: "ghost@example.com", channel: "email" });
    await new Promise((r) => setTimeout(r, 300));
    expect(MemoryInbox.lastTo("ghost@example.com")).toBeUndefined();
  });

  it("Google: creates an account, logs in again, and links to an existing verified email", async () => {
    const first = await client()
      .post("/auth/google", { idToken: "google:g-1:gio@example.com:1" })
      .expect(200);
    expect(first.body).toMatchObject({
      isNew: true,
      user: { email: "gio@example.com", hasGoogle: true, hasPassword: false, firstName: "Gio" },
    });
    const again = await client()
      .post("/auth/google", { idToken: "google:g-1:gio@example.com:1" })
      .expect(200);
    expect(again.body.isNew).toBe(false);
    expect(again.body.user.id).toBe(first.body.user.id);

    const signed = await signUp(client(), "link@example.com", "link@example.com");
    const linked = await client()
      .post("/auth/google", { idToken: "google:g-2:link@example.com:1" })
      .expect(200);
    expect(linked.body).toMatchObject({
      isNew: false,
      user: { id: signed.body.user.id, hasGoogle: true, hasPassword: true },
    });

    // An unverified Google email never takes over an existing account.
    await signUp(client(), "victim@example.com", "victim@example.com");
    const takeover = await client()
      .post("/auth/google", { idToken: "google:g-3:victim@example.com:0" })
      .expect(409);
    expect(takeover.body.code).toBe("ACCOUNT_EXISTS");
  });

  it("adds a missing mobile number at checkout with a code, saved verified; one taken by someone else is refused", async () => {
    const c = client();
    await signUp(c, "contact@example.com", "contact@example.com");
    expect((await c.get("/me").expect(200)).body).toMatchObject({
      email: "contact@example.com",
      phone: null,
    });

    const sent = await c.post("/me/contact/otp", { target: "98111 22233" }).expect(200);
    expect(sent.body).toMatchObject({ sentTo: "+919811122233", channel: "sms", resendInSec: 60 });
    const code = await codeFor("+919811122233");
    await c
      .post("/me/contact/verify", { target: "98111 22233", code: code === "000000" ? "111111" : "000000" })
      .expect(400);
    await c.post("/me/contact/otp", { target: "98111 22233" }).expect(200);
    const fresh = await codeFor("+919811122233");
    const me = await c.post("/me/contact/verify", { target: "98111 22233", code: fresh }).expect(200);
    expect(me.body).toMatchObject({
      phone: "+919811122233",
      phoneVerified: true,
      email: "contact@example.com",
    });

    // Another account can't take that number.
    const other = client();
    await signUp(other, "other-contact@example.com", "other-contact@example.com");
    const taken = await other.post("/me/contact/otp", { target: "+91 98111 22233" }).expect(409);
    expect(taken.body).toMatchObject({
      code: "ACCOUNT_EXISTS",
      message: "This mobile number is already used by another account",
    });
    await client().post("/me/contact/otp", { target: "98111 22299" }).expect(401);
  });

  it("passwordless: signs up without a password and logs in with an SMS code", async () => {
    const c = client();
    await c.post("/auth/otp/send", { purpose: "signup", target: "98444 55566" }).expect(200);
    const signupCode = await codeFor("+919844455566");
    const verify = await c
      .post("/auth/otp/verify", { purpose: "signup", target: "98444 55566", code: signupCode })
      .expect(200);
    const signed = await c
      .post("/auth/signup", { signupToken: verify.body.token, firstName: "Ravi" })
      .expect(201);
    expect(signed.body.user).toMatchObject({ phone: "+919844455566", firstName: "Ravi", hasPassword: false });

    // Log in on another device with a code.
    const other = client();
    await other.post("/auth/otp/send", { purpose: "login", target: "9844455566" }).expect(200);
    const loginCode = await codeFor("+919844455566");
    await other
      .post("/auth/login/otp", { target: "9844455566", code: loginCode === "000000" ? "111111" : "000000" })
      .expect(400);
    await other.post("/auth/otp/send", { purpose: "login", target: "9844455566" }).expect(200);
    const fresh = await codeFor("+919844455566");
    const res = await other.post("/auth/login/otp", { target: "9844455566", code: fresh }).expect(200);
    expect(res.body.user).toMatchObject({ phone: "+919844455566", firstName: "Ravi" });
    expect(cookie(res, "es_at")).toBeDefined();
    await other.get("/me").expect(200);

    // An unregistered number gets "not registered", and no code is sent.
    const unknown = await client()
      .post("/auth/otp/send", { purpose: "login", target: "9000011111" })
      .expect(404);
    expect(unknown.body).toMatchObject({ code: "ACCOUNT_NOT_FOUND" });
    expect(MemoryInbox.lastTo("+919000011111")).toBeUndefined();
  });

  it("MSG91 widget: a new number signs up (isNew), the same number logs in, checkout saves a verified number", async () => {
    const first = await client().post("/auth/msg91", { accessToken: "msg91:+919877700011" }).expect(200);
    expect(first.body).toMatchObject({ isNew: true, user: { phone: "+919877700011", phoneVerified: true } });
    expect(cookie(first, "es_at")).toBeDefined();

    const again = await client().post("/auth/msg91", { accessToken: "msg91:+919877700011" }).expect(200);
    expect(again.body).toMatchObject({ isNew: false, user: { id: first.body.user.id } });

    const c = client();
    await signUp(c, "msg91-contact@example.com", "msg91-contact@example.com");
    const me = await c.post("/me/contact/msg91", { accessToken: "msg91:+919877700022" }).expect(200);
    expect(me.body).toMatchObject({ phone: "+919877700022", phoneVerified: true });
    await client().post("/auth/msg91", { accessToken: "x" }).expect(400);
  });
});
