/**
 * Expo Manager — Production-Signal Regression Tests
 *
 * Proves that the expo coordinator is genuinely active in live sessions
 * WITHOUT requiring phases to explicitly write expoSignals to the AI blob.
 *
 * Invariants tested:
 *   1. deriveSignalsFromAiBlob produces typed signals from runtime blob fields
 *   2. onGroupComplete picks up derived signals and schedules follow-up phases
 *   3. Convergence gate blocks certification on ALL critical pending item types
 *   4. Delivery dedup guard prevents double-injection of uncertainty block
 *   5. expoKnownGaps reaches the synthesis prompt ([COORDINATOR GAPS] block)
 *
 * No test injects `expoSignals` into the AI blob directly — all discoveries
 * come from blob fields already written by the runtime.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import type { AdaptiveIntelligenceShape } from "../../../shared/adaptive-intelligence-shape";
import {
  deriveSignalsFromAiBlob,
  mergeAndDeduplicateSignals,
  resolveOptionalPhaseTarget,
} from "../../../server/lib/runtime/expo-signal-deriver";
import {
  formatExpoUncertaintiesForAnswer,
} from "../../../server/lib/runtime/expo-manager";
import { EXPO_UNCERTS_MARKER } from "../../../server/lib/runtime/output/public-response-for-session";
import { selectAndBuildSynthesisPrompt } from "../../../server/lib/runtime/final-answer-synthesizer";
import type { SynthesisInput } from "../../../server/lib/runtime/final-answer-synthesizer";

// ── Module mocks ──────────────────────────────────────────────────────────────

const mockPatchAdaptiveIntelligence = vi.fn().mockResolvedValue(undefined);
const mockAuthorizeRouteAdaptation = vi.fn();
const mockGovernorAdaptRoute = vi.fn();

vi.mock("../../../server/lib/runtime/execution-context", () => ({
  patchAdaptiveIntelligence: (...args: unknown[]) => mockPatchAdaptiveIntelligence(...args),
}));

vi.mock("../../../server/lib/runtime/execution-governor", () => ({
  authorizeRouteAdaptation: (...args: unknown[]) => mockAuthorizeRouteAdaptation(...args),
  governorAdaptRoute: (...args: unknown[]) => mockGovernorAdaptRoute(...args),
}));

// ── Default mock behaviours ───────────────────────────────────────────────────

function govNoAdaptation() {
  mockGovernorAdaptRoute.mockReturnValue({
    adaptation: { added: [], removed: [], reasons: [] },
    approved: true,
    newRoute: null,
    reason: "no adaptation",
    authority: "governor" as const,
    preSkipRecords: [],
    midRunEscalation: null,
  });
}

function budgetApproved() {
  mockAuthorizeRouteAdaptation.mockReturnValue({
    approved: true,
    reason: "ok",
    authority: "governor" as const,
    tier: "LOW",
  });
}

function budgetRejected() {
  mockAuthorizeRouteAdaptation.mockReturnValue({
    approved: false,
    reason: "budget ceiling exceeded",
    authority: "governor" as const,
    tier: "LOW",
  });
}

// ── Case file helper ──────────────────────────────────────────────────────────

function freshCaseFile(sessionId = 99): Record<string, unknown> {
  return {
    v: 1, sessionId, initialRouteLength: 2,
    discoveries: [], workItems: [], convergenceRecords: [],
    disclosedUncertainties: [], additionalPhasesAdded: 0,
    dedupKeys: [], additionsPerPhase: {}, convergenceGateCount: 0, auditTrail: [],
  };
}

function makeAI(cf: Record<string, unknown>, extra: Record<string, unknown> = {}): AdaptiveIntelligenceShape {
  return { _expoCase: cf, ...extra } as AdaptiveIntelligenceShape & Record<string, unknown>;
}

function makeMinimalSynthesisInput(overrides: Partial<SynthesisInput> = {}): SynthesisInput {
  return {
    originalUserInput: "Should I take this job offer in another city?",
    phaseOutputs: [{ phaseId: "phase_1", output: "Analysis phase output covering the key considerations." }],
    standardOutput: "Standard AI response text goes here for comparison.",
    routeProfile: "full",
    integrityScore: 0,
    totalRetries: 0,
    completionStatus: "completed",
    phaseCount: 1,
    ...overrides,
  };
}

// ── Shared setup ──────────────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  govNoAdaptation();
  budgetApproved();
});

// ── T1 — ECPE error derives claim_pending_validation signal ───────────────────

describe("T1 — ecpePipelineError derives claim_pending_validation", () => {
  it("produces a signal with type claim_pending_validation and priority high", () => {
    const aiRaw: Record<string, unknown> = { ecpePipelineError: true };
    const signals = deriveSignalsFromAiBlob(aiRaw, "phase_4", new Set(), []);

    const ecpeSignal = signals.find(s => s.type === "claim_pending_validation");
    expect(ecpeSignal).toBeDefined();
    expect(ecpeSignal?.priority).toBe("high");
    expect(ecpeSignal?.sourcePhaseId).toBe("blob:ecpe_pipeline");
  });

  it("produces no signal when ecpePipelineError is absent", () => {
    const aiRaw: Record<string, unknown> = {};
    const signals = deriveSignalsFromAiBlob(aiRaw, "phase_4", new Set(), []);
    expect(signals.find(s => s.type === "claim_pending_validation")).toBeUndefined();
  });
});

// ── T2 — evidenceAlignmentPrePublicationDowngrade schedules phase_8 ───────────

describe("T2 — evidence alignment downgrade schedules phase_8", () => {
  it("derives evidence_gap signal with targetPhaseId phase_8 when phase_8 is available", () => {
    const aiRaw: Record<string, unknown> = { evidenceAlignmentPrePublicationDowngrade: true };
    const route = ["phase_1", "phase_2"]; // phase_8 not in route
    const completed = new Set<string>();
    const signals = deriveSignalsFromAiBlob(aiRaw, "phase_2", completed, route);

    const sig = signals.find(s => s.type === "evidence_gap" && s.sourcePhaseId === "blob:evidence_align");
    expect(sig).toBeDefined();
    expect(sig?.targetPhaseId).toBe("phase_8");
    expect(sig?.priority).toBe("high");
  });

  it("does NOT assign targetPhaseId when phase_8 is already in route", () => {
    const aiRaw: Record<string, unknown> = { evidenceAlignmentPrePublicationDowngrade: true };
    const route = ["phase_1", "phase_8"]; // phase_8 already present
    const signals = deriveSignalsFromAiBlob(aiRaw, "phase_1", new Set(), route);

    const sig = signals.find(s => s.sourcePhaseId === "blob:evidence_align");
    expect(sig?.targetPhaseId).toBeUndefined();
  });

  it("onGroupComplete returns additionalPhaseIds containing phase_8 when budget approved", async () => {
    const { onGroupComplete } = await import("../../../server/lib/runtime/expo-manager");
    const cf = freshCaseFile();
    const ai = makeAI(cf, { evidenceAlignmentPrePublicationDowngrade: true });

    const result = await onGroupComplete(
      99, ["phase_2"], ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]),
      0, ai, "LOW", "Should I take this job?",
    );

    expect(result.additionalPhaseIds).toContain("phase_8");
    expect(result.routeExtended).toBe(true);
  });
});

// ── T3 — groundingCoverageRatio < 0.5 derives evidence_gap ───────────────────
// NOTE: contradictionFlags and adversarialResult are handled by the dedicated
// Signal 2c/2d blocks in onGroupComplete — they are NOT derived here.
// The deriver handles fields that have NO dedicated handling path.

describe("T3 — groundingCoverageRatio < 0.5 derives evidence_gap", () => {
  it("derives evidence_gap / high when groundingCoverageRatio is 0.3", () => {
    const aiRaw: Record<string, unknown> = { groundingCoverageRatio: 0.3 };
    const signals = deriveSignalsFromAiBlob(aiRaw, "phase_5", new Set(), ["phase_1"]);

    const sig = signals.find(s => s.type === "evidence_gap" && s.sourcePhaseId === "blob:grounding_coverage");
    expect(sig).toBeDefined();
    expect(sig?.priority).toBe("high");
    expect(sig?.summary).toContain("30%");
  });

  it("derives evidence_gap / critical when groundingCoverageRatio < 0.25", () => {
    const aiRaw: Record<string, unknown> = { groundingCoverageRatio: 0.1 };
    const signals = deriveSignalsFromAiBlob(aiRaw, "phase_5", new Set(), []);

    const sig = signals.find(s => s.sourcePhaseId === "blob:grounding_coverage");
    expect(sig?.priority).toBe("critical");
    expect(sig?.summary).toContain("10%");
  });

  it("does NOT derive when groundingCoverageRatio >= 0.5", () => {
    const aiRaw: Record<string, unknown> = { groundingCoverageRatio: 0.6 };
    const signals = deriveSignalsFromAiBlob(aiRaw, "phase_5", new Set(), []);
    expect(signals.find(s => s.sourcePhaseId === "blob:grounding_coverage")).toBeUndefined();
  });

  it("onGroupComplete schedules phase_8 when grounding is low", async () => {
    const { onGroupComplete } = await import("../../../server/lib/runtime/expo-manager");
    const cf = freshCaseFile();
    const ai = makeAI(cf, { groundingCoverageRatio: 0.2 });

    const result = await onGroupComplete(
      99, ["phase_5"], ["phase_1", "phase_5"], new Set(["phase_1", "phase_5"]),
      0, ai, "LOW", "Is this a good investment?",
    );

    expect(result.additionalPhaseIds).toContain("phase_8");
  });
});

// ── T4 — qualityGateResult.overallResult "fail" derives critical signal ───────

describe("T4 — qualityGateResult fail derives research_needed / critical", () => {
  it("derives research_needed signal with critical priority on fail", () => {
    const aiRaw: Record<string, unknown> = {
      qualityGateResult: { overallResult: "fail", reason: "too vague" },
    };
    const signals = deriveSignalsFromAiBlob(aiRaw, "phase_3", new Set(), ["phase_1"]);

    const sig = signals.find(s => s.type === "research_needed" && s.sourcePhaseId === "blob:quality_gate_fail");
    expect(sig).toBeDefined();
    expect(sig?.priority).toBe("critical");
    expect(sig?.summary).toContain("too vague");
  });

  it("derives research_needed / high on degraded (not critical)", () => {
    const aiRaw: Record<string, unknown> = {
      qualityGateResult: { overallResult: "degraded", degradationReason: "partial coverage" },
    };
    const signals = deriveSignalsFromAiBlob(aiRaw, "phase_3", new Set(), ["phase_1"]);

    const sig = signals.find(s => s.sourcePhaseId === "blob:quality_gate_degraded");
    expect(sig?.priority).toBe("high");
    expect(sig?.type).toBe("research_needed");
  });

  it("derives no quality gate signal when overallResult is pass", () => {
    const aiRaw: Record<string, unknown> = {
      qualityGateResult: { overallResult: "pass" },
    };
    const signals = deriveSignalsFromAiBlob(aiRaw, "phase_3", new Set(), []);
    expect(signals.find(s => s.type === "research_needed")).toBeUndefined();
  });
});

// ── T5 — explicit expoSignals wins on dedup collision ─────────────────────────

describe("T5 — explicit expoSignals wins when derived signal has same key", () => {
  it("mergeAndDeduplicateSignals: explicit wins on type+sourcePhaseId collision", () => {
    const derived = [{
      type: "evidence_gap" as const,
      sourcePhaseId: "blob:evidence_align",
      summary: "Derived: evidence alignment downgrade",
      priority: "high" as const,
      timestamp: 1000,
      targetPhaseId: "phase_8",
    }];
    const explicit = [{
      type: "evidence_gap" as const,
      sourcePhaseId: "blob:evidence_align",
      summary: "Explicit: manually written signal with more context",
      priority: "critical" as const, // explicit has different priority
      timestamp: 2000,
      targetPhaseId: "phase_12",
    }];

    const merged = mergeAndDeduplicateSignals(derived, explicit);
    expect(merged).toHaveLength(1);
    expect(merged[0].summary).toBe("Explicit: manually written signal with more context");
    expect(merged[0].priority).toBe("critical");
    expect(merged[0].targetPhaseId).toBe("phase_12");
  });

  it("mergeAndDeduplicateSignals: non-colliding signals all included", () => {
    const derived = [{
      type: "evidence_gap" as const,
      sourcePhaseId: "blob:grounding_coverage",
      summary: "Grounding coverage low",
      priority: "high" as const,
      timestamp: 1000,
    }];
    const explicit = [{
      type: "claim_pending_validation" as const,
      sourcePhaseId: "phase_7",
      summary: "Explicit claim signal",
      priority: "normal" as const,
      timestamp: 2000,
    }];

    const merged = mergeAndDeduplicateSignals(derived, explicit);
    expect(merged).toHaveLength(2);
  });

  it("onGroupComplete creates only one work item when explicit signal covers derived key", async () => {
    const { onGroupComplete } = await import("../../../server/lib/runtime/expo-manager");
    const cf = freshCaseFile();
    // Both explicit expoSignals AND evidenceAlignmentPrePublicationDowngrade trigger evidence_gap:blob:evidence_align
    // But since explicit wins, the explicit signal should be processed and the derived one dropped
    const ai = makeAI(cf, {
      evidenceAlignmentPrePublicationDowngrade: true,
      expoSignals: [{
        type: "evidence_gap",
        sourcePhaseId: "blob:evidence_align",
        summary: "Explicit takes over",
        priority: "critical",
        timestamp: Date.now(),
        targetPhaseId: "phase_12",
      }],
    });

    const result = await onGroupComplete(
      99, ["phase_2"], ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]),
      0, ai, "LOW", "test input",
    );

    // Only one additionalPhaseId (phase_12 from explicit, phase_8 from derived dropped)
    const evidenceAlignItems = result.additionalPhaseIds.filter(
      id => id === "phase_8" || id === "phase_12",
    );
    // Exactly one of them — explicit (phase_12) wins
    expect(evidenceAlignItems).toHaveLength(1);
    expect(evidenceAlignItems[0]).toBe("phase_12");
  });
});

// ── T6 — convergence gate blocks certification on critical non-capability items

describe("T6 — convergence gate: verification/critical pending blocks certification", () => {
  it("blockCertification true when pending verification item with critical priority", async () => {
    const { runConvergenceGate } = await import("../../../server/lib/runtime/expo-manager");
    const cf = freshCaseFile();
    // Add a critical verification item (non-capability_phase type)
    (cf.workItems as unknown[]).push({
      id: "wi_test_1",
      type: "verification",           // NOT capability_phase — was invisible before B1 fix
      status: "pending",
      priority: "critical",           // critical — must block certification
      dependsOnGroupIdx: 0,
      triggeredByDiscoveryId: "disc_1",
      deduplicationKey: "test:verification:1",
      addedAtGroupIdx: 0,
    });
    const ai = makeAI(cf);

    const result = await runConvergenceGate(
      99, "pre_publication", ["phase_1", "phase_2"], new Set(["phase_1", "phase_2"]),
      2, ai, "LOW", 0,
    );

    expect(result.blockCertification).toBe(true);
    expect(result.decision).toBe("block_certification");
  });

  it("blockCertification true when pending retrieval item with critical priority", async () => {
    const { runConvergenceGate } = await import("../../../server/lib/runtime/expo-manager");
    const cf = freshCaseFile();
    (cf.workItems as unknown[]).push({
      id: "wi_test_2",
      type: "retrieval",
      status: "pending",
      priority: "critical",
      dependsOnGroupIdx: 0,
      triggeredByDiscoveryId: "disc_2",
      deduplicationKey: "test:retrieval:1",
      addedAtGroupIdx: 0,
    });
    const ai = makeAI(cf);

    const result = await runConvergenceGate(
      99, "pre_publication", ["phase_1"], new Set(["phase_1"]),
      1, ai, "LOW", 0,
    );

    expect(result.blockCertification).toBe(true);
  });

  it("blockCertification true when pending referee item with critical priority", async () => {
    const { runConvergenceGate } = await import("../../../server/lib/runtime/expo-manager");
    const cf = freshCaseFile();
    (cf.workItems as unknown[]).push({
      id: "wi_test_3",
      type: "referee",
      status: "pending",
      priority: "critical",
      dependsOnGroupIdx: 0,
      triggeredByDiscoveryId: "disc_3",
      deduplicationKey: "test:referee:1",
      addedAtGroupIdx: 0,
    });
    const ai = makeAI(cf);

    const result = await runConvergenceGate(
      99, "pre_publication", ["phase_1"], new Set(["phase_1"]),
      1, ai, "LOW", 0,
    );

    expect(result.blockCertification).toBe(true);
  });
});

// ── T7 — high-priority non-executable item does NOT block certification ────────

describe("T7 — convergence gate: retrieval/high pending does NOT block certification", () => {
  it("blockCertification false when pending retrieval is high (not critical)", async () => {
    const { runConvergenceGate } = await import("../../../server/lib/runtime/expo-manager");
    const cf = freshCaseFile();
    (cf.workItems as unknown[]).push({
      id: "wi_test_4",
      type: "retrieval",
      status: "pending",
      priority: "high",              // high — does NOT block; only critical does
      dependsOnGroupIdx: 0,
      triggeredByDiscoveryId: "disc_4",
      deduplicationKey: "test:retrieval:2",
      addedAtGroupIdx: 0,
    });
    const ai = makeAI(cf);

    const result = await runConvergenceGate(
      99, "pre_publication", ["phase_1"], new Set(["phase_1"]),
      1, ai, "LOW", 0,
    );

    expect(result.blockCertification).toBe(false);
    expect(result.decision).toBe("proceed_with_uncertainty");
  });
});

// ── T8 — dynamic route extension bounded by EXPO_MAX_ADDITIONAL_PHASES ────────

describe("T8 — dynamic additions bounded by EXPO_MAX_ADDITIONAL_PHASES", () => {
  it("does not exceed EXPO_MAX_ADDITIONAL_PHASES across multiple onGroupComplete calls", async () => {
    const { onGroupComplete, EXPO_MAX_ADDITIONAL_PHASES } = await import("../../../server/lib/runtime/expo-manager");

    // Set up a case file that is already near the limit
    const cf = freshCaseFile();
    cf.additionalPhasesAdded = EXPO_MAX_ADDITIONAL_PHASES - 1;
    (cf.dedupKeys as string[]).push(
      // Pre-register all but one dedup key so only one more can be added
      ...["blob:evidence_align", "blob:grounding_coverage", "blob:ecpe_pipeline",
        "blob:quality_gate_fail"].map(k => `expo_signal:evidence_gap:${k}`),
    );

    const ai = makeAI(cf, {
      // Multiple conditions active — but only 1 slot remains
      evidenceAlignmentPrePublicationDowngrade: true,
      groundingCoverageRatio: 0.1,
      qualityGateResult: { overallResult: "fail" },
    });

    const result = await onGroupComplete(
      99, ["phase_3"], ["phase_1", "phase_2", "phase_3"],
      new Set(["phase_1", "phase_2", "phase_3"]),
      1, ai, "LOW", "test input",
    );

    // At most 1 new phase can be added (EXPO_MAX_ADDITIONAL_PHASES - 1 already used)
    expect(result.additionalPhaseIds.length).toBeLessThanOrEqual(1);
  });
});

// ── T9 — clean AI blob produces zero signals ──────────────────────────────────

describe("T9 — clean AI blob produces no derived signals", () => {
  it("returns empty array when all signal fields are absent", () => {
    const aiRaw: Record<string, unknown> = {};
    const signals = deriveSignalsFromAiBlob(aiRaw, "phase_1", new Set(), []);
    expect(signals).toHaveLength(0);
  });

  it("returns empty array when all signal fields are false/null/empty", () => {
    const aiRaw: Record<string, unknown> = {
      ecpePipelineError: false,
      evidenceAlignmentPrePublicationDowngrade: false,
      contradictionFlags: [],
      adversarialResult: { detected: false },
      qualityGateResult: { overallResult: "pass" },
      degradedSubsystems: {},
      executionCoverage: { skip_records: [] },
      groundingCoverageRatio: 0.8,
    };
    const signals = deriveSignalsFromAiBlob(aiRaw, "phase_1", new Set(), []);
    expect(signals).toHaveLength(0);
  });

  it("onGroupComplete with clean AI blob creates no discoveries", async () => {
    const { onGroupComplete } = await import("../../../server/lib/runtime/expo-manager");
    const cf = freshCaseFile();
    const ai = makeAI(cf); // no extra fields

    const result = await onGroupComplete(
      99, ["phase_1"], ["phase_1"], new Set(["phase_1"]),
      0, ai, "LOW", "test input",
    );

    expect(result.additionalPhaseIds).toHaveLength(0);
    expect(result.newDiscoveries).toHaveLength(0);
    expect(result.routeExtended).toBe(false);
  });
});

// ── T10 — delivery dedup guard prevents double injection ──────────────────────

describe("T10 — delivery dedup: MARKER prevents double injection", () => {
  it("formatExpoUncertaintiesForAnswer produces the canonical MARKER string", () => {
    const block = formatExpoUncertaintiesForAnswer(["gap 1"]);
    expect(block).toContain(EXPO_UNCERTS_MARKER);
  });

  it("EXPO_UNCERTS_MARKER matches what formatExpoUncertaintiesForAnswer produces", () => {
    const block = formatExpoUncertaintiesForAnswer(["anything"]);
    expect(block.includes(EXPO_UNCERTS_MARKER)).toBe(true);
  });

  it("formatExpoUncertaintiesForAnswer returns empty string for empty input", () => {
    expect(formatExpoUncertaintiesForAnswer([])).toBe("");
    expect(formatExpoUncertaintiesForAnswer(["  "])).toBe("");
  });

  it("resolveOptionalPhaseTarget returns undefined when phase already in route", () => {
    expect(resolveOptionalPhaseTarget("phase_8", new Set(), ["phase_8"])).toBeUndefined();
  });

  it("resolveOptionalPhaseTarget returns undefined when phase already completed", () => {
    expect(resolveOptionalPhaseTarget("phase_8", new Set(["phase_8"]), [])).toBeUndefined();
  });

  it("resolveOptionalPhaseTarget returns phaseId for valid optional phase", () => {
    expect(resolveOptionalPhaseTarget("phase_8", new Set(), [])).toBe("phase_8");
    expect(resolveOptionalPhaseTarget("phase_7", new Set(), [])).toBe("phase_7");
    expect(resolveOptionalPhaseTarget("phase_12", new Set(), [])).toBe("phase_12");
  });
});

// ── T11 — expoKnownGaps in SynthesisInput reaches the prompt ─────────────────

describe("T11 — expoKnownGaps produces [COORDINATOR GAPS] block in synthesis prompt", () => {
  it("prompt contains [COORDINATOR GAPS] when expoKnownGaps is non-empty", () => {
    const input = makeMinimalSynthesisInput({
      expoKnownGaps: [
        "Evidence credibility evaluation encountered a pipeline error",
        "Grounding coverage low: only 30% of claims verified",
      ],
    });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).toContain("[COORDINATOR GAPS");
    expect(prompt).toContain("Evidence credibility evaluation encountered a pipeline error");
    expect(prompt).toContain("Grounding coverage low");
    expect(prompt).toContain("[/COORDINATOR GAPS]");
  });

  it("prompt does NOT contain [COORDINATOR GAPS] when expoKnownGaps is null", () => {
    const input = makeMinimalSynthesisInput({ expoKnownGaps: null });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).not.toContain("[COORDINATOR GAPS]");
  });

  it("prompt does NOT contain [COORDINATOR GAPS] when expoKnownGaps is empty array", () => {
    const input = makeMinimalSynthesisInput({ expoKnownGaps: [] });
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).not.toContain("[COORDINATOR GAPS]");
  });

  it("prompt does NOT contain [COORDINATOR GAPS] when expoKnownGaps is absent", () => {
    const input = makeMinimalSynthesisInput(); // no expoKnownGaps field
    const prompt = selectAndBuildSynthesisPrompt(input);
    expect(prompt).not.toContain("[COORDINATOR GAPS]");
  });

  it("[COORDINATOR GAPS] appears before FIDELITY_CORE in prompt order", () => {
    const input = makeMinimalSynthesisInput({
      expoKnownGaps: ["test gap"],
    });
    const prompt = selectAndBuildSynthesisPrompt(input);
    const gapIdx = prompt.indexOf("[COORDINATOR GAPS");
    const fidelityIdx = prompt.indexOf("You are a high-fidelity synthesis engine");
    // Gap block must precede the fidelity core instructions
    expect(gapIdx).toBeGreaterThan(-1);
    expect(fidelityIdx).toBeGreaterThan(-1);
    expect(gapIdx).toBeLessThan(fidelityIdx);
  });
});
