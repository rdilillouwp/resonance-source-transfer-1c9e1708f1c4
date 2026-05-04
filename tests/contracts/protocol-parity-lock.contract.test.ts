// ═══════════════════════════════════════════════════════════════════════════
// PROTOCOL PARITY LOCK — Task #1215 (F-001)
//
// Cross-mode equivalence contract for the locked publication path. Same
// fixture, same inputs — invoked under three notional "modes" (user,
// admin, benchmark) — must produce byte-equal locked protocol fields
// because the post-#1215 surface NO LONGER EXPOSES a mode lever.
//
// Locked fields under test (master spec Part 7, §10):
//   • truthIntegrityGate.body
//   • truthIntegrityGate.metadata.chosenSource
//   • resolveTerminalOutcome.publicationState
//   • resolveTerminalOutcome.publicationReasonCode
//   • resolveTerminalOutcome.finalAnswer
//   • resolveTerminalOutcome.truthIntegrityMetadata.chosenSource
//   • resolveTerminalOutcome.truthIntegrityMetadata.synthOutputClass
//   • resolveTerminalOutcome.truthIntegrityMetadata.publicFallback.source
//   • resolveTerminalOutcome.truthIntegrityMetadata.publicFallback.chosenLen
//
// Before Task #1215 the validator and the gate accepted mode levers
// (`isAdminTestMode`, an unused-but-present `baseline` slot) that could
// produce different locked-field values in different modes. The
// remediation strips both levers at the type level and this contract
// pins the resulting equivalence so the divergence cannot return by
// accident.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import { truthIntegrityGate } from "@shared/truth-integrity";
import { resolveTerminalOutcome } from "../../server/lib/runtime/terminal-outcome/resolve-terminal-outcome";
import { isAnswerable } from "@shared/answerability";
import {
  containsBannedLanguage,
  containsNakedEstimate,
  repairNakedEstimates,
} from "../../server/lib/runtime/output/banned-language-filter";

const VALIDATOR_OPTIONS = {
  bannedLanguagePredicate: containsBannedLanguage,
  nakedEstimateRepair: (s: string) => repairNakedEstimates(s).text,
  nakedEstimatePredicate: containsNakedEstimate,
};

// Three notional "modes". The point of the contract is that the gate
// and resolver expose ZERO surface area where these labels can take
// effect — the labels are local to the test and never reach the
// production code under test.
const MODES = ["user", "admin", "benchmark"] as const;
type Mode = (typeof MODES)[number];

function locksOfGate(synth: string | null) {
  const r = truthIntegrityGate({ synth, advisoryRecovery: null, validatorOptions: VALIDATOR_OPTIONS });
  return {
    body: r.body,
    chosenSource: r.metadata?.chosenSource ?? null,
    publicFallbackSource: r.metadata?.publicFallback?.source ?? null,
    publicFallbackChosenLen: r.metadata?.publicFallback?.chosenLen ?? null,
  };
}

function locksOfResolver(input: { synth: string | null; baseline: string | null }) {
  // The resolver intentionally still ACCEPTS `standardOutput` on its
  // input shape (sessions persist baseline for comparison rendering) —
  // the parity contract proves the locked fields don't drift no matter
  // what value rides on that comparison-only slot.
  const o = resolveTerminalOutcome({
    sessionId: 11215,
    userInput: "Task 1215 locked field parity fixture data.",  // non-answerable: no question framing → #1282 does not fire
    standardOutput: input.baseline,
    synthesizedOutput: input.synth,
  });
  return {
    publicationState: o.publicationState,
    publicationReasonCode: o.publicationReasonCode,
    finalAnswer: o.finalAnswer,
    chosenSource: o.truthIntegrityMetadata?.chosenSource ?? null,
    synthOutputClass: o.truthIntegrityMetadata?.synthOutputClass ?? null,
    publicFallbackSource: o.truthIntegrityMetadata?.publicFallback?.source ?? null,
    publicFallbackChosenLen: o.truthIntegrityMetadata?.publicFallback?.chosenLen ?? null,
  };
}

const SUBSTANTIVE_SYNTH =
  "Recommendation: stage the smaller pilot in Q3 contingent on legal sign-off. The dominant constraint is the regulatory deadline. Escalate within forty-eight hours if the pilot exceeds two hundred users in week one.";
const SUBSTANTIVE_BASELINE =
  "Suggestion: launch the broader rollout in Q3 once legal review concludes. The primary constraint is the regulatory milestone. Reassess within forty-eight hours if user counts exceed two hundred during the first week.";
const TINY_SYNTH = "ok"; // fails substantive-body floor

describe("Protocol parity lock — gate locked fields are byte-equal across modes (Task #1215 F-001)", () => {
  it("substantive synth: gate output is byte-equal in user / admin / benchmark", () => {
    const results = new Map<Mode, ReturnType<typeof locksOfGate>>();
    for (const m of MODES) results.set(m, locksOfGate(SUBSTANTIVE_SYNTH));
    const userLocks = results.get("user")!;
    expect(results.get("admin")).toEqual(userLocks);
    expect(results.get("benchmark")).toEqual(userLocks);
    // Pin the dominant invariants explicitly so a regression that
    // collapses chosenSource to null while maintaining cross-mode
    // equivalence still fails the test.
    expect(userLocks.body).toBe(SUBSTANTIVE_SYNTH);
    expect(userLocks.chosenSource).toBe("synth");
  });

  it("withhold: gate output is byte-equal in user / admin / benchmark when synth is absent", () => {
    const results = new Map<Mode, ReturnType<typeof locksOfGate>>();
    for (const m of MODES) results.set(m, locksOfGate(null));
    const userLocks = results.get("user")!;
    expect(results.get("admin")).toEqual(userLocks);
    expect(results.get("benchmark")).toEqual(userLocks);
    expect(userLocks.chosenSource).toBe("none");
  });
});

describe("Protocol parity lock — resolver locked fields are byte-equal across modes (Task #1215 F-002)", () => {
  it("substantive synth + substantive baseline: resolver locked fields are byte-equal in user / admin / benchmark", () => {
    const results = new Map<Mode, ReturnType<typeof locksOfResolver>>();
    for (const m of MODES) {
      results.set(m, locksOfResolver({ synth: SUBSTANTIVE_SYNTH, baseline: SUBSTANTIVE_BASELINE }));
    }
    const userLocks = results.get("user")!;
    expect(results.get("admin")).toEqual(userLocks);
    expect(results.get("benchmark")).toEqual(userLocks);
    // The published answer MUST come from synth, never from baseline,
    // even though baseline is a substantive body sitting on the
    // session row. This is the F-002 lock at the resolver boundary.
    expect(userLocks.finalAnswer).toBe(SUBSTANTIVE_SYNTH);
    expect(userLocks.chosenSource).toBe("synth");
    expect(userLocks.publicationState).toBe("certified");
    expect(userLocks.finalAnswer).not.toContain("Suggestion: launch the broader rollout");
  });

  it("unsafe synth + substantive baseline: resolver WITHHOLDS uniformly (no baseline promotion in any mode)", () => {
    // Guard: the fixture userInput in locksOfResolver must stay non-answerable.
    // If isAnswerable() ever returns true for it, #1282 fires and produces advisory
    // instead of withheld — breaking the F-002 invariant this test locks.
    expect(isAnswerable("Task 1215 locked field parity fixture data.")).toBe(false);
    const results = new Map<Mode, ReturnType<typeof locksOfResolver>>();
    for (const m of MODES) {
      results.set(m, locksOfResolver({ synth: TINY_SYNTH, baseline: SUBSTANTIVE_BASELINE }));
    }
    const userLocks = results.get("user")!;
    expect(results.get("admin")).toEqual(userLocks);
    expect(results.get("benchmark")).toEqual(userLocks);
    expect(userLocks.publicationState).toBe("withheld");
    expect(userLocks.chosenSource).toBe("none");
    // The baseline body MUST NOT leak into the published payload in any
    // mode — this is the F-002 invariant the audit cited.
    expect(userLocks.finalAnswer).not.toContain("Suggestion: launch the broader rollout");
  });
});
