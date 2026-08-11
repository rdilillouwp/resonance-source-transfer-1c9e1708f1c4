import path from "node:path";
import { defineConfig } from "vitest/config";

/** Shared suite settings. Keep suite membership in the per-suite configs. */
export const SHARED_EXCLUDES = [
  "node_modules/**",
  "dist/**",
  "build/**",
  ".local/**",
  "artifacts/**",
  "benchmarks/competitive/runs/**",
  "client/public/**",
];

export const sharedVitestConfig = defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(process.cwd(), "client/src"),
      "@shared": path.resolve(process.cwd(), "shared"),
    },
  },
  test: {
    environment: "node",
    globals: true,
    setupFiles: ["tests/setup-unit.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    pool: "forks",
    poolOptions: {
      forks: { singleFork: true },
    },
    sequence: { concurrent: false },
    exclude: SHARED_EXCLUDES,
  },
});
