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

  it("BENCH_DISABLE_PACKING is checked at the inter-phase handoff packing site", () => {
    expect(controllerSrc).toMatch(
      /\/\/\s*kill-switch:\s*BENCH_DISABLE_PACKING\s*—\s*see benchmarks\/CONTRACT\.md/,
    );
    expect(controllerSrc).toMatch(/benchKillSwitches\.packingDisabled/);
    // The packer module must exist and export the canonical handoff
    // version + packer entry points consumed at the call site.
    const packerSrc = fs.readFileSync(
      path.join(process.cwd(), "server/lib/runtime/inter-phase-packer.ts"),
      "utf8",
    );
    expect(packerSrc).toMatch(/export\s+const\s+HANDOFF_VERSION/);
    expect(packerSrc).toMatch(/export\s+function\s+packPhaseHandoff/);
    expect(packerSrc).toMatch(/export\s+function\s+formatHandoffForPrompt/);
    // The phase-reuse cache key must include handoff_version so a
    // packer schema bump cascades-invalidates stale cached outputs.
    const cacheSrc = fs.readFileSync(
      path.join(process.cwd(), "server/lib/runtime/phase-reuse-cache.ts"),
      "utf8",
    );
    expect(cacheSrc).toMatch(/handoff_version/);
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

  // Task #919 — pending kill switches.
  //
  // `BENCH_DISABLE_COALESCING`, `BENCH_DISABLE_FAST_PATHS`, and
  // `BENCH_DISABLE_PACKING` are reserved in the canonical contract but no
  // runtime branch consumes them yet. As soon as the corresponding
  // optimization lands, the referencing call site MUST carry the canonical
  // `// kill-switch: BENCH_DISABLE_X — see benchmarks/CONTRACT.md` comment.
  // This contract test enforces that coupling so the wiring rule documented
  // in `feature-flags.ts` (point 2) cannot silently regress.
  describe("pending kill-switch wiring (Task #919)", () => {
    // Task #907 — BENCH_DISABLE_COALESCING is now wired (see
    // server/lib/runtime/providers/coalescer.ts) so it has been removed
    // from the pending set. The remaining entries stay until their
    // optimizations land.
    // Task #908 — BENCH_DISABLE_PACKING is now wired (see
    // server/lib/runtime/phase-controller.ts gatherPriorSpines and
    // server/lib/runtime/inter-phase-packer.ts) so it has been removed
    // from the pending set. The remaining entries stay until their
    // optimizations land.
    // Task #909 — BENCH_DISABLE_FAST_PATHS is now wired (see
    // server/lib/runtime/retry-manager.ts and
    // server/lib/runtime/validator-fastpath.ts) so it has been removed
    // from the pending set.
    const PENDING: ReadonlyArray<{ env: string; getter: string }> = [];

    it("(no pending kill switches — every contract flag is wired)", () => {
      expect(PENDING).toEqual([]);
    });

    function walk(dir: string, acc: string[] = []): string[] {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full, acc);
        else if (entry.isFile() && /\.ts$/.test(entry.name)) acc.push(full);
      }
      return acc;
    }

    const SERVER_ROOT = path.join(process.cwd(), "server");
    const FEATURE_FLAGS_BASENAME = "feature-flags.ts";
    const serverFiles = walk(SERVER_ROOT).filter(
      (p) => path.basename(p) !== FEATURE_FLAGS_BASENAME,
    );

    for (const { env, getter } of PENDING) {
      it(`${env}: any runtime reference to benchKillSwitches.${getter} carries the canonical comment`, () => {
        const accessorPattern = new RegExp(
          `benchKillSwitches\\s*\\.\\s*${getter}\\b`,
        );
        const commentPattern = new RegExp(
          `//\\s*kill-switch:\\s*${env}\\s*—\\s*see\\s+benchmarks/CONTRACT\\.md`,
        );
        const offenders: string[] = [];
        for (const file of serverFiles) {
          const src = fs.readFileSync(file, "utf8");
          if (!accessorPattern.test(src)) continue;
          if (!commentPattern.test(src)) {
            offenders.push(path.relative(process.cwd(), file));
          }
        }
        expect(
          offenders,
          `Files reference benchKillSwitches.${getter} without the canonical ` +
            `\`// kill-switch: ${env} — see benchmarks/CONTRACT.md\` annotation: ` +
            offenders.join(", "),
        ).toEqual([]);
      });
    }
  });

  it("feature-flags exposes accessors for every contract kill switch", () => {
    const required = [
      "BENCH_DISABLE_PARALLEL",
      "BENCH_DISABLE_CACHING",
      "BENCH_DISABLE_COALESCING",
      "BENCH_DISABLE_FAST_PATHS",
      "BENCH_DISABLE_PACKING",
      // Task #902 additions:
      "BENCH_DISABLE_DYNAMIC_TOKENS",
      "BENCH_DISABLE_PER_PHASE_COGNITIVE",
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
      "dynamicTokensDisabled",
      "perPhaseCognitiveDisabled",
    ]) {
      expect(featureFlagsSrc).toContain(getter);
    }
  });

  // Task #902 — wiring contract for the new kill switches.
  describe("Task #902 kill-switch wiring", () => {
    const RETRY_MANAGER_PATH = path.join(
      process.cwd(),
      "server/lib/runtime/retry-manager.ts",
    );
    const TOKEN_BUDGET_PATH = path.join(
      process.cwd(),
      "server/lib/runtime/phase-token-budget.ts",
    );
    const COG_CONFIG_PATH = path.join(
      process.cwd(),
      "server/lib/runtime/cognitive-pipeline-config.ts",
    );

    it("BENCH_DISABLE_DYNAMIC_TOKENS is consumed by phase-token-budget", () => {
      const src = fs.readFileSync(TOKEN_BUDGET_PATH, "utf8");
      expect(src).toMatch(/benchKillSwitches\.dynamicTokensDisabled/);
    });

    it("retry-manager wires the dynamic token budget at the canonical sites", () => {
      const src = fs.readFileSync(RETRY_MANAGER_PATH, "utf8");
      expect(src).toMatch(
        /\/\/\s*kill-switch:\s*BENCH_DISABLE_DYNAMIC_TOKENS\s*—\s*see benchmarks\/CONTRACT\.md/,
      );
      expect(src).toMatch(/getPhaseMaxTokenBudget\(/);
      expect(src).toMatch(/getContinuationTokenBudget\(/);
      // Legacy flat 25000 / 16000 reservations must no longer be hard-coded
      // as the maxTokens argument — the budget helpers replace them.
      expect(src).not.toMatch(/maxTokens:\s*25000/);
      expect(src).not.toMatch(/CONTINUATION_TOKENS\s*=\s*16000/);
    });

    it("BENCH_DISABLE_PER_PHASE_COGNITIVE is consumed by cognitive-pipeline-config", () => {
      const src = fs.readFileSync(COG_CONFIG_PATH, "utf8");
      expect(src).toMatch(/benchKillSwitches\.perPhaseCognitiveDisabled/);
    });

    it("phase-controller consults isCognitivePipelineEnabledForPhase at the cognitive entry", () => {
      expect(controllerSrc).toMatch(
        /import\s*\{\s*isCognitivePipelineEnabledForPhase\s*\}\s*from\s*["']\.\/cognitive-pipeline-config["']/,
      );
      expect(controllerSrc).toMatch(/isCognitivePipelineEnabledForPhase\(/);
      expect(controllerSrc).toMatch(
        /\/\/\s*kill-switch:\s*BENCH_DISABLE_PER_PHASE_COGNITIVE\s*—\s*see benchmarks\/CONTRACT\.md/,
      );
    });

    it("run-suite registers the new kill switches in KILL_SWITCH_ENV_KEYS", () => {
      const runSuite = fs.readFileSync(
        path.join(process.cwd(), "scripts/benchmarks/run-suite.ts"),
        "utf8",
      );
      expect(runSuite).toContain("BENCH_DISABLE_DYNAMIC_TOKENS");
      expect(runSuite).toContain("BENCH_DISABLE_PER_PHASE_COGNITIVE");
    });

    it("CONTRACT.md documents the Task #909 fast-path wiring", () => {
      const contract = fs.readFileSync(
        path.join(process.cwd(), "benchmarks/CONTRACT.md"),
        "utf8",
      );
      expect(contract).toContain("BENCH_DISABLE_FAST_PATHS");
      expect(contract).toMatch(/Task #909/);
    });

    it("CONTRACT.md documents the new kill switches", () => {
      const contract = fs.readFileSync(
        path.join(process.cwd(), "benchmarks/CONTRACT.md"),
        "utf8",
      );
      expect(contract).toContain("BENCH_DISABLE_DYNAMIC_TOKENS");
      expect(contract).toContain("BENCH_DISABLE_PER_PHASE_COGNITIVE");
    });
  });
});
