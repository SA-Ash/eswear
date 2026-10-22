import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestingModule } from "@nestjs/testing";
import { ContentService } from "../src/modules/content/content.service";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import { seed } from "./support/catalog";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { client, signedInClient } from "./support/users";

type Email = { to: string; subject: string; text: string };
const emailTo = (to: string) =>
  MemoryInbox.sent
    .filter((s) => s.channel === "email" && s.message.to === to)
    .map((s) => s.message as unknown as Email);

describe("T18 content, support and search", () => {
  let t: TestApp;
  let worker: TestingModule;
  let dir: string;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "eswear-content-"));
    await useTestEnv({
      EMAIL_PROVIDER: "memory",
      SMS_PROVIDER: "memory",
      WHATSAPP_PROVIDER: "memory",
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: dir,
      STORAGE_LOCAL_PUBLIC_BASE: "/v1",
      CONTACT_INBOX: "team@example.com",
    });
    t = await createTestApp();
    worker = await createTestWorker();
    await seed(t.moduleRef);
    await t.moduleRef.get(ContentService).seed();
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
    rmSync(dir, { recursive: true, force: true });
  });
  beforeEach(() => MemoryInbox.reset());

  it("search finds products by name, inseam and colour, plus tips and FAQs", async () => {
    const search = (q: string) =>
      client(t)
        .get(`/search?q=${encodeURIComponent(q)}`)
        .expect(200)
        .then((r) => r.body);

    const boxer = await search("boxer");
    expect(boxer.products.length).toBeGreaterThan(0);
    expect(boxer.products[0].slug).toBe("shield-boxer-brief");

    const five = await search("5 inch");
    expect(five.products[0].inseam).toBe(5);

    const navy = await search("navy");
    expect(navy.products.length).toBeGreaterThan(0);
    expect(navy.products[0].href).toContain("color=navy");

    const partial = await search("box");
    expect(partial.products.length).toBeGreaterThan(0);

    const pocket = await search("pocket");
    expect(pocket.tips.length + pocket.faqs.length).toBeGreaterThan(0);

    expect((await search("zzzqqq")).products).toEqual([]);
  });

  it("tips: featured first, category filter, save to My tips", async () => {
    const all = await client(t).get("/tips").expect(200);
    expect(all.body.items.length).toBeGreaterThan(3);
    expect(all.body.items[0].featured).toBe(true);
    const night = await client(t).get("/tips?category=at_night").expect(200);
    expect(night.body.items.every((x: { category: string }) => x.category === "at_night")).toBe(true);

    const u = await signedInClient(t, "tips@example.com");
    const tip = all.body.items[1];
    expect((await u.post(`/me/tips/${tip.id}/save`).expect(200)).body.saved).toBe(true);
    const mine = await u.get("/tips?saved=true").expect(200);
    expect(mine.body.items.map((x: { id: string }) => x.id)).toEqual([tip.id]);
    expect((await u.get(`/tips/${tip.slug}`).expect(200)).body.saved).toBe(true);
    await u.delete(`/me/tips/${tip.id}/save`).expect(200);
    expect((await u.get("/tips?saved=true").expect(200)).body.items).toEqual([]);
    await client(t).post(`/me/tips/${tip.id}/save`).expect(401);
  });

  it("FAQs, lab results and a downloadable lab report", async () => {
    const science = await client(t).get("/faqs?page=science").expect(200);
    expect(science.body.items.length).toBeGreaterThan(0);
    expect(science.body.items.every((f: { page: string }) => f.page === "science")).toBe(true);
    const results = await client(t).get("/lab-results").expect(200);
    expect(results.body.items.length).toBe(5);
    const reports = await client(t).get("/lab-reports").expect(200);
    expect(reports.body.items).toHaveLength(1);
    const link = await client(t).get(`/lab-reports/${reports.body.items[0].id}`).expect(200);
    expect(link.body.url).toBeTruthy();
  });

  it("contact: stores the message, emails the sender and the team; honeypot dropped", async () => {
    const body = {
      firstName: "Asha",
      lastName: "Rao",
      email: "asha@example.com",
      message: "Do you ship to Pune? Need three pairs.",
    };
    await client(t).post("/contact", body).expect(200, { received: true });
    await waitFor(() => emailTo("asha@example.com").length > 0 && emailTo("team@example.com").length > 0);
    expect(emailTo("team@example.com")[0]!.subject).toContain("Asha Rao");
    expect(emailTo("team@example.com")[0]!.text).toContain("Pune");

    MemoryInbox.reset();
    await client(t)
      .post("/contact", { ...body, email: "bot@example.com", website: "http://spam" })
      .expect(200, { received: true });
    await new Promise((r) => setTimeout(r, 300));
    expect(emailTo("bot@example.com")).toEqual([]);

    await client(t)
      .post("/contact", { ...body, email: "nope" })
      .expect(400);
  });

  it("newsletter: double opt-in, confirm, unsubscribe", async () => {
    await client(t).post("/newsletter", { email: "News@Example.com" }).expect(200, { pending: true });
    await waitFor(() => emailTo("news@example.com").length > 0);
    const token = /confirm=([\w-]+)/.exec(emailTo("news@example.com")[0]!.text)![1];

    await client(t)
      .post("/newsletter/confirm", { token })
      .expect(200, { email: "news@example.com", subscribed: true });
    // Already confirmed: same answer, no second email.
    MemoryInbox.reset();
    await client(t).post("/newsletter", { email: "news@example.com" }).expect(200, { pending: true });
    await new Promise((r) => setTimeout(r, 300));
    expect(emailTo("news@example.com")).toEqual([]);

    await client(t)
      .post("/newsletter/unsubscribe", { token })
      .expect(200, { email: "news@example.com", subscribed: false });
    await client(t)
      .post("/newsletter/confirm", { token: "x".repeat(20) })
      .expect(404);
  });
});
