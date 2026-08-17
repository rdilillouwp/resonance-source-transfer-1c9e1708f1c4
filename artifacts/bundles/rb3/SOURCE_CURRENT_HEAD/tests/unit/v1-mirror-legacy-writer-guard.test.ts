// Task #1255 §3 — V1-mirror legacy-writer kill at the storage boundary.
//
// Pins `checkV1MirrorLegacyWriter`, the pure helper used by
// `storage.updateSessionAdaptiveIntelligence` to reject any non-V2
// caller that attempts to mutate the V1 compatibility-mirror fields
// (`finalPublicAnswer`, `finalPublicAnswerSource`) once a V2 outcome
// has been persisted. This is the one mechanism that makes the V2
// envelope the single authority — without it, any of the legacy phase-
// controller / finalization-gate / terminal-authority writers could
// still scribble divergent values onto the AI envelope.

import { describe, it, expect } from "vitest";
import { checkV1MirrorLegacyWriter } from "../../server/lib/runtime/adaptive-intelligence-guards";

const V2_ENV = {
  finalAnswer: "Decision: launch in Q3.",
  sourceAnswerType: "synth",
  publicationState: "certified",
};

describe("Task #1255 §3 — V1 mirror legacy-writer guard", () => {
  it("allows the write when no V2 envelope has been persisted (legacy session)", () => {
    const decision = checkV1MirrorLegacyWriter(
      {},
      { finalPublicAnswer: "anything", finalPublicAnswerSource: "synth" },
    );
    expect(decision).toEqual({ action: "allow" });
  });

  it("allows writes that don't touch V1 mirror fields, even with V2 persisted", () => {
    const decision = checkV1MirrorLegacyWriter(
      { terminalOutcome: V2_ENV },
      { someOtherField: "value" },
    );
    expect(decision).toEqual({ action: "allow" });
  });

  it("noop_idempotent — identical re-writes drop the field harmlessly", () => {
    const decision = checkV1MirrorLegacyWriter(
      { terminalOutcome: V2_ENV },
      { finalPublicAnswer: V2_ENV.finalAnswer },
    );
    expect(decision).toEqual({
      action: "noop_idempotent",
      field: "finalPublicAnswer",
    });
  });

  it("noop_idempotent — identical re-write of source label drops the field", () => {
    const decision = checkV1MirrorLegacyWriter(
      { terminalOutcome: V2_ENV },
      { finalPublicAnswerSource: V2_ENV.sourceAnswerType },
    );
    expect(decision).toEqual({
      action: "noop_idempotent",
      field: "finalPublicAnswerSource",
    });
  });

  it("rejects a divergent finalPublicAnswer write after V2 is persisted", () => {
    const decision = checkV1MirrorLegacyWriter(
      { terminalOutcome: V2_ENV },
      { finalPublicAnswer: "Different body that disagrees with V2" },
    );
    expect(decision).toEqual({
      action: "reject",
      field: "finalPublicAnswer",
      persisted: V2_ENV.finalAnswer,
      attempted: "Different body that disagrees with V2",
    });
  });

  it("rejects a divergent finalPublicAnswerSource write after V2 is persisted", () => {
    const decision = checkV1MirrorLegacyWriter(
      { terminalOutcome: V2_ENV },
      { finalPublicAnswerSource: "advisory_recovery" },
    );
    expect(decision).toEqual({
      action: "reject",
      field: "finalPublicAnswerSource",
      persisted: V2_ENV.sourceAnswerType,
      attempted: "advisory_recovery",
    });
  });

  it("rejects when a legacy writer tries to NULL the V1 mirror after V2 persisted", () => {
    const decision = checkV1MirrorLegacyWriter(
      { terminalOutcome: V2_ENV },
      { finalPublicAnswer: null },
    );
    expect(decision).toEqual({
      action: "reject",
      field: "finalPublicAnswer",
      persisted: V2_ENV.finalAnswer,
      attempted: null,
    });
  });

  it("rejects when V2 was persisted with a null finalAnswer (withhold-empty) and a writer tries to set a body", () => {
    const decision = checkV1MirrorLegacyWriter(
      { terminalOutcome: { ...V2_ENV, finalAnswer: null } },
      { finalPublicAnswer: "Stale body that should never overwrite null V2" },
    );
    expect(decision).toEqual({
      action: "reject",
      field: "finalPublicAnswer",
      persisted: null,
      attempted: "Stale body that should never overwrite null V2",
    });
  });

  it("noop_idempotent — null-on-null parity write is harmless", () => {
    const decision = checkV1MirrorLegacyWriter(
      { terminalOutcome: { ...V2_ENV, finalAnswer: null } },
      { finalPublicAnswer: null },
    );
    expect(decision).toEqual({
      action: "noop_idempotent",
      field: "finalPublicAnswer",
    });
  });
});
