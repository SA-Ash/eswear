import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestingModule } from "@nestjs/testing";
import { Staff } from "../src/modules/admin/staff.schema";
import { StaffService } from "../src/modules/admin/staff.service";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { model, seed } from "./support/catalog";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { client, type Client } from "./support/users";

const emails = (to: string, subject: RegExp) =>
  MemoryInbox.sent.filter(
    (s) =>
      s.channel === "email" &&
      s.message.to === to &&
      subject.test((s.message as { subject?: string }).subject ?? ""),
  );

/** The token from the newest application link emailed to `to`. */
async function applyLinkFor(to: string): Promise<string> {
  const find = () =>
    MemoryInbox.sent
      .filter((s) => s.channel === "email" && s.message.to === to)
      .map(
        (s) =>
          /\/admin\/apply\/continue\?token=([\w-]+)/.exec((s.message as { text?: string }).text ?? "")?.[1],
      )
      .filter(Boolean)
      .at(-1);
  await waitFor(() => !!find());
  const token = find()!;
  MemoryInbox.sent = MemoryInbox.sent.filter(
    (s) => !(s.message.to === to && /apply\/continue/.test((s.message as { text?: string }).text ?? "")),
  );
  return token;
}

describe("admin portal: applying for a sales account", () => {
  let t: TestApp;
  let worker: TestingModule;
  const staff: Record<string, Client> = {};

  async function account(email: string, role: "sales" | "admin" | "super_admin") {
    await t.moduleRef
      .get(StaffService)
      .create({ email, name: role, role, password: `${role}-pass-123`, temporary: false });
    await model<Staff>(t.moduleRef, Staff.name).updateOne(
      { email },
      { $set: { emailVerifiedAt: new Date() } },
    );
    const c = client(t);
    expect(
      (await c.post("/admin/auth/login", { email, password: `${role}-pass-123` }).expect(200)).body.signedIn,
    ).toBe(true);
    staff[role] = c;
  }

  const form = (over: Record<string, unknown> = {}) => ({
    name: "Priya Sharma",
    email: "priya@example.com",
    phone: "9876543210",
    about: "I've done retail sales for 3 years.",
    password: "priya-pass-123",
    confirmPassword: "priya-pass-123",
    ...over,
  });

  async function upload(
    c: Client,
    type: "id_proof" | "address_proof" | "other",
    body: Buffer,
    contentType: string,
  ) {
    const pre = (
      await c.post("/admin/auth/apply/documents/presign", { contentType, size: body.length }).expect(200)
    ).body;
    await c.agent.put(pre.uploadUrl).set("Content-Type", contentType).send(body).expect(200);
    return (
      await c.post("/admin/auth/apply/documents", { key: pre.key, type, fileName: `${type}.pdf` }).expect(200)
    ).body;
  }

  beforeAll(async () => {
    await useTestEnv({
      EMAIL_PROVIDER: "memory",
      SMS_PROVIDER: "memory",
      WHATSAPP_PROVIDER: "memory",
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: mkdtempSync(join(tmpdir(), "eswear-applications-")),
      STORAGE_LOCAL_PUBLIC_BASE: "/v1",
    });
    t = await createTestApp();
    worker = await createTestWorker();
    await seed(t.moduleRef);
    await account("sales@eswear.test", "sales");
    await account("admin@eswear.test", "admin");
    await account("super@eswear.test", "super_admin");
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
  });

  it("apply → verify email → documents → submit → admin approves → signs in with the chosen password", async () => {
    const applicant = client(t);
    await applicant.post("/admin/auth/apply", form({ confirmPassword: "different-pass" })).expect(400);
    await applicant.post("/admin/auth/apply", form()).expect(202);
    // No account yet: the chosen password doesn't sign in.
    await client(t)
      .post("/admin/auth/login", { email: "priya@example.com", password: "priya-pass-123" })
      .expect(401);
    // Nothing to do without the emailed link.
    await applicant.get("/admin/auth/apply/me").expect(401);

    const opened = (
      await applicant
        .post("/admin/auth/apply/link", { token: await applyLinkFor("priya@example.com") })
        .expect(200)
    ).body;
    expect(opened).toMatchObject({ email: "priya@example.com", status: "documents", documents: [] });

    // Submitting needs an ID proof; bad files are refused.
    await applicant.post("/admin/auth/apply/submit").expect(400);
    await applicant
      .post("/admin/auth/apply/documents/presign", { contentType: "text/html", size: 10 })
      .expect(400);
    await applicant
      .post("/admin/auth/apply/documents/presign", { contentType: "application/pdf", size: 50 * 1024 * 1024 })
      .expect(400);
    const pdf = Buffer.from("%PDF-1.4\n% test document\n");
    const other = await upload(applicant, "other", pdf, "application/pdf");
    expect(other.documents).toHaveLength(1);
    await applicant.post("/admin/auth/apply/submit").expect(400); // still no ID proof
    await applicant.delete(`/admin/auth/apply/documents/${other.documents[0].id}`).expect(200);
    const withId = await upload(applicant, "id_proof", pdf, "application/pdf");
    expect(withId.documents.map((d: { type: string }) => d.type)).toEqual(["id_proof"]);

    // Another browser can't touch it; nor can a forged key.
    await client(t).post("/admin/auth/apply/submit").expect(401);
    await applicant
      .post("/admin/auth/apply/documents", {
        key: "staff-applications/000000000000000000000000/x.pdf",
        type: "other",
      })
      .expect(400);

    const submitted = (await applicant.post("/admin/auth/apply/submit").expect(200)).body;
    expect(submitted.status).toBe("pending");
    await applicant
      .post("/admin/auth/apply/documents/presign", { contentType: "application/pdf", size: 10 })
      .expect(409);
    // Reviewers are emailed (admins and super admins, not sales).
    await waitFor(() => emails("admin@eswear.test", /applied for a sales account/).length === 1);
    await waitFor(() => emails("super@eswear.test", /applied for a sales account/).length === 1);
    expect(emails("sales@eswear.test", /applied for a sales account/)).toHaveLength(0);

    // Review: sales can't; admins can.
    await staff.sales!.get("/admin/applications").expect(403);
    expect((await staff.admin!.get("/admin/auth/me").expect(200)).body.pendingApplications).toBe(1);
    const list = (await staff.admin!.get("/admin/applications").expect(200)).body.items;
    const app = list.find((a: { email: string }) => a.email === "priya@example.com");
    expect(app).toMatchObject({
      name: "Priya Sharma",
      phone: "9876543210",
      role: "sales",
      emailVerified: true,
    });
    expect(JSON.stringify(app)).not.toMatch(/passwordHash|staff-applications\//);
    const doc = await staff
      .admin!.get(`/admin/applications/${app.id}/documents/${app.documents[0].id}`)
      .expect(200);
    expect(doc.headers["content-type"]).toMatch(/application\/pdf/);
    expect(doc.headers["cache-control"]).toMatch(/no-store/);
    await staff.sales!.get(`/admin/applications/${app.id}/documents/${app.documents[0].id}`).expect(403);
    await client(t).get(`/admin/applications/${app.id}/documents/${app.documents[0].id}`).expect(401);

    const approved = (await staff.admin!.post(`/admin/applications/${app.id}/approve`).expect(200)).body;
    expect(approved.status).toBe("approved");
    await staff.admin!.post(`/admin/applications/${app.id}/approve`).expect(409);
    await waitFor(() => emails("priya@example.com", /sales account is ready/).length === 1);

    // A Sales account, straight in with the password chosen at application.
    const me = client(t);
    const login = (
      await me
        .post("/admin/auth/login", { email: "priya@example.com", password: "priya-pass-123" })
        .expect(200)
    ).body;
    expect(login).toMatchObject({ signedIn: true, role: "sales" });
    await me.get("/admin/queries").expect(200);
    await me.get("/admin/products").expect(403);
  });

  it("declined: the applicant hears why; nobody gets an account; they can apply again", async () => {
    const applicant = client(t);
    await applicant
      .post("/admin/auth/apply", form({ email: "ravi@example.com", name: "Ravi K" }))
      .expect(202);
    await applicant
      .post("/admin/auth/apply/link", { token: await applyLinkFor("ravi@example.com") })
      .expect(200);
    await upload(applicant, "id_proof", Buffer.from("%PDF-1.4\n"), "application/pdf");
    await applicant.post("/admin/auth/apply/submit").expect(200);
    const app = (await staff.super_admin!.get("/admin/applications").expect(200)).body.items.find(
      (a: { email: string }) => a.email === "ravi@example.com",
    );
    await staff.super_admin!.post(`/admin/applications/${app.id}/decline`, { reason: "x" }).expect(400);
    const declined = (
      await staff
        .super_admin!.post(`/admin/applications/${app.id}/decline`, { reason: "The ID proof is unreadable" })
        .expect(200)
    ).body;
    expect(declined).toMatchObject({ status: "declined", declineReason: "The ID proof is unreadable" });
    await waitFor(() => emails("ravi@example.com", /Your SWEAR application/).length === 1);
    await client(t)
      .post("/admin/auth/login", { email: "ravi@example.com", password: "priya-pass-123" })
      .expect(401);
    // A fresh application is possible after a decline.
    await client(t)
      .post("/admin/auth/apply", form({ email: "ravi@example.com", name: "Ravi K" }))
      .expect(202);
    await applyLinkFor("ravi@example.com");
  });

  it("no enumeration, no taking over staff emails, links work once", async () => {
    // A staff email: same reply, no email sent.
    await client(t)
      .post("/admin/auth/apply", form({ email: "admin@eswear.test" }))
      .expect(202);
    await new Promise((r) => setTimeout(r, 400));
    expect(
      MemoryInbox.sent.filter(
        (s) =>
          s.message.to === "admin@eswear.test" &&
          /apply\/continue/.test((s.message as { text?: string }).text ?? ""),
      ),
    ).toHaveLength(0);

    await client(t)
      .post("/admin/auth/apply", form({ email: "once@example.com" }))
      .expect(202);
    const token = await applyLinkFor("once@example.com");
    await client(t).post("/admin/auth/apply/link", { token }).expect(200);
    await client(t).post("/admin/auth/apply/link", { token }).expect(400);
  });
});
