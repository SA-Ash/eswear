export default async function globalTeardown() {
  globalThis.__E2E_REDIS__?.kill("SIGTERM");
  await globalThis.__E2E_MONGO__?.stop();
}
