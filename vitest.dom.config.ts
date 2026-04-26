import { defineConfig, mergeConfig } from "vitest/config";
import { sharedVitestConfig, SHARED_EXCLUDES } from "./vitest.shared";

// DOM test config (Task #1086): React render + interaction tests that need a
// jsdom environment (mounting components, clicking buttons, querying via
// @testing-library/react).
//
// Targets `tests/unit/**/*.test.tsx` so render-style tests live alongside
// the matching component logic, while the pure-node unit suite
// (`vitest.unit.config.ts`) only picks up `*.test.ts` files. Splitting the
// two configs keeps the unit suite fast (no jsdom startup cost on every
// `*.test.ts` file) and lets the DOM suite layer on the jest-dom matchers
// + cleanup behaviour from @testing-library/react.
//
// All shared settings (esbuild JSX, resolve aliases, timeouts, pool, env,
// common excludes) come from `vitest.shared.ts` — only `environment`,
// `setupFiles`, `include`, and `exclude` are overridden here.
export default mergeConfig(
  sharedVitestConfig,
  defineConfig({
    test: {
      environment: "jsdom",
      setupFiles: ["tests/setup-dom.ts"],
      include: ["tests/unit/**/*.test.tsx"],
      exclude: [...SHARED_EXCLUDES],
    },
  }),
);
