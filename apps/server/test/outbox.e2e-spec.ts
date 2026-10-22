import { getModelToken } from "@nestjs/mongoose";
import type { TestingModule } from "@nestjs/testing";
import type { Model } from "mongoose";
import { OutboxEventDoc } from "../src/infra/outbox/outbox-event.schema";
import { OutboxService } from "../src/infra/outbox/outbox.service";
import { MongoTx } from "../src/infra/mongo/mongo-tx.service";
import {
  createTestApp,
  createTestWorker,
  sleep,
  type TestApp,
  useTestEnv,
  waitFor,
} from "./support/create-test-app";
import { PingHandler } from "./support/fixtures";

describe("T03 outbox", () => {
  let api: TestApp;
  let workerA: TestingModule;
  let workerB: TestingModule;

  const write = (note: string, rollback = false) =>
    api.app.get(MongoTx).run(async (session) => {
      await api.app.get(OutboxService).add(session, { type: "System.Ping", payload: { note } });
      if (rollback) throw new Error("rollback");
    });

  const events = () => api.app.get<Model<OutboxEventDoc>>(getModelToken(OutboxEventDoc.name));

  beforeAll(async () => {
    await useTestEnv();
    api = await createTestApp();
    // Two workers compete for the same events, like two worker replicas.
    workerA = await createTestWorker({ providers: [PingHandler] });
    workerB = await createTestWorker({ providers: [PingHandler] });
  });

  afterAll(async () => {
    await workerA.close();
    await workerB.close();
    await api.close();
  });

  beforeEach(() => {
    PingHandler.handled = [];
    PingHandler.failuresLeft = 0;
  });

  it("delivers an event from a committed transaction exactly once", async () => {
    await write("committed");
    await waitFor(() => PingHandler.handled.includes("committed"));
    await sleep(800); // several relay cycles on both workers
    expect(PingHandler.handled.filter((n) => n === "committed")).toHaveLength(1);
    const doc = await events().findOne({ "payload.note": "committed" }).lean();
    expect(doc?.status).toBe("done");
  });

  it("never delivers an event from a rolled-back transaction", async () => {
    await expect(write("rolled-back", true)).rejects.toThrow("rollback");
    await sleep(800);
    expect(PingHandler.handled).not.toContain("rolled-back");
    expect(await events().countDocuments({ "payload.note": "rolled-back" })).toBe(0);
  });

  it("delivers many events once each", async () => {
    const notes = Array.from({ length: 20 }, (_, i) => `bulk-${i}`);
    for (const note of notes) await write(note);
    await waitFor(() => notes.every((n) => PingHandler.handled.includes(n)));
    await sleep(500);
    expect(PingHandler.handled.filter((n) => n.startsWith("bulk-")).sort()).toEqual([...notes].sort());
  });

  it("retries a failing handler until it succeeds", async () => {
    PingHandler.failuresLeft = 1;
    await write("flaky");
    await waitFor(() => PingHandler.handled.includes("flaky"), 15_000);
    expect(PingHandler.failuresLeft).toBe(0);
  });

  it("refuses to write outside a transaction", async () => {
    const session = await events().db.startSession();
    try {
      await expect(
        api.app.get(OutboxService).add(session, { type: "System.Ping", payload: { note: "no-tx" } }),
      ).rejects.toThrow(/inside MongoTx.run/);
    } finally {
      await session.endSession();
    }
  });
});
