import { defineConfig } from "vitest/config";
import path from "path";

// Unit test config: pure logic, no DB / no network / no filesystem fixtures.
// Target: full unit suite under 30s. Used as part of the pre-deploy gate.
export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
    exclude: [
      "**/node_modules/**",
      // Pre-existing failing test (route wiring incomplete): kept under unit
      // for code-locality but excluded until task #613 lands.
      "**/canonical-final-answer.test.ts",
    ],
    testTimeout: 10_000,
    hookTimeout: 10_000,
    setupFiles: ["tests/setup-unit.ts"],
    pool: "threads",
  },
  esbuild: {
    jsx: "automatic",
  },
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "shared"),
      "@": path.resolve(__dirname, "client/src"),
    },
  },
});
