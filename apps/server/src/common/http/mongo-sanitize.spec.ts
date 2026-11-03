import { sanitizeInput } from "./mongo-sanitize";

describe("sanitizeInput", () => {
  it("drops $-operators, dotted paths and prototype keys at any depth", () => {
    const input = {
      email: { $ne: null },
      password: "x",
      "profile.role": "super_admin",
      nested: [{ ok: 1, $where: "sleep(1000)" }, "plain"],
      deep: { a: { $gt: "" }, b: 2 },
      ["__proto__"]: { polluted: true },
    };
    const r = sanitizeInput(JSON.parse(JSON.stringify(input)));
    expect(r.value).toEqual({
      email: {},
      password: "x",
      nested: [{ ok: 1 }, "plain"],
      deep: { a: {}, b: 2 },
    });
    expect(r.removed).toBe(5);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("leaves normal input and scalars alone", () => {
    const body = { email: "a@b.in", items: [{ sku: "SBB-5-BLK-M", qty: 2 }], note: "₹899 $5 off" };
    expect(sanitizeInput(body)).toEqual({ value: body, removed: 0 });
    expect(sanitizeInput("x")).toEqual({ value: "x", removed: 0 });
    expect(sanitizeInput(null)).toEqual({ value: null, removed: 0 });
  });
});
