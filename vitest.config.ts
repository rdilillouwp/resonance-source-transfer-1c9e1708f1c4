import { defineConfig, mergeConfig } from "vitest/config";
import { sharedVitestConfig, SHARED_EXCLUDES } from "./vitest.shared";

// Default config = pre-deploy gate. Runs the fast unit + contracts suites
// only. Integration tests are excluded here and live in
// `vitest.integration.config.ts` (run nightly or on demand).
//
// Shared settings (esbuild JSX, resolve aliases, setup files, timeouts, pool,
// env, common excludes) live in `vitest.shared.ts`. Do NOT redeclare them
// here — that is exactly the drift this file is designed to prevent.
export default mergeConfig(
  sharedVitestConfig,
  defineConfig({
    test: {
      include: [
        "tests/unit/**/*.test.ts",
        "tests/contracts/**/*.test.ts",
        "tests/telemetry/**/*.test.ts",
        "tests/par-gate/**/*.test.ts",
        "tests/synthesis/**/*.test.ts",
        "tests/recovery/**/*.test.ts",
        "tests/benchmarks/**/*.test.ts",
      ],
      exclude: [
        ...SHARED_EXCLUDES,
        "tests/contracts/baseline-retry-route.test.ts",
        "tests/contracts/public-response-endpoint.test.ts",
      ],
    },
  }),
);
