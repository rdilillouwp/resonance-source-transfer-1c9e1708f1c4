import { defineConfig } from "vitest/config";
import path from "path";

// Contracts test config: schema and state-machine invariants.
// No DB, no network. Runs as part of the pre-deploy gate alongside unit.
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/contracts/**/*.test.ts"],
    exclude: ["**/node_modules/**"],
    testTimeout: 10_000,
    hookTimeout: 10_000,
    setupFiles: ["tests/setup-unit.ts"],
    pool: "threads",
  },
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "shared"),
      "@": path.resolve(__dirname, "client/src"),
    },
  },
});
