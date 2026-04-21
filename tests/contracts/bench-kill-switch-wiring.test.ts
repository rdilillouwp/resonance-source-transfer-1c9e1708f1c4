// Task #914 — wiring contract for benchmark kill switches.
//
// The unit test in `tests/unit/bench-kill-switches.test.ts` proves the
// accessor + bypass PATTERN works. This contract test additionally locks
// the actual CALL SITES in `server/lib/runtime/phase-controller.ts` so a
// future regression that strips the kill-switch check (or rewires it
// through a raw `process.env` read) fails CI immediately. Source of
// truth for the canonical flag list is `benchmarks/CONTRACT.md` /
// `scripts/benchmarks/run-suite.ts`.

import { describe, expect, it } from "vitest";
import * as fs from "fs";
import * as path from "path";

const CONTROLLER_PATH = path.join(
  process.cwd(),
  "server/lib/runtime/phase-controller.ts",
);
const FEATURE_FLAGS_PATH = path.join(
  process.cwd(),
  "server/lib/runtime/feature-flags.ts",
);

const controllerSrc = fs.readFileSync(CONTROLLER_PATH, "utf8");
const featureFlagsSrc = fs.readFileSync(FEATURE_FLAGS_PATH, "utf8");

describe("benchmark kill-switch wiring contract", () => {
  it("phase-controller imports benchKillSwitches from feature-flags", () => {
    expect(controllerSrc).toMatch(
      /import\s*\{\s*benchKillSwitches\s*\}\s*from\s*["']\.\/feature-flags["']/,
    );
  });

  it("BENCH_DISABLE_CACHING is checked at the cache lookup branch", () => {
    expect(controllerSrc).toMatch(
      /\/\/\s*kill-switch:\s*BENCH_DISABLE_CACHING\s*—\s*see benchmarks\/CONTRACT\.md/,
    );
    expect(controllerSrc).toMatch(/benchKillSwitches\.cachingDisabled/);
    // Cache lookup MUST consult the kill switch (ternary or guard) and
    // must also gate the cache write — both lookup and store paths.
    expect(
      controllerSrc.match(/benchKillSwitches\.cachingDisabled/g)?.length ?? 0,
    ).toBeGreaterThanOrEqual(1);
    // Validate the canonical lookup pattern: "cachingDisabled ? null : getCachedPhaseResult(...)"
    expect(controllerSrc).toMatch(
      /cachingDisabled\s*\?\s*null\s*:\s*getCachedPhaseResult\(/,
    );
    // Validate cache-write is gated.
    expect(controllerSrc).toMatch(/!cachingDisabled\s*&&[\s\S]*setCachedPhaseResult\(/);
  });

  it("BENCH_DISABLE_PARALLEL is checked at the consequence-sim launch site", () => {
    expect(controllerSrc).toMatch(
      /\/\/\s*kill-switch:\s*BENCH_DISABLE_PARALLEL\s*—\s*see benchmarks\/CONTRACT\.md/,
    );
    expect(controllerSrc).toMatch(/benchKillSwitches\.parallelDisabled/);
    // The eager promise launch must be conditional on parallelDisabled.
    expect(controllerSrc).toMatch(
      /parallelDisabled\s*\?\s*null\s*:\s*startConsequenceSim\(\)/,
    );
    // The await site must fall back to a synchronous launch when the
    // promise was never started.
    expect(controllerSrc).toMatch(
      /await\s*\(\s*consequenceSimPromise\s*\?\?\s*startConsequenceSim\(\)\s*\)/,
    );
  });

  it("phase-controller does NOT read BENCH_DISABLE_* directly via process.env", () => {
    // All kill-switch reads must go through the centralized
    // `benchKillSwitches` accessor in feature-flags.ts so the cache and
    // canonical contract stay authoritative.
    const directProcessEnv = controllerSrc.match(
      /process\.env\.BENCH_DISABLE_[A-Z_]+/g,
    );
    expect(directProcessEnv).toBeNull();
  });

  it("feature-flags exposes accessors for every contract kill switch", () => {
    const required = [
      "BENCH_DISABLE_PARALLEL",
      "BENCH_DISABLE_CACHING",
      "BENCH_DISABLE_COALESCING",
      "BENCH_DISABLE_FAST_PATHS",
      "BENCH_DISABLE_PACKING",
    ];
    for (const env of required) {
      expect(
        featureFlagsSrc,
        `feature-flags.ts must register ${env}`,
      ).toContain(env);
    }
    // Public accessor surface.
    for (const getter of [
      "parallelDisabled",
      "cachingDisabled",
      "coalescingDisabled",
      "fastPathsDisabled",
      "packingDisabled",
    ]) {
      expect(featureFlagsSrc).toContain(getter);
    }
  });
});
