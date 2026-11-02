import { model, seed } from "./support/catalog";
import { Product } from "../src/modules/catalog/product.schema";
import {
  createTestApp,
  createTestWorker,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import type { TestingModule } from "@nestjs/testing";
import { client, signedInClient } from "./support/users";

// Launch setting: no admin portal yet, so reviews are public as soon as they're sent.
describe("reviews without moderation (REVIEWS_AUTO_APPROVE)", () => {
  let t: TestApp;
  let worker: TestingModule;

  beforeAll(async () => {
    await useTestEnv({ EMAIL_PROVIDER: "memory", REVIEWS_AUTO_APPROVE: "true" });
    t = await createTestApp();
    worker = await createTestWorker();
    await seed(t.moduleRef);
  });
  afterAll(async () => {
    await worker.close();
    await t.close();
  });

  it("a new review is approved at once, listed publicly and counted in the rating", async () => {
    const c = await signedInClient(t, "auto-review@example.com", { firstName: "Asha", lastName: "Rao" });
    const res = await c
      .post("/reviews", {
        product: "shield-boxer-brief",
        rating: 4,
        title: "Comfortable",
        body: "Wore them all day, no difference from my usual pair.",
        bought: { size: "M", inseam: 5, color: "black" },
        fit: "true",
      })
      .expect(201);
    expect(res.body.status).toBe("approved");

    const list = await client(t).get("/reviews?product=shield-boxer-brief").expect(200);
    expect(list.body.items.map((r: { title: string }) => r.title)).toContain("Comfortable");
    await waitFor(async () => {
      const p = await model<Product>(t.moduleRef, Product.name)
        .findOne({ slug: "shield-boxer-brief" })
        .lean();
      return p?.rating?.count === 1;
    });
  });
});
