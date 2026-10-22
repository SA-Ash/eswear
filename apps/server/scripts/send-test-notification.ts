/**
 * Sends a test OTP through the real pipeline (queue → worker → providers)
 * and prints the notification_log entries. Uses the providers in your .env
 * (locally: Mailpit for email, console for SMS/WhatsApp).
 *
 *   pnpm --filter @eswear/server notify:test -- --email you@example.com --phone +919876543210
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { getModelToken } from "@nestjs/mongoose";
import type { Model } from "mongoose";
import { loadDotenv } from "../src/config/load-dotenv";
import { NotificationLogDoc } from "../src/modules/notifications/notification-log.schema";
import type { Channel } from "../src/modules/notifications/notification.types";
import { NotificationsService } from "../src/modules/notifications/notifications.service";
import { WorkerModule } from "../src/worker.module";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

async function main() {
  loadDotenv();
  const email = arg("email");
  const phone = arg("phone");
  if (!email && !phone) throw new Error("Pass --email and/or --phone (E.164, e.g. +919876543210)");

  const app = await NestFactory.createApplicationContext(WorkerModule, { logger: ["log", "warn", "error"] });
  await app.init();
  const since = new Date();
  const channels: Channel[] = [...(email ? (["email"] as const) : []), ...(phone ? (["sms"] as const) : [])];
  const code = String(Math.floor(100000 + Math.random() * 900000));
  await app.get(NotificationsService).send({
    to: { email, phone },
    template: "otp.signup",
    channels,
    data: { code, expiresInMinutes: 10 },
    critical: true,
  });
  console.warn(`Queued otp.signup (${code}) on ${channels.join(", ")}; waiting for delivery…`);

  const log = app.get<Model<NotificationLogDoc>>(getModelToken(NotificationLogDoc.name));
  const until = Date.now() + 30_000;
  let entries: NotificationLogDoc[] = [];
  while (Date.now() < until) {
    entries = await log
      .find({ createdAt: { $gte: since }, template: "otp.signup" })
      .sort({ createdAt: 1 })
      .lean();
    if (entries.filter((e) => e.status === "sent").length >= channels.length) break;
    await new Promise((r) => setTimeout(r, 300));
  }
  for (const e of entries) {
    console.warn(
      `  ${e.channel.padEnd(8)} ${e.status.padEnd(6)} via ${e.provider} → ${e.to}${e.error ? ` (${e.error})` : ""}`,
    );
  }
  await app.close();
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
