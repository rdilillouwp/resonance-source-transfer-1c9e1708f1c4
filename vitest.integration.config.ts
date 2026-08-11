import path from "path";
import { defineConfig, mergeConfig } from "vitest/config";
import { sharedVitestConfig } from "./vitest.shared";

/**
 * Canonical database-backed integration suite.
 *
 * This config is intentionally separate from the pre-deploy unit/contracts
 * gate. It replaces the unit setup file with the FK-aware integration setup,
 * requires NODE_ENV=test, and executes in a single fork so the global cleanup
 * registry and shared database pool remain coherent.
 */
export default mergeConfig(
  sharedVitestConfig,
  defineConfig({
    test: {
      include: ["tests/integration/**/*.test.ts"],
      exclude: ["node_modules/**", "dist/**", "build/**", ".local/**", "benchmarks/**"],
      setupFiles: [path.resolve(process.cwd(), "tests/setup-integration.ts")],
      testTimeout: 180_000,
      hookTimeout: 180_000,
      pool: "forks",
      poolOptions: {
        forks: {
          singleFork: true,
        },
      },
      env: {
        NODE_ENV: "test",
      },
    },
  }),
);
