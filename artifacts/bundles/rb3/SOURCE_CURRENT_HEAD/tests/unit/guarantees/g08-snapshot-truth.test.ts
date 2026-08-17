// ═══════════════════════════════════════════════════════════════════════════
// G8 — Contradictory terminal states cannot be recorded.
//
// User-visible claim: snapshots and source labels that contradict the
// delivered outcome (delivered despite failed checkpoint, withhold envelope
// labeled advisory, perfect integrity on a failed delivery) are rejected,
// not silently persisted.
//
// P1 (causal production): validateSnapshotFields + detectForbiddenState-
//     Combinations reject structurally invalid or contradictory snapshots
//     at write time — the locked truth snapshot can only record consistent
//     states.
// P2 (receipt provability): assertSourceLabelInvariants fail-closes in
//     test/dev — a contradictory (state, source) pair is surfaced as an
//     explicit violation, never dropped.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  validateSnapshotFields,
  detectForbiddenStateCombinations,
  TerminalClass,
  SNAPSHOT_SCHEMA_VERSION,
  type TerminalTruthSnapshot,
} from "../../../server/lib/runtime/terminal-truth-snapshot";
import { assertSourceLabelInvariants } from "../../../shared/v2-output-authority";
import { CERTIFIED_BODY } from "./fixtures";

function buildSnapshot(
  overrides: Partial<TerminalTruthSnapshot> = {},
): Partial<TerminalTruthSnapshot> {
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    snapshotId: "snap-guarantees-g8",
    sessionId: 4242,
    timestamp: 1751400000000,
    deliveryState: "delivered",
    finalPublicAnswerExists: true,
    synthesizedOutputExists: true,
    checkpointPassed: true,
    completionTruthPassed: true,
    terminalWarnings: [],
    advisoryWarnings: [],
    integrityState: "pass",
    qualityGateState: "pass",
    integrityScore: 92,
    isFallbackDelivered: false,
    terminalClass: TerminalClass.HEALTHY_COMPLETED,
    benchmarkEligible: true,
    certificationStatus: "certified",
    releaseStatus: "released",
    finalPublicAnswerSource: "canonical_synthesized_output",
    hasDegradedPhases: false,
    ...overrides,
  };
}

describe("G8/P1a — structural validation rejects malformed snapshots at write time", () => {
  it("a complete consistent snapshot validates cleanly", () => {
    const res = validateSnapshotFields(buildSnapshot());
    expect(res.valid).toBe(true);
    expect(res.missingFields).toEqual([]);
    expect(res.typeErrors).toEqual([]);
  });

  it("a snapshot missing its certification verdict is invalid — the badge cannot be left ambiguous", () => {
    const snap = buildSnapshot();
    delete snap.certificationStatus;
    const res = validateSnapshotFields(snap);
    expect(res.valid).toBe(false);
    expect(res.missingFields).toContain("certificationStatus");
  });

  it("an unknown terminalClass is rejected — labels must come from the closed vocabulary", () => {
    const res = validateSnapshotFields(
      buildSnapshot({ terminalClass: "TOTALLY_FINE" as TerminalClass }),
    );
    expect(res.valid).toBe(false);
    expect(res.typeErrors.join(" ")).toMatch(/terminalClass/);
  });

  it("an unknown releaseStatus is rejected", () => {
    const res = validateSnapshotFields(
      buildSnapshot({ releaseStatus: "shipped" as TerminalTruthSnapshot["releaseStatus"] }),
    );
    expect(res.valid).toBe(false);
    expect(res.typeErrors.join(" ")).toMatch(/releaseStatus/);
  });
});

describe("G8/P1b — forbidden state combinations are detected before persist", () => {
  it("a consistent delivered snapshot has no forbidden combination", () => {
    const res = detectForbiddenStateCombinations(buildSnapshot());
    expect(res.hasForbiddenCombination).toBe(false);
    expect(res.violationCode).toBeNull();
  });

  it("COMBO_1: answer exists in DB but delivery structurally failed", () => {
    const res = detectForbiddenStateCombinations(
      buildSnapshot({ finalPublicAnswerExists: true, deliveryState: "failed_structural" }),
    );
    expect(res.hasForbiddenCombination).toBe(true);
    expect(res.violationCode).toBe("COMBO_1");
  });

  it("COMBO_2: delivered despite an explicitly failed finalization checkpoint", () => {
    const res = detectForbiddenStateCombinations(
      buildSnapshot({ deliveryState: "delivered", checkpointPassed: false }),
    );
    expect(res.hasForbiddenCombination).toBe(true);
    expect(res.violationCode).toBe("COMBO_2");
  });

  it("COMBO_3: perfect integrity score on a failed delivery (no exceptions)", () => {
    const res = detectForbiddenStateCombinations(
      buildSnapshot({
        integrityScore: 100,
        deliveryState: "missing",
        finalPublicAnswerExists: false,
      }),
    );
    expect(res.hasForbiddenCombination).toBe(true);
    expect(res.violationCode).toBe("COMBO_3");
  });

  it("COMBO_4: DB-persisted answer contradicts a FAILED_FINALIZATION class", () => {
    const res = detectForbiddenStateCombinations(
      buildSnapshot({
        finalPublicAnswerExists: true,
        deliveryState: "withheld",
        terminalClass: TerminalClass.FAILED_FINALIZATION,
      }),
    );
    expect(res.hasForbiddenCombination).toBe(true);
    expect(res.violationCode).toBe("COMBO_4");
  });

  it("COMBO_5: healthy class + delivered despite a failed completion-truth check", () => {
    const res = detectForbiddenStateCombinations(
      buildSnapshot({
        completionTruthPassed: false,
        deliveryState: "delivered",
        terminalClass: TerminalClass.HEALTHY_COMPLETED,
      }),
    );
    expect(res.hasForbiddenCombination).toBe(true);
    expect(res.violationCode).toBe("COMBO_5");
  });
});

describe("G8/P2 — source-label contradictions fail closed (test/dev) with explicit violations", () => {
  it("a consistent certified label + synthesis source passes cleanly", () => {
    const violation = assertSourceLabelInvariants({
      publicationState: "certified",
      source: "canonical_synthesized_output",
      synthesizedOutput: CERTIFIED_BODY,
      context: "guarantees-harness",
    });
    expect(violation).toBeNull();
  });

  it("advisory labeled with a withhold_message source throws — a released state cannot carry the withhold envelope", () => {
    expect(() =>
      assertSourceLabelInvariants({
        publicationState: "advisory",
        source: "withhold_message",
        synthesizedOutput: CERTIFIED_BODY,
        context: "guarantees-harness",
      }),
    ).toThrow();
  });

  it("certified labeled with a withhold_message source throws for the same reason", () => {
    expect(() =>
      assertSourceLabelInvariants({
        publicationState: "certified",
        source: "withhold_message",
        synthesizedOutput: CERTIFIED_BODY,
        context: "guarantees-harness",
      }),
    ).toThrow();
  });

  it("null/absent state and source are tolerated — the invariant polices contradictions, not absence", () => {
    expect(
      assertSourceLabelInvariants({
        publicationState: null,
        source: null,
        synthesizedOutput: null,
        context: "guarantees-harness",
      }),
    ).toBeNull();
  });
});
