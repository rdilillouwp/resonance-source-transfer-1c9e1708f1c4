import { defineConfig } from "vitest/config";
import path from "path";

// Integration test config: full Express stack via supertest, real Postgres
// via the storage layer. Slow. Runs nightly or on demand — NOT part of the
// pre-deploy gate.
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    exclude: ["**/node_modules/**"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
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
