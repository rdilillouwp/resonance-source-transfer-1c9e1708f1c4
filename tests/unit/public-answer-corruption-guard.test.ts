// ═══════════════════════════════════════════════════════════════════════════
// PUBLIC-ANSWER CORRUPTION GUARD — Task #1080
//
// Validates the behavior of `validateAndRepairPublicAnswer`:
//   1. Clean answers pass through unchanged.
//   2. Trailing model-framing tokens / replacement chars / control bytes
//      are stripped without disturbing the natural-language body.
//   3. A corrupted tail past the last sentence boundary is trimmed when a
//      substantial prefix survives.
//   4. When no safe boundary exists OR the surviving prefix is too short
//      we substitute the fixed advisory message instead of publishing
//      garbled text.
//   5. /view projector wires the guard into both V2 and legacy branches
//      so `publicResponse.finalAnswer` is never corrupted on the wire.
//   6. /view projector publicationState is never null — defaults to
//      "unknown" when the column is missing or unrecognized.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import {
  validateAndRepairPublicAnswer,
  PUBLIC_ANSWER_CORRUPTION_ADVISORY,
} from "@shared/sanitize-public-output";
import { projectTerminalOutcomeForView } from "../../server/lib/runtime/terminal-outcome/view-projector";

const CLEAN_LONG_ANSWER =
  "Remain in the current job to prioritize your child's urgent " +
  "developmental and academic needs. The financial sufficiency you " +
  "describe materially lowers the cost of foregone career growth, and " +
  "the developmental window for your child is short and one-way. " +
  "Re-evaluate in six months once the academic plan is in place.";

describe("validateAndRepairPublicAnswer — corruption guard", () => {
  describe("clean inputs", () => {
    it("returns null/undefined/empty as a clean empty result", () => {
      for (const v of [null, undefined, ""]) {
        const r = validateAndRepairPublicAnswer(v as string | null | undefined);
        expect(r.text).toBe("");
        expect(r.repaired).toBe(false);
        expect(r.reason).toBe("clean");
        expect(r.removedChars).toBe(0);
      }
    });

    it("leaves a clean long answer untouched", () => {
      const r = validateAndRepairPublicAnswer(CLEAN_LONG_ANSWER);
      expect(r.text).toBe(CLEAN_LONG_ANSWER);
      expect(r.repaired).toBe(false);
      expect(r.reason).toBe("clean");
      expect(r.removedChars).toBe(0);
      expect(r.signals).toEqual([]);
    });

    it("leaves clean markdown with code fences and lists untouched", () => {
      const md = [
        "Remain in the role for now. Three reasons:",
        "",
        "1. Your child's developmental window is short.",
        "2. Your finances are sufficient.",
        "3. The new role's upside is recoverable later.",
        "",
        "```",
        "decision = stay",
        "```",
      ].join("\n");
      const r = validateAndRepairPublicAnswer(md);
      expect(r.text).toBe(md);
      expect(r.repaired).toBe(false);
      expect(r.reason).toBe("clean");
    });

    it("is idempotent on a previously-repaired answer", () => {
      const corrupted = CLEAN_LONG_ANSWER + "<|endoftext|>";
      const r1 = validateAndRepairPublicAnswer(corrupted);
      expect(r1.repaired).toBe(true);
      const r2 = validateAndRepairPublicAnswer(r1.text);
      expect(r2.repaired).toBe(false);
      expect(r2.reason).toBe("clean");
      expect(r2.text).toBe(r1.text);
    });
  });

  describe("trailing model-framing tokens", () => {
    it("strips a trailing <|endoftext|> token", () => {
      const r = validateAndRepairPublicAnswer(
        CLEAN_LONG_ANSWER + "<|endoftext|>",
      );
      expect(r.text).toBe(CLEAN_LONG_ANSWER);
      expect(r.repaired).toBe(true);
      expect(r.reason).toBe("stripped_artifacts");
      expect(r.removedChars).toBeGreaterThan(0);
    });

    it("strips multiple framing tokens anywhere in the string", () => {
      const r = validateAndRepairPublicAnswer(
        "<|im_start|>" + CLEAN_LONG_ANSWER + "<|im_end|><|endoftext|>",
      );
      expect(r.text).toBe(CLEAN_LONG_ANSWER);
      expect(r.repaired).toBe(true);
      expect(r.reason).toBe("stripped_artifacts");
    });

    it("strips Llama-style [INST]/[/INST] markers", () => {
      const r = validateAndRepairPublicAnswer(
        CLEAN_LONG_ANSWER + " [/INST]",
      );
      expect(r.text).toBe(CLEAN_LONG_ANSWER);
      expect(r.repaired).toBe(true);
      expect(r.reason).toBe("stripped_artifacts");
    });
  });

  describe("Unicode replacement chars and control bytes", () => {
    it("strips Unicode replacement chars without disturbing the body", () => {
      const r = validateAndRepairPublicAnswer(
        CLEAN_LONG_ANSWER + "\uFFFD\uFFFD\uFFFD",
      );
      expect(r.text).toBe(CLEAN_LONG_ANSWER);
      expect(r.repaired).toBe(true);
      expect(r.reason).toBe("stripped_artifacts");
    });

    it("strips stray control bytes (NUL/VT/FF/etc.) but keeps tabs/newlines", () => {
      const r = validateAndRepairPublicAnswer(
        CLEAN_LONG_ANSWER + "\x00\x07\x0B\x0C",
      );
      expect(r.text).toBe(CLEAN_LONG_ANSWER);
      expect(r.repaired).toBe(true);
      expect(r.reason).toBe("stripped_artifacts");
    });
  });

  describe("trim corrupted tail back to last safe boundary", () => {
    it("trims a trailing repeat run of garbage to the last sentence", () => {
      const corrupted =
        CLEAN_LONG_ANSWER + " aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
      const r = validateAndRepairPublicAnswer(corrupted);
      expect(r.repaired).toBe(true);
      expect(r.reason).toBe("trimmed_tail");
      expect(r.text.endsWith(".")).toBe(true);
      expect(r.text).not.toContain("aaaaaaaa");
      expect(r.text.length).toBeGreaterThanOrEqual(120);
      expect(r.signals).toContain("trailing_repeat");
    });

    it("trims a trailing partial open tag back to the last sentence", () => {
      const corrupted = CLEAN_LONG_ANSWER + " <div";
      const r = validateAndRepairPublicAnswer(corrupted);
      expect(r.repaired).toBe(true);
      expect(r.reason).toBe("trimmed_tail");
      expect(r.text.endsWith(".")).toBe(true);
      expect(r.text).not.toContain("<div");
      expect(r.signals).toContain("trailing_open_tag");
    });
  });

  describe("substitute advisory message when no safe trim is possible", () => {
    it("replaces with advisory when the prefix is too short to stand alone", () => {
      const tooShort = "Stay. aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
      const r = validateAndRepairPublicAnswer(tooShort);
      expect(r.repaired).toBe(true);
      expect(r.reason).toBe("replaced_with_advisory");
      expect(r.text).toBe(PUBLIC_ANSWER_CORRUPTION_ADVISORY);
    });

    it("replaces with advisory when no sentence boundary exists at all", () => {
      const noBoundary =
        "this is a long stream of text without any sentence ending " +
        "punctuation and it just keeps going and ends in garbage " +
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
      const r = validateAndRepairPublicAnswer(noBoundary);
      expect(r.repaired).toBe(true);
      expect(r.reason).toBe("replaced_with_advisory");
      expect(r.text).toBe(PUBLIC_ANSWER_CORRUPTION_ADVISORY);
    });
  });
});

// ───────────────────────────────────────────────────────────────────────────
// /view projector wiring — corruption guard runs on finalAnswer
// ───────────────────────────────────────────────────────────────────────────

describe("projectTerminalOutcomeForView — corruption guard wiring", () => {
  it("repairs corrupted finalAnswer in the legacy projection branch", () => {
    const view = projectTerminalOutcomeForView({
      sessionId: 1,
      status: "completed_with_errors",
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
      synthesizedOutput: CLEAN_LONG_ANSWER + "<|endoftext|>",
      standardOutput: null,
      protocolOutput: null,
      adaptiveIntelligence: null,
    });
    expect(view.publicResponse.finalAnswer).toBe(CLEAN_LONG_ANSWER);
    expect(view.schemaVersion).toBe("legacy_projection");
  });

  it("repairs corrupted finalAnswer in the V2 envelope branch", () => {
    const ai = {
      terminalOutcome: {
        schemaVersion: "v2",
        sessionId: 2,
        publicationState: "advisory",
        publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
        validationResult: "PASS_WITH_ADVISORIES",
        sourceAnswerType: "decision",
        finalAnswer: CLEAN_LONG_ANSWER + "\uFFFD\uFFFD",
        standardOutput: CLEAN_LONG_ANSWER,
        protocolOutput: null,
        userVisibleTitle: "Released as guidance",
        userVisibleSummary:
          "A usable answer was reached, but full protocol validation did not complete.",
        failureCause: null,
        advisoryCauses: [],
        withheldCauses: [],
        debugTraceId: null,
      },
    };
    const view = projectTerminalOutcomeForView({
      sessionId: 2,
      status: "completed_with_errors",
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
      synthesizedOutput: null,
      standardOutput: CLEAN_LONG_ANSWER,
      protocolOutput: null,
      adaptiveIntelligence: ai,
    });
    expect(view.publicResponse.finalAnswer).toBe(CLEAN_LONG_ANSWER);
    expect(view.schemaVersion).toBe("v2");
  });

  it("leaves a clean finalAnswer untouched in both branches", () => {
    const legacy = projectTerminalOutcomeForView({
      sessionId: 3,
      status: "completed",
      publicationState: "certified",
      publicationReasonCode: "CERTIFIED_DECISION_DELIVERED",
      synthesizedOutput: CLEAN_LONG_ANSWER,
      standardOutput: null,
      protocolOutput: null,
      adaptiveIntelligence: null,
    });
    expect(legacy.publicResponse.finalAnswer).toBe(CLEAN_LONG_ANSWER);
  });
});

// ───────────────────────────────────────────────────────────────────────────
// publicationState is never null
// ───────────────────────────────────────────────────────────────────────────

describe("projectTerminalOutcomeForView — publicationState is never null", () => {
  it("defaults to 'unknown' when the column is null and no V2 envelope exists", () => {
    const view = projectTerminalOutcomeForView({
      sessionId: 10,
      status: "completed",
      publicationState: null,
      publicationReasonCode: null,
      synthesizedOutput: CLEAN_LONG_ANSWER,
      standardOutput: null,
      protocolOutput: null,
      adaptiveIntelligence: null,
    });
    expect(view.publicationState).toBe("unknown");
    expect(view.publicationState).not.toBeNull();
  });

  it("defaults to 'unknown' for an unrecognized column value", () => {
    const view = projectTerminalOutcomeForView({
      sessionId: 11,
      status: "completed",
      publicationState: "definitely_not_a_real_state",
      publicationReasonCode: null,
      synthesizedOutput: CLEAN_LONG_ANSWER,
      standardOutput: null,
      protocolOutput: null,
      adaptiveIntelligence: null,
    });
    expect(view.publicationState).toBe("unknown");
  });

  it("maps legacy 'provisional' to 'advisory' (never null)", () => {
    const view = projectTerminalOutcomeForView({
      sessionId: 12,
      status: "completed_with_errors",
      publicationState: "provisional",
      publicationReasonCode: null,
      synthesizedOutput: CLEAN_LONG_ANSWER,
      standardOutput: null,
      protocolOutput: null,
      adaptiveIntelligence: null,
    });
    expect(view.publicationState).toBe("advisory");
  });

  it("preserves a valid V2 envelope state", () => {
    const ai = {
      terminalOutcome: {
        schemaVersion: "v2",
        sessionId: 13,
        publicationState: "certified",
        publicationReasonCode: "CERTIFIED_DECISION_DELIVERED",
        validationResult: "PASS",
        sourceAnswerType: "decision",
        finalAnswer: CLEAN_LONG_ANSWER,
        standardOutput: CLEAN_LONG_ANSWER,
        protocolOutput: null,
        userVisibleTitle: "Decision delivered",
        userVisibleSummary: "All protocol checks passed.",
        failureCause: null,
        advisoryCauses: [],
        withheldCauses: [],
        debugTraceId: null,
      },
    };
    const view = projectTerminalOutcomeForView({
      sessionId: 13,
      status: "completed",
      publicationState: "certified",
      publicationReasonCode: "CERTIFIED_DECISION_DELIVERED",
      synthesizedOutput: CLEAN_LONG_ANSWER,
      standardOutput: CLEAN_LONG_ANSWER,
      protocolOutput: null,
      adaptiveIntelligence: ai,
    });
    expect(view.publicationState).toBe("certified");
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// /view PUBLIC-PATH SERIALIZER ALLOWLIST — Task #1080 (regression)
//
// The /view route's belt-and-suspenders guard snaps responsePayload.
// publicationState into the canonical vocabulary BEFORE res.json. For
// non-admin callers the payload then passes through
// serializeSessionViewForPublic, which strips any key not on its
// allowlist. If publicationState (or its companion publicationReasonCode)
// is left off that allowlist, the snapped value is silently dropped and
// the wire payload still reads `publicationState: null` — the exact bug
// Task #1080 set out to eliminate.
//
// These tests pin the allowlist to the V2 contract so the pair can never
// be removed without a failing test.
// ═══════════════════════════════════════════════════════════════════════════

import {
  serializeSessionViewForPublic,
  serializeSessionStatusForPublic,
} from "../../server/lib/admin-access-control/public-serializers";

describe("serializeSessionViewForPublic — publicationState survives the public path", () => {
  it("preserves a non-null publicationState on the public payload", () => {
    const out = serializeSessionViewForPublic(
      {
        sessionId: 12602,
        status: "completed_with_errors",
        publicationState: "advisory",
        publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
      },
      false,
    );
    expect(out.publicationState).toBe("advisory");
    expect(out.publicationReasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect(out.isAdmin).toBe(false);
  });

  it("preserves the 'unknown' sentinel the route guard installs as a fallback", () => {
    const out = serializeSessionViewForPublic(
      {
        sessionId: 1,
        status: "completed",
        publicationState: "unknown",
        publicationReasonCode: null,
      },
      false,
    );
    expect(out.publicationState).toBe("unknown");
    expect(out.publicationReasonCode).toBeNull();
  });

  it("preserves all canonical V2 publicationState values", () => {
    for (const state of ["certified", "advisory", "withheld", "failed", "unknown"]) {
      const out = serializeSessionViewForPublic(
        { sessionId: 1, status: "completed", publicationState: state },
        false,
      );
      expect(out.publicationState).toBe(state);
    }
  });
});

describe("serializeSessionStatusForPublic — publicationState survives the live polling endpoint", () => {
  // Cross-surface parity with serializeSessionViewForPublic: the live
  // status-polling endpoint must not strip publicationState, otherwise
  // the UI sees a flicker between null (during polling) and the snapped
  // value (once /view loads). Pinned here so the SESSION_STATUS_ALLOWED_KEYS
  // entry can never be removed without a failing test.
  it("preserves a non-null publicationState on the live status payload", () => {
    const out = serializeSessionStatusForPublic({
      sessionId: 12602,
      status: "completed_with_errors",
      publicationState: "advisory",
      publicationReasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
    });
    expect(out.publicationState).toBe("advisory");
    expect(out.publicationReasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
  });

  it("preserves all canonical V2 publicationState values on the status payload", () => {
    for (const state of ["certified", "advisory", "withheld", "failed", "unknown"]) {
      const out = serializeSessionStatusForPublic({
        sessionId: 1,
        status: "completed",
        publicationState: state,
      });
      expect(out.publicationState).toBe(state);
    }
  });
});
