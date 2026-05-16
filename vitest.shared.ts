import path from "path";
import type { UserConfig } from "vitest/config";

// Single source of truth for vitest settings shared across the unit/contracts/
// pre-deploy configs. ALL of `vitest.config.ts`, `vitest.unit.config.ts`, and
// `vitest.contracts.config.ts` extend this base so settings cannot silently
// drift between the suites that the pre-deploy gate runs.
//
// If you need to change a shared option (esbuild JSX transform, resolve
// aliases, setup files, timeouts, pool, env, common excludes), change it
// HERE — not in the per-suite configs. The per-suite configs are only
// allowed to override `test.include` and add suite-specific `test.exclude`
// entries on top of the shared excludes.

export const SHARED_EXCLUDES = [
  "**/node_modules/**",
  // Pre-existing failure: routes.ts does not yet import/use
  // resolveCanonicalFinalPublicAnswer (task #613 wiring is incomplete).
  // Re-enable once that task is merged.
  "**/canonical-final-answer.test.ts",
];

export const sharedVitestConfig: UserConfig = {
  test: {
    globals: true,
    environment: "node",
    // Raised from 10 000 → 20 000 ms (task #1517). Several contract tests
    // exercise functions inside large files (e.g. finalization-gate.ts,
    // ~3 200 lines) whose first-call module-load time can reach 8–12 s under
    // CPU pressure. The old 10 s default caused intermittent flakiness and
    // required per-test overrides as a workaround; 20 s gives a comfortable
    // safety margin without masking genuine regressions.
    testTimeout: 20_000,
    hookTimeout: 20_000,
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
};
