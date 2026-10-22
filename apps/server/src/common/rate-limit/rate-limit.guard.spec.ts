import type { Request } from "express";
import { rateLimitSubject } from "./rate-limit.guard";

const req = (over: Partial<Request & { user?: { id: string } }> = {}) =>
  ({ ip: "1.2.3.4", body: {}, ...over }) as Request & { user?: { id: string } };

describe("rateLimitSubject", () => {
  it("counts by IP", () => {
    expect(rateLimitSubject({ key: "ip", limit: 1, windowSec: 1 }, req())).toBe("ip:1.2.3.4");
  });

  it("counts by user, falling back to IP when signed out", () => {
    const rule = { key: "user", limit: 1, windowSec: 1 } as const;
    expect(rateLimitSubject(rule, req({ user: { id: "u1" } }))).toBe("user:u1");
    expect(rateLimitSubject(rule, req())).toBe("ip:1.2.3.4");
  });

  it("counts by a normalised body field", () => {
    const rule = { key: "body.email", limit: 1, windowSec: 1 } as const;
    expect(rateLimitSubject(rule, req({ body: { email: " Marcus@Email.com " } }))).toBe(
      "email:marcus@email.com",
    );
    expect(rateLimitSubject(rule, req({ body: {} }))).toBe("ip:1.2.3.4");
  });
});
