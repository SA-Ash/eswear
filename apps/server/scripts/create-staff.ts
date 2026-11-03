/**
 * Admin portal accounts (staff log in at /admin with email + password).
 *
 *   pnpm --filter @eswear/server staff:create -- --email ops@eswear.in --name "Ops" --role admin
 *   pnpm --filter @eswear/server staff:create -- --email owner@eswear.in --name "Owner" --role super_admin
 *   pnpm --filter @eswear/server staff:create -- --list
 *
 * An invite link is emailed: the person confirms their address and chooses a
 * password (with confirmation). --print-link also prints it (only if email can't reach them).
 * On the server: docker compose run --rm api node dist/scripts/create-staff.js --email … --role …
 */
import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { loadDotenv } from "../src/config/load-dotenv";
import { CoreModule } from "../src/core.module";
import { STAFF_ROLES, type StaffRole } from "../src/modules/admin/staff.schema";
import { StaffService } from "../src/modules/admin/staff.service";

const arg = (flag: string) => {
  const i = process.argv.indexOf(`--${flag}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  loadDotenv();
  const app = await NestFactory.createApplicationContext(CoreModule, { logger: ["warn", "error"] });
  try {
    const staff = app.get(StaffService);
    if (process.argv.includes("--list")) {
      for (const s of await staff.list())
        console.warn(`${s.role.padEnd(12)} ${s.active ? "active  " : "inactive"} ${s.email}  (${s.name})`);
      return;
    }
    const email = arg("email");
    const role = arg("role") as StaffRole | undefined;
    if (!email || !role || !STAFF_ROLES.includes(role)) {
      console.error("Usage: --email <email> --name <name> --role admin|super_admin [--password <pw>]");
      process.exitCode = 1;
      return;
    }
    const { staff: s, inviteUrl } = await staff.create({
      email,
      name: arg("name") ?? email.split("@")[0]!,
      role,
      password: arg("password"),
    });
    console.warn(`Created ${s.role} ${s.email}`);
    if (inviteUrl) {
      console.warn(`Invite emailed to ${s.email}: they open it, confirm the address and choose a password.`);
      // Only if email isn't reaching them: hand this to the person yourself (works once, 3 days).
      if (process.argv.includes("--print-link")) console.warn(`Invite link: ${inviteUrl}`);
    }
  } finally {
    await app.close();
  }
}

void main();
