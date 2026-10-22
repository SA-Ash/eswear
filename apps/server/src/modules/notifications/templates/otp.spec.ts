import { TEMPLATES } from ".";

describe("OTP templates", () => {
  const data = { code: "482917", expiresInMinutes: 10 };

  it("renders email, SMS and WhatsApp versions", () => {
    const t = TEMPLATES["otp.signup"];
    const email = t.email!(data);
    expect(email.subject).toBe("482917 is your SWEAR code");
    expect(email.html).toContain("482917");
    expect(email.text).toContain("expires in 10 minutes");
    expect(t.sms!.vars(data)).toEqual({ otp: "482917" });
    expect(t.whatsapp!.params(data)).toEqual(["482917"]);
    expect(t.smsFallback).toBe("whatsapp");
    expect(t.category).toBe("transactional");
  });

  it("words the reset code differently", () => {
    expect(TEMPLATES["otp.reset"].email!(data).text).toContain("reset your password");
  });
});
