import { getModelToken } from "@nestjs/mongoose";
import type { TestingModule } from "@nestjs/testing";
import type { Model } from "mongoose";
import { NotificationLogDoc } from "../src/modules/notifications/notification-log.schema";
import { NotificationsService } from "../src/modules/notifications/notifications.service";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { createTestWorker, useTestEnv, waitFor } from "./support/create-test-app";
import { type CapturedMail, startSmtpSink } from "./support/smtp-sink";

describe("T05 notifications", () => {
  let worker: TestingModule;
  let smtp: Awaited<ReturnType<typeof startSmtpSink>>;
  const data = { code: "482917", expiresInMinutes: 10 };

  const logs = () => worker.get<Model<NotificationLogDoc>>(getModelToken(NotificationLogDoc.name));
  const send = (...args: Parameters<NotificationsService["send"]>) =>
    worker.get(NotificationsService).send(...args);
  const mailTo = (to: string) => () => smtp.mails.find((m: CapturedMail) => m.to.includes(to));

  beforeAll(async () => {
    smtp = await startSmtpSink();
    await useTestEnv({
      EMAIL_PROVIDER: "smtp",
      SMTP_URL: smtp.url,
      SMS_PROVIDER: "memory",
      WHATSAPP_PROVIDER: "memory",
    });
    worker = await createTestWorker();
  });
  afterAll(async () => {
    await worker.close();
    await smtp.close();
  });
  beforeEach(() => MemoryInbox.reset());

  it("delivers an OTP email over SMTP (Mailpit in dev) and logs it", async () => {
    await send({
      to: { email: "marcus@example.com" },
      template: "otp.signup",
      channels: ["email"],
      data,
      critical: true,
    });
    await waitFor(() => !!mailTo("marcus@example.com")());
    const mail = mailTo("marcus@example.com")()!;
    expect(mail.raw).toMatch(/Subject: 482917 is your SWEAR code/);
    expect(mail.raw).toContain("482917");
    await waitFor(
      async () => (await logs().countDocuments({ to: "marcus@example.com", status: "sent" })) === 1,
    );
    const entry = await logs().findOne({ to: "marcus@example.com" }).lean();
    expect(entry).toMatchObject({ channel: "email", template: "otp.signup", provider: "smtp", attempt: 1 });
  });

  it("delivers an OTP SMS with the DLT template variables", async () => {
    await send({
      to: { phone: "+919876543210" },
      template: "otp.signup",
      channels: ["sms"],
      data,
      critical: true,
    });
    await waitFor(() => MemoryInbox.sent.some((s) => s.channel === "sms"));
    const sms = MemoryInbox.lastTo("+919876543210");
    expect(sms).toMatchObject({ channel: "sms", message: { vars: { otp: "482917" } } });
  });

  it("retries a failing provider and logs every attempt", async () => {
    MemoryInbox.failNext.sms = 1;
    MemoryInbox.failNext.whatsapp = 1; // both channels fail on the first attempt
    await send({
      to: { phone: "+919811111111" },
      template: "otp.reset",
      channels: ["sms"],
      data,
      critical: true,
    });
    await waitFor(
      async () => (await logs().countDocuments({ to: "+919811111111", status: "sent" })) === 1,
      15_000,
    );
    const attempts = await logs().find({ to: "+919811111111" }).sort({ createdAt: 1 }).lean();
    expect(attempts.map((a) => `${a.attempt}:${a.channel}:${a.status}`)).toEqual([
      "1:sms:failed",
      "1:whatsapp:failed",
      "2:sms:sent",
    ]);
  });

  it("falls back from SMS to WhatsApp immediately for OTPs", async () => {
    MemoryInbox.failNext.sms = 1;
    await send({
      to: { phone: "+919822222222" },
      template: "otp.signup",
      channels: ["sms"],
      data,
      critical: true,
    });
    await waitFor(() =>
      MemoryInbox.sent.some((s) => s.channel === "whatsapp" && s.message.to === "+919822222222"),
    );
    const wa = MemoryInbox.lastTo("+919822222222");
    expect(wa).toMatchObject({ channel: "whatsapp", message: { template: "otp_code", params: ["482917"] } });
    const attempts = await logs().find({ to: "+919822222222" }).sort({ createdAt: 1 }).lean();
    expect(attempts.map((a) => `${a.attempt}:${a.channel}:${a.status}`)).toEqual([
      "1:sms:failed",
      "1:whatsapp:sent",
    ]);
  });

  it("refuses a send with no address for the channel", async () => {
    await expect(send({ to: {}, template: "otp.signup", channels: ["email"], data })).rejects.toThrow(
      /No email/,
    );
  });
});
