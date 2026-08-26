import path from "node:path";
import react from "@vitejs/plugin-react";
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
  plugins: [react()],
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
    // The exact Replit target still used the removed poolOptions.singleFork.
    // Preserve its single-worker intent with Vitest 4's supported controls.
    maxWorkers: 1,
    fileParallelism: false,
    sequence: { concurrent: false },
    exclude: SHARED_EXCLUDES,
  },
});
