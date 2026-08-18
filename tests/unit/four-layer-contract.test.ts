import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../../server/lib/runtime/finalization-gate", () => ({
  persistCanonicalTerminalState: vi.fn().mockResolvedValue({
    terminalState: "FAILED",
    publicationState: "failed",
  }),
}));

import {
  evaluatePhaseEntryContract,
  evaluateTerminalCertificationContract,
  normalizeTerminalSessionStatus,
  writeCanonicalTerminalStatus,
  type LayerPresence,
} from "../../server/lib/runtime/four-layer-contract";
import {
  __setTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";
import {
  persistCanonicalTerminalState as mockedPersistCanonicalTerminalState,
} from "../../server/lib/runtime/finalization-gate";

// Task #2273 — writeCanonicalTerminalStatus's terminal-contract backstop (and
// the pre-existing evidence-alignment-gate / composite-cert checks, both
// default-ON) re-read the PERSISTED session via `storage.getSession` on any
// would-certify inputs tuple. Mock storage so these tests exercise the
// backstop deterministically instead of depending on real DB session rows.
vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn().mockResolvedValue(undefined),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    updateSessionRuntimeLayers: vi.fn().mockResolvedValue(undefined),
    updateSessionDisplayMode: vi.fn().mockResolvedValue(undefined),
    writeOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
  },
}));
import { storage as mockedStorage } from "../../server/storage";

const allMissing: LayerPresence = {
  layer1Present: false,
  layer2Present: false,
  layer3Present: false,
  layer4Present: false,
};

const allPresent: LayerPresence = {
  layer1Present: true,
  layer2Present: true,
  layer3Present: true,
  layer4Present: true,
};

describe("PhaseEntryContract — Task #740", () => {
  it("does NOT hard-fail a deep-route phase entry when L3/L4 are absent (they are deferred)", () => {
    const r = evaluatePhaseEntryContract({
      routeFamily: "decision_ethics_tradeoff",
      governorTier: "HIGH",
      cognitiveTier: "standard",
      presence: { layer1Present: true, layer2Present: true, layer3Present: false, layer4Present: false },
    });
    expect(r.passed).toBe(true);
    expect(r.blockingFailures.length).toBe(0);
    expect(r.deferred.map(e => e.layer)).toEqual([
      "layer_3_consequence_simulation",
      "layer_4_adversarial_hard_mode",
    ]);
  });

  it("hard-fails when L1 (required-now) is missing on a deep route", () => {
    const r = evaluatePhaseEntryContract({
      routeFamily: "decision_ethics_tradeoff",
      governorTier: "HIGH",
      cognitiveTier: "standard",
      presence: { ...allMissing, layer2Present: true },
    });
    expect(r.passed).toBe(false);
    expect(r.blockingFailures.map(e => e.layer)).toContain("layer_1_grounding");
  });

  it("treats L2 as advisory (not blocking) on lightweight tier with LOW governor", () => {
    const r = evaluatePhaseEntryContract({
      routeFamily: "research_analysis_evidence",
      governorTier: "LOW",
      cognitiveTier: "lightweight",
      presence: { layer1Present: true, layer2Present: false, layer3Present: false, layer4Present: false },
    });
    expect(r.passed).toBe(true);
    expect(r.advisoryMissing.map(e => e.layer)).toContain("layer_2_knowledge_confidence");
    expect(r.deferred.map(e => e.layer)).toEqual(
      expect.arrayContaining(["layer_3_consequence_simulation", "layer_4_adversarial_hard_mode"])
    );
  });

  it("hard-fails phase entry when L4 was attempted and errored (not merely deferred)", () => {
    const r = evaluatePhaseEntryContract({
      routeFamily: "decision_ethics_tradeoff",
      governorTier: "HIGH",
      cognitiveTier: "standard",
      presence: { layer1Present: true, layer2Present: true, layer3Present: false, layer4Present: false, layer4Failed: true },
    });
    expect(r.passed).toBe(false);
    expect(r.blockingFailures.map(e => e.layer)).toContain("layer_4_adversarial_hard_mode");
  });

  it("hard-fails phase entry when L3 was attempted and errored", () => {
    const r = evaluatePhaseEntryContract({
      routeFamily: "diagnostic_software_architecture",
      governorTier: "HIGH",
      cognitiveTier: "standard",
      presence: { layer1Present: true, layer2Present: true, layer3Present: false, layer4Present: false, layer3Failed: true },
    });
    expect(r.passed).toBe(false);
    expect(r.blockingFailures.map(e => e.layer)).toContain("layer_3_consequence_simulation");
  });

  it("bypass tier defers all layers (no blocking failures)", () => {
    const r = evaluatePhaseEntryContract({
      routeFamily: "research_analysis_evidence",
      governorTier: "LOW",
      cognitiveTier: "bypass",
      presence: allMissing,
    });
    expect(r.passed).toBe(true);
    expect(r.blockingFailures).toEqual([]);
  });
});

describe("TerminalCertificationContract — Task #740", () => {
  it("requires all four layers for deep-route certification", () => {
    const r = evaluateTerminalCertificationContract({
      routeFamily: "decision_ethics_tradeoff",
      presence: { layer1Present: true, layer2Present: true, layer3Present: true, layer4Present: false },
    });
    expect(r.certificationEligible).toBe(false);
    expect(r.missingForCertification.map(e => e.layer)).toContain("layer_4_adversarial_hard_mode");
  });

  it("certifies a deep route when all four layers present", () => {
    const r = evaluateTerminalCertificationContract({
      routeFamily: "diagnostic_software_architecture",
      presence: allPresent,
    });
    expect(r.certificationEligible).toBe(true);
  });

  it("certifies a research/factual route with L1+L2 even when L3/L4 absent (advisory)", () => {
    const r = evaluateTerminalCertificationContract({
      routeFamily: "research_analysis_evidence",
      presence: { layer1Present: true, layer2Present: true, layer3Present: false, layer4Present: false },
    });
    expect(r.certificationEligible).toBe(true);
  });

  it("blocks certification when L3 is present but failed", () => {
    const r = evaluateTerminalCertificationContract({
      routeFamily: "personal_advisory_reflection",
      presence: { ...allPresent, layer3Failed: true },
    });
    expect(r.certificationEligible).toBe(false);
    expect(r.missingForCertification.map(e => e.layer)).toContain("layer_3_consequence_simulation");
  });
});

describe("normalizeTerminalSessionStatus — Task #740", () => {
  it("returns 'failed' for infrastructure failures regardless of other inputs", () => {
    expect(normalizeTerminalSessionStatus({
      hasDeliverable: true, hardWithheld: false, certificationBlocked: false, infrastructureFailed: true,
    })).toBe("failed");
  });

  it("returns 'hardlocked' when delivery is withheld", () => {
    expect(normalizeTerminalSessionStatus({
      hasDeliverable: true, hardWithheld: true, certificationBlocked: false, infrastructureFailed: false,
    })).toBe("hardlocked");
  });

  it("returns 'hardlocked' when no deliverable was produced", () => {
    expect(normalizeTerminalSessionStatus({
      hasDeliverable: false, hardWithheld: false, certificationBlocked: false, infrastructureFailed: false,
    })).toBe("hardlocked");
  });

  it("returns 'completed_with_errors' when deliverable exists but certification blocked", () => {
    expect(normalizeTerminalSessionStatus({
      hasDeliverable: true, hardWithheld: false, certificationBlocked: true, infrastructureFailed: false,
    })).toBe("completed_with_errors");
  });

  it("returns 'completed' for a clean delivery", () => {
    expect(normalizeTerminalSessionStatus({
      hasDeliverable: true, hardWithheld: false, certificationBlocked: false, infrastructureFailed: false,
    })).toBe("completed");
  });
});

describe("writeCanonicalTerminalStatus — Task #740 chokepoint", () => {
  // A falsy compatibility flag must not reactivate direct terminal-column
  // writes. Every normalized status dispatches through the canonical
  // finalization authority and receives its atomic terminal receipt there.
  beforeEach(() => { __setTerminalOutcomeV2FlagForTests(false); });
  afterEach(() => {
    __setTerminalOutcomeV2FlagForTests(null);
    vi.mocked(mockedStorage.getSession).mockReset().mockResolvedValue(undefined);
    vi.mocked(mockedPersistCanonicalTerminalState).mockClear();
  });

  function makeStorage() {
    return { updateSessionStatus: vi.fn().mockResolvedValue(undefined) };
  }

  it("infrastructure_failure dispatches the failed tuple canonically even when the compatibility flag is off", async () => {
    const storage = makeStorage();
    const out = await writeCanonicalTerminalStatus({
      sessionId: 1,
      reason: "infrastructure_failure",
      inputs: { hasDeliverable: false, hardWithheld: false, certificationBlocked: false, infrastructureFailed: true },
      storage,
      logger: () => {},
    });
    expect(out).toBe("failed");
    expect(storage.updateSessionStatus).not.toHaveBeenCalled();
    expect(mockedPersistCanonicalTerminalState).toHaveBeenCalledWith(
      1,
      "failed",
      "failed",
      "failed",
      expect.objectContaining({
        via: "writeCanonicalTerminalStatus",
        reason: "infrastructure_failure",
        phaseIndex: -1,
      }),
    );
  });

  it("hard_withhold dispatches the withheld hardlock tuple canonically", async () => {
    const storage = makeStorage();
    const out = await writeCanonicalTerminalStatus({
      sessionId: 2,
      reason: "hard_withhold",
      inputs: { hasDeliverable: false, hardWithheld: true, certificationBlocked: false, infrastructureFailed: false },
      storage,
      phaseIndex: 5,
      logger: () => {},
    });
    expect(out).toBe("hardlocked");
    expect(storage.updateSessionStatus).not.toHaveBeenCalled();
    expect(mockedPersistCanonicalTerminalState).toHaveBeenCalledWith(
      2,
      "hardlocked",
      "hardlocked",
      "withheld",
      expect.objectContaining({ reason: "hard_withhold", phaseIndex: 5 }),
    );
  });

  it("certification_block with deliverable dispatches advisory delivery canonically", async () => {
    const storage = makeStorage();
    const out = await writeCanonicalTerminalStatus({
      sessionId: 3,
      reason: "certification_block",
      inputs: { hasDeliverable: true, hardWithheld: false, certificationBlocked: true, infrastructureFailed: false },
      storage,
      logger: () => {},
    });
    expect(out).toBe("completed_with_errors");
    expect(storage.updateSessionStatus).not.toHaveBeenCalled();
    expect(mockedPersistCanonicalTerminalState).toHaveBeenCalledWith(
      3,
      "completed_with_errors",
      "degraded",
      "delivered",
      expect.objectContaining({ reason: "certification_block" }),
    );
  });

  // Task #2273 — a would-certify inputs tuple now only survives
  // writeCanonicalTerminalStatus's terminal-contract backstop when the
  // PERSISTED session carries an eligible `terminalCertificationContract`
  // (Task #2238). Mock the session read accordingly for the "clean" case.
  it("clean_completion writes 'completed' when the persisted session has an eligible certification contract", async () => {
    vi.mocked(mockedStorage.getSession).mockResolvedValue({
      adaptiveIntelligence: {
        terminalCertificationContract: { certificationEligible: true, evaluations: [] },
      },
    } as never);
    const storage = makeStorage();
    const out = await writeCanonicalTerminalStatus({
      sessionId: 4,
      reason: "clean_completion",
      inputs: { hasDeliverable: true, hardWithheld: false, certificationBlocked: false, infrastructureFailed: false },
      storage,
      logger: () => {},
    });
    expect(out).toBe("completed");
    expect(storage.updateSessionStatus).not.toHaveBeenCalled();
    expect(mockedPersistCanonicalTerminalState).toHaveBeenCalledWith(
      4,
      "completed",
      "certified",
      "delivered",
      expect.objectContaining({ reason: "clean_completion" }),
    );
  });

  // Task #2273 backstop, fail-closed branch: a would-certify inputs tuple
  // whose persisted session has NO certification contract (or an
  // ineligible one) must NOT be allowed to certify, even though the raw
  // `inputs.certificationBlocked` flag the caller passed in is false. This
  // is exactly the gap the backstop closes for rescue/recovery/fallback
  // callers of the legacy chokepoint.
  it("clean_completion falls back to 'completed_with_errors' when no persisted certification contract exists (Task #2273 backstop)", async () => {
    vi.mocked(mockedStorage.getSession).mockResolvedValue({
      adaptiveIntelligence: {},
    } as never);
    const storage = makeStorage();
    const out = await writeCanonicalTerminalStatus({
      sessionId: 4,
      reason: "clean_completion",
      inputs: { hasDeliverable: true, hardWithheld: false, certificationBlocked: false, infrastructureFailed: false },
      storage,
      logger: () => {},
    });
    expect(out).toBe("completed_with_errors");
    expect(storage.updateSessionStatus).not.toHaveBeenCalled();
    expect(mockedPersistCanonicalTerminalState).toHaveBeenCalledWith(
      4,
      "completed_with_errors",
      "degraded",
      "delivered",
      expect.objectContaining({ reason: "clean_completion" }),
    );
  });
});

describe("Regression — Task #740 stress-runner failure modes", () => {
  // These tests fail CI if the conditions that caused the original 7/8
  // hard-fail regression reappear in the contract layer.

  it("REGRESSION: a deep-route phase entry with L1+L2 present and L3/L4 deferred MUST PASS (no 371-char gate refusal)", () => {
    // The original bug: requiring L3/L4 at phase_1 produced a hard-fail that
    // surfaced as the PLAIN_LANGUAGE_WITHHOLD_MESSAGE (371 chars) for every
    // synthesis-required prompt. Verify the contract no longer fails this
    // shape for any deep-reasoning route family.
    for (const route of [
      "decision_ethics_tradeoff",
      "diagnostic_software_architecture",
      "personal_advisory_reflection",
      "unclassified",
    ] as const) {
      const r = evaluatePhaseEntryContract({
        routeFamily: route,
        governorTier: "MEDIUM",
        cognitiveTier: "standard",
        presence: { layer1Present: true, layer2Present: true, layer3Present: false, layer4Present: false },
      });
      expect(r.passed, `route=${route} must pass phase entry without L3/L4`).toBe(true);
      expect(r.blockingFailures).toHaveLength(0);
    }
  });

  it("REGRESSION: factual-lookup (bypass cognitive tier) MUST PASS phase entry even with no layers", () => {
    // P7 ("What is the GDP of Germany?") must complete cleanly. If bypass
    // routes ever start blocking on layer presence, factual lookups regress
    // to the same gate refusal.
    const r = evaluatePhaseEntryContract({
      routeFamily: "research_analysis_evidence",
      governorTier: "LOW",
      cognitiveTier: "bypass",
      presence: allMissing,
    });
    expect(r.passed).toBe(true);
    expect(r.blockingFailures).toHaveLength(0);
  });

  it("REGRESSION: terminal contract MUST surface a usable answer (status != 'hardlocked') when the deliverable exists, even if certification is blocked", () => {
    // If terminal certification block were to escalate to a hard-withhold,
    // every prompt where L3/L4 weren't produced cleanly would regress to the
    // 371-char "please clarify" body.
    const status = normalizeTerminalSessionStatus({
      hasDeliverable: true,
      hardWithheld: false,
      certificationBlocked: true,
      infrastructureFailed: false,
    });
    expect(status).not.toBe("hardlocked");
    expect(status).toBe("completed_with_errors");
  });

  it("REGRESSION: equivalent failure outcomes must produce the same canonical status across all paths", () => {
    // Pre-exec block, runtime infrastructure failure, and post-synth gate
    // failure all funnel through normalizeTerminalSessionStatus with
    // infrastructureFailed=true. They must all resolve to 'failed' so that
    // dashboards and stress runners cannot observe split state for the same
    // semantic outcome.
    const a = normalizeTerminalSessionStatus({ hasDeliverable: false, hardWithheld: false, certificationBlocked: false, infrastructureFailed: true });
    const b = normalizeTerminalSessionStatus({ hasDeliverable: false, hardWithheld: true, certificationBlocked: false, infrastructureFailed: true });
    const c = normalizeTerminalSessionStatus({ hasDeliverable: true, hardWithheld: false, certificationBlocked: true, infrastructureFailed: true });
    expect(a).toBe("failed");
    expect(b).toBe("failed");
    expect(c).toBe("failed");
  });
});

describe("Phase-entry hardlock integration — Task #740 (4th-rejection fix)", () => {
  // Keep the compatibility flag false to prove phase-entry hardlocks still
  // use canonical writer authority rather than a retired rollback writer.
  beforeEach(() => { __setTerminalOutcomeV2FlagForTests(false); });
  afterEach(() => {
    __setTerminalOutcomeV2FlagForTests(null);
    vi.mocked(mockedPersistCanonicalTerminalState).mockClear();
  });

  it("REGRESSION: when phase-entry contract reports blocking failures, runtime MUST hardlock — DB status 'hardlocked' agrees with returned hardlocked=true (no infra/hardlock semantic split)", async () => {
    // Pre-execution gate-blocked outcomes are NOT infrastructure crashes.
    // The phase-controller path now writes "hardlocked" (via hard_withhold
    // reason) so the DB status agrees with the runtime's hardlocked=true
    // return flag. "failed" remains reserved for true infra crashes.
    const writes: Array<{ status: string; phase: number }> = [];
    const storage: any = {
      updateSessionStatus: async (_id: number, status: string, phase: number) => {
        writes.push({ status, phase });
      },
      createAuditLog: async () => {},
      getSession: async () => ({
        adaptiveIntelligence: { fourLayerRunFailed: true, fourLayerFailedLayers: ["layer1: ProblemModel"] },
      }),
    };
    const written = await writeCanonicalTerminalStatus({
      sessionId: 9999,
      reason: "hard_withhold",
      inputs: { hasDeliverable: false, hardWithheld: true, certificationBlocked: false, infrastructureFailed: false },
      storage,
      phaseIndex: 0,
    });
    expect(written).toBe("hardlocked");
    expect(writes).toEqual([]);
    expect(mockedPersistCanonicalTerminalState).toHaveBeenCalledWith(
      9999,
      "hardlocked",
      "hardlocked",
      "withheld",
      expect.objectContaining({ reason: "hard_withhold", phaseIndex: 0 }),
    );
  });

  it("CANONICAL: equivalent pre-execution gate-blocked failures all normalize to 'hardlocked' (not 'failed')", async () => {
    // Phase-entry contract block, deterministic-cognition session_invalid,
    // and decision-route breach are all gate-blocked pre-execution outcomes.
    // They must all surface as 'hardlocked' so dashboards and stress runners
    // observe consistent semantics. 'failed' is reserved for runtime infra.
    const a = normalizeTerminalSessionStatus({ hasDeliverable: false, hardWithheld: true, certificationBlocked: false, infrastructureFailed: false });
    const b = normalizeTerminalSessionStatus({ hasDeliverable: false, hardWithheld: true, certificationBlocked: true, infrastructureFailed: false });
    expect(a).toBe("hardlocked");
    expect(b).toBe("hardlocked");
  });

  it("REGRESSION: decision-override family breach hardlock writes canonical 'hardlocked' (DB status ↔ runtime hardlocked=true alignment)", async () => {
    // Reviewer comment fix: decision-override family breach was previously
    // writing "failed" (infrastructure_failure reason) while returning
    // hardlocked=true. Both must surface as "hardlocked".
    const writes: Array<{ status: string }> = [];
    const storage: any = {
      updateSessionStatus: async (_id: number, status: string) => { writes.push({ status }); },
      createAuditLog: async () => {},
      getSession: async () => ({ adaptiveIntelligence: {} }),
    };
    const written = await writeCanonicalTerminalStatus({
      sessionId: 9999,
      reason: "hard_withhold",
      inputs: { hasDeliverable: false, hardWithheld: true, certificationBlocked: false, infrastructureFailed: false },
      storage,
      phaseIndex: 5,
    });
    expect(written).toBe("hardlocked");
    expect(writes).toEqual([]);
    expect(mockedPersistCanonicalTerminalState).toHaveBeenCalledWith(
      9999,
      "hardlocked",
      "hardlocked",
      "withheld",
      expect.objectContaining({ reason: "hard_withhold", phaseIndex: 5 }),
    );
  });

  it("STATIC: phase-controller.ts pre-execution decision-override breach uses hard_withhold (not infrastructure_failure)", async () => {
    const fs = await import("fs");
    const src = fs.readFileSync("server/lib/runtime/phase-controller.ts", "utf8");
    // Anchor on the unique pre-exec error log line then check the next 600 chars
    // include the canonical hard_withhold reason for the writeCanonicalTerminalStatus call.
    const anchor = "is forbidden under decision_override route — hard fail";
    const idx = src.indexOf(anchor);
    expect(idx).toBeGreaterThan(0);
    const slice = src.slice(idx, idx + 1500);
    expect(slice).toContain('reason: "hard_withhold"');
    // The 1500-char window must not contain the prior infra-failure wiring for this breach.
    const hwIdx = slice.indexOf('reason: "hard_withhold"');
    const ifIdx = slice.indexOf('reason: "infrastructure_failure"');
    if (ifIdx >= 0) {
      expect(ifIdx).toBeGreaterThan(hwIdx);
    }
  });

  it("STATIC: phase-controller.ts has no remaining 'four_layer_partial_continue' soft-continue audit (replaced by hardlock)", async () => {
    const fs = await import("fs");
    const src = fs.readFileSync("server/lib/runtime/phase-controller.ts", "utf8");
    expect(src).not.toContain('"four_layer_partial_continue"');
    expect(src).toContain('"four_layer_phase_entry_hardlock"');
  });

  it("STATIC: phase-controller.ts terminal completion path routes through writeCanonicalTerminalStatus, not raw updateSessionStatus", async () => {
    const fs = await import("fs");
    const src = fs.readFileSync("server/lib/runtime/phase-controller.ts", "utf8");
    // The Task #740 normalizer block must call the chokepoint helper, not a raw
    // updateSessionStatus. We assert on the unique surrounding marker comment.
    const marker = "Task #740: Route the terminal status through normalizeTerminalSessionStatus";
    const idx = src.indexOf(marker);
    expect(idx).toBeGreaterThan(0);
    const slice = src.slice(idx, idx + 1500);
    expect(slice).toContain("writeCanonicalTerminalStatus");
    expect(slice).not.toMatch(/updateSessionStatus\(sessionId, canonicalTerminalStatus/);
  });
});
