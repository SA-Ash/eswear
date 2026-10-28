import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestingModule } from "@nestjs/testing";
import sharp from "sharp";
import { AddressesService } from "../src/modules/users/addresses.service";
import { MemoryInbox } from "../src/modules/notifications/providers/dev.providers";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { client, type Client, signedInClient, TEST_PASSWORD } from "./support/users";

const ADDRESS = {
  label: "home",
  name: "Marcus Kade",
  phone: "98765 43210",
  line1: "FNO 303, Fortune Greenview",
  line2: "Military Dairy Farm Rd",
  city: "Hyderabad",
  state: "Telangana",
  pin: "500010",
};

describe("T07 users, addresses, uploads", () => {
  let t: TestApp;
  let worker: TestingModule;
  let uploadsDir: string;
  let n = 0;
  const newUser = (extra?: object) => signedInClient(t, `user${++n}@example.com`, extra);

  beforeAll(async () => {
    uploadsDir = mkdtempSync(join(tmpdir(), "eswear-uploads-"));
    await useTestEnv({
      EMAIL_PROVIDER: "memory",
      SMS_PROVIDER: "memory",
      WHATSAPP_PROVIDER: "memory",
      STORAGE_DRIVER: "local",
      STORAGE_LOCAL_DIR: uploadsDir,
      STORAGE_LOCAL_PUBLIC_BASE: "/v1",
    });
    worker = await createTestWorker();
    t = await createTestApp();
  });
  afterAll(async () => {
    await t.close();
    await worker.close();
    rmSync(uploadsDir, { recursive: true, force: true });
  });
  beforeEach(() => MemoryInbox.reset());

  describe("profile, fit, preferences", () => {
    it("starts with defaults", async () => {
      const c = await newUser();
      const { body } = await c.get("/me").expect(200);
      expect(body).toMatchObject({
        fit: { size: null, inseam: null, phoneCarry: null },
        notificationPrefs: { refillReminders: true, backInStock: true, journal: false },
        dob: null,
        avatarUrl: null,
        storeCreditPaise: 0,
      });
      expect(new Date(body.createdAt).getTime()).toBeGreaterThan(Date.now() - 60_000);
    });

    it("edits name and date of birth, and validates them", async () => {
      const c = await newUser();
      const res = await c
        .patch("/me/profile", { firstName: " Marcus ", lastName: "Kade", dob: "1990-03-14" })
        .expect(200);
      expect(res.body).toMatchObject({
        firstName: "Marcus",
        lastName: "Kade",
        initials: "MK",
        dob: "1990-03-14",
      });
      await c.patch("/me/profile", { dob: "1990-02-30" }).expect(400);
      await c.patch("/me/profile", { firstName: "" }).expect(400);
      const cleared = await c.patch("/me/profile", { dob: null }).expect(200);
      expect(cleared.body.dob).toBeNull();
    });

    it("lets a phone sign-up add an email, but not take someone else's or change a verified one", async () => {
      const phoneUser = await signedInClient(t, "9811100001");
      const added = await phoneUser.patch("/me/profile", { email: "Phone.User@Example.com" }).expect(200);
      expect(added.body).toMatchObject({ email: "phone.user@example.com", emailVerified: false });

      const other = await newUser();
      const taken = await signedInClient(t, "9811100002");
      const myEmail = (await other.get("/me")).body.email;
      const conflict = await taken.patch("/me/profile", { email: myEmail }).expect(409);
      expect(conflict.body.fields).toHaveProperty("email");

      const verified = await other.patch("/me/profile", { email: "new@example.com" }).expect(400);
      expect(verified.body.fields).toHaveProperty("email");
    });

    it("saves fit preferences; null clears a field", async () => {
      const c = await newUser();
      const res = await c.patch("/me/fit", { size: "L", inseam: 5, phoneCarry: "right_front" }).expect(200);
      expect(res.body.fit).toEqual({ size: "L", inseam: 5, phoneCarry: "right_front" });
      const partial = await c.patch("/me/fit", { inseam: null }).expect(200);
      expect(partial.body.fit).toEqual({ size: "L", inseam: null, phoneCarry: "right_front" });
      await c.patch("/me/fit", { inseam: 4 }).expect(400);
      await c.patch("/me/fit", { size: "XXXL" }).expect(400);
    });

    it("saves notification preferences", async () => {
      const c = await newUser();
      const res = await c.patch("/me/notification-prefs", { journal: true, backInStock: false }).expect(200);
      expect(res.body.notificationPrefs).toEqual({
        refillReminders: true,
        backInStock: false,
        journal: true,
      });
    });

    it("needs a session", async () => {
      await client(t).patch("/me/fit", { size: "M" }).expect(401);
      await client(t).get("/me/addresses").expect(401);
    });
  });

  describe("change password", () => {
    it("checks the current password, logs out other devices and keeps this one", async () => {
      const email = `pw${++n}@example.com`;
      const c = await signedInClient(t, email);
      const otherDevice = client(t);
      await otherDevice.post("/auth/login", { identifier: email, password: TEST_PASSWORD }).expect(200);

      const wrong = await c
        .post("/me/password", { currentPassword: "Nope2026!", newPassword: "NewShield2026" })
        .expect(400);
      expect(wrong.body.fields).toHaveProperty("currentPassword");
      await c.post("/me/password", { currentPassword: TEST_PASSWORD, newPassword: "short" }).expect(400);

      await c
        .post("/me/password", { currentPassword: TEST_PASSWORD, newPassword: "NewShield2026" })
        .expect(204);
      await c.get("/me").expect(200);
      await c.post("/auth/refresh").expect(204); // this device got a fresh session
      await otherDevice.post("/auth/refresh").expect(401);
      await client(t).post("/auth/login", { identifier: email, password: "NewShield2026" }).expect(200);
      await client(t).post("/auth/login", { identifier: email, password: TEST_PASSWORD }).expect(401);
    });
  });

  describe("addresses", () => {
    it("makes the first address the default and switches the default on request", async () => {
      const c = await newUser();
      const first = await c.post("/me/addresses", ADDRESS).expect(201);
      expect(first.body).toMatchObject({
        isDefault: true,
        phone: "+919876543210",
        label: "home",
        location: null,
      });

      const work = await c
        .post("/me/addresses", {
          ...ADDRESS,
          label: "work",
          line1: "WeWork, Raheja Mindspace",
          isDefault: true,
          location: { lat: 17.44, lng: 78.38 },
          placeId: "ChIJ-x",
        })
        .expect(201);
      const list = await c.get("/me/addresses").expect(200);
      expect(list.body.items.map((a: { id: string; isDefault: boolean }) => [a.id, a.isDefault])).toEqual([
        [work.body.id, true],
        [first.body.id, false],
      ]);

      await c.post(`/me/addresses/${first.body.id}/default`).expect(200);
      const after = await c.get("/me/addresses").expect(200);
      expect(after.body.items.filter((a: { isDefault: boolean }) => a.isDefault)).toHaveLength(1);
      expect(after.body.items[0].id).toBe(first.body.id);
    });

    it("updates fields and drops stale coordinates when the address text changes", async () => {
      const c = await newUser();
      const a = await c
        .post("/me/addresses", { ...ADDRESS, location: { lat: 17.4, lng: 78.4 }, placeId: "p1" })
        .expect(201);
      const renamed = await c.patch(`/me/addresses/${a.body.id}`, { name: "M. Kade" }).expect(200);
      expect(renamed.body).toMatchObject({ name: "M. Kade", placeId: "p1" });
      const moved = await c
        .patch(`/me/addresses/${a.body.id}`, { line2: "Banjara Hills Rd 12", pin: "500034" })
        .expect(200);
      expect(moved.body).toMatchObject({
        line2: "Banjara Hills Rd 12",
        pin: "500034",
        location: null,
        placeId: null,
      });
    });

    it("promotes another address when the default is deleted", async () => {
      const c = await newUser();
      const a = await c.post("/me/addresses", ADDRESS).expect(201);
      const b = await c.post("/me/addresses", { ...ADDRESS, label: "work" }).expect(201);
      await c.delete(`/me/addresses/${a.body.id}`).expect(204);
      const list = await c.get("/me/addresses").expect(200);
      expect(list.body.items).toEqual([expect.objectContaining({ id: b.body.id, isDefault: true })]);
      await c.delete(`/me/addresses/${a.body.id}`).expect(404);
    });

    it("validates PIN, state and phone, and caps the book at 10", async () => {
      const c = await newUser();
      const bad = await c
        .post("/me/addresses", { ...ADDRESS, pin: "050001", state: "Hyderabad", phone: "12345" })
        .expect(400);
      expect(Object.keys(bad.body.fields ?? {})).toEqual(expect.arrayContaining(["pin", "state", "phone"]));
      for (let i = 0; i < 10; i++)
        await c.post("/me/addresses", { ...ADDRESS, line1: `Flat ${i}` }).expect(201);
      await c.post("/me/addresses", ADDRESS).expect(409);
    });

    it("keeps address books private and snapshots for orders", async () => {
      const owner = await newUser();
      const stranger = await newUser();
      const a = await owner.post("/me/addresses", ADDRESS).expect(201);
      await stranger.patch(`/me/addresses/${a.body.id}`, { name: "x" }).expect(404);
      await stranger.delete(`/me/addresses/${a.body.id}`).expect(404);
      await stranger.post(`/me/addresses/not-an-id/default`).expect(404);

      const snap = await t.moduleRef.get(AddressesService).getSnapshot(owner.userId, a.body.id);
      expect(snap).toEqual({
        addressId: a.body.id,
        label: "home",
        name: "Marcus Kade",
        phone: "+919876543210",
        line1: ADDRESS.line1,
        line2: ADDRESS.line2,
        city: "Hyderabad",
        state: "Telangana",
        pin: "500010",
        location: null,
        placeId: null,
      });
    });
  });

  describe("uploads and avatar", () => {
    const jpeg = () =>
      sharp({ create: { width: 800, height: 600, channels: 3, background: "#7a6a58" } })
        .jpeg()
        .toBuffer();

    /** The presigned URL is `/v1/...` in tests; send it through the same agent. */
    const upload = async (c: Client, body: Buffer, contentType = "image/jpeg") => {
      const presign = await c
        .post("/uploads/presign", { kind: "avatar", contentType, size: body.length })
        .expect(200);
      expect(presign.body).toMatchObject({ method: "PUT", headers: { "Content-Type": contentType } });
      await c.agent.put(presign.body.uploadUrl).set("Content-Type", contentType).send(body).expect(200);
      return presign.body.key as string;
    };

    it("presign → PUT → PATCH /me/profile { avatarKey } → resized avatar", async () => {
      const c = await newUser();
      const key = await upload(c, await jpeg());
      expect(key).toMatch(new RegExp(`^uploads/avatar/${c.userId}/[0-9a-f-]+\\.jpg$`));

      await c.patch("/me/profile", { avatarKey: key }).expect(200);
      let avatarUrl: string | null = null;
      await waitFor(async () => {
        avatarUrl = (await c.get("/me")).body.avatarUrl;
        return !!avatarUrl;
      });
      const img = await c.agent
        .get(avatarUrl!)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on("data", (d: Buffer) => chunks.push(d));
          res.on("end", () => cb(null, Buffer.concat(chunks)));
        });
      expect(img.headers["content-type"]).toBe("image/webp");
      const meta = await sharp(img.body as Buffer).metadata();
      expect([meta.format, meta.width, meta.height]).toEqual(["webp", 256, 256]);

      await c.patch("/me/profile", { avatarKey: null }).expect(200);
      expect((await c.get("/me")).body.avatarUrl).toBeNull();
    });

    it("rejects wrong types, oversize files, tampered links and other users' keys", async () => {
      const c = await newUser();
      await c.post("/uploads/presign", { kind: "avatar", contentType: "image/gif", size: 10 }).expect(400);
      await c
        .post("/uploads/presign", { kind: "avatar", contentType: "image/png", size: 6 * 1024 * 1024 })
        .expect(400);
      await client(t)
        .post("/uploads/presign", { kind: "avatar", contentType: "image/png", size: 10 })
        .expect(401);

      const body = await jpeg();
      const presign = await c
        .post("/uploads/presign", { kind: "avatar", contentType: "image/jpeg", size: body.length })
        .expect(200);
      const tampered = presign.body.uploadUrl.replace(/size=\d+/, `size=${body.length + 1}`);
      await c.agent.put(tampered).set("Content-Type", "image/jpeg").send(body).expect(403);
      await c.agent.put(presign.body.uploadUrl).set("Content-Type", "image/png").send(body).expect(403);
      await c.agent
        .put(presign.body.uploadUrl)
        .set("Content-Type", "image/jpeg")
        .send(body.subarray(0, 100))
        .expect(403);

      // Never uploaded, or someone else's upload.
      await c.patch("/me/profile", { avatarKey: presign.body.key }).expect(400);
      const other = await newUser();
      const theirs = await upload(other, body);
      await c.patch("/me/profile", { avatarKey: theirs }).expect(400);
    });
  });
});
