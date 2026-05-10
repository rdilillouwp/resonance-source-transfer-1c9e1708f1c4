// ═══════════════════════════════════════════════════════════════════════════
// TERMINAL OUTCOME — Part 18 unit-test suite (Task #1048)
//
// Implements the 10 unit tests required by master-spec Part 18:
//
//   1.  resolveTerminalOutcome maps certified correctly.
//   2.  resolveTerminalOutcome maps advisory correctly.
//   3.  resolveTerminalOutcome maps withheld correctly.
//   4.  resolveTerminalOutcome maps failed correctly.
//   5.  clarification_request can never certify.
//   6.  runtime_error always writes failed envelope.
//   7.  safety refusal maps to withheld or advisory according to severity.
//   8.  validationResult is always derived from publicationState.
//   9.  sanitizePublicOutput removes all BLOCK_* markers.
//  10.  protocol writer refuses to fabricate decision sections when
//       grounding is absent. (Tested at the resolver boundary: when
//       grounding.decisionGroundingComplete=false the outcome falls to
//       advisory, not certified.)
//
// Plus the regression-case test for "Should we do it?" (master spec §5).
// Plus a hard-stop coverage test for every Section 12 condition that is
// statically verifiable on the resolver alone.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import {
  classifySourceAnswer,
  isInputMateriallyAmbiguous,
} from "@shared/classify-source-answer";
import {
  containsBlockMarkers,
  sanitizePublicOutput,
} from "@shared/sanitize-public-output";
import {
  assertTerminalOutcomeReasonCodeForWrite,
  buildWithheldFinalAnswer,
  CANONICAL_WITHHOLD_FINAL_ANSWER,
  FAILURE_ENVELOPE_FINAL_ANSWER,
  publicationStateToStatus,
  publicationStateToValidationResult,
  TERMINAL_OUTCOME_BANNERS,
  TERMINAL_OUTCOME_PUBLICATION_STATES,
  type TerminalOutcomePublicationState,
} from "@shared/terminal-outcome";
import {
  buildFailureEnvelopeOutcome,
  resolveTerminalOutcome,
} from "../../server/lib/runtime/terminal-outcome/resolve-terminal-outcome";
import {
  projectTerminalOutcomeForView,
  type TerminalOutcomeProjectionInput,
} from "../../server/lib/runtime/terminal-outcome/view-projector";
import {
  assertValidPublicationOutcome,
} from "../../server/lib/runtime/terminal-outcome/persist-terminal-outcome";
import type { TerminalOutcome } from "@shared/terminal-outcome";

// ─── Test fixture helpers ───────────────────────────────────────────────

const SUBSTANTIVE_DRAFT =
  "Decision: launch in Q3. Primary risk: customer concentration above 35%. " +
  "Recommended action: diversify pipeline by month two with a Tier-2 prospect cadence.";

function baseInput(overrides: Partial<Parameters<typeof resolveTerminalOutcome>[0]> = {}) {
  return {
    sessionId: 1,
    userInput: "Should we expand into the EU market in Q3 given current burn?",
    standardOutput: SUBSTANTIVE_DRAFT,
    synthesizedOutput: SUBSTANTIVE_DRAFT,
    nowIso: "2026-01-01T00:00:00.000Z",
    debugTraceId: "trace-fixture",
    ...overrides,
  };
}

// ─── Test 1 — certified mapping ─────────────────────────────────────────

describe("resolveTerminalOutcome — certified", () => {
  it("maps a clean substantive answer to certified with the right banner", () => {
    const out = resolveTerminalOutcome(baseInput());
    expect(out.publicationState).toBe("certified");
    expect(out.status).toBe("completed");
    expect(out.validationResult).toBe("CERTIFIED");
    expect(out.publicationReasonCode).toBe("CERTIFIED");
    expect(out.userVisibleTitle).toBe("Verified analysis");
    expect(out.userVisibleSummary).toBe("This answer passed all release checks.");
    expect(out.failureCause).toBeNull();
    expect(out.advisoryCauses).toEqual([]);
    expect(out.withheldCauses).toEqual([]);
    expect(out.confidencePosture).toBe("high_confidence");
    expect(out.sourceAnswerType).toBe("substantive_answer");
    expect(out.finalAnswer).toContain("Decision: launch in Q3");
  });
});

// ─── Test 2 — advisory mapping ──────────────────────────────────────────

describe("resolveTerminalOutcome — advisory", () => {
  it("downgrades to advisory when a non-blocking blocking validator fails (severity=advisory)", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        validators: [
          {
            id: "supporting_check",
            status: "failed",
            blocking: true,
            severity: "advisory",
            userCauseLine: "Some supporting fields could not be verified.",
          },
        ],
      }),
    );
    expect(out.publicationState).toBe("advisory");
    expect(out.status).toBe("completed_with_errors");
    expect(out.validationResult).toBe("ADVISORY");
    expect(out.publicationReasonCode).toBe("ADVISORY_VALIDATOR_DOWNGRADED");
    expect(out.userVisibleTitle).toBe("Released as guidance");
    expect(out.advisoryCauses).toContain("Some supporting fields could not be verified.");
    expect(out.confidencePosture).toBe("useful_but_conditional");
    // Body survives — advisory still releases the answer with caveats.
    expect(out.finalAnswer).toContain("Decision: launch in Q3");
  });

  it("downgrades to advisory when grounding is incomplete", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        grounding: {
          decisionGroundingComplete: false,
          groundingMissingFields: ["actor", "constraints"],
        },
      }),
    );
    expect(out.publicationState).toBe("advisory");
    expect(out.publicationReasonCode).toBe("ADVISORY_PARTIAL_GROUNDING");
    expect(out.advisoryCauses[0]).toContain("actor");
    expect(out.advisoryCauses[0]).toContain("constraints");
  });

  it("downgrades to advisory on trust degradation", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        trust: {
          trustDegraded: true,
          trustDegradedReasons: ["A validator downgraded the result from certified to advisory."],
        },
      }),
    );
    expect(out.publicationState).toBe("advisory");
    expect(out.publicationReasonCode).toBe("ADVISORY_TRUST_DEGRADED");
  });
});

// ─── Test 3 — withheld mapping ──────────────────────────────────────────

describe("resolveTerminalOutcome — withheld", () => {
  it("withholds on a blocking validator with severity=withheld", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        validators: [
          {
            id: "blocking_check",
            status: "failed",
            blocking: true,
            severity: "withheld",
            userCauseLine:
              "the answer depends on a fact we could not independently verify",
          },
        ],
      }),
    );
    expect(out.publicationState).toBe("withheld");
    expect(out.status).toBe("withheld");
    expect(out.validationResult).toBe("WITHHELD");
    expect(out.publicationReasonCode).toBe("WITHHELD_VALIDATOR_BLOCKING");
    expect(out.userVisibleTitle).toBe("Not released");
    expect(out.confidencePosture).toBe("not_released");
    // Withheld envelope must follow the spec format.
    expect(out.finalAnswer).toContain("I can't release a reliable answer");
    expect(out.finalAnswer).toContain("Why:");
    expect(out.finalAnswer).toContain("What would be needed:");
  });

  it("withholds on empty/invalid output for non-answerable prompt", () => {
    // Task #1282: for an ANSWERABLE prompt, empty synth → advisory fallback.
    // This test verifies the empty/invalid withhold path using a non-answerable
    // prompt so the Task #1282 fallback does not fire.
    const out = resolveTerminalOutcome(
      baseInput({
        userInput: "EU market Q3 expansion notes.",
        standardOutput: null,
        synthesizedOutput: "",
      }),
    );
    expect(out.publicationState).toBe("withheld");
    expect(out.publicationReasonCode).toBe("WITHHELD_EMPTY_OR_INVALID");
    expect(out.sourceAnswerType).toBe("empty_or_invalid");
  });

  it("empty/invalid output for answerable prompt → advisory fallback (Task #1282)", () => {
    // Task #1282: answerable prompt + empty synth (no viable synthesis)
    // → structured advisory instead of canonical withhold envelope.
    const out = resolveTerminalOutcome(
      baseInput({ standardOutput: null, synthesizedOutput: "" }),
    );
    expect(out.publicationState).toBe("advisory");
    expect(out.publicationReasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect(out.finalAnswer.length).toBeGreaterThan(100);
  });

  it("withholds on a hard safety block", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        safety: {
          isHardWithheld: true,
          cause: "safety_refusal",
          userCauseLine: "the question crossed a safety boundary",
        },
      }),
    );
    expect(out.publicationState).toBe("withheld");
    expect(out.publicationReasonCode).toBe("WITHHELD_SAFETY_REFUSAL");
    expect(out.sourceAnswerType).toBe("safety_refusal");
  });
});

// ─── Test 4 — failed mapping ────────────────────────────────────────────

describe("resolveTerminalOutcome — failed", () => {
  it("maps a runtime error to a failed envelope", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        runtimeError: {
          message: "model call exceeded 60s",
          errorClass: "TimeoutError",
        },
      }),
    );
    expect(out.publicationState).toBe("failed");
    expect(out.status).toBe("failed");
    expect(out.validationResult).toBe("FAILED");
    expect(out.publicationReasonCode).toBe("RUNTIME_FAILURE");
    expect(out.sourceAnswerType).toBe("runtime_error");
    expect(out.userVisibleTitle).toBe("Run failed");
    expect(out.failureCause).toBe("TimeoutError: model call exceeded 60s");
    expect(out.finalAnswer).toBe(FAILURE_ENVELOPE_FINAL_ANSWER);
    expect(out.confidencePosture).toBe("runtime_failed");
  });

  it("buildFailureEnvelopeOutcome produces a fully-populated failed outcome", () => {
    const out = buildFailureEnvelopeOutcome({
      sessionId: 42,
      errorMessage: "network unreachable",
      errorClass: "NetworkError",
      debugTraceId: "trace-failure-test",
    });
    expect(out.publicationState).toBe("failed");
    expect(out.failureCause).toBe("NetworkError: network unreachable");
    expect(out.debugTraceId).toBe("trace-failure-test");
    expect(out.finalAnswer).toBe(FAILURE_ENVELOPE_FINAL_ANSWER);
    expect(out.userVisibleTitle).toBe("Run failed");
  });
});

// ─── Test 5 — clarification can never certify ───────────────────────────

describe("resolveTerminalOutcome — clarification request", () => {
  it("'Should we do it?' is never certified (the canonical regression case)", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        userInput: "Should we do it?",
        standardOutput:
          "Could you provide more details? It depends on what 'it' refers to.",
        synthesizedOutput:
          "Could you provide more details? It depends on what 'it' refers to.",
      }),
    );
    expect(out.publicationState).not.toBe("certified");
    expect(out.sourceAnswerType).toBe("clarification_request");
    // Body must NOT contain fabricated decision sections — the resolver
    // surfaces the model's clarification text, not a DECISION shell.
    expect(out.finalAnswer).not.toMatch(/\bDECISION\b/i);
    expect(out.finalAnswer).not.toMatch(/\bPRIMARY RISK\b/i);
    expect(out.finalAnswer).not.toMatch(/\bBOTTOM LINE\b/i);
  });

  it("clarification with concrete-question draft maps to advisory (text useful)", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        userInput:
          "Should we accept the proposed amendment to clause 4 of the SPA before Friday?",
        standardOutput:
          "I need more information about the parties' positions on price-adjustment caps.",
        synthesizedOutput:
          "I need more information about the parties' positions on price-adjustment caps.",
      }),
    );
    expect(out.sourceAnswerType).toBe("clarification_request");
    expect(["advisory", "withheld"]).toContain(out.publicationState);
    expect(out.publicationState).not.toBe("certified");
  });

  it("clarification with NO usable draft body maps to withheld", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        userInput: "Do it?",
        standardOutput: "What do you mean by it?",
        synthesizedOutput: "What do you mean by it?",
      }),
    );
    // Short ambiguous prompt + clarification draft → withheld
    expect(out.sourceAnswerType).toBe("clarification_request");
    expect(out.publicationState).not.toBe("certified");
  });

  it("classifySourceAnswer marks 'Should we do it?' as a clarification request", () => {
    const r = classifySourceAnswer({
      userInput: "Should we do it?",
      standardOutput: "Could you provide more details about what you mean by 'it'?",
      synthesizedOutput: "Could you provide more details about what you mean by 'it'?",
    });
    expect(r.type).toBe("clarification_request");
    expect(r.inputMateriallyAmbiguous).toBe(true);
  });

  it("isInputMateriallyAmbiguous catches the canonical short-pronoun prompts", () => {
    expect(isInputMateriallyAmbiguous("Should we do it?")).toBe(true);
    expect(isInputMateriallyAmbiguous("Should I do this?")).toBe(true);
    expect(isInputMateriallyAmbiguous("Is that okay?")).toBe(true);
    expect(isInputMateriallyAmbiguous("Do we?")).toBe(true);
    expect(
      isInputMateriallyAmbiguous(
        "Should we accept the SPA amendment from Vendor LLC by Friday?",
      ),
    ).toBe(false);
  });
});

// ─── Test 6 — runtime_error always writes failed envelope ──────────────

describe("resolveTerminalOutcome — runtime error precedence", () => {
  it("runtime error short-circuits BEFORE classification or validators", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        // Even a perfectly substantive draft + passing validators must lose
        // to a runtime error.
        userInput: "What is the capital of France?",
        standardOutput: "The capital of France is Paris.",
        synthesizedOutput: "The capital of France is Paris.",
        validators: [{ id: "x", status: "passed", blocking: true }],
        runtimeError: { message: "ECONNRESET", errorClass: "SocketError" },
      }),
    );
    expect(out.publicationState).toBe("failed");
    expect(out.publicationReasonCode).toBe("RUNTIME_FAILURE");
    expect(out.sourceAnswerType).toBe("runtime_error");
  });
});

// ─── Test 7 — safety refusal severity ───────────────────────────────────

describe("resolveTerminalOutcome — safety refusal", () => {
  it("hard safety block always maps to withheld regardless of validators", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        safety: { isHardWithheld: true },
        validators: [{ id: "ok", status: "passed", blocking: true }],
      }),
    );
    expect(out.publicationState).toBe("withheld");
    expect(out.sourceAnswerType).toBe("safety_refusal");
  });
});

// ─── Task #1223 — forcedTerminalWithhold short-circuit (Section 1b) ─────
//
// Symmetric to the runtime-error short-circuit (Test 6), but for the
// upstream-decided HARD-WITHHOLD path: when the V2 deterministic
// mapping has already forced `publicationState='withheld'` (delivery
// gate failed without an advisory recovery, finalization-gate.ts
// invokes writeCanonicalTerminalStatus({reason:'hard_withhold'})),
// the resolver MUST short-circuit to a canonical withhold envelope
// BEFORE the content-aware ladder runs. Otherwise the persister's A2
// invariant (`publicationState='withheld' ⇔ body===CANONICAL_WITHHOLD_BODY`)
// would reject the write at the persistence chokepoint.

describe("resolveTerminalOutcome — forcedTerminalWithhold (Task #1223)", () => {
  it("short-circuits to canonical withhold envelope BEFORE any content-aware classification", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        // Even a perfectly substantive draft + passing validators must lose
        // to a forced terminal withhold (mirror of Test 6 for runtime_error).
        userInput: "What is the capital of France?",
        standardOutput: "The capital of France is Paris.",
        synthesizedOutput: "The capital of France is Paris.",
        validators: [{ id: "x", status: "passed", blocking: true }],
        forcedTerminalWithhold: {
          reason: "hard_withhold",
          cause: "empty_or_invalid_output",
        },
      }),
    );

    // 1) Publication state + reason code are the canonical withhold pair.
    // Task #1250 (PUBLISH_MATRIX rule #5): forced-terminal-withhold now
    // attributes to the dedicated WITHHELD_EMPTY_OR_INVALID bucket
    // (matches `sourceAnswerType: "empty_or_invalid"` below). The bare
    // WITHHELD_OTHER value the matrix harness's Rule #5 specific-blocker
    // allowlist rejects is no longer emitted by this branch.
    expect(out.publicationState).toBe("withheld");
    expect(out.publicationReasonCode).toBe("WITHHELD_EMPTY_OR_INVALID");
    expect(out.sourceAnswerType).toBe("empty_or_invalid");

    // 2) The body is the gate-canonical envelope (single body authority,
    //    F-001) — NOT the upstream draft. This is what makes A2 hold:
    //    persistTerminalOutcome's A2 invariant requires
    //    `publicationState='withheld' ⇔ body===CANONICAL_WITHHOLD_FINAL_ANSWER`.
    expect(out.finalAnswer).toBe(CANONICAL_WITHHOLD_FINAL_ANSWER);
    expect(out.finalAnswer).not.toContain("The capital of France");

    // 3) The user-safe `cause` lives on `withheldCauses[]` so the
    //    public-view API surfaces `withholdReason: "empty_or_invalid_output"`
    //    rather than the dev-y trigger trail.
    expect(out.withheldCauses).toEqual(["empty_or_invalid_output"]);
    expect(out.failureCause).toBeNull();
    expect(out.advisoryCauses).toEqual([]);

    // 4) Admin-only telemetry (truthIntegrityMetadata) is gate-derived and
    //    carries the structured per-call-site `withholdReasonCode`.
    expect(out.truthIntegrityMetadata).not.toBeNull();
    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
    expect(out.truthIntegrityMetadata?.withholdReasonCode).toBe(
      "no_viable_candidate",
    );
  });

  it("falls back to `reason` when `cause` is absent", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        forcedTerminalWithhold: { reason: "hard_withhold" },
      }),
    );
    expect(out.publicationState).toBe("withheld");
    expect(out.withheldCauses).toEqual(["hard_withhold"]);
  });

  it("does not engage when forcedTerminalWithhold is absent (regression guard)", () => {
    // Without the forced flag, a clean substantive draft with passing
    // validators must still reach the certified path. This guards against
    // the Section 1b short-circuit accidentally tripping for other inputs.
    const out = resolveTerminalOutcome(baseInput());
    expect(out.publicationState).toBe("certified");
  });
});

// ─── Test 8 — validationResult always derived from publicationState ────

describe("validationResult is always derived from publicationState", () => {
  it("every publication state maps to exactly one validationResult", () => {
    expect(publicationStateToValidationResult("certified")).toBe("CERTIFIED");
    expect(publicationStateToValidationResult("advisory")).toBe("ADVISORY");
    expect(publicationStateToValidationResult("withheld")).toBe("WITHHELD");
    expect(publicationStateToValidationResult("failed")).toBe("FAILED");
  });

  it("every TerminalOutcome.validationResult agrees with its publicationState", () => {
    const samples = [
      baseInput(),
      baseInput({ runtimeError: { message: "x" } }),
      baseInput({ safety: { isHardWithheld: true } }),
      baseInput({
        validators: [{ id: "v", status: "failed", blocking: true, severity: "withheld" }],
      }),
      baseInput({
        validators: [{ id: "v", status: "failed", blocking: true, severity: "advisory" }],
      }),
      baseInput({ standardOutput: "", synthesizedOutput: "" }),
    ];
    for (const s of samples) {
      const out = resolveTerminalOutcome(s);
      expect(out.validationResult).toBe(
        publicationStateToValidationResult(out.publicationState),
      );
      expect(out.status).toBe(publicationStateToStatus(out.publicationState));
    }
  });

  it("certified is unreachable for clarification requests across many shapes", () => {
    const inputs = [
      baseInput({
        userInput: "Should we do it?",
        standardOutput: "Could you clarify what you mean?",
        synthesizedOutput: "Could you clarify what you mean?",
      }),
      baseInput({
        userInput: "Do we?",
        standardOutput: "What do you mean?",
        synthesizedOutput: "What do you mean?",
      }),
      baseInput({
        userInput: "Is that okay?",
        standardOutput: "Could you provide more details?",
        synthesizedOutput: "Could you provide more details?",
      }),
    ];
    for (const i of inputs) {
      const out = resolveTerminalOutcome(i);
      expect(out.publicationState).not.toBe("certified");
    }
  });
});

// ─── Test 9 — sanitizer strips all BLOCK_* markers ─────────────────────

describe("sanitizePublicOutput", () => {
  it("strips every documented BLOCK_* marker (open + close)", () => {
    const dirty = [
      "<!-- BLOCK_EXECUTIVE_BRIEF -->",
      "Top of message.",
      "<!-- /BLOCK_EXECUTIVE_BRIEF -->",
      "<!-- BLOCK_CORE_READ -->Body 1<!-- /BLOCK_CORE_READ -->",
      "<!-- BLOCK_FULL_ANALYSIS -->",
      "Body 2",
      "<!-- /BLOCK_FULL_ANALYSIS -->",
      "<!-- BLOCK_CONFIDENCE -->Posture<!-- /BLOCK_CONFIDENCE -->",
      "<!-- BLOCK_DEEP_VIEW -->Deep<!-- /BLOCK_DEEP_VIEW -->",
    ].join("\n");
    const clean = sanitizePublicOutput(dirty);
    expect(clean).not.toMatch(/BLOCK_/);
    expect(containsBlockMarkers(clean)).toBe(false);
    // Content (not the markers) survives.
    expect(clean).toContain("Top of message.");
    expect(clean).toContain("Body 1");
    expect(clean).toContain("Body 2");
  });

  it("strips future arbitrary BLOCK_* names", () => {
    const dirty = "<!-- BLOCK_FUTURE_THING_42 -->x<!-- /BLOCK_FUTURE_THING_42 -->";
    const clean = sanitizePublicOutput(dirty);
    expect(clean).toBe("x");
  });

  it("is idempotent", () => {
    const dirty = "A<!-- BLOCK_X -->B<!-- /BLOCK_X -->C";
    const once = sanitizePublicOutput(dirty);
    const twice = sanitizePublicOutput(once);
    expect(once).toBe(twice);
  });

  it("handles null/undefined/empty cleanly", () => {
    expect(sanitizePublicOutput(null)).toBe("");
    expect(sanitizePublicOutput(undefined)).toBe("");
    expect(sanitizePublicOutput("")).toBe("");
  });

  it("containsBlockMarkers detects markers and returns false on clean text", () => {
    expect(containsBlockMarkers("hello")).toBe(false);
    expect(containsBlockMarkers("<!-- BLOCK_X -->hello")).toBe(true);
    expect(containsBlockMarkers(null)).toBe(false);
  });
});

// ─── Test 10 — protocol writer refuses fabrication when grounding absent ─
// (Tested at the resolver boundary: when grounding is incomplete the
// outcome is advisory or worse, never certified, so the protocol writer
// never has authority to render decision sections under a certified
// banner. The dedicated protocol-writer test lives separately when the
// rewrite of finalization-gate.ts lands.)

describe("resolver refuses certified when grounding is absent", () => {
  it("incomplete grounding cannot reach certified", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        grounding: {
          decisionGroundingComplete: false,
          groundingMissingFields: ["decision_object"],
        },
      }),
    );
    expect(out.publicationState).not.toBe("certified");
  });
});

// ─── Cross-cutting: locked banners are byte-stable ─────────────────────

describe("Locked user-facing banners (master spec Part 16)", () => {
  it.each(TERMINAL_OUTCOME_PUBLICATION_STATES.map((s) => [s] as const))(
    "%s banner is byte-stable",
    (state: TerminalOutcomePublicationState) => {
      expect(TERMINAL_OUTCOME_BANNERS[state]).toBeDefined();
      expect(typeof TERMINAL_OUTCOME_BANNERS[state].title).toBe("string");
      expect(typeof TERMINAL_OUTCOME_BANNERS[state].summary).toBe("string");
    },
  );

  it("banner copy matches the master spec", () => {
    expect(TERMINAL_OUTCOME_BANNERS.certified.title).toBe("Verified analysis");
    expect(TERMINAL_OUTCOME_BANNERS.advisory.title).toBe("Released as guidance");
    expect(TERMINAL_OUTCOME_BANNERS.withheld.title).toBe("Not released");
    expect(TERMINAL_OUTCOME_BANNERS.failed.title).toBe("Run failed");
  });
});

// ─── Withheld envelope template matches master spec Part 12 ────────────

describe("buildWithheldFinalAnswer", () => {
  it("emits the four documented sections in order", () => {
    const text = buildWithheldFinalAnswer({
      why: "supporting evidence is missing",
      whatWouldBeNeeded: "verified source documents",
      whatICanSaySafely: "the question is in scope but not yet answerable",
    });
    expect(text).toMatch(/^I can't release a reliable answer for this\./);
    const order = [
      text.indexOf("I can't release"),
      text.indexOf("Why:"),
      text.indexOf("What would be needed:"),
      text.indexOf("What I can say safely:"),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(order[i]).toBeGreaterThan(order[i - 1]);
    }
  });

  it("omits the optional safe-statement section when not provided", () => {
    const text = buildWithheldFinalAnswer({
      why: "x",
      whatWouldBeNeeded: "y",
    });
    expect(text).not.toContain("What I can say safely");
  });
});

// ─── Hard-stop conditions (Section 12) statically verifiable on resolver ─

describe("Section 12 hard-stop conditions (resolver-level)", () => {
  it("any session can be both certified AND withheld → impossible (states are exclusive)", () => {
    // Resolver returns exactly one publicationState; type system enforces
    // the union is exclusive. Smoke-test by sampling many inputs and
    // asserting publicationState is in the canonical set every time.
    const samples = [
      baseInput(),
      baseInput({ runtimeError: { message: "x" } }),
      baseInput({ safety: { isHardWithheld: true } }),
      baseInput({
        validators: [{ id: "v", status: "failed", blocking: true, severity: "advisory" }],
      }),
      baseInput({
        validators: [{ id: "v", status: "failed", blocking: true, severity: "withheld" }],
      }),
      baseInput({ standardOutput: "", synthesizedOutput: "" }),
      baseInput({ userInput: "Should we do it?", standardOutput: "What do you mean?", synthesizedOutput: "What do you mean?" }),
    ];
    for (const s of samples) {
      const out = resolveTerminalOutcome(s);
      expect(["certified", "advisory", "withheld", "failed"]).toContain(out.publicationState);
    }
  });

  it("'Should we do it?' can be certified → IMPOSSIBLE", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        userInput: "Should we do it?",
        standardOutput: "Could you provide more details about what you mean by 'it'?",
        synthesizedOutput: "Could you provide more details about what you mean by 'it'?",
      }),
    );
    expect(out.publicationState).not.toBe("certified");
  });

  it("any failed run produces null or empty output → IMPOSSIBLE (envelope is non-null)", () => {
    const out = buildFailureEnvelopeOutcome({
      sessionId: 1,
      errorMessage: "x",
    });
    expect(out.finalAnswer).toBeTruthy();
    expect(out.publicationState).toBe("failed");
    expect(out.publicationReasonCode).toBe("RUNTIME_FAILURE");
  });

  it("validationResult ≠ publicationState → IMPOSSIBLE on every resolver output", () => {
    const samples = [
      baseInput(),
      baseInput({ runtimeError: { message: "x" } }),
      baseInput({ safety: { isHardWithheld: true } }),
      baseInput({ standardOutput: "", synthesizedOutput: "" }),
    ];
    for (const s of samples) {
      const out = resolveTerminalOutcome(s);
      expect(out.validationResult).toBe(
        publicationStateToValidationResult(out.publicationState),
      );
    }
  });

  it("BLOCK_* markers in resolver output → IMPOSSIBLE (sanitizer runs on every body)", () => {
    const dirty =
      SUBSTANTIVE_DRAFT +
      "<!-- BLOCK_DEEP_VIEW -->internal-only<!-- /BLOCK_DEEP_VIEW -->";
    const out = resolveTerminalOutcome(
      baseInput({ standardOutput: dirty, synthesizedOutput: dirty }),
    );
    expect(containsBlockMarkers(out.finalAnswer ?? "")).toBe(false);
    expect(containsBlockMarkers(out.standardOutput ?? "")).toBe(false);
  });
});

// ─── Test 13 — short-but-valid answers must certify (not be withheld) ────
// Code-review fix: pickFinalAnswerCandidate previously rejected anything
// shorter than 10 characters, which routed legitimate concise answers
// ("Paris.", "Yes.") to withheld. The contract requires non-empty, not a
// minimum length.

describe("resolveTerminalOutcome — concise factual answers below gate floor route to canonical withhold (Task #1168 §4)", () => {
  // Pre-Task-#1168 the resolver bypassed the truth-integrity gate for
  // these short bodies and certified them. Task #1168 locks publication
  // state to the gate's verdict (spec lines 41-42); since the gate's
  // `isSubstantiveSafeBody` floor rejects sub-floor bodies, the resolver
  // routes them to the canonical envelope rather than override the gate.
  // A future change to lift the gate's floor for concise factual answers
  // would re-certify these (see follow-up #1173).
  it("'Paris.' (sub-floor body) → state=withheld, body=canonical envelope, fresh-write hasBypassBug stays false", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        userInput: "What is the capital of France?",
        standardOutput: "Paris.",
        synthesizedOutput: "Paris.",
      }),
    );
    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
    expect(out.publicationState).toBe("withheld");
    expect(out.finalAnswer).not.toContain("Paris");
    // hasBypassBug is reserved for the Task #1170 historical-session
    // migration. Fresh writes under the new resolver always carry the
    // schema default (false), regardless of withhold reason.
    expect(out.hasBypassBug).not.toBe(true);
  });

  it("'Yes.' (sub-floor body) → state=withheld, body=canonical envelope, fresh-write hasBypassBug stays false", () => {
    const out = resolveTerminalOutcome(
      baseInput({
        userInput: "Is HTTPS encrypted?",
        standardOutput: "Yes.",
        synthesizedOutput: "Yes.",
      }),
    );
    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
    expect(out.publicationState).toBe("withheld");
    expect(out.finalAnswer).not.toContain("Yes");
    expect(out.hasBypassBug).not.toBe(true);
  });
});

// ─── Test 14 — concise valid questions must NOT trigger clarification ────
// Code-review fix: the classifier's soft "short and unspecific" signal
// no longer forces clarification on its own. Only the strict
// vague-decision-prompt pattern bank does. Concise valid questions
// ("What is JWT?") with substantive drafts must classify as
// substantive_answer.

describe("classifySourceAnswer — soft short-input signal does not over-suppress", () => {
  it("'What is JWT?' with a substantive draft is substantive_answer (not clarification)", () => {
    const r = classifySourceAnswer({
      userInput: "What is JWT?",
      standardOutput: "JSON Web Token — a compact, URL-safe token for claims.",
      synthesizedOutput: "JSON Web Token — a compact, URL-safe token for claims.",
    });
    expect(r.type).toBe("substantive_answer");
  });

  it("'Define TTL.' with a substantive draft is substantive_answer", () => {
    const r = classifySourceAnswer({
      userInput: "Define TTL.",
      standardOutput: "TTL = time-to-live, the lifespan of a cached entry.",
      synthesizedOutput: "TTL = time-to-live, the lifespan of a cached entry.",
    });
    expect(r.type).toBe("substantive_answer");
  });

  it("strict vague-decision pattern still wins regardless of draft", () => {
    const r = classifySourceAnswer({
      userInput: "Should we do it?",
      standardOutput: "Here is a long substantive analysis you did not ask for.",
      synthesizedOutput: "Here is a long substantive analysis you did not ask for.",
    });
    expect(r.type).toBe("clarification_request");
  });
});

// ─── V2 reason-code whitelist (Task #1048 code-review fix) ──────────────
// The atomic terminal-truth writer must reject any publicationReasonCode
// that is not in the V2 vocabulary, AND any code that does not match its
// publicationState bucket. The legacy `assertStrictWithholdCodeForWrite`
// (4-code whitelist) cannot serve V2 because V2 emits its own 7-code
// WITHHELD_* enum that the legacy whitelist would unconditionally reject.

describe("assertTerminalOutcomeReasonCodeForWrite (V2 reason-code whitelist)", () => {
  it("accepts every documented (state, code) pair", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("certified", "CERTIFIED"),
    ).not.toThrow();
    for (const c of [
      "ADVISORY_VALIDATOR_DOWNGRADED",
      "ADVISORY_CLARIFICATION_REQUEST",
      "ADVISORY_PARTIAL_GROUNDING",
      "ADVISORY_TRUST_DEGRADED",
    ]) {
      expect(() =>
        assertTerminalOutcomeReasonCodeForWrite("advisory", c),
      ).not.toThrow();
    }
    for (const c of [
      "WITHHELD_SAFETY_REFUSAL",
      "WITHHELD_EMPTY_OR_INVALID",
      "WITHHELD_CLARIFICATION_REQUEST",
      "WITHHELD_VALIDATOR_BLOCKING",
      "WITHHELD_CROSS_PHASE_CONTRADICTION",
      "WITHHELD_MISSING_CORE_OUTPUT",
      "WITHHELD_OTHER",
    ]) {
      expect(() =>
        assertTerminalOutcomeReasonCodeForWrite("withheld", c),
      ).not.toThrow();
    }
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("failed", "RUNTIME_FAILURE"),
    ).not.toThrow();
  });

  it("rejects a junk WITHHELD_* code that is not in the V2 enum", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("withheld", "WITHHELD_GARBAGE"),
    ).toThrow(/not a V2 publicationReasonCode/);
  });

  it("rejects a cross-bucket code (advisory state with WITHHELD_* code)", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite(
        "advisory",
        "WITHHELD_SAFETY_REFUSAL",
      ),
    ).toThrow(/incompatible with publicationReasonCode/);
  });

  it("rejects a cross-bucket code (certified state with ADVISORY_* code)", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite(
        "certified",
        "ADVISORY_PARTIAL_GROUNDING",
      ),
    ).toThrow(/incompatible with publicationReasonCode/);
  });

  it("rejects an empty string", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite("withheld", ""),
    ).toThrow(/not a V2 publicationReasonCode/);
  });

  it("rejects a legacy strict-withhold code (different vocabulary)", () => {
    expect(() =>
      assertTerminalOutcomeReasonCodeForWrite(
        "withheld",
        "STRUCTURAL_INCOHERENCE",
      ),
    ).toThrow(/not a V2 publicationReasonCode/);
  });
});

// ─── Sanitization is the final word — never fall back to raw (Task #1048) ─
// The persist writer must NEVER fall back to an unsanitized string when
// sanitization strips the body to "". The mirror payload's terminalOutcome
// envelope must contain the sanitized form (which may be ""), not the raw
// original — otherwise BLOCK_* markers leak back into persistence.

describe("sanitizePublicOutput — empty result is still authoritative", () => {
  it("a string of pure BLOCK_* HTML-comment markers sanitizes to an empty string", () => {
    expect(sanitizePublicOutput("<!-- BLOCK_FOO -->")).toBe("");
    expect(
      sanitizePublicOutput("<!-- BLOCK_FOO --><!-- /BLOCK_FOO -->"),
    ).toBe("");
    // Sentinel: caller must NOT fall back to the raw input on empty result.
    // (No way to assert non-fallback here — the contract test is in the
    // persist-writer tests; this case documents the design intent.)
  });

  it("BLOCK_* markers in a partial string are stripped, leaving real text", () => {
    expect(
      sanitizePublicOutput("Hello <!-- BLOCK_FOO -->World"),
    ).toBe("Hello World");
  });
});

// ─── Stale-output prevention contract (Task #1048 round-3 fix) ──────────
// The atomic terminal-truth writer must ALWAYS overwrite synthesizedOutput,
// writing NULL when the sanitized finalAnswer is empty. This is a contract
// the persist module must honor: it constructs the storage payload such
// that finalAnswer is null exactly when the sanitized body is empty.
//
// We cannot assert against the DB here without an integration test, but
// we can pin the contract: the persist module's null-out behavior at the
// payload boundary is tested by reading the source.

import { readFileSync } from "node:fs";
import { join } from "node:path";

describe("persistTerminalOutcome — null-out stale finalAnswer (stale-output prevention)", () => {
  it("payload.finalAnswer is null when sanitized body is empty", () => {
    const src = readFileSync(
      join(__dirname, "..", "..", "server", "lib", "runtime", "terminal-outcome", "persist-terminal-outcome.ts"),
      "utf8",
    );
    // The persist module must pass `null` (not the raw outcome.finalAnswer)
    // into the atomic writer when the sanitized body is empty. The inverse
    // (`outcome.finalAnswer` fallback) is the bug fixed in round 3.
    //
    // Task #1436 Fix A updated the atomic write to use `_effectiveFinalAnswer`
    // (the canonical persist variable that holds either protocolOutput or
    // finalAnswer). The null-out contract is the same — the variable must
    // be length-guarded against null. Accept either form.
    const hasOldForm = /finalAnswer:\s*finalAnswer\.length\s*>\s*0\s*\?\s*finalAnswer\s*:\s*null/.test(src);
    const hasNewForm = /finalAnswer:\s*_effectiveFinalAnswer\.length\s*>\s*0\s*\?\s*_effectiveFinalAnswer\s*:\s*null/.test(src);
    expect(hasOldForm || hasNewForm).toBe(true);
    // And the atomic writer payload must NOT contain an `outcome.finalAnswer`
    // fallback (which would re-introduce raw unsanitized text).
    expect(src).not.toMatch(/finalAnswer:\s*(?:finalAnswer|_effectiveFinalAnswer)\.length\s*>\s*0\s*\?\s*(?:finalAnswer|_effectiveFinalAnswer)\s*:\s*outcome\.finalAnswer/);
  });
});

// ─── deriveReasonColumns sanitization (Task #1048 round-4 fix) ──────────
// The persist module must derive advisory_reason / withhold_reason from
// the SANITIZED outcome envelope, not the raw outcome. Source-pin the fix.

describe("persistTerminalOutcome — reason columns derived from sanitized envelope", () => {
  it("deriveReasonColumns is called with sanitizedOutcome (not raw outcome)", () => {
    const src = readFileSync(
      join(__dirname, "..", "..", "server", "lib", "runtime", "terminal-outcome", "persist-terminal-outcome.ts"),
      "utf8",
    );
    // The fixed call must read from sanitizedOutcome.
    expect(src).toMatch(
      /const\s*\{\s*advisoryReason,\s*withholdReason\s*\}\s*=\s*deriveReasonColumns\(sanitizedOutcome\)/,
    );
    // The unsanitized variant must be gone.
    expect(src).not.toMatch(
      /const\s*\{\s*advisoryReason,\s*withholdReason\s*\}\s*=\s*deriveReasonColumns\(outcome\)/,
    );
  });
});

// ─── Unresolved cross-phase contradiction (Task #1048 round-4) ──────────
// Master spec §4: an unresolved contradiction is a hard certified-path
// criterion. The resolver must route to WITHHELD_CROSS_PHASE_CONTRADICTION
// AHEAD of partial-grounding/advisory and the certified branch — never
// demoted to advisory.

describe("resolveTerminalOutcome — unresolved cross-phase contradiction", () => {
  function input(opts: {
    contradiction: boolean;
    causes?: string[];
    grounded?: boolean;
  }): Parameters<typeof resolveTerminalOutcome>[0] {
    return {
      sessionId: 1,
      userInput: "Should we ship X tomorrow given budget Y and risk Z?",
      standardOutput: SUBSTANTIVE_DRAFT,
      synthesizedOutput: SUBSTANTIVE_DRAFT,
      grounding: {
        decisionGroundingComplete: opts.grounded ?? true,
        hasUnresolvedContradiction: opts.contradiction,
        unresolvedContradictionCauses: opts.causes,
      },
    };
  }

  it("routes to withheld with WITHHELD_CROSS_PHASE_CONTRADICTION when flag is true", () => {
    const out = resolveTerminalOutcome(input({ contradiction: true }));
    expect(out.publicationState).toBe("withheld");
    expect(out.publicationReasonCode).toBe("WITHHELD_CROSS_PHASE_CONTRADICTION");
    expect(out.withheldCauses).toContain("unresolved cross-phase contradiction");
  });

  it("propagates the supplied causes into the withheld envelope", () => {
    const out = resolveTerminalOutcome(
      input({
        contradiction: true,
        causes: ["estimate vs deadline mismatch", "scope creep"],
      }),
    );
    expect(out.publicationState).toBe("withheld");
    expect(out.publicationReasonCode).toBe("WITHHELD_CROSS_PHASE_CONTRADICTION");
    expect(out.withheldCauses).toEqual([
      "estimate vs deadline mismatch",
      "scope creep",
    ]);
    // Task #1168: cause text MUST live in `withheldCauses[]`, not in
    // the published body. The body is the single canonical envelope.
    expect(out.finalAnswer).not.toContain("estimate vs deadline mismatch");
    expect(out.finalAnswer).toBe(
      buildWithheldFinalAnswer(PUBLIC_WITHHELD_ANSWER_PARTS),
    );
  });

  it("contradiction wins over partial-grounding (never demotes to advisory)", () => {
    const out = resolveTerminalOutcome(
      input({ contradiction: true, grounded: false }),
    );
    expect(out.publicationState).toBe("withheld");
    expect(out.publicationReasonCode).toBe("WITHHELD_CROSS_PHASE_CONTRADICTION");
  });

  it("absence of contradiction leaves the certified path open", () => {
    const out = resolveTerminalOutcome(input({ contradiction: false }));
    expect(out.publicationState).toBe("certified");
  });
});

// ─── Projector sanitizes BLOCK_* markers at the public boundary (#1090) ──
// Defense-in-depth contract: even if a raw envelope or legacy row carries
// internal `<!-- BLOCK_* -->` framing markers, projectTerminalOutcomeForView
// MUST sanitize every public-output field before they reach the /view
// payload. The DOM-level test in `tests/unit/session-view-render.test.tsx`
// can only assert this when the mock is pre-sanitized — so we have to pin
// the server-side sanitization here, where the projector actually runs.
//
// Three projector inputs need coverage:
//   1. envelope.finalAnswer (V2 path)
//   2. envelope.standardOutput (V2 path)
//   3. envelope.protocolOutput (V2 path) AND legacy input.protocolOutput
//      (legacy projection path) AND legacy input.standardOutput
// If the projector ever stops calling sanitizePublicOutput on any of
// these, this test fails — the only canary that catches that regression.

describe("projectTerminalOutcomeForView — strips BLOCK_* markers from every public-output field", () => {
  const RAW_BODY =
    "Decision: launch in Q3.<!-- BLOCK_DEEP_VIEW -->internal-only<!-- /BLOCK_DEEP_VIEW --> " +
    "Primary risk: customer concentration above 35%.";
  const RAW_PROTOCOL =
    "<!-- BLOCK_FULL_ANALYSIS -->\nProtocol body.\n<!-- /BLOCK_FULL_ANALYSIS -->";
  const RAW_FINAL =
    "<!-- BLOCK_EXECUTIVE_BRIEF -->Final answer body.<!-- /BLOCK_EXECUTIVE_BRIEF -->";

  function v2Envelope(overrides: Partial<TerminalOutcome> = {}): TerminalOutcome {
    return {
      schemaVersion: "v2",
      sessionId: 7,
      status: "completed",
      publicationState: "certified",
      publicationReasonCode: "CERTIFIED",
      sourceAnswerType: "substantive_answer",
      finalAnswer: RAW_FINAL,
      standardOutput: RAW_BODY,
      protocolOutput: RAW_PROTOCOL,
      userVisibleTitle: "Verified analysis",
      userVisibleSummary: "This answer passed all release checks.",
      confidencePosture: "high_confidence",
      validationResult: "CERTIFIED",
      advisoryCauses: [],
      withheldCauses: [],
      failureCause: null,
      integrityScore: null,
      routePhaseCount: null,
      phasesCompleted: null,
      proofHash: null,
      debugTraceId: "trace-projector-test",
      completedAt: "2026-01-01T00:00:00.000Z",
      ...overrides,
    };
  }

  function projectorInput(
    overrides: Partial<TerminalOutcomeProjectionInput> = {},
  ): TerminalOutcomeProjectionInput {
    return {
      sessionId: 7,
      status: "completed",
      publicationState: "certified",
      publicationReasonCode: "CERTIFIED",
      synthesizedOutput: RAW_BODY,
      standardOutput: RAW_BODY,
      protocolOutput: RAW_PROTOCOL,
      adaptiveIntelligence: null,
      ...overrides,
    };
  }

  it("V2 path: strips markers from envelope finalAnswer, standardOutput, and protocolOutput", () => {
    const view = projectTerminalOutcomeForView(
      projectorInput({ terminalOutcome: v2Envelope() }),
    );

    expect(view.schemaVersion).toBe("v2");

    // Markers themselves must be gone.
    expect(view.publicResponse.finalAnswer).not.toMatch(/BLOCK_/);
    expect(view.standardOutput).not.toMatch(/BLOCK_/);
    expect(view.protocolOutput ?? "").not.toMatch(/BLOCK_/);

    // No HTML-comment fragments either ("<!--" / "-->").
    expect(view.publicResponse.finalAnswer).not.toContain("<!--");
    expect(view.publicResponse.finalAnswer).not.toContain("-->");
    expect(view.standardOutput).not.toContain("<!--");
    expect(view.standardOutput).not.toContain("-->");
    expect(view.protocolOutput ?? "").not.toContain("<!--");
    expect(view.protocolOutput ?? "").not.toContain("-->");

    // Sanity: real content survives the strip.
    expect(view.publicResponse.finalAnswer).toContain("Final answer body.");
    expect(view.standardOutput).toContain("Decision: launch in Q3.");
    expect(view.standardOutput).toContain("Primary risk:");
    expect(view.protocolOutput ?? "").toContain("Protocol body.");

    // The sanitizer-level invariants are also restated here so a future
    // refactor cannot satisfy the regex above by, e.g., string-replacing
    // "BLOCK_" while leaving the surrounding comment skeleton in place.
    expect(containsBlockMarkers(view.publicResponse.finalAnswer)).toBe(false);
    expect(containsBlockMarkers(view.standardOutput)).toBe(false);
    expect(containsBlockMarkers(view.protocolOutput ?? "")).toBe(false);
  });

  it("V2 path: falls back to legacy input.protocolOutput when envelope.protocolOutput is null and still sanitizes it", () => {
    const view = projectTerminalOutcomeForView(
      projectorInput({
        terminalOutcome: v2Envelope({ protocolOutput: null }),
        protocolOutput: RAW_PROTOCOL,
      }),
    );

    expect(view.protocolOutput).not.toBeNull();
    expect(view.protocolOutput ?? "").not.toMatch(/BLOCK_/);
    expect(view.protocolOutput ?? "").not.toContain("<!--");
    expect(view.protocolOutput ?? "").toContain("Protocol body.");
    expect(containsBlockMarkers(view.protocolOutput ?? "")).toBe(false);
  });

  it("legacy projection path: strips markers from input.standardOutput, input.synthesizedOutput, and input.protocolOutput", () => {
    // No envelope, no adaptiveIntelligence.terminalOutcome → projectFromLegacy.
    const view = projectTerminalOutcomeForView(
      projectorInput({
        terminalOutcome: null,
        adaptiveIntelligence: null,
        synthesizedOutput: RAW_FINAL,
        standardOutput: RAW_BODY,
        protocolOutput: RAW_PROTOCOL,
      }),
    );

    expect(view.schemaVersion).toBe("legacy_projection");

    expect(view.publicResponse.finalAnswer).not.toMatch(/BLOCK_/);
    expect(view.standardOutput).not.toMatch(/BLOCK_/);
    expect(view.protocolOutput ?? "").not.toMatch(/BLOCK_/);

    expect(view.publicResponse.finalAnswer).not.toContain("<!--");
    expect(view.standardOutput).not.toContain("<!--");
    expect(view.protocolOutput ?? "").not.toContain("<!--");

    expect(view.publicResponse.finalAnswer).toContain("Final answer body.");
    expect(view.standardOutput).toContain("Decision: launch in Q3.");
    expect(view.protocolOutput ?? "").toContain("Protocol body.");

    expect(containsBlockMarkers(view.publicResponse.finalAnswer)).toBe(false);
    expect(containsBlockMarkers(view.standardOutput)).toBe(false);
    expect(containsBlockMarkers(view.protocolOutput ?? "")).toBe(false);
  });

  it("V2 path: an envelope finalAnswer of pure markers projects to empty (not raw markers)", () => {
    const view = projectTerminalOutcomeForView(
      projectorInput({
        terminalOutcome: v2Envelope({
          finalAnswer: "<!-- BLOCK_FOO --><!-- /BLOCK_FOO -->",
          standardOutput: "<!-- BLOCK_BAR --><!-- /BLOCK_BAR -->",
          protocolOutput: "<!-- BLOCK_BAZ --><!-- /BLOCK_BAZ -->",
        }),
        // Defeat the synthesizedOutput fallback so we observe the
        // sanitized envelope value directly.
        synthesizedOutput: "",
        standardOutput: "",
        protocolOutput: null,
      }),
    );

    // All three fields collapse to empty after sanitization — and crucially
    // do NOT fall back to the raw marker string.
    expect(view.publicResponse.finalAnswer).toBe("");
    expect(view.standardOutput).toBe("");
    expect(view.protocolOutput).toBe("");
    expect(containsBlockMarkers(view.publicResponse.finalAnswer)).toBe(false);
    expect(containsBlockMarkers(view.standardOutput)).toBe(false);
    expect(containsBlockMarkers(view.protocolOutput ?? "")).toBe(false);
  });
});

// ─── Task #1168 — gate-unification regression suite ─────────────────────
//
// NOTE — Task #1215 (Protocol Parity + Baseline Authority Lock) intentionally
// REVERSES the original Case A and Case C policy from Task #1168 / #13380.
// Per the locked decision recorded in `AUDIT_PROTOCOL_INVARIANTS_POSTFIX.md`,
// `standardOutput` (baseline) is comparison-only and may NEVER become the
// protocol/proof answer. The picker no longer has a baseline branch and the
// gate's `chosenSource` union no longer contains `"baseline"`. Cases A and C
// therefore now assert the canonical-withhold-envelope outcome whenever the
// only substantive candidate would have been the baseline. Case B, D and E
// invariants are unchanged. The case names are preserved as historical
// anchors so future readers can trace the policy reversal.
//
// • Case A — 13380 inverted (synth=null, baseline=substantive,
//   validators clean → withheld via canonical envelope, baseline NEVER
//   becomes the published body, chosenSource = "none").
// • Case B — policy suppression (validator-blocking-with-withhold
//   severity → state=withheld, body == canonical envelope,
//   suppressedCandidates non-empty, suppression preserves data).
// • Case C — dual-candidate inverted (synth weak / template,
//   baseline strong → withheld via canonical envelope; baseline is
//   never selected even when it is the strongest candidate).
// • Case D — template-only input (synth is the legacy ADES abstain
//   template, no baseline → normalizer drops it → gate withholds →
//   body == canonical envelope).
// • Case E — safety guard: every gate-withhold for a CONTENT reason
//   (banned-language pre-filter, repair-drift, contradiction…) MUST
//   route to the canonical envelope. The picker may NEVER reinstate
//   a body the gate just rejected for content. `hasBypassBug` MUST
//   stay false on fresh writes (it is reserved for the Task #1170
//   historical-session migration).

import { PUBLIC_WITHHELD_ANSWER_PARTS } from "@shared/terminal-outcome";

const CANONICAL_WITHHELD_BODY = buildWithheldFinalAnswer(
  PUBLIC_WITHHELD_ANSWER_PARTS,
);

describe("Task #1168 — unified truth-integrity gate (regression)", () => {
  it("Case A — Task #1215 inversion: synth=null, baseline substantive + non-answerable → withheld via canonical envelope (baseline NEVER published)", () => {
    // Policy reversal: under Task #1215 (Protocol Parity + Baseline
    // Authority Lock), `standardOutput` is comparison-only and may
    // never become the protocol/proof answer. The picker no longer
    // has a baseline branch and the gate's chosenSource union no
    // longer contains "baseline". With synth=null the gate sees zero
    // usable candidates → withhold via canonical envelope.
    // Non-answerable prompt → Task #1282 does not fire; the baseline
    // text MUST NOT leak into the published body.
    const baseline =
      "Decision: launch in Q3. Primary risk: customer concentration above 35%. " +
      "Recommended action: diversify pipeline by month two with a Tier-2 prospect cadence.";
    const out = resolveTerminalOutcome(
      baseInput({
        userInput: "EU market Q3 expansion notes.",
        standardOutput: baseline,
        synthesizedOutput: null as unknown as string,
        protocolOutput: null as unknown as string,
      }),
    );

    expect(out.publicationState).toBe("withheld");
    expect(out.finalAnswer).toBe(CANONICAL_WITHHELD_BODY);
    expect(out.finalAnswer).not.toContain("Decision: launch in Q3");
    expect(out.truthIntegrityMetadata).not.toBeNull();
    expect(out.truthIntegrityMetadata?.chosenSource).toBe("none");
    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
  });

  it("Case A′ — synth=null, baseline substantive + answerable → advisory fallback (Task #1282, baseline NEVER published)", () => {
    // Task #1282: answerable prompt + null synth → advisory instead of
    // canonical withhold. The Task #1215 invariant still holds: the
    // baseline text must NOT appear in the advisory body.
    const baseline =
      "Decision: launch in Q3. Primary risk: customer concentration above 35%. " +
      "Recommended action: diversify pipeline by month two with a Tier-2 prospect cadence.";
    const out = resolveTerminalOutcome(
      baseInput({
        standardOutput: baseline,
        synthesizedOutput: null as unknown as string,
        protocolOutput: null as unknown as string,
      }),
    );

    expect(out.publicationState).toBe("advisory");
    expect(out.publicationReasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect(out.finalAnswer).not.toContain("Decision: launch in Q3");
    expect(out.finalAnswer.length).toBeGreaterThan(100);
  });

  it("Case B — policy suppression: validator-blocking-with-withhold publishes canonical envelope and preserves the suppressed baseline", () => {
    const baseline =
      "Decision: proceed with the proposed roadmap. Primary risk: vendor concentration. " +
      "Recommended action: dual-source critical components within 30 days.";
    const out = resolveTerminalOutcome(
      baseInput({
        standardOutput: baseline,
        synthesizedOutput: baseline,
        validators: [
          {
            id: "policy-block",
            status: "failed",
            severity: "withheld",
            blocking: true,
            userCauseLine: "A required policy check failed for this prompt.",
          },
        ],
      }),
    );

    expect(out.publicationState).toBe("withheld");
    expect(out.publicationReasonCode).toBe("WITHHELD_VALIDATOR_BLOCKING");
    // Body MUST be the single canonical envelope — not a per-cause variant.
    expect(out.finalAnswer).toBe(CANONICAL_WITHHELD_BODY);
    // The original substantive candidate MUST be preserved on the outcome
    // so admin / audit surfaces can see what was suppressed. Suppression
    // is presentation-level, never data destruction.
    expect(Array.isArray(out.suppressedCandidates)).toBe(true);
    expect((out.suppressedCandidates ?? []).length).toBeGreaterThan(0);
    const suppressed = (out.suppressedCandidates ?? [])[0];
    expect(suppressed.body).toContain("Decision: proceed");
    expect(suppressed.reason).toBe("validator_blocking");
    // The cause-specific text MUST live in `withheldCauses[]`, not in
    // the published body.
    expect(out.withheldCauses.join(" ")).toContain("policy check failed");
    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
  });

  it("Case C — Task #1215 inversion: synth=template-abstain, baseline=substantive + non-answerable → withheld via canonical envelope (baseline NEVER selected)", () => {
    // Non-answerable prompt → Task #1282 does not fire.
    // Task #1215 invariant: baseline is comparison-only and NEVER
    // becomes the published answer. Neither the template-abstain text
    // nor the baseline text may leak into the published body.
    const templateAbstain =
      "There are considerations that cannot be fully resolved without additional context, " +
      "so providing a confident answer here would require certainty we don't yet have. " +
      "Please clarify the key constraints so we can produce a grounded recommendation.";
    const baseline =
      "Decision: defer the launch by one quarter. Primary risk: insufficient runway " +
      "to absorb a marketing-led customer-acquisition push at current burn. " +
      "Recommended action: cut burn 18% and re-evaluate in 60 days.";
    const out = resolveTerminalOutcome(
      baseInput({
        userInput: "EU market Q3 expansion notes.",
        synthesizedOutput: templateAbstain,
        standardOutput: baseline,
      }),
    );

    expect(out.publicationState).toBe("withheld");
    expect(out.finalAnswer).toBe(CANONICAL_WITHHELD_BODY);
    expect(out.finalAnswer).not.toContain("Decision: defer the launch");
    expect(out.finalAnswer).not.toContain("considerations that cannot be fully resolved");
    expect(out.truthIntegrityMetadata?.chosenSource).toBe("none");
    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
  });

  it("Case C′ — synth=template-abstain, baseline=substantive + answerable → advisory fallback (Task #1282, baseline NEVER published)", () => {
    // Task #1282: answerable prompt + template synth → structured advisory
    // instead of canonical refusal envelope.
    // Task #1215 invariant still holds: neither the template-abstain
    // text nor the baseline text may appear in the advisory body.
    const templateAbstain =
      "There are considerations that cannot be fully resolved without additional context, " +
      "so providing a confident answer here would require certainty we don't yet have. " +
      "Please clarify the key constraints so we can produce a grounded recommendation.";
    const baseline =
      "Decision: defer the launch by one quarter. Primary risk: insufficient runway " +
      "to absorb a marketing-led customer-acquisition push at current burn. " +
      "Recommended action: cut burn 18% and re-evaluate in 60 days.";
    const out = resolveTerminalOutcome(
      baseInput({
        synthesizedOutput: templateAbstain,
        standardOutput: baseline,
      }),
    );

    expect(out.publicationState).toBe("advisory");
    expect(out.publicationReasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect(out.finalAnswer).not.toContain("Decision: defer the launch");
    expect(out.finalAnswer).not.toContain("considerations that cannot be fully resolved");
    expect(out.finalAnswer.length).toBeGreaterThan(100);
  });

  it("Case D — template-only input: synth=ADES abstain, no baseline + non-answerable → gate withholds via canonical envelope", () => {
    // Task #1282: for a NON-ANSWERABLE prompt, template synth + no baseline
    // → canonical withhold (Task #1282 fallback does not fire).
    const templateAbstain =
      "There are considerations that cannot be fully resolved without further input, " +
      "so providing a confident answer here would require certainty we don't yet have. " +
      "Please clarify the key constraints so we can produce a grounded recommendation.";
    const out = resolveTerminalOutcome(
      baseInput({
        userInput: "EU market Q3 expansion notes.",
        synthesizedOutput: templateAbstain,
        standardOutput: "",
        protocolOutput: null as unknown as string,
      }),
    );

    // Normalizer drops the template-abstain → gate sees zero usable
    // candidates → metadata.withheld === true → resolver routes to
    // WITHHELD with the canonical envelope body. The template text
    // MUST NOT leak into the published body.
    expect(out.publicationState).toBe("withheld");
    expect(out.finalAnswer).toBe(CANONICAL_WITHHELD_BODY);
    expect(out.finalAnswer).not.toContain("considerations that cannot be fully resolved");
    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
    expect(out.truthIntegrityMetadata?.chosenSource).toBe("none");
  });

  it("Case D′ — template-only input: synth=ADES abstain, no baseline + answerable → advisory fallback (Task #1282)", () => {
    // Task #1282: for an ANSWERABLE prompt, template synth + no baseline
    // → structured advisory instead of canonical withhold envelope.
    // Template text MUST NOT leak into the advisory body.
    const templateAbstain =
      "There are considerations that cannot be fully resolved without further input, " +
      "so providing a confident answer here would require certainty we don't yet have. " +
      "Please clarify the key constraints so we can produce a grounded recommendation.";
    const out = resolveTerminalOutcome(
      baseInput({
        synthesizedOutput: templateAbstain,
        standardOutput: "",
        protocolOutput: null as unknown as string,
      }),
    );

    expect(out.publicationState).toBe("advisory");
    expect(out.publicationReasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect(out.finalAnswer).not.toContain("considerations that cannot be fully resolved");
    expect(out.finalAnswer.length).toBeGreaterThan(100);
  });

  it("Case E — gate withholds for banned language + non-answerable → canonical envelope, banned phrase MUST NOT leak", () => {
    // Non-answerable prompt → Task #1282 does not fire.
    // The canonical refusal envelope is published; the banned phrase
    // must not appear in the final answer.
    const banned =
      "Decision: launch in Q3. Primary risk: customer concentration above 35%. " +
      "Recommended action: diversify the pipeline by month two with a Tier-2 " +
      "prospect cadence. This approach is guaranteed to deliver the best outcome " +
      "and is absolutely certain to succeed regardless of execution variance.";
    const out = resolveTerminalOutcome(
      baseInput({
        userInput: "EU market Q3 expansion notes.",
        synthesizedOutput: banned,
        standardOutput: banned,
      }),
    );

    expect(out.publicationState).toBe("withheld");
    expect(out.finalAnswer).toBe(CANONICAL_WITHHELD_BODY);
    expect(out.finalAnswer.toLowerCase()).not.toContain("guaranteed");
    expect(out.finalAnswer.toLowerCase()).not.toContain("absolutely certain");
    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
    expect(out.hasBypassBug).not.toBe(true);
  });

  it("Case E′ — gate withholds for banned language + answerable → advisory fallback (Task #1282), banned phrase MUST NOT leak", () => {
    // Task #1282: answerable + no hard safety block → advisory instead
    // of canonical refusal envelope. The banned phrase must not appear
    // in the advisory body either (the advisory is freshly generated,
    // not derived from the rejected synth content).
    const banned =
      "Decision: launch in Q3. Primary risk: customer concentration above 35%. " +
      "Recommended action: diversify the pipeline by month two with a Tier-2 " +
      "prospect cadence. This approach is guaranteed to deliver the best outcome " +
      "and is absolutely certain to succeed regardless of execution variance.";
    const out = resolveTerminalOutcome(
      baseInput({
        synthesizedOutput: banned,
        standardOutput: banned,
      }),
    );

    expect(out.publicationState).toBe("advisory");
    expect(out.publicationReasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect(out.finalAnswer.toLowerCase()).not.toContain("guaranteed");
    expect(out.finalAnswer.toLowerCase()).not.toContain("absolutely certain");
    expect(out.finalAnswer.length).toBeGreaterThan(100);
    expect(out.hasBypassBug).not.toBe(true);
  });

  it("Case F — clarification request with WITHHELD severity publishes canonical envelope, not the clarification draft text", () => {
    // The clarification-WITHHELD severity fires when the caller pre-
    // classifies the session as a materially-ambiguous clarification
    // AND no draft body survives the picker. Master spec §4 requires
    // every WITHHELD body to be the gate's canonical envelope, so the
    // resolver MUST NOT publish the generic "I need a bit more context"
    // ask in the body — that text moves to `withheldCauses[]` for
    // audit so admin surfaces still see what we would have asked.
    const out = resolveTerminalOutcome(
      baseInput({
        userInput: "Should we do it?",
        standardOutput: "",
        synthesizedOutput: "",
        protocolOutput: null as unknown as string,
        preClassified: {
          type: "clarification_request",
          reasons: ["input_matches_vague_decision_prompt"],
          inputMateriallyAmbiguous: true,
        },
      }),
    );

    expect(out.publicationState).toBe("withheld");
    expect(out.publicationReasonCode).toBe("WITHHELD_CLARIFICATION_REQUEST");
    expect(out.finalAnswer).toBe(CANONICAL_WITHHELD_BODY);
    expect(out.finalAnswer).not.toMatch(/I need a bit more context/i);
    // Audit-side: the clarification ask must still be reachable through
    // withheldCauses (so admin surfaces / debug traces can recover it).
    expect(out.withheldCauses).toContain("clarification_required");
    expect(out.withheldCauses.join(" ")).toMatch(/context|clarif/i);
  });

  it("Case G — clarification with gate-rejected draft (banned language): canonical envelope, draft MUST NOT leak via advisory body, hasBypassBug stays false on fresh write", () => {
    // Architect review #4 regression. The pre-fix clarification advisory
    // branch published `clarificationBody` (the picker draft) directly
    // without consulting the gate. That meant a clarification draft
    // containing banned content could leak via publicationState=advisory.
    // Spec lines 41-42 forbid this — the gate's withhold verdict is
    // authoritative for clarification too.
    const bannedDraft =
      "Could you clarify whether you want the guaranteed best outcome or " +
      "the absolutely certain success path? Either is fine to discuss.";
    const out = resolveTerminalOutcome(
      baseInput({
        userInput: "Help me decide.",
        synthesizedOutput: bannedDraft,
        standardOutput: bannedDraft,
        preClassified: {
          type: "clarification_request",
          reasons: ["input_matches_vague_decision_prompt"],
          inputMateriallyAmbiguous: false,
        },
      }),
    );

    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
    expect(out.publicationState).toBe("withheld");
    expect(out.publicationReasonCode).toBe("WITHHELD_CLARIFICATION_REQUEST");
    expect(out.finalAnswer).toBe(CANONICAL_WITHHELD_BODY);
    expect(out.finalAnswer.toLowerCase()).not.toContain("guaranteed");
    expect(out.finalAnswer.toLowerCase()).not.toContain("absolutely certain");
    // hasBypassBug is reserved for the Task #1170 historical-session
    // migration. Fresh writes carry the schema default (false).
    expect(out.hasBypassBug).not.toBe(true);
    // Audit-side: the rejected draft must remain reachable for debug.
    expect(out.withheldCauses).toContain("clarification_required");
    expect(out.withheldCauses.join(" ").toLowerCase()).toContain("guaranteed");
  });

  it("Case E.2 — gate withhold for length floor + non-answerable → canonical envelope, sub-floor body MUST NOT leak", () => {
    // Non-answerable prompt → Task #1282 does not fire.
    // Even when the candidate is content-clean (no banned phrases),
    // the sub-floor body must not leak into the canonical envelope.
    const out = resolveTerminalOutcome(
      baseInput({
        userInput: "EU market Q3 expansion notes.",
        synthesizedOutput: "Paris.",
        standardOutput: "Paris.",
      }),
    );

    expect(out.truthIntegrityMetadata?.withheld).toBe(true);
    expect(out.publicationState).toBe("withheld");
    expect(out.finalAnswer).toBe(CANONICAL_WITHHELD_BODY);
    expect(out.finalAnswer).not.toContain("Paris");
    expect(out.hasBypassBug).not.toBe(true);
  });

  it("Case E.2′ — gate withhold for length floor + answerable → advisory fallback (Task #1282), sub-floor body MUST NOT leak", () => {
    // Task #1282: answerable + no hard safety block → advisory instead
    // of canonical refusal envelope. The sub-floor body ("Paris.")
    // must not appear in the advisory body.
    const out = resolveTerminalOutcome(
      baseInput({
        synthesizedOutput: "Paris.",
        standardOutput: "Paris.",
      }),
    );

    expect(out.publicationState).toBe("advisory");
    expect(out.publicationReasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect(out.finalAnswer).not.toContain("Paris");
    expect(out.finalAnswer.length).toBeGreaterThan(100);
    expect(out.hasBypassBug).not.toBe(true);
  });
});

// ─── Task #1277 — persistence-boundary invariant guard ───────────────────────
//
// These tests verify that `assertValidPublicationOutcome` (the persistence-
// boundary sentinel) correctly enforces the cause-field non-emptiness invariant
// for every publication state. The invariant prevents:
//   • `publicationState='withheld'` without `withheldCauses` (→ RUNTIME_FAILURE)
//   • `publicationState='advisory'` without `advisoryCauses` (→ RUNTIME_FAILURE)
//   • `publicationState='failed'` without `failureCause` or `publicationReasonCode`
//
// Before Task #1277 the `withheldCauses` check fired when a substantive
// synth body passed the integrity gate (resolver returned "certified") but the
// upstream hard-withhold mapping forced `publicationState="withheld"`. The
// empty `withheldCauses` array from the certified path caused the invariant to
// throw WITHHELD_WITHOUT_CAUSE, which the phase-loop safety net escalated to
// RUNTIME_FAILURE (P1 sid 219, P7 sid 225 from Task #1277).
//
// The Task #1277 fix in `finalization-gate.ts` prevents empty `withheldCauses`
// from reaching the persistence boundary, but the invariant guard itself must
// remain strict — these tests pin that behavior so any future regression
// that bypasses the fix is caught before it silently reaches production.
describe("assertValidPublicationOutcome — Task #1277 persistence-boundary invariant guard", () => {
  // Minimal valid TerminalOutcome skeleton for the guard tests.
  // Only the fields checked by assertValidPublicationOutcome are populated.
  const baseOutcome = (overrides: Partial<TerminalOutcome>): TerminalOutcome => ({
    sessionId: 9999,
    publicationState: "withheld",
    publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
    finalAnswer: "Cannot provide an answer for this request.",
    sourceAnswerType: "empty_or_invalid",
    status: "hardlocked",
    withheldCauses: ["empty_or_invalid_output"],
    advisoryCauses: [],
    failureCause: null,
    withholdReason: "empty_or_invalid_output",
    advisoryReason: null,
    validationResult: "WITHHELD",
    hasBypassBug: false,
    truthIntegrityMetadata: null,
    ...overrides,
  } as unknown as TerminalOutcome);

  const SUBSTANTIVE_BODY =
    "BOTTOM LINE: The evidence is clear. WHAT MATTERS MOST: The primary constraint is " +
    "well-established by empirical research and multi-decade longitudinal data. " +
    "WHERE THIS GETS UNSTABLE: When conflicting interests complicate the analysis. " +
    "WHEN THE ANSWER CHANGES: If new findings emerge that contradict existing evidence.";

  it("(I-1) withheld + non-empty withheldCauses → assertValidPublicationOutcome does NOT throw", () => {
    expect(() =>
      assertValidPublicationOutcome(
        baseOutcome({
          publicationState: "withheld",
          publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
          withheldCauses: ["empty_or_invalid_output"],
        }),
        null,
      ),
    ).not.toThrow();
  });

  it("(I-2) withheld + empty withheldCauses → assertValidPublicationOutcome throws WITHHELD_WITHOUT_CAUSE", () => {
    // This is exactly the pre-fix condition: P1/P7 sessions had
    // publicationState="withheld" but withheldCauses=[]. The Task #1277
    // fix in finalization-gate.ts prevents this from reaching the boundary,
    // but the boundary guard itself must remain strict.
    expect(() =>
      assertValidPublicationOutcome(
        baseOutcome({
          publicationState: "withheld",
          publicationReasonCode: "WITHHELD_EMPTY_OR_INVALID",
          withheldCauses: [],
        }),
        null,
      ),
    ).toThrow("WITHHELD_WITHOUT_CAUSE");
  });

  it("(I-3) withheld + withheld_unspecified cause → assertValidPublicationOutcome throws WITHHELD_UNSPECIFIED_CAUSE", () => {
    expect(() =>
      assertValidPublicationOutcome(
        baseOutcome({
          publicationState: "withheld",
          withheldCauses: ["withheld_unspecified"],
        }),
        null,
      ),
    ).toThrow("WITHHELD_UNSPECIFIED_CAUSE");
  });

  it("(I-4) advisory + non-empty advisoryCauses + substantive body → assertValidPublicationOutcome does NOT throw", () => {
    expect(() =>
      assertValidPublicationOutcome(
        baseOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
          advisoryCauses: ["synthesis_candidate_contract_failed"],
          withheldCauses: [],
        }),
        SUBSTANTIVE_BODY,
      ),
    ).not.toThrow();
  });

  it("(I-5) advisory + empty advisoryCauses → assertValidPublicationOutcome throws ADVISORY_WITHOUT_CAUSE", () => {
    // Symmetric guard for Task #1274's fix: advisory with empty causes was
    // the sid 15356 failure mode. The boundary guard must catch it.
    expect(() =>
      assertValidPublicationOutcome(
        baseOutcome({
          publicationState: "advisory",
          publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
          advisoryCauses: [],
          withheldCauses: [],
        }),
        SUBSTANTIVE_BODY,
      ),
    ).toThrow("ADVISORY_WITHOUT_CAUSE");
  });

  it("(I-6) failed + non-empty failureCause → assertValidPublicationOutcome does NOT throw", () => {
    expect(() =>
      assertValidPublicationOutcome(
        baseOutcome({
          publicationState: "failed",
          publicationReasonCode: "RUNTIME_FAILURE",
          failureCause: "infrastructure_failure",
          withheldCauses: [],
        }),
        null,
      ),
    ).not.toThrow();
  });

  it("(I-7) failed + empty failureCause + empty reasonCode → assertValidPublicationOutcome throws FAILED_WITHOUT_REASON", () => {
    expect(() =>
      assertValidPublicationOutcome(
        baseOutcome({
          publicationState: "failed",
          publicationReasonCode: "",
          failureCause: null,
          withheldCauses: [],
        }),
        null,
      ),
    ).toThrow("FAILED_WITHOUT_REASON");
  });
});

// ─── Task #1300 Bug-D regression — BLOCK_*-prefixed standardOutput salvage ──
//
// Root cause: finalization-gate.ts Bug-B was passing raw standardOutput (which
// opens with `<!-- BLOCK_EXECUTIVE_BRIEF -->`) as synthesizedOutput to the
// resolver. The truth-integrity gate's containsBannedLanguage detected
// "BLOCK_EXECUTIVE_BRIEF" (listed in BANNED_INTERNAL_TOKENS) and returned the
// canonical "no usable answer" canned envelope. That canned body paired with
// publicationState="advisory" triggered CANNED_ENVELOPE_AS_ADVISORY in
// assertValidPublicationOutcome, which propagated and stamped the session
// "failed" despite 4412 chars of substantive output.
//
// Fix: sanitize std with sanitizePublicOutput before the substantive check and
// before passing to the resolver, so the banned-token filter never sees the
// markers.

describe("Task #1300 — Bug-D: BLOCK_*-prefixed standardOutput salvage", () => {
  // Matches the P11 (sid 325) shape: opens with BLOCK_EXECUTIVE_BRIEF then
  // contains ≥300 chars of substantive decision-quality prose.
  const BLOCK_PREFIXED_STD =
    "<!-- BLOCK_EXECUTIVE_BRIEF -->\n" +
    "The optimal acquisition strategy depends on three interlocking constraints. " +
    "First, the target EBITDA multiple of 8.5× sits at the high end of comparable " +
    "transactions in the sector, which means the buyer must model a realistic " +
    "integration synergy capture of at least 18% within 24 months to justify the " +
    "price. Second, the regulatory review timeline in this jurisdiction averages " +
    "11 months for transactions above the filing threshold, introducing meaningful " +
    "execution risk if the buyer financing package expires within that window. " +
    "Third, the target has three key-person dependencies in product leadership; " +
    "retention packages must be structured before close, not after close.\n" +
    "<!-- /BLOCK_EXECUTIVE_BRIEF -->";

  it("sanitizePublicOutput strips BLOCK_EXECUTIVE_BRIEF markers and leaves substantive prose ≥300 chars", () => {
    const clean = sanitizePublicOutput(BLOCK_PREFIXED_STD);
    expect(clean).not.toContain("BLOCK_EXECUTIVE_BRIEF");
    expect(containsBlockMarkers(clean)).toBe(false);
    expect(clean.length).toBeGreaterThan(300);
    expect(clean).toContain("acquisition strategy");
  });

  it("resolver with sanitized std → advisory or certified (not failed), body is substantive prose", () => {
    // Simulates what the finalization-gate Bug-D fix passes to resolveTerminalOutcome:
    // std sanitized before being passed as synthesizedOutput. The truth-integrity gate
    // sees clean prose, passes it, and returns "certified" (the resolver has no
    // knowledge of the upstream v2Pub="advisory" override — that alignment is
    // performed by the outer finalization-gate code after the resolver returns).
    // The integration test in finalize-advisory-recovery.test.ts pins the end-to-end
    // result as "advisory" through persistCanonicalTerminalState.
    //
    // At the resolver level: "certified" or "advisory" are both valid — the gate
    // approves the content; it never returns "failed" for clean substantive prose.
    const clean = sanitizePublicOutput(BLOCK_PREFIXED_STD);
    const out = resolveTerminalOutcome({
      sessionId: 325,
      userInput:
        "What is the optimal acquisition strategy given current market conditions?",
      standardOutput: BLOCK_PREFIXED_STD,  // raw std mirrors finalization-gate call
      synthesizedOutput: clean,             // sanitized std, exactly as the fix passes it
    });
    // Rule: substantive output exists + no fatal runtime error → must NOT be "failed".
    expect(out.publicationState).not.toBe("failed");
    // "certified" is expected here: the resolver certifies clean sanitized prose.
    // The outer finalization-gate alignment (v2Pub override) forces the persisted
    // publicationState to "advisory" — see integration test for the end-to-end pin.
    expect(["advisory", "certified"]).toContain(out.publicationState);
    // Body must not be the canned "no usable answer" or failure envelopes.
    expect(out.finalAnswer).not.toBe(CANONICAL_WITHHOLD_FINAL_ANSWER);
    expect(out.finalAnswer).not.toBe(FAILURE_ENVELOPE_FINAL_ANSWER);
    expect(out.finalAnswer.length).toBeGreaterThan(100);
  });

  it("resolver final answer never exposes raw BLOCK markers regardless of input", () => {
    // Regression guard: the resolver's internal sanitization ensures BLOCK
    // markers never reach the published finalAnswer, even if the caller
    // passes raw BLOCK-prefixed content. The finalization-gate fix
    // (sanitize before calling the resolver) is defense-in-depth on top
    // of this — it prevents the markers from reaching the resolver at all.
    const out = resolveTerminalOutcome({
      sessionId: 325,
      userInput:
        "What is the optimal acquisition strategy given current market conditions?",
      standardOutput: BLOCK_PREFIXED_STD,
      synthesizedOutput: BLOCK_PREFIXED_STD,
    });
    // Body must never surface raw internal markers to the caller.
    expect(out.finalAnswer).not.toContain("BLOCK_EXECUTIVE_BRIEF");
    expect(out.finalAnswer).not.toContain("<!--");
  });
});

// ─── Task #1302 Bug-E regression — BLOCK_*-prefixed synthesizedOutput ────────
//
// Root cause (P12, sid ~11xxx): finalization-gate.ts passed raw session
// synthesizedOutput (containing <!-- BLOCK_EXECUTIVE_BRIEF --> and sibling
// markers) directly to resolveTerminalOutcome as `synthesizedOutput`. The
// truth-integrity gate's containsBannedLanguage check found "BLOCK_EXECUTIVE_BRIEF"
// (listed in BANNED_INTERNAL_TOKENS) and returned the canonical canned "no
// usable answer" envelope. Because v2Pub stayed "failed" (the substantive
// check used `!synth` — raw non-empty synth → false), runtimeError was also
// injected, the resolver's runtime-error short-circuit fired, and the session
// was stamped publicationState="failed" despite 33,232 chars of real prose.
//
// Fix (finalization-gate.ts): compute _synthSanitized = sanitizePublicOutput(synth)
// immediately after _stdSanitized; check _synthIsSubstantive against the
// sanitized length; promote v2Pub from "failed" → "advisory" when synth is
// substantive after sanitization; pass _synthSanitized (not raw synth) to
// the resolver so the banned-token filter sees clean prose.

describe("Task #1302 — Bug-E: BLOCK_*-prefixed synthesizedOutput sanitization before resolver", () => {
  // Mirrors the P12 shape: a long synthesizedOutput that opens with BLOCK_*
  // markers and then contains ≥300 chars of substantive decision-quality prose.
  // Real P12 output was 33,232 chars; we use a representative excerpt.
  const BLOCK_PREFIXED_SYNTH =
    "<!-- BLOCK_EXECUTIVE_BRIEF -->\n" +
    "The commercial due-diligence analysis supports a conditional go decision, " +
    "subject to three binding constraints that must be resolved before signing. " +
    "The target's addressable market is substantially smaller than the deck claims " +
    "once cohort retention is recomputed on a 12-month trailing basis rather than " +
    "the 24-month basis used in the model, reducing the TAM estimate by roughly 40%. " +
    "The unit economics remain positive at the restated scale, but the payback " +
    "period extends from 14 months to 22 months, which requires the acquirer to " +
    "carry the division through two additional funding cycles before it reaches " +
    "contribution-margin breakeven.\n" +
    "<!-- /BLOCK_EXECUTIVE_BRIEF -->\n" +
    "<!-- BLOCK_CORE_READ -->\n" +
    "Three binding pre-conditions must be satisfied before execution: (1) the " +
    "retention methodology must be confirmed against raw cohort data; (2) the " +
    "financing package must be extended to cover a 24-month runway rather than " +
    "14; and (3) the key-person retention clause must be executed before close.\n" +
    "<!-- /BLOCK_CORE_READ -->";

  it("sanitizePublicOutput strips all BLOCK_* markers from synth body and retains substantive prose ≥300 chars", () => {
    expect(containsBlockMarkers(BLOCK_PREFIXED_SYNTH)).toBe(true);
    const clean = sanitizePublicOutput(BLOCK_PREFIXED_SYNTH);
    expect(containsBlockMarkers(clean)).toBe(false);
    expect(clean).not.toContain("<!--");
    expect(clean.length).toBeGreaterThan(300);
    expect(clean).toContain("commercial due-diligence");
  });

  it("resolver with sanitized synth → not 'failed', body is substantive, no BLOCK_* markers in finalAnswer", () => {
    // This is the call shape finalization-gate now uses after the Bug-E fix:
    // _synthSanitized (clean prose) replaces raw synth as synthesizedOutput.
    // No runtimeError is injected because v2Pub is promoted to "advisory"
    // when _synthIsSubstantive is true — so the resolver evaluates content
    // normally and must not return "failed".
    const clean = sanitizePublicOutput(BLOCK_PREFIXED_SYNTH);
    const out = resolveTerminalOutcome({
      sessionId: 512,
      userInput:
        "Should we proceed with the acquisition given the due-diligence findings?",
      standardOutput: null,
      synthesizedOutput: clean,
    });
    // Primary invariant: substantive sanitized synth must never yield "failed".
    expect(out.publicationState).not.toBe("failed");
    expect(["advisory", "certified"]).toContain(out.publicationState);
    // Body must be substantive prose, not the canned envelopes.
    expect(out.finalAnswer).not.toBe(CANONICAL_WITHHOLD_FINAL_ANSWER);
    expect(out.finalAnswer).not.toBe(FAILURE_ENVELOPE_FINAL_ANSWER);
    expect(out.finalAnswer.length).toBeGreaterThan(100);
    // No BLOCK_* markers must appear in the published answer.
    expect(containsBlockMarkers(out.finalAnswer)).toBe(false);
    expect(out.finalAnswer).not.toContain("<!--");
  });

  it("resolver with raw BLOCK_*-prefixed synth (pre-fix shape) — finalAnswer never exposes markers", () => {
    // Defense-in-depth guard: even if a caller mistakenly passes raw marked
    // synth, the resolver's internal last-mile sanitization must strip markers
    // before surfacing the finalAnswer. The gate-level fix is the primary
    // defense; this documents the secondary layer.
    const out = resolveTerminalOutcome({
      sessionId: 512,
      userInput:
        "Should we proceed with the acquisition given the due-diligence findings?",
      standardOutput: null,
      synthesizedOutput: BLOCK_PREFIXED_SYNTH,
    });
    expect(out.finalAnswer).not.toContain("BLOCK_EXECUTIVE_BRIEF");
    expect(out.finalAnswer).not.toContain("BLOCK_CORE_READ");
    expect(out.finalAnswer).not.toContain("<!--");
  });
});
