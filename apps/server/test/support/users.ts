import request from "supertest";
import { MemoryInbox } from "../../src/modules/notifications/providers/dev.providers";
import { type TestApp, waitFor } from "./create-test-app";

export const TEST_PASSWORD = "Shield2026!";

let ipCounter = 0;

/** A browser-like client: its own cookie jar and client IP (so per-IP limits don't collide). */
export function client(t: TestApp) {
  const agent = request.agent(t.app.getHttpServer());
  const ip = `10.${Math.floor(++ipCounter / 250)}.${ipCounter % 250}.7`;
  const withIp = <T extends request.Test>(r: T) =>
    r.set("X-Forwarded-For", ip).set("Origin", "http://localhost:3000");
  return {
    agent,
    get: (path: string) => withIp(agent.get(`/v1${path}`)),
    post: (path: string, body?: object) => withIp(agent.post(`/v1${path}`)).send(body),
    patch: (path: string, body?: object) => withIp(agent.patch(`/v1${path}`)).send(body),
    put: (path: string, body?: object) => withIp(agent.put(`/v1${path}`)).send(body),
    delete: (path: string) => withIp(agent.delete(`/v1${path}`)),
  };
}
export type Client = ReturnType<typeof client>;

/** Reads the OTP the worker delivered to `to` (needs memory providers + a running test worker). */
export async function otpFor(to: string): Promise<string> {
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
}

/** Signs up a new account (email or phone) and returns a logged-in client. */
export async function signedInClient(
  t: TestApp,
  target: string,
  extra: { firstName?: string; lastName?: string } = {},
): Promise<Client & { userId: string }> {
  const c = client(t);
  const sent = await c.post("/auth/otp/send", { purpose: "signup", target }).expect(200);
  const code = await otpFor(sent.body.sentTo);
  const { body } = await c.post("/auth/otp/verify", { purpose: "signup", target, code }).expect(200);
  const res = await c
    .post("/auth/signup", { signupToken: body.token, password: TEST_PASSWORD, ...extra })
    .expect(201);
  return Object.assign(c, { userId: res.body.user.id as string });
}
