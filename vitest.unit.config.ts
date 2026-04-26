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
      // Pure-node suite only. `.test.tsx` files (React render/interaction
      // tests that need a jsdom environment) live in the dedicated DOM
      // suite (`vitest.dom.config.ts`, Task #1086) so this suite stays
      // fast and the two suites cannot drift on environment.
      include: ["tests/unit/**/*.test.ts"],
      exclude: [...SHARED_EXCLUDES, "tests/unit/**/*.test.tsx"],
    },
  }),
);
