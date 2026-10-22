import { createHmac } from "node:crypto";
import { verifyHmacSha256 } from "./raw-body";

describe("verifyHmacSha256", () => {
  const body = Buffer.from('{"event":"payment.captured"}');
  const sig = createHmac("sha256", "s3cret").update(body).digest("hex");

  it("accepts the right signature", () => {
    expect(verifyHmacSha256(body, sig, "s3cret")).toBe(true);
  });

  it("rejects a wrong secret, tampered body or missing signature", () => {
    expect(verifyHmacSha256(body, sig, "other")).toBe(false);
    expect(verifyHmacSha256(Buffer.from('{"event":"x"}'), sig, "s3cret")).toBe(false);
    expect(verifyHmacSha256(body, undefined, "s3cret")).toBe(false);
    expect(verifyHmacSha256(body, "short", "s3cret")).toBe(false);
  });
});
