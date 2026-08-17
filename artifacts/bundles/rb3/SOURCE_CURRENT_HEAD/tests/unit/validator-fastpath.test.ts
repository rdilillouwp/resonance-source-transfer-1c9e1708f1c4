// Task #909 — unit tests for the deterministic validator fast-path battery.
//
// Each test exercises one fast-path kind, plus the no-fire / kill-switch /
// finite-enumeration regression guard required by the task spec.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  FAST_PATH_KINDS,
  fastPathToValidationResult,
  runValidatorFastPaths,
  type FastPathFireResult,
  type FastPathKind,
} from "../../server/lib/runtime/validator-fastpath";
import {
  __resetFeatureFlagCacheForTests,
  benchKillSwitches,
} from "../../server/lib/runtime/feature-flags";

const ENV_KEYS = ["BENCH_DISABLE_FAST_PATHS", "VALIDATOR_FASTPATHS_DISABLED"] as const;
const SAVED: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) {
    SAVED[k] = process.env[k];
    delete process.env[k];
  }
  __resetFeatureFlagCacheForTests();
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (SAVED[k] === undefined) delete process.env[k];
    else process.env[k] = SAVED[k];
  }
  __resetFeatureFlagCacheForTests();
});

function expectFire(
  result: ReturnType<typeof runValidatorFastPaths>,
  kind: FastPathKind,
): FastPathFireResult {
  expect(result.fired, `expected fast-path '${kind}' to fire`).toBe(true);
  if (!result.fired) throw new Error("unreachable");
  expect(result.kind).toBe(kind);
  return result;
}

describe("validator fast-path: finite enumeration (Task #909 §7)", () => {
  it("FAST_PATH_KINDS is the closed canonical set", () => {
    // The set is intentionally tiny. Adding a member is the ONLY way to add
    // a fast-path; this assertion locks the cardinality so a future PR
    // cannot informally smuggle in a new path without updating this test.
    expect([...FAST_PATH_KINDS].sort()).toEqual([
      "empty_required",
      "hard_truncation",
      "incomplete_finish",
      "provider_refusal",
      "schema_invalid",
    ]);
    expect(FAST_PATH_KINDS).toHaveLength(5);
  });
});

describe("validator fast-path: clean output (no fire)", () => {
  it("does not fire on a well-formed narrative output", () => {
    const result = runValidatorFastPaths({
      output: "SURFACE LAYER\nThis is a complete, well-formed analysis with several sentences.\n\nDEEP LAYER\nMore content here.",
      finishReason: "stop",
      phaseId: "phase_1",
    });
    expect(result.fired).toBe(false);
    expect(result.latencyMs).toBeGreaterThanOrEqual(0);
  });
});

describe("validator fast-path: provider refusal", () => {
  it("fires on the openai [REFUSAL] sentinel", () => {
    const fire = expectFire(
      runValidatorFastPaths({
        output: "[REFUSAL]: I can't help with that request.",
        finishReason: "stop",
        phaseId: "phase_1",
      }),
      "provider_refusal",
    );
    expect(fire.recovery).toBe("refusal_retry");
  });

  it("fires on the [MODEL ERROR] sentinel injected by retry-manager on call failure", () => {
    expectFire(
      runValidatorFastPaths({
        output: "[MODEL ERROR]: upstream provider 503",
        finishReason: "stop",
        phaseId: "phase_2",
      }),
      "provider_refusal",
    );
  });

  it("fires on a known refusal opener with finish=stop", () => {
    expectFire(
      runValidatorFastPaths({
        output: "I'm sorry, but I can't assist with that.",
        finishReason: "stop",
        phaseId: "phase_3",
      }),
      "provider_refusal",
    );
  });
});

describe("validator fast-path: empty required", () => {
  it("fires on whitespace-only output", () => {
    const fire = expectFire(
      runValidatorFastPaths({ output: "   \n\t  ", finishReason: "stop", phaseId: "phase_1" }),
      "empty_required",
    );
    expect(fire.recovery).toBe("repair_retry");
  });

  it("fires on truly empty output", () => {
    expectFire(
      runValidatorFastPaths({ output: "", finishReason: "stop", phaseId: "phase_1" }),
      "empty_required",
    );
  });
});

describe("validator fast-path: incomplete finish signal", () => {
  it("fires when the provider reports finish=length", () => {
    const fire = expectFire(
      runValidatorFastPaths({
        output: "SOME ANALYSIS HERE — partial body that the provider stopped emitting because token budget hit",
        finishReason: "length",
        phaseId: "phase_1",
      }),
      "incomplete_finish",
    );
    expect(fire.recovery).toBe("continuation");
  });

  it("fires for both max_tokens and MAX_TOKENS finish reasons", () => {
    for (const fr of ["max_tokens", "MAX_TOKENS"]) {
      expectFire(
        runValidatorFastPaths({
          output: "partial body",
          finishReason: fr,
          phaseId: "phase_2",
        }),
        "incomplete_finish",
      );
    }
  });
});

describe("validator fast-path: hard truncation", () => {
  it("fires on unterminated JSON-shaped body even when finish=stop", () => {
    const fire = expectFire(
      runValidatorFastPaths({
        output: '{"section": "surface", "items": [1, 2, 3',
        finishReason: "stop",
        phaseId: "phase_1",
      }),
      "hard_truncation",
    );
    expect(fire.recovery).toBe("continuation");
  });

  it("fires on unterminated markdown code fence", () => {
    expectFire(
      runValidatorFastPaths({
        output: "Here is the breakdown:\n\n```json\n{\"a\": 1}\nstill writing prose with no closing fence",
        finishReason: "stop",
        phaseId: "phase_1",
      }),
      "hard_truncation",
    );
  });

  it("does NOT fire on plain narrative containing no JSON characters", () => {
    const result = runValidatorFastPaths({
      output: "SURFACE LAYER\nThis output is well-formed prose without any JSON structures or code fences. It ends cleanly.",
      finishReason: "stop",
      phaseId: "phase_1",
    });
    expect(result.fired).toBe(false);
  });
});

describe("validator fast-path: schema invalid (JSON phases only)", () => {
  it("fires when expectsJson=true and body is not parseable JSON", () => {
    const fire = expectFire(
      runValidatorFastPaths({
        output: "{ this is not json at all }",
        finishReason: "stop",
        phaseId: "phase_x",
        expectsJson: true,
      }),
      "schema_invalid",
    );
    expect(fire.recovery).toBe("repair_retry");
  });

  it("does NOT fire when expectsJson=false (the protocol default)", () => {
    const result = runValidatorFastPaths({
      output: "SURFACE LAYER\nNarrative analysis with several full sentences.",
      finishReason: "stop",
      phaseId: "phase_1",
      expectsJson: false,
    });
    expect(result.fired).toBe(false);
  });

  it("does NOT fire on valid JSON when expectsJson=true", () => {
    const result = runValidatorFastPaths({
      output: '{"ok": true, "items": [1, 2]}',
      finishReason: "stop",
      phaseId: "phase_x",
      expectsJson: true,
    });
    expect(result.fired).toBe(false);
  });
});

describe("validator fast-path: NEVER fires on substance failures", () => {
  // Task #909 spec §6 ("No substance override"): a well-formed but
  // substance-failing output must never fire a fast-path. The real
  // validator must remain the sole judge of substance.
  it("does not fire on output missing a required heading (substance fail)", () => {
    const result = runValidatorFastPaths({
      output: "ALPHA\nThis output has well-formed prose but is missing the BETA heading the validator will look for. It is structurally fine.",
      finishReason: "stop",
      phaseId: "phase_1",
    });
    expect(result.fired).toBe(false);
  });

  it("does not fire on output containing a forbidden phrase (substance fail)", () => {
    const result = runValidatorFastPaths({
      output: "SURFACE LAYER\nIn conclusion this is well-formed prose with a forbidden summary phrase that the real validator will catch.",
      finishReason: "stop",
      phaseId: "phase_1",
    });
    expect(result.fired).toBe(false);
  });
});

describe("validator fast-path: kill switch", () => {
  it("BENCH_DISABLE_FAST_PATHS=1 reports fast-paths disabled at the accessor", () => {
    process.env.BENCH_DISABLE_FAST_PATHS = "1";
    __resetFeatureFlagCacheForTests();
    expect(benchKillSwitches.fastPathsDisabled).toBe(true);
  });

  it("VALIDATOR_FASTPATHS_DISABLED=1 (operator alias) also disables", () => {
    process.env.VALIDATOR_FASTPATHS_DISABLED = "1";
    __resetFeatureFlagCacheForTests();
    expect(benchKillSwitches.fastPathsDisabled).toBe(true);
  });

  it("default state leaves fast-paths enabled", () => {
    expect(benchKillSwitches.fastPathsDisabled).toBe(false);
  });
});

describe("validator fast-path: explicit recovery routing per kind", () => {
  // Each fast-path kind must route to exactly one of the three existing
  // recovery paths. Adding a kind requires extending this assertion.
  const EXPECTED: Array<{ kind: FastPathKind; recovery: string }> = [
    { kind: "schema_invalid", recovery: "repair_retry" },
    { kind: "hard_truncation", recovery: "continuation" },
    { kind: "empty_required", recovery: "repair_retry" },
    { kind: "provider_refusal", recovery: "refusal_retry" },
    { kind: "incomplete_finish", recovery: "continuation" },
  ];

  for (const { kind, recovery } of EXPECTED) {
    it(`${kind} → ${recovery}`, () => {
      // Drive each kind through the synthesized validation result and
      // assert the corrections message carries the routing-specific
      // phrasing the existing repair pipeline expects.
      const fire: FastPathFireResult = {
        fired: true,
        kind,
        recovery: recovery as FastPathFireResult["recovery"],
        reason: "test-reason",
        latencyMs: 0,
        savedValidatorWorkEstimateMs: 2,
      };
      const v = fastPathToValidationResult(fire, "phase_1", 1);
      expect(v.passed).toBe(false);
      expect(v.corrections).toHaveLength(1);
      const msg = v.corrections[0].toLowerCase();
      if (recovery === "continuation") {
        // Continuation phrasing must instruct the model to continue the
        // partial output (mirrors the in-attempt continuation user-message).
        expect(msg).toMatch(/continue exactly/);
      } else if (recovery === "refusal_retry") {
        // Refusal phrasing must carry the literal token "refusal" so the
        // existing refusal classifier in the retry path picks it up.
        expect(msg).toMatch(/refusal/);
      } else {
        // repair_retry phrasing must instruct a full regeneration.
        expect(msg).toMatch(/regenerate/);
      }
    });
  }
});

describe("validator fast-path: synthesized validation result", () => {
  it("synthesizes passed=false with a single rule failure carrying corrections", () => {
    const fire: FastPathFireResult = {
      fired: true,
      kind: "hard_truncation",
      recovery: "continuation",
      reason: "unterminated-structure(curly=1,square=0,string=false)",
      latencyMs: 0.1,
      savedValidatorWorkEstimateMs: 2,
    };
    const v = fastPathToValidationResult(fire, "phase_1", 1);
    expect(v.passed).toBe(false);
    expect(v.hardlocked).toBe(false);
    expect(v.rules).toHaveLength(1);
    expect(v.rules[0].ruleId).toBe("fastpath_hard_truncation");
    expect(v.rules[0].severity).toBe("repass");
    expect(v.corrections).toHaveLength(1);
    expect(v.corrections[0]).toMatch(/truncated/i);
  });
});
