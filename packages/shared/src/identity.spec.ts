import { initialsOf, namesFromEmail, normalizeEmail, normalizePhone } from "./identity";

describe("identity helpers", () => {
  it.each([
    ["9876543210", "+919876543210"],
    ["98765 43210", "+919876543210"],
    ["+91 98765-43210", "+919876543210"],
    ["09876543210", "+919876543210"],
    ["919876543210", "+919876543210"],
    ["+919876543210", "+919876543210"],
  ])("normalizes %s", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each(["12345", "5876543210", "+14155550142", "98765432101", "abc"])("rejects %s", (input) => {
    expect(normalizePhone(input)).toBeNull();
  });

  it("normalizes emails", () => {
    expect(normalizeEmail("  Marcus.Kade@Email.COM ")).toBe("marcus.kade@email.com");
    expect(normalizeEmail("nope@")).toBeNull();
  });

  it("prefills names from the email local part", () => {
    expect(namesFromEmail("marcus.kade@email.com")).toEqual({ firstName: "Marcus", lastName: "Kade" });
    expect(namesFromEmail("priya_rao2@x.in")).toEqual({ firstName: "Priya", lastName: "" });
    expect(namesFromEmail("12345@x.in")).toEqual({ firstName: "", lastName: "" });
  });

  it("makes initials", () => {
    expect(initialsOf("Marcus", "Kade")).toBe("MK");
    expect(initialsOf("", "")).toBe("?");
  });
});
