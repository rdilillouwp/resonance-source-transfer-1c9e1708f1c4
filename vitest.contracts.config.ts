import { defineConfig, mergeConfig } from "vitest/config";
import { sharedVitestConfig, SHARED_EXCLUDES } from "./vitest.shared";

// Contracts test config: schema and state-machine invariants.
// No DB, no network. Runs as part of the pre-deploy gate alongside unit.
//
// Shared settings (esbuild JSX, resolve aliases, setup files, timeouts, pool,
// env, common excludes) live in `vitest.shared.ts`. Do NOT redeclare them
// here — that is exactly the drift this file is designed to prevent.
export default mergeConfig(
  sharedVitestConfig,
  defineConfig({
    test: {
      include: ["tests/contracts/**/*.test.ts"],
      exclude: [
        ...SHARED_EXCLUDES,
        "tests/contracts/baseline-retry-route.test.ts",
        "tests/contracts/public-response-endpoint.test.ts",
      ],
    },
  }),
);
