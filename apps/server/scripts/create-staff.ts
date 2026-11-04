/**
 * Admin portal accounts (staff log in at /admin with email + password).
 *
 *   pnpm --filter @eswear/server staff:create -- --email ops@eswear.in --name "Ops" --role admin
 *   pnpm --filter @eswear/server staff:create -- --email owner@eswear.in --name "Owner" --role super_admin
 *   pnpm --filter @eswear/server staff:create -- --list
 *   pnpm --filter @eswear/server staff:create -- --reset --email ops@eswear.in   # new temporary password
 *
 * Prints a TEMPORARY password (or uses --password). Signing in with it emails
 * the person a link to verify their email and set their own password (typed twice);
 * the temporary one stops working then.
 * On the server: docker compose exec api node dist/scripts/create-staff.js --email … --role …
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
    const email = arg("email")?.trim().toLowerCase();
    if (email && process.argv.includes("--reset")) {
      const target = (await staff.list()).find((x) => x.email === email);
      if (!target) throw new Error(`No staff account ${email}`);
      const r = await staff.resetPassword(target.id, arg("password"));
      console.warn(`${r.email}: new temporary password ${r.temporaryPassword}`);
      console.warn("Signing in with it emails them a link to verify the email and set their own password.");
      return;
    }
    const role = arg("role") as StaffRole | undefined;
    if (!email || !role || !STAFF_ROLES.includes(role)) {
      console.error("Usage: --email <email> --name <name> --role admin|super_admin [--password <pw>]");
      process.exitCode = 1;
      return;
    }
    const { staff: s, temporaryPassword } = await staff.create({
      email,
      name: arg("name") ?? email.split("@")[0]!,
      role,
      password: arg("password"),
    });
    console.warn(`Created ${s.role} ${s.email}, temporary password: ${temporaryPassword}`);
    console.warn("Signing in with it emails them a link to verify the email and set their own password.");
  } finally {
    await app.close();
  }
}

void main();
