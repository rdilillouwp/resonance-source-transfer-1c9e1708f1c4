// ═══════════════════════════════════════════════════════════════════════════
// Task #1255 §5/§6 — V2 output-authority read helpers + disagreement guard.
//
// Read-side complement to `tests/unit/v1-v2-writer-parity.test.ts`. The
// helpers in `shared/v2-output-authority.ts` are the single canonical
// reader for the published final answer / source label / publication
// state and are responsible for the V2-first ordering across the seven
// migrated reader surfaces (Task #1255 §5).
//
// This file pins three contracts:
//
//   1.  When the V2 envelope is present, every helper returns the V2
//       value, ignoring the V1 mirror entirely (V2 is authoritative).
//
//   2.  When the V2 envelope is absent, the helpers fall back to the V1
//       mirror and `isLegacySessionFallback()` returns true so admin /
//       audit surfaces can label these sessions explicitly.
//
//   3.  `assertV1MirrorMatchesV2` fails loud (throws) in dev/test when
//       a V1 mirror disagrees with V2 — this is the runtime invariant
//       required by Task #1255 §6.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, expect, it } from "vitest";
import {
  assertV1MirrorMatchesV2,
  getCanonicalFinalAnswer,
  getCanonicalFinalAnswerSource,
  getCanonicalPublicationState,
  isLegacySessionFallback,
} from "../../shared/v2-output-authority";

const V2_BODY = "V2 canonical body — decision: yes, with caveats.";
const V1_LEGACY_BODY = "Pre-V2 session body — only V1 fields exist.";

describe("Task #1255 §5 — V2-first read helpers", () => {
  it("returns the V2 envelope value when it is present", () => {
    const ai = {
      terminalOutcome: {
        finalAnswer: V2_BODY,
        sourceAnswerType: "synth",
        publicationState: "certified",
      },
      // V1 mirror — present and matches V2 (the normal case after the
      // V2 chokepoint writes both fields atomically).
      finalPublicAnswer: V2_BODY,
      finalPublicAnswerSource: "synth",
      publicationState: "certified",
    };
    expect(getCanonicalFinalAnswer(ai)).toBe(V2_BODY);
    expect(getCanonicalFinalAnswerSource(ai)).toBe("synth");
    expect(getCanonicalPublicationState(ai)).toBe("certified");
    expect(isLegacySessionFallback(ai)).toBe(false);
  });

  it("falls back to the V1 mirror when no V2 envelope exists (legacy session)", () => {
    const ai = {
      finalPublicAnswer: V1_LEGACY_BODY,
      finalPublicAnswerSource: "baseline",
      publicationState: "advisory",
    };
    expect(getCanonicalFinalAnswer(ai)).toBe(V1_LEGACY_BODY);
    expect(getCanonicalFinalAnswerSource(ai)).toBe("baseline");
    expect(getCanonicalPublicationState(ai)).toBe("advisory");
    expect(isLegacySessionFallback(ai)).toBe(true);
  });

  it("returns null when neither V2 nor V1 fields are populated", () => {
    expect(getCanonicalFinalAnswer({})).toBeNull();
    expect(getCanonicalFinalAnswer(null)).toBeNull();
    expect(getCanonicalFinalAnswer(undefined)).toBeNull();
    expect(isLegacySessionFallback({})).toBe(false);
  });

  it("V2 is the SOLE authority once an envelope exists — empty V2 must NOT fall back to V1", () => {
    // Task #1255 §3 contract: once a V2 envelope is persisted, V2 wins
    // unconditionally. Even if V2's finalAnswer is empty/null and V1
    // still carries a stale legacy value, the helper must NOT silently
    // promote V1 — that would re-introduce dual authority. The
    // chokepoint normalizes both sides to null in this case; if a legacy
    // writer left V1 non-null, the storage-boundary guard
    // (`checkV1MirrorLegacyWriter`) blocks the write.
    const ai = {
      terminalOutcome: { finalAnswer: "", sourceAnswerType: "" },
      finalPublicAnswer: V1_LEGACY_BODY,
      finalPublicAnswerSource: "baseline",
    };
    expect(getCanonicalFinalAnswer(ai)).toBeNull();
    expect(getCanonicalFinalAnswerSource(ai)).toBeNull();
  });
});

describe("Task #1255 §6 — V1↔V2 disagreement invariant", () => {
  it("passes when V2 and V1 agree", () => {
    const ai = {
      terminalOutcome: {
        finalAnswer: V2_BODY,
        sourceAnswerType: "synth",
        publicationState: "certified",
      },
      finalPublicAnswer: V2_BODY,
      finalPublicAnswerSource: "synth",
      publicationState: "certified",
    };
    expect(assertV1MirrorMatchesV2(ai, "test:agree")).toBe(true);
  });

  it("passes when no V2 envelope exists (legacy session)", () => {
    const ai = { finalPublicAnswer: V1_LEGACY_BODY };
    expect(assertV1MirrorMatchesV2(ai, "test:legacy")).toBe(true);
  });

  it("passes when both V2 and V1 are null (e.g. withhold-with-empty-body)", () => {
    // Task #1257 — parity is now byte-equal across body, source, AND
    // publicationState. Pin every mirrored surface to the same value
    // on both sides; the chokepoint guarantees this in production.
    const ai = {
      terminalOutcome: {
        finalAnswer: null,
        sourceAnswerType: "withhold_message",
        publicationState: "withheld",
      },
      finalPublicAnswer: null,
      finalPublicAnswerSource: "withhold_message",
      publicationState: "withheld",
    };
    expect(assertV1MirrorMatchesV2(ai, "test:both-null")).toBe(true);
  });

  it("throws in dev/test when V1 mirror disagrees with V2", () => {
    const ai = {
      terminalOutcome: {
        finalAnswer: V2_BODY,
        sourceAnswerType: "synth",
        publicationState: "certified",
      },
      finalPublicAnswer: "DIFFERENT BODY (legacy writer leaked)",
      finalPublicAnswerSource: "synth",
      publicationState: "certified",
    };
    expect(() => assertV1MirrorMatchesV2(ai, "test:disagree")).toThrow(
      /V1↔V2 disagreement at test:disagree/,
    );
  });

  it("throws when V2 is set but V1 mirror was nulled by a legacy writer (post-V2 drift)", () => {
    // Regression case: a legacy writer ran AFTER the V2 chokepoint and
    // cleared `finalPublicAnswer`. Strict parity must catch this — a
    // null V1 mirror against a populated V2 envelope is a P0 drift,
    // not a "mirror not yet written" condition (the V2 chokepoint
    // always writes the mirror in the same atomic call).
    const ai = {
      terminalOutcome: { finalAnswer: V2_BODY, sourceAnswerType: "synth" },
      finalPublicAnswer: null,
    };
    expect(() => assertV1MirrorMatchesV2(ai, "test:v1-nulled")).toThrow(
      /V1↔V2 disagreement at test:v1-nulled/,
    );
  });

  it("throws when V1 mirror was overwritten by a legacy writer with a stale body", () => {
    const ai = {
      terminalOutcome: { finalAnswer: V2_BODY, sourceAnswerType: "synth" },
      finalPublicAnswer: "stale body from legacy writer",
    };
    expect(() => assertV1MirrorMatchesV2(ai, "test:legacy-overwrite")).toThrow(
      /V1↔V2 disagreement at test:legacy-overwrite/,
    );
  });

  it("throws on the empty-string vs null edge (V2='' / V1=null) — strict byte-identity", () => {
    // Without strict comparison, asString("") === asString(null) === null
    // would falsely accept this pair. The persist chokepoint normalizes
    // empty bodies to null on both sides, so any session that reaches a
    // reader with V2="" and V1=null indicates a writer that bypassed the
    // normalization step — and must trip the invariant.
    const ai = {
      terminalOutcome: { finalAnswer: "", sourceAnswerType: "withhold_message" },
      finalPublicAnswer: null,
    };
    expect(() => assertV1MirrorMatchesV2(ai, "test:empty-vs-null")).toThrow(
      /V1↔V2 disagreement at test:empty-vs-null/,
    );
  });
});
