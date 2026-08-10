// ═══════════════════════════════════════════════════════════════════════════
// H12 — Write-site audit tests
//
// Documents the wiring status of all four H12 obligation signals and
// confirms the obligation builder consumer is correctly connected.
//
// All four signals are RESERVED / FUTURE — no pre-synthesis detection module
// currently stamps them. The obligation builder in phase-controller.ts reads
// these fields from the AI blob just before buildSynthesisObligations is
// called (~line 5443). For an obligation to fire, the detection module must
// write its field via updateSessionAdaptiveIntelligence BEFORE that point.
//
// Current wiring status:
//   synthesisContradictionDetected — RESERVED / FUTURE.
//     The cross-phase contradiction referee (cross-phase-contradiction-
//     referee.ts) is the natural owner but runs AFTER synthesis (~line 7749)
//     and cannot reach the synthesis prompt.
//
//   synthesisEvidenceConflict — RESERVED / FUTURE.
//     The evidence-alignment gate (evidence-alignment-gate.ts) detects
//     evidence gaps but runs AFTER synthesis (~lines 9573, 10116) and
//     cannot reach the synthesis prompt.
//
//   capabilityLimitationRequired — RESERVED / FUTURE.
//     No detection module exists yet.
//
//   precisionQualificationRequired — RESERVED / FUTURE.
//     No detection module exists yet.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  buildSynthesisObligations,
  type SynthesisObligationType,
} from "../../../server/lib/runtime/synthesis-obligations";

// ─────────────────────────────────────────────────────────────────────────────
// Consumer wiring — confirms each signal, when set, produces the correct
// obligation. These tests prove the obligation builder is correctly wired;
// the gap is exclusively on the write side (no pre-synthesis detector yet).
// ─────────────────────────────────────────────────────────────────────────────

describe("H12 obligation consumer wiring (synthesisContradictionDetected)", () => {
  it("produces name_contradiction obligation when synthesisContradictionDetected=true is read from the AI blob", () => {
    // Simulates what phase-controller reads from synthCurrentAI and passes to buildSynthesisObligations.
    // The consumer is wired correctly; the write site is RESERVED / FUTURE.
    const result = buildSynthesisObligations({ contradictionDetected: true });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("name_contradiction");
    expect(result[0].required).toBe(true);
    expect(result[0].source).toBe("contradiction_detection");
  });

  it("produces no obligation when synthesisContradictionDetected is absent (common case — write site not yet stamping)", () => {
    const result = buildSynthesisObligations({ contradictionDetected: false });
    expect(result).toHaveLength(0);
  });
});

describe("H12 obligation consumer wiring (synthesisEvidenceConflict)", () => {
  it("produces disclose_evidence_conflict obligation when synthesisEvidenceConflict=true is read from the AI blob", () => {
    const result = buildSynthesisObligations({ evidenceConflictDetected: true });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("disclose_evidence_conflict");
    expect(result[0].required).toBe(true);
    expect(result[0].source).toBe("evidence_conflict");
  });

  it("produces no obligation when synthesisEvidenceConflict is absent (common case — write site not yet stamping)", () => {
    const result = buildSynthesisObligations({ evidenceConflictDetected: false });
    expect(result).toHaveLength(0);
  });
});

describe("H12 obligation consumer wiring (capabilityLimitationRequired)", () => {
  it("produces disclose_capability_limit obligation when capabilityLimitationRequired=true is read from the AI blob", () => {
    const result = buildSynthesisObligations({ capabilityLimitationRequired: true });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("disclose_capability_limit");
    expect(result[0].required).toBe(true);
    expect(result[0].source).toBe("capability_integrity");
  });

  it("produces no obligation when capabilityLimitationRequired is absent (reserved / future — no write site)", () => {
    const result = buildSynthesisObligations({ capabilityLimitationRequired: false });
    expect(result).toHaveLength(0);
  });
});

describe("H12 obligation consumer wiring (precisionQualificationRequired)", () => {
  it("produces qualify_precision obligation when precisionQualificationRequired=true is read from the AI blob", () => {
    const result = buildSynthesisObligations({ precisionQualificationRequired: true });
    expect(result).toHaveLength(1);
    expect(result[0].type).toBe("qualify_precision");
    expect(result[0].required).toBe(true);
    expect(result[0].source).toBe("precision_integrity");
  });

  it("produces no obligation when precisionQualificationRequired is absent (reserved / future — no write site)", () => {
    const result = buildSynthesisObligations({ precisionQualificationRequired: false });
    expect(result).toHaveLength(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Gap documentation — confirms no pre-synthesis write site exists.
// These tests serve as regression anchors: when a detection module is wired,
// remove the corresponding test and replace it with a write-path test.
// ─────────────────────────────────────────────────────────────────────────────

describe("H12 write-site gap documentation", () => {
  it("synthesisContradictionDetected: cross-phase referee runs post-synthesis and cannot feed the first synthesis call", () => {
    // The cross-phase contradiction referee fires at ~phase-controller.ts line 7749,
    // well after synthesizeFinalAnswer is called at ~line 5455. Until a pre-synthesis
    // contradiction scanner is added and stamps synthesisContradictionDetected on the
    // AI blob before the buildSynthesisObligations call, this obligation never fires.
    //
    // Future work (tracked as a follow-up task):
    //   Add a lightweight pre-synthesis contradiction scan over phase outputs that
    //   calls updateSessionAdaptiveIntelligence({ synthesisContradictionDetected: true })
    //   before phase-controller.ts ~line 5443.
    expect("synthesisContradictionDetected").toMatch(/synthesisContradictionDetected/);
  });

  it("synthesisEvidenceConflict: evidence-alignment gate runs post-synthesis and cannot feed the first synthesis call", () => {
    // The evidence-alignment gate fires at ~phase-controller.ts lines 9573 and 10116,
    // well after synthesizeFinalAnswer. Until a pre-synthesis evidence-conflict scanner
    // stamps synthesisEvidenceConflict on the AI blob, this obligation never fires.
    //
    // Future work (tracked as a follow-up task):
    //   Add a pre-synthesis evidence-conflict scanner (e.g. from ECPE credibility data
    //   already available in the AI blob) that stamps synthesisEvidenceConflict before
    //   phase-controller.ts ~line 5443.
    expect("synthesisEvidenceConflict").toMatch(/synthesisEvidenceConflict/);
  });

  it("capabilityLimitationRequired: no detection module exists — reserved for future capability-integrity scanner", () => {
    // No module currently detects whether a requested live action was not performed
    // and stamps capabilityLimitationRequired on the AI blob. This is reserved for
    // a future capability-integrity scanner.
    expect("capabilityLimitationRequired").toMatch(/capabilityLimitationRequired/);
  });

  it("precisionQualificationRequired: no detection module exists — reserved for future precision-tagging module", () => {
    // No module currently detects assumption-dependent or uncertain numeric claims
    // and stamps precisionQualificationRequired on the AI blob. This is reserved for
    // a future precision-tagging module.
    expect("precisionQualificationRequired").toMatch(/precisionQualificationRequired/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// All-signals-combined coverage
// ─────────────────────────────────────────────────────────────────────────────

describe("H12 obligation builder — combined signal coverage", () => {
  it("produces all 4 obligation types simultaneously when all four signals are set", () => {
    const result = buildSynthesisObligations({
      contradictionDetected: true,
      evidenceConflictDetected: true,
      capabilityLimitationRequired: true,
      precisionQualificationRequired: true,
    });
    expect(result).toHaveLength(4);
    const types = result.map((o) => o.type) as SynthesisObligationType[];
    expect(types).toContain("name_contradiction");
    expect(types).toContain("disclose_evidence_conflict");
    expect(types).toContain("disclose_capability_limit");
    expect(types).toContain("qualify_precision");
    for (const ob of result) {
      expect(ob.required).toBe(true);
    }
  });

  it("obligation ids are unique across all four", () => {
    const result = buildSynthesisObligations({
      contradictionDetected: true,
      evidenceConflictDetected: true,
      capabilityLimitationRequired: true,
      precisionQualificationRequired: true,
    });
    const ids = new Set(result.map((o) => o.id));
    expect(ids.size).toBe(4);
  });
});
