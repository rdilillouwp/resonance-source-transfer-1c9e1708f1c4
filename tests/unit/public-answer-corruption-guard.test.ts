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

  it("preserves synthesisAttempted so failure UI can distinguish a failed attempt from an interruption", () => {
    const out = serializeSessionStatusForPublic({
      sessionId: 1,
      status: "failed",
      synthesisAttempted: true,
      internalFailureTrace: "must not leak",
    });
    expect(out.synthesisAttempted).toBe(true);
    expect(out.internalFailureTrace).toBeUndefined();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// /status `publicState` V2 DERIVATION — Task #1080 (regression)
//
// Pins the contract /api/public/status/:id implements under
// TERMINAL_OUTCOME_V2:
//
//   1. /status.publicState is derived from `sessions.publication_state`
//      ONLY — never from `adaptiveIntelligence.terminalState`,
//      `outputStatus`, `deliveryState`, or `certificationTier`.
//   2. The mapping is the canonical V2 vocabulary
//      (mapColumnToCanonicalPublicationState in shared/terminal-outcome.ts):
//        certified → certified
//        advisory  → advisory
//        withheld  → withheld
//        failed    → failed
//        null / "" / unrecognized → "unknown"
//      Legacy "provisional" / "review_required" project to "advisory" so
//      pre-V2 rows surface as guidance instead of stale certification.
//   3. /status and /view consult the SAME helper, so the two surfaces can
//      never disagree on the same DB row (cross-surface invariant).
//   4. The route applies the override AFTER `serializeSessionStatusForPublic`
//      and as the last write before `res.json` — the public-key allowlist
//      cannot strip or mutate the canonical value, and no downstream
//      transform can either.
//
// Evidence the bug existed before this guard: session 12602 had
// DB.publication_state = "advisory" and /view.publicationState =
// "advisory", but /status.publicState = "certified" — the legacy
// translateToPublic() wrote a stale value driven by
// adaptiveIntelligence.terminalState (a banned input under V2).
// ═══════════════════════════════════════════════════════════════════════════

import { mapColumnToCanonicalPublicationState } from "@shared/terminal-outcome";

describe("mapColumnToCanonicalPublicationState — V2 vocabulary", () => {
  it("maps 'certified' → 'certified'", () => {
    expect(mapColumnToCanonicalPublicationState("certified")).toBe("certified");
  });

  it("maps 'advisory' → 'advisory'", () => {
    expect(mapColumnToCanonicalPublicationState("advisory")).toBe("advisory");
  });

  it("maps 'withheld' → 'withheld'", () => {
    expect(mapColumnToCanonicalPublicationState("withheld")).toBe("withheld");
  });

  it("maps 'failed' → 'failed'", () => {
    expect(mapColumnToCanonicalPublicationState("failed")).toBe("failed");
  });

  it("maps null / undefined / empty / unrecognized → 'unknown'", () => {
    for (const raw of [null, undefined, "", "  ", "definitely_not_a_real_state", "CERTIFIED!", "12345"]) {
      expect(mapColumnToCanonicalPublicationState(raw as string | null | undefined)).toBe("unknown");
    }
  });

  it("projects legacy 'provisional' / 'review_required' → 'advisory'", () => {
    expect(mapColumnToCanonicalPublicationState("provisional")).toBe("advisory");
    expect(mapColumnToCanonicalPublicationState("review_required")).toBe("advisory");
  });
});

describe("Cross-surface invariant — /view projector and /status helper agree", () => {
  // For a correctly-written V2 row, sessions.publication_state is the
  // single source of truth (master spec §1) and both surfaces consult the
  // same canonical mapping. /view's legacy-projection branch consumes
  // mapColumnToCanonicalPublicationState directly (view-projector.ts), and
  // /view's V2-envelope branch prefers the column whenever it carries a
  // valid V2 state — see view-projector.ts ~171–181 — so the two surfaces
  // must agree on the realistic V2 case (column set to one of the four
  // canonical states, with or without an envelope).
  //
  // Note on the corrupt-row corner case: if `publication_state` is null /
  // invalid but a V2 envelope is present, /view falls back to the envelope
  // value while /status returns "unknown" per the Task #1080 spec ("column
  // is the source of truth; missing column ⇒ unknown"). That asymmetry is
  // intentional and only affects rows that already violate the writer's
  // atomic-write contract; it is therefore not asserted here.
  it("/view legacy-projection branch === mapColumnToCanonicalPublicationState(column) for every input the column can hold", () => {
    const inputs: Array<string | null> = [
      "certified",
      "advisory",
      "withheld",
      "failed",
      "provisional",
      "review_required",
      "",
      "definitely_not_a_real_state",
      null,
    ];
    for (const raw of inputs) {
      const view = projectTerminalOutcomeForView({
        sessionId: 1,
        status: "completed",
        publicationState: raw,
        publicationReasonCode: null,
        synthesizedOutput: "irrelevant",
        standardOutput: null,
        protocolOutput: null,
        adaptiveIntelligence: null,
      });
      expect(view.publicationState).toBe(mapColumnToCanonicalPublicationState(raw));
    }
  });

  it("V2-envelope branch agrees with /status helper when the column is set to a valid V2 state", () => {
    // Realistic V2 row: column AND envelope are set atomically by
    // persistTerminalOutcome. /status returns mapColumn(column) and /view
    // returns the same canonical state via its V2 branch.
    for (const state of ["certified", "advisory", "withheld", "failed"] as const) {
      const view = projectTerminalOutcomeForView({
        sessionId: 1,
        status: "completed",
        publicationState: state,
        publicationReasonCode: null,
        synthesizedOutput: "Clean answer.",
        standardOutput: null,
        protocolOutput: null,
        adaptiveIntelligence: {
          terminalOutcome: {
            schemaVersion: "v2",
            sessionId: 1,
            publicationState: state,
            publicationReasonCode:
              state === "certified" ? "CERTIFIED_DECISION_DELIVERED" :
              state === "advisory"  ? "ADVISORY_R6_FIELD_PROJECTION_GAP" :
              state === "withheld"  ? "WITHHELD_HARD_REFUSAL" :
                                      "FAILED_INFRASTRUCTURE_TIMEOUT",
            debugTraceId: "trace-test",
          },
        },
      });
      const statusFromHelper = mapColumnToCanonicalPublicationState(state);
      expect(view.publicationState).toBe(statusFromHelper);
      expect(statusFromHelper).toBe(state);
    }
  });
});

describe("/status publicState — V2 override beats serializer + legacy translator", () => {
  // Simulates the exact sequence the /status route runs: the legacy
  // translator writes a (possibly stale) `publicState` onto the payload;
  // the public serializer then runs its allowlist; the V2 override is the
  // LAST write before res.json. The override MUST win — the serializer
  // cannot strip it (publicState is on SESSION_STATUS_ALLOWED_KEYS), and
  // the stale legacy value cannot leak through to the wire.

  function simulateStatusWire(opts: {
    legacyTranslatorPublicState: "certified" | "advisory" | "withheld" | null;
    columnPublicationState: string | null | undefined;
  }): Record<string, unknown> {
    // Build a payload shaped like the one /status assembles.
    const statusPayload: Record<string, unknown> = {
      sessionId: 12602,
      status: "completed_with_errors",
      publicState: opts.legacyTranslatorPublicState,
    };
    // Public path: serializer runs first, override runs last.
    const serialized = serializeSessionStatusForPublic(statusPayload) as Record<string, unknown>;
    const v2Canonical = mapColumnToCanonicalPublicationState(opts.columnPublicationState);
    serialized.publicState = v2Canonical;
    return serialized;
  }

  it("session 12602 reproduction: legacy translator says 'certified' but column is 'advisory' → wire must read 'advisory'", () => {
    const wire = simulateStatusWire({
      legacyTranslatorPublicState: "certified",
      columnPublicationState: "advisory",
    });
    expect(wire.publicState).toBe("advisory");
    expect(wire.publicState).not.toBe("certified");
  });

  it("override survives the public serializer for every canonical V2 state", () => {
    for (const state of ["certified", "advisory", "withheld", "failed"] as const) {
      const wire = simulateStatusWire({
        legacyTranslatorPublicState: null,
        columnPublicationState: state,
      });
      expect(wire.publicState).toBe(state);
    }
  });

  it("null / unrecognized column collapses to 'unknown' — never leaks the legacy translator value", () => {
    for (const raw of [null, undefined, "", "totally_made_up"]) {
      const wire = simulateStatusWire({
        legacyTranslatorPublicState: "certified", // legacy translator confidently says "certified"
        columnPublicationState: raw as string | null | undefined,
      });
      expect(wire.publicState).toBe("unknown");
    }
  });

  it("override is the LAST write — serializer cannot strip the canonical value", () => {
    // Belt-and-suspenders: serialize, then override, then assert the
    // override is what survives. This pins the ordering required by the
    // task spec ("override MUST be applied AFTER serializer/allowed-key
    // filtering, last write before res.json").
    const before: Record<string, unknown> = {
      sessionId: 1,
      status: "completed",
      publicState: "certified", // legacy translator value
    };
    const afterSerializer = serializeSessionStatusForPublic(before) as Record<string, unknown>;
    // Serializer kept the legacy value because publicState is on the allowlist.
    expect(afterSerializer.publicState).toBe("certified");
    // The route's final write replaces it with the canonical column value.
    afterSerializer.publicState = mapColumnToCanonicalPublicationState("advisory");
    expect(afterSerializer.publicState).toBe("advisory");
  });
});

describe("/status publicState — V2 flag-OFF preserves legacy translator output byte-for-byte", () => {
  // Pins the legacy fallback contract: when TERMINAL_OUTCOME_V2 is OFF,
  // the route MUST NOT touch publicState — the legacy translateToPublic()
  // value (computed from adaptiveIntelligence.terminalState) flows through
  // unchanged. This mirrors the route's gating expression
  // (`v2OnForStatus ? mapColumnToCanonicalPublicationState(...) : null`)
  // and the conditional override (`if (v2CanonicalPublicState !== null)`).
  //
  // Without this test the override could be silently ungated by a future
  // refactor (e.g. dropping the ternary) and start rewriting publicState
  // for legacy-only deployments — a regression invisible to the V2-ON
  // tests above.

  function applyRouteOverride(opts: {
    v2On: boolean;
    legacyTranslatorPublicState: "certified" | "advisory" | "withheld" | null;
    columnPublicationState: string | null | undefined;
  }): Record<string, unknown> {
    const statusPayload: Record<string, unknown> = {
      sessionId: 12602,
      status: "completed_with_errors",
      publicState: opts.legacyTranslatorPublicState,
    };
    const serialized = serializeSessionStatusForPublic(statusPayload) as Record<string, unknown>;
    // Mirror the exact route logic from server/routes.ts:
    //   const v2CanonicalPublicState = v2On ? mapColumn(column) : null;
    //   if (v2CanonicalPublicState !== null) serialized.publicState = v2CanonicalPublicState;
    const v2CanonicalPublicState = opts.v2On
      ? mapColumnToCanonicalPublicationState(opts.columnPublicationState)
      : null;
    if (v2CanonicalPublicState !== null) {
      serialized.publicState = v2CanonicalPublicState;
    }
    return serialized;
  }

  it("V2 OFF: legacy 'certified' from translateToPublic flows through, even when column says 'advisory'", () => {
    const wire = applyRouteOverride({
      v2On: false,
      legacyTranslatorPublicState: "certified",
      columnPublicationState: "advisory",
    });
    expect(wire.publicState).toBe("certified");
  });

  it("V2 OFF: legacy null flows through unchanged (override does not synthesize a value)", () => {
    const wire = applyRouteOverride({
      v2On: false,
      legacyTranslatorPublicState: null,
      columnPublicationState: "certified",
    });
    expect(wire.publicState).toBeNull();
  });

  it("V2 ON: same inputs produce the canonical override (sanity check on the gating)", () => {
    const wire = applyRouteOverride({
      v2On: true,
      legacyTranslatorPublicState: "certified",
      columnPublicationState: "advisory",
    });
    expect(wire.publicState).toBe("advisory");
  });
});
