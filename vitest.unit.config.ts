import { defineConfig, mergeConfig } from "vitest/config";
import { sharedVitestConfig, SHARED_EXCLUDES } from "./vitest.shared";

// Unit test config: pure logic, no DB / no network / no filesystem fixtures.
// Target: full unit suite under 30s. Used as part of the pre-deploy gate.
//
// Shared settings (esbuild JSX, resolve aliases, setup files, timeouts, pool,
// env, common excludes) live in `vitest.shared.ts`. Do NOT redeclare them
// here — that is exactly the drift this file is designed to prevent.
export default mergeConfig(
  sharedVitestConfig,
  defineConfig({
    test: {
      include: ["tests/unit/**/*.test.ts", "tests/unit/**/*.test.tsx"],
      exclude: [...SHARED_EXCLUDES],
    },
  }),
);
