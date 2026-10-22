/**
 * E2E tests: test/**\/*.e2e-spec.ts against a real MongoDB replica set
 * (mongodb-memory-server, needed for transactions) and a real Redis.
 *
 * Run via `pnpm test:e2e`, which passes --experimental-vm-modules: MongoDB
 * driver 7 loads `os` with a dynamic import(), which Jest's vm sandbox only
 * supports with that flag (without it the handshake fails with "Missing
 * required sub-document 'driver'").
 */
/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: "node",
  rootDir: "..",
  roots: ["<rootDir>/test"],
  testRegex: "\\.e2e-spec\\.ts$",
  transform: { "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.json" }] },
  globalSetup: "<rootDir>/test/support/global-setup.ts",
  globalTeardown: "<rootDir>/test/support/global-teardown.ts",
  testTimeout: 30000,
};
