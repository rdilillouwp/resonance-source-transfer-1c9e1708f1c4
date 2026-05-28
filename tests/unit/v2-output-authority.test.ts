// ═══════════════════════════════════════════════════════════════════════════
// Task #1262 — Authority Regression Hardening (Stream C) — Step 1.
//
// Locks the six core invariants produced by the V2-as-sole-authority
// migration (#1255 → #1260) and the Stream B audit:
//
//   I1.  No published row may carry `finalPublicAnswerSource =
//        withhold_message` while `publicationState ∈ {advisory,
//        certified}`.
//   I2.  When `synthesizedOutput.length >= 200`, the published source
//        must NOT be `provisional_baseline_fallback` (substantive synth
//        cannot be silently replaced by the vanilla baseline).
//   I3.  `standardOutput` is NEVER selected as the protocol answer by
//        the canonical reader. The canonical accessor only consults
//        `terminalOutcome.finalAnswer` (V2) or `finalPublicAnswer` (V1
//        legacy_session_fallback) — never the column-level baseline.
//   I4.  When a `terminalOutcome` envelope is present, the V1 mirror
//        fields (`finalPublicAnswer`, `finalPublicAnswerSource`,
//        `publicationState`) MUST equal the V2 values byte-for-byte.
//        `assertV1MirrorMatchesV2` is the runtime guard for this.
//   I5.  V1 cannot act as authority when V2 exists. With both V1 and
//        V2 set to different values, the canonical accessors return
//        the V2 value (V1 is ignored entirely).
//   I6.  Legacy sessions (no V2 envelope, V1 mirror only) render ONLY
//        when `legacySessionFallback = true` is reported by the
//        canonical reader, so admin/audit surfaces can label them.
//
// This file is tests-only; it does not modify any runtime, schema,
// helper, or fixture. All assertions exercise public APIs of
// `shared/v2-output-authority.ts` directly.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import {
  assertSourceLabelInvariants,
  assertV1MirrorMatchesV2,
  getCanonicalFinalAnswer,
  getCanonicalFinalAnswerSource,
  getCanonicalFinalAnswerTagged,
  getCanonicalPublicationState,
  hasV2TerminalOutcome,
  isLegacySessionFallback,
} from "../../shared/v2-output-authority";

const SUBSTANTIVE_BODY =
  "BOTTOM LINE: Sign with the year-3 cap rider. " +
  "WHAT MATTERS MOST: the rent escalator pushes year-3 monthly past the " +
  "user's stated $2,500 ceiling, which is the dominant constraint of " +
  "this decision. Recommended next action: request the rider in writing.";

describe("Task #1262 — I1: published rows must not carry source=withhold_message", () => {
  it.each([["advisory"], ["certified"]])(
    "throws when publicationState=%s and source=withhold_message",
    (state) => {
      expect(() =>
        assertSourceLabelInvariants({
          publicationState: state,
          source: "withhold_message",
          synthesizedOutput: SUBSTANTIVE_BODY,
          context: `task-1262/I1/${state}`,
        }),
      ).toThrow(/advisory_certified_with_withhold_message/);
    },
  );

  it("permits withhold_message only when publicationState=withheld", () => {
    expect(
      assertSourceLabelInvariants({
        publicationState: "withheld",
        source: "withhold_message",
        synthesizedOutput: null,
        context: "task-1262/I1/withheld",
      }),
    ).toBeNull();
  });
});

describe("Task #1262 — I2: substantive synth (≥200) must not yield provisional_baseline_fallback", () => {
  it("throws when synth length ≥ 200 and source=provisional_baseline_fallback", () => {
    expect(SUBSTANTIVE_BODY.length).toBeGreaterThanOrEqual(200);
    expect(() =>
      assertSourceLabelInvariants({
        publicationState: "certified",
        source: "provisional_baseline_fallback",
        synthesizedOutput: SUBSTANTIVE_BODY,
        context: "task-1262/I2/over-threshold",
      }),
    ).toThrow(/substantive_synth_with_baseline_fallback/);
  });

  it("permits provisional_baseline_fallback when synth length < 200", () => {
    const short = "X".repeat(50);
    expect(short.length).toBeLessThan(200);
    expect(
      assertSourceLabelInvariants({
        publicationState: "advisory",
        source: "provisional_baseline_fallback",
        synthesizedOutput: short,
        context: "task-1262/I2/under-threshold",
      }),
    ).toBeNull();
  });

  it("treats null/undefined synthesizedOutput as length 0 (under threshold)", () => {
    expect(
      assertSourceLabelInvariants({
        publicationState: "advisory",
        source: "provisional_baseline_fallback",
        synthesizedOutput: null,
        context: "task-1262/I2/null",
      }),
    ).toBeNull();
  });
});

describe("Task #1262 — I3: standardOutput is never selected as the protocol answer", () => {
  // The canonical accessor surface (`shared/v2-output-authority.ts`) is
  // the SOLE authority for the protocol answer body across every reader
  // surface (Task #1257 §2). Its contract reads only `terminalOutcome`
  // (V2) and `finalPublicAnswer` (V1 mirror). It MUST NOT consult any
  // column-level baseline like `standardOutput`.
  it("returns null when only standardOutput is set on the envelope (no V2/V1 body)", () => {
    const ai = {
      // Column-level baseline is intentionally placed on the envelope
      // shape to exercise the negative path: even though a "body" is
      // present, the canonical reader must ignore it.
      standardOutput: "VANILLA BASELINE — must never be promoted.",
      synthesizedOutput: SUBSTANTIVE_BODY,
    };
    expect(getCanonicalFinalAnswer(ai)).toBeNull();
    expect(getCanonicalFinalAnswerSource(ai)).toBeNull();
    expect(getCanonicalPublicationState(ai)).toBeNull();
  });

  it("standardOutput is also ignored when a V2 envelope is present (V2 wins)", () => {
    const ai = {
      terminalOutcome: {
        finalAnswer: "V2 BODY — authoritative.",
        sourceAnswerType: "synth",
        publicationState: "certified",
      },
      finalPublicAnswer: "V2 BODY — authoritative.",
      finalPublicAnswerSource: "synth",
      publicationState: "certified",
      standardOutput: "VANILLA BASELINE — must never be promoted.",
    };
    expect(getCanonicalFinalAnswer(ai)).toBe("V2 BODY — authoritative.");
  });
});

describe("Task #1262 — I4: V1 mirror MUST equal V2 when terminalOutcome is present", () => {
  it("passes silently when V1 and V2 agree across all three surfaces", () => {
    const ai = {
      terminalOutcome: {
        finalAnswer: SUBSTANTIVE_BODY,
        sourceAnswerType: "synth",
        publicationState: "certified",
      },
      finalPublicAnswer: SUBSTANTIVE_BODY,
      finalPublicAnswerSource: "synth",
      publicationState: "certified",
    };
    expect(assertV1MirrorMatchesV2(ai, "task-1262/I4/agree")).toBe(true);
  });

  it.each([
    [
      "finalAnswer mismatch",
      {
        terminalOutcome: {
          finalAnswer: "V2 body",
          sourceAnswerType: "synth",
          publicationState: "certified",
        },
        finalPublicAnswer: "V1 body — DRIFT",
        finalPublicAnswerSource: "synth",
        publicationState: "certified",
      },
    ],
    [
      "sourceAnswerType mismatch",
      {
        terminalOutcome: {
          finalAnswer: "shared body",
          sourceAnswerType: "synth",
          publicationState: "advisory",
        },
        finalPublicAnswer: "shared body",
        finalPublicAnswerSource: "advisory_recovery",
        publicationState: "advisory",
      },
    ],
    [
      "publicationState mismatch",
      {
        terminalOutcome: {
          finalAnswer: "shared body",
          sourceAnswerType: "synth",
          publicationState: "certified",
        },
        finalPublicAnswer: "shared body",
        finalPublicAnswerSource: "synth",
        publicationState: "advisory",
      },
    ],
  ])("throws when V1 mirror disagrees with V2 (%s)", (_label, ai) => {
    expect(() => assertV1MirrorMatchesV2(ai, "task-1262/I4/disagree")).toThrow(
      /V1↔V2 disagreement/,
    );
  });

  it("legacy session (no terminalOutcome) is exempt from the parity check", () => {
    const ai = {
      finalPublicAnswer: "Legacy V1 body — no V2 envelope.",
      finalPublicAnswerSource: "synth",
      publicationState: "advisory",
    };
    expect(assertV1MirrorMatchesV2(ai, "task-1262/I4/legacy")).toBe(true);
  });
});

describe("Task #1262 — I5: V1 cannot act as authority when V2 exists", () => {
  // The chokepoint guarantees byte-identity (covered by I4), but the
  // accessor itself MUST still pick V2 unconditionally when a V2
  // envelope is present, even if a stale legacy writer somehow left
  // V1 carrying a different value. This locks the "V2 is the SOLE
  // authority once an envelope exists" contract.
  it("returns the V2 value when V1 disagrees (parity guard runs separately)", () => {
    const ai = {
      terminalOutcome: {
        finalAnswer: "V2 wins",
        sourceAnswerType: "synth",
        publicationState: "certified",
      },
      finalPublicAnswer: "STALE V1 — must be ignored",
      finalPublicAnswerSource: "advisory_recovery",
      publicationState: "advisory",
    };
    expect(getCanonicalFinalAnswer(ai)).toBe("V2 wins");
    expect(getCanonicalFinalAnswerSource(ai)).toBe("synth");
    expect(getCanonicalPublicationState(ai)).toBe("certified");
  });

  it("V2-authoritative empty body wins over a non-empty V1 mirror (no silent V1 promotion)", () => {
    // V2 envelope present with finalAnswer = "" (a V2-authoritative
    // withhold). Falling back to the legacy V1 body would re-introduce
    // dual authority and let a stale legacy writer override the
    // V2-authoritative withhold.
    const ai = {
      terminalOutcome: {
        finalAnswer: "",
        sourceAnswerType: "",
        publicationState: "withheld",
      },
      finalPublicAnswer: "STALE V1 BODY",
      finalPublicAnswerSource: "synth",
      publicationState: "advisory",
    };
    expect(getCanonicalFinalAnswer(ai)).toBeNull();
    expect(getCanonicalFinalAnswerSource(ai)).toBeNull();
    expect(getCanonicalPublicationState(ai)).toBe("withheld");
    expect(hasV2TerminalOutcome(ai)).toBe(true);
  });
});

describe("Task #1262 — I6: legacy sessions render only with legacySessionFallback flag", () => {
  it("isLegacySessionFallback is TRUE when V1 body is present and no V2 envelope exists", () => {
    const ai = {
      finalPublicAnswer: "Pre-V2 session body — only V1 fields exist.",
      finalPublicAnswerSource: "baseline",
      publicationState: "advisory",
    };
    expect(hasV2TerminalOutcome(ai)).toBe(false);
    expect(isLegacySessionFallback(ai)).toBe(true);

    const tagged = getCanonicalFinalAnswerTagged(ai);
    expect(tagged.value).toBe("Pre-V2 session body — only V1 fields exist.");
    expect(tagged.legacySessionFallback).toBe(true);
    expect(tagged.source).toBe("baseline");
    expect(tagged.publicationState).toBe("advisory");
  });

  it("isLegacySessionFallback is FALSE on V2 sessions even when V1 mirror is populated", () => {
    const ai = {
      terminalOutcome: {
        finalAnswer: "V2 body",
        sourceAnswerType: "synth",
        publicationState: "certified",
      },
      finalPublicAnswer: "V2 body",
      finalPublicAnswerSource: "synth",
      publicationState: "certified",
    };
    expect(isLegacySessionFallback(ai)).toBe(false);
    expect(getCanonicalFinalAnswerTagged(ai).legacySessionFallback).toBe(false);
  });

  it("isLegacySessionFallback is FALSE on a session with no V2 AND no V1 body (renders nothing)", () => {
    // Empty / fresh session — neither V2 nor V1 carries a body. The
    // legacy fallback flag must be FALSE so admin surfaces don't label
    // a blank session as "legacy"; the renderer simply has nothing to
    // show.
    expect(isLegacySessionFallback({})).toBe(false);
    expect(isLegacySessionFallback(null)).toBe(false);
    expect(isLegacySessionFallback(undefined)).toBe(false);
    expect(getCanonicalFinalAnswer({})).toBeNull();
  });
});
