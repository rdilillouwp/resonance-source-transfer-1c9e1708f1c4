import { defineConfig } from "vitest/config";
import path from "path";

// Integration test config: full Express stack via supertest, real Postgres
// via the storage layer. Slow. Runs nightly or on demand — NOT part of the
// pre-deploy gate.
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    // Force NODE_ENV=test regardless of how this workflow is triggered, so that
    // the beforeAll guard in tests/setup-integration.ts can reject execution
    // against any non-test database context.
    env: { NODE_ENV: "test" },
    include: [
      "tests/integration/**/*.test.ts",
      "tests/contracts/baseline-retry-route.test.ts",
      "tests/contracts/public-response-endpoint.test.ts",
    ],
    exclude: ["**/node_modules/**"],
    testTimeout: 180_000,
    hookTimeout: 300_000,
    setupFiles: ["tests/setup-integration.ts"],
    pool: "forks",
    singleFork: true,
  },
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "shared"),
      "@": path.resolve(__dirname, "client/src"),
    },
  },
});
