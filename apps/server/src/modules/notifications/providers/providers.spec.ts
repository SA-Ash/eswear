import { Msg91SmsProvider, Msg91WhatsAppProvider } from "./msg91.providers";
import { maskPhone, ProviderError } from "./providers";
import { ResendEmailProvider } from "./resend-email.provider";

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("notification providers", () => {
  it("masks phones for logs", () => {
    expect(maskPhone("+919876543210")).toBe("+91•••••43210");
  });

  describe("Resend", () => {
    it("posts the email and returns the id", async () => {
      const fetchMock = jest.fn().mockResolvedValue(jsonResponse(200, { id: "re_123" }));
      const provider = new ResendEmailProvider("key", "ØSwear <hello@eswear.in>", fetchMock);
      await expect(
        provider.send({ to: "a@b.in", subject: "S", html: "<p>h</p>", text: "t" }),
      ).resolves.toEqual({
        providerRef: "re_123",
      });
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.resend.com/emails");
      expect(init.headers.Authorization).toBe("Bearer key");
      expect(JSON.parse(init.body)).toEqual({
        from: "ØSwear <hello@eswear.in>",
        to: ["a@b.in"],
        subject: "S",
        html: "<p>h</p>",
        text: "t",
      });
    });

    it("marks 4xx as permanent and 5xx/429 as retryable", async () => {
      const bad = new ResendEmailProvider(
        "k",
        "f",
        jest.fn().mockResolvedValue(jsonResponse(422, { message: "Invalid to" })),
      );
      await expect(bad.send({ to: "x", subject: "", html: "", text: "" })).rejects.toMatchObject({
        retryable: false,
      });
      const down = new ResendEmailProvider("k", "f", jest.fn().mockResolvedValue(jsonResponse(503, {})));
      await expect(down.send({ to: "x", subject: "", html: "", text: "" })).rejects.toMatchObject({
        retryable: true,
      });
    });
  });

  describe("MSG91", () => {
    it("sends a DLT flow SMS with digits-only numbers and template vars", async () => {
      const fetchMock = jest.fn().mockResolvedValue(jsonResponse(200, { type: "success", message: "req_1" }));
      const provider = new Msg91SmsProvider("authkey", fetchMock);
      await provider.send({ to: "+919876543210", text: "…", templateId: "tmpl_1", vars: { otp: "482917" } });
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://control.msg91.com/api/v5/flow");
      expect(init.headers.authkey).toBe("authkey");
      expect(JSON.parse(init.body)).toEqual({
        template_id: "tmpl_1",
        short_url: "0",
        recipients: [{ mobiles: "919876543210", otp: "482917" }],
      });
    });

    it("refuses an SMS without a DLT template id (permanent)", async () => {
      const provider = new Msg91SmsProvider("k", jest.fn());
      await expect(provider.send({ to: "+919876543210", text: "", vars: {} })).rejects.toBeInstanceOf(
        ProviderError,
      );
    });

    it("treats an MSG91 `type: error` body as a failure", async () => {
      const provider = new Msg91SmsProvider(
        "k",
        jest.fn().mockResolvedValue(jsonResponse(200, { type: "error", message: "Invalid authkey" })),
      );
      await expect(
        provider.send({ to: "+919876543210", text: "", templateId: "t", vars: {} }),
      ).rejects.toThrow(/Invalid authkey/);
    });

    it("sends a WhatsApp template with numbered body params", async () => {
      const fetchMock = jest
        .fn()
        .mockResolvedValue(jsonResponse(200, { type: "success", request_id: "wa_1" }));
      const provider = new Msg91WhatsAppProvider("k", "919000000000", fetchMock);
      await expect(
        provider.send({
          to: "+919876543210",
          text: "",
          template: "otp_code",
          language: "en",
          params: ["482917"],
        }),
      ).resolves.toEqual({ providerRef: "wa_1" });
      const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(payload.integrated_number).toBe("919000000000");
      expect(payload.payload.template.name).toBe("otp_code");
      expect(payload.payload.template.to_and_components).toEqual([
        { to: ["919876543210"], components: { body_1: { type: "text", value: "482917" } } },
      ]);
    });
  });
});
