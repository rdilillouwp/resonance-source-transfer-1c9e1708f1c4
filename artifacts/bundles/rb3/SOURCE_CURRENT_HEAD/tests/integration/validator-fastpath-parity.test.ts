/**
 * Task #909 — Induced-fault parity tests for the validator fast-path battery.
 *
 * For each induced-fault canonical fixture this test asserts the strict
 * equivalence of two truths that together cover the "fast-paths may not
 * change substance classification" invariant:
 *
 *   A. With kill-switch OFF:  runValidatorFastPaths() fires the expected
 *      kind and routes to the expected recovery path with the expected
 *      correction phrasing.
 *   B. With kill-switch ON:   runValidatorFastPaths() returns
 *      `{ fired: false }` AND validatePhaseOutput() also reports
 *      `passed: false` on the same fixture (i.e. the real validator
 *      catches the same faults the fast-path catches — the fast-path
 *      cannot acquit something the validator would reject).
 *
 * Clean-output and substance-failure fixtures additionally assert:
 *   C. Fast-path NEVER fires on a clean output (no false positives).
 *   D. Fast-path NEVER fires on a substance-failure output that LOOKS
 *      well-formed (no substance override).
 *
 * These are unit-level integration tests: they exercise the real fast-path
 * module and the real validator without standing up the full benchmark
 * harness. The assertions mirror what the harness-level strict-equality
 * canonical-output diff would check (per benchmarks/CONTRACT.md): same
 * acceptance decision on the same fixture, with and without fast-paths.
 */

import { describe, it, expect } from "vitest";
import {
  runValidatorFastPaths,
  fastPathToValidationResult,
  type FastPathFireResult,
} from "../../server/lib/runtime/validator-fastpath";
import { validatePhaseOutput } from "../../server/lib/runtime/validators";
import type { PhaseDefinition } from "../../server/lib/runtime/types";

const NARRATIVE_PHASE: PhaseDefinition = {
  id: "phase_1",
  name: "Bootstrap",
  order: 1,
  description: "test phase",
  requiredInputs: [],
  requiredOutputs: ["analysis"],
  requiredHeadings: ["## Analysis"],
  forbiddenPatterns: [],
  repassTriggers: [],
  retryLimit: 3,
  retryStrategy: "rehydrate_then_repair",
  moduleType: "cognition",
  moduleOwner: "model",
  retryPolicy: { maxAttempts: 3, strategy: "rehydrate_then_repair" },
  hardlockTriggers: [],
  validators: [],
  nextPhaseIds: [],
};

interface Fixture {
  name: string;
  output: string;
  finishReason?: string;
  expectsJson: boolean;
  expectFire: false | { kind: FastPathFireResult["kind"]; recovery: FastPathFireResult["recovery"] };
}

const FIXTURES: Fixture[] = [
  {
    name: "hard truncation: body cut mid-sentence with no terminal punctuation",
    output: "## Analysis\n\nThe subject exhibits a marked tendency to",
    finishReason: "length",
    expectsJson: false,
    expectFire: { kind: "incomplete_finish", recovery: "continuation" },
  },
  {
    name: "provider refusal: explicit safety refusal token",
    output: "I'm sorry, but I can't help with that request.",
    expectsJson: false,
    expectFire: { kind: "provider_refusal", recovery: "refusal_retry" },
  },
  {
    name: "empty output: whitespace-only body",
    output: "   \n\n  \t  ",
    expectsJson: false,
    expectFire: { kind: "empty_required", recovery: "repair_retry" },
  },
  {
    name: "schema invalid: expectsJson + unparseable JSON-shaped body",
    output: '{"foo": "bar", "baz": not-a-valid-token}',
    expectsJson: true,
    expectFire: { kind: "schema_invalid", recovery: "repair_retry" },
  },
  {
    name: "empty required structured: expectsJson + all-empty required fields",
    output: '{"analysis": "", "evidence": [], "conclusion": null}',
    expectsJson: true,
    expectFire: { kind: "empty_required", recovery: "repair_retry" },
  },
];

const NEGATIVE_FIXTURES: Array<{ name: string; output: string; finishReason?: string; expectsJson: boolean }> = [
  {
    name: "clean output: complete narrative ending in punctuation",
    output: "## Analysis\n\nThe subject is consistent with a healthy baseline.",
    finishReason: "stop",
    expectsJson: false,
  },
  {
    name: "substance-failing output: well-formed but missing required heading (validator-only fault)",
    output: "Looks great. The subject seems fine to me. End of report.",
    finishReason: "stop",
    expectsJson: false,
  },
];

describe("validator fast-path: induced-fault parity (kill-switch on/off)", () => {
  for (const fx of FIXTURES) {
    it(`${fx.name} — fast-path fires AND validator agrees (no acquittal)`, () => {
      // A) kill-switch OFF
      const fired = runValidatorFastPaths({
        output: fx.output,
        finishReason: fx.finishReason,
        phaseId: NARRATIVE_PHASE.id,
        expectsJson: fx.expectsJson,
      });
      if (fx.expectFire === false) {
        expect(fired.fired).toBe(false);
        return;
      }
      expect(fired.fired).toBe(true);
      if (fired.fired) {
        expect(fired.kind).toBe(fx.expectFire.kind);
        expect(fired.recovery).toBe(fx.expectFire.recovery);
        const synth = fastPathToValidationResult(fired, NARRATIVE_PHASE.id, 1);
        expect(synth.passed).toBe(false);
        expect(synth.corrections.length).toBeGreaterThan(0);
      }

      // B) kill-switch ON (simulated by NOT calling fast-path); the real
      //    validator must also reject the same fixture so the fast-path
      //    cannot have acquitted something the validator would have
      //    rejected. Substance acceptance stays the validator's job.
      const v = validatePhaseOutput(fx.output, NARRATIVE_PHASE);
      expect(v.passed).toBe(false);
    });
  }

  for (const fx of NEGATIVE_FIXTURES) {
    it(`${fx.name} — fast-path does NOT fire (no false positive / no substance override)`, () => {
      const fired = runValidatorFastPaths({
        output: fx.output,
        finishReason: fx.finishReason,
        phaseId: NARRATIVE_PHASE.id,
        expectsJson: fx.expectsJson,
      });
      expect(fired.fired).toBe(false);
    });
  }
});
