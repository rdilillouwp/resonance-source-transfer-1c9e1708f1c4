/**
 * Task #1730 NW-3: All-paths pre-publication evidence gate —
 * writeCanonicalTerminalStatus chokepoint tests.
 *
 * Covers:
 *   1. Gate is invoked for certify-candidate sessions (NW-3 core requirement).
 *   2. Gate is invoked for advisory-candidate sessions.
 *   3. Gate is skipped when evidenceAlignmentPrePublicationRan is already true
 *      (guard against double-gating on the primary finalization path).
 *   4. Gate is skipped for infrastructure-fail and hard-withhold outcomes
 *      (these are not cert/advisory paths).
 *   5. Feature flag OFF → gate is never called.
 *   6. Gate verdict invalid_alignment → certificationBlocked flag is set,
 *      causing a certified→advisory downgrade.
 */

import { vi, describe, it, expect, beforeEach } from "vitest";

vi.mock("../../server/lib/runtime/terminal-outcome/legacy-fallback", () => ({
  legacyWriteSessionStatusColumnsVia: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/feature-flags", () => ({
  featureFlags: {
    get prePublicationEvidenceAlignmentV1(): boolean {
      return mockFlagValue;
    },
  },
}));

vi.mock("../../server/storage", () => ({
  storage: {
    getSession: vi.fn(),
    getAuditLogs: vi.fn().mockResolvedValue([]),
    createAuditLog: vi.fn().mockResolvedValue(undefined),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
  tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
  reclaimStaleFinalization: vi.fn(async () => 0),
  touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
  updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  updateSessionRuntimeLayers: vi.fn().mockResolvedValue(undefined),
  updateSessionDisplayMode: vi.fn().mockResolvedValue(undefined),
  writeOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
    },
}));

vi.mock("../../server/lib/runtime/evidence-alignment-gate", () => ({
  runEvidenceAlignmentGate: vi.fn(),
}));

vi.mock("../../server/lib/runtime/execution-context", () => ({
  patchAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/terminal-outcome", () => ({
  isTerminalOutcomeV2Enabled: vi.fn(() => false),
}));

vi.mock("../../server/lib/runtime/finalization-gate", () => ({
  persistCanonicalTerminalState: vi.fn().mockResolvedValue(undefined),
}));

import { writeCanonicalTerminalStatus } from "../../server/lib/runtime/four-layer-contract";
import { runEvidenceAlignmentGate } from "../../server/lib/runtime/evidence-alignment-gate";
import { patchAdaptiveIntelligence } from "../../server/lib/runtime/execution-context";
import { legacyWriteSessionStatusColumnsVia } from "../../server/lib/runtime/terminal-outcome/legacy-fallback";
import { storage } from "../../server/storage";

const mockRunGate    = vi.mocked(runEvidenceAlignmentGate);
const mockPatch      = vi.mocked(patchAdaptiveIntelligence);
const mockLegacy     = vi.mocked(legacyWriteSessionStatusColumnsVia);
const mockGetSession = vi.mocked(storage.getSession);
const mockGetAudit   = vi.mocked(storage.getAuditLogs);

let mockFlagValue = true;

const mockStorageUpdateStatus = vi.fn().mockResolvedValue(undefined);

function makeStorageStub(adaptiveIntelligence: Record<string, unknown> = {}) {
  return {
    getSession: vi.fn().mockResolvedValue({ id: 1, adaptiveIntelligence }),
    getAuditLogs: vi.fn().mockResolvedValue([{
      action: "phase_passed",
      output: "Phase 1 output: some reasoning about the decision.",
    }]),
    createAuditLog: vi.fn().mockResolvedValue(undefined),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
  };
}

function buildCertifyInputs(overrides: Record<string, unknown> = {}) {
  return {
    infrastructureFailed: false,
    hardWithheld:         false,
    certificationBlocked: false,
    hasDeliverable:       true,
    ...overrides,
  };
}

const STORAGE_STUB = { updateSessionStatus: mockStorageUpdateStatus };

beforeEach(() => {
  vi.clearAllMocks();
  mockFlagValue = true;
  mockRunGate.mockResolvedValue({ verdict: "valid_alignment" });
  mockLegacy.mockResolvedValue(undefined);
  mockPatch.mockResolvedValue(undefined);
  mockStorageUpdateStatus.mockResolvedValue(undefined);

  mockGetSession.mockResolvedValue({
    id: 1,
    adaptiveIntelligence: {
      publicDecisionOutput: "The recommended decision is to proceed with Option A.",
      userInput: "Which option should we choose?",
    },
  } as never);
  mockGetAudit.mockResolvedValue([{
    action: "phase_passed",
    output: "Phase 1 output: analysis of the decision options.",
  }] as never);
  vi.mocked(storage.createAuditLog).mockResolvedValue(undefined as never);
});

describe("NW-3: evidence gate — called for certify-candidate path", () => {
  it("calls runEvidenceAlignmentGate when session would certify (flag ON, not already ran)", async () => {
    mockFlagValue = true;

    await writeCanonicalTerminalStatus({
      sessionId: 1,
      reason: "clean_completion",
      inputs: buildCertifyInputs(),
      storage: STORAGE_STUB,
    });

    expect(mockRunGate).toHaveBeenCalledOnce();
  });

  it("stamps evidenceAlignmentPrePublicationRan = true via patchAdaptiveIntelligence", async () => {
    mockFlagValue = true;

    await writeCanonicalTerminalStatus({
      sessionId: 1,
      reason: "clean_completion",
      inputs: buildCertifyInputs(),
      storage: STORAGE_STUB,
    });

    expect(mockPatch).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ evidenceAlignmentPrePublicationRan: true }),
    );
  });
});

describe("NW-3: evidence gate — called for advisory-candidate path", () => {
  it("calls runEvidenceAlignmentGate for advisory-candidate session (certificationBlocked=true, hasDeliverable=true)", async () => {
    mockFlagValue = true;

    await writeCanonicalTerminalStatus({
      sessionId: 1,
      reason: "certification_block",
      inputs: buildCertifyInputs({ certificationBlocked: true }),
      storage: STORAGE_STUB,
    });

    expect(mockRunGate).toHaveBeenCalledOnce();
  });
});

describe("NW-3: evidence gate — skipped when already ran (double-gate guard)", () => {
  it("does NOT call runEvidenceAlignmentGate when evidenceAlignmentPrePublicationRan is true", async () => {
    mockFlagValue = true;

    mockGetSession.mockResolvedValue({
      id: 1,
      adaptiveIntelligence: {
        publicDecisionOutput: "Recommended: Option A.",
        userInput: "Which option?",
        evidenceAlignmentPrePublicationRan: true,
      },
    } as never);

    await writeCanonicalTerminalStatus({
      sessionId: 1,
      reason: "clean_completion",
      inputs: buildCertifyInputs(),
      storage: STORAGE_STUB,
    });

    expect(mockRunGate).not.toHaveBeenCalled();
  });
});

describe("NW-3: evidence gate — skipped for non-cert/advisory outcomes", () => {
  it("does NOT call gate for infrastructure_failure outcome", async () => {
    mockFlagValue = true;

    await writeCanonicalTerminalStatus({
      sessionId: 1,
      reason: "infrastructure_failure",
      inputs: buildCertifyInputs({ infrastructureFailed: true, hasDeliverable: false }),
      storage: STORAGE_STUB,
    });

    expect(mockRunGate).not.toHaveBeenCalled();
  });

  it("does NOT call gate for hard_withhold outcome", async () => {
    mockFlagValue = true;

    await writeCanonicalTerminalStatus({
      sessionId: 1,
      reason: "hard_withhold",
      inputs: buildCertifyInputs({ hardWithheld: true }),
      storage: STORAGE_STUB,
    });

    expect(mockRunGate).not.toHaveBeenCalled();
  });
});

describe("NW-3: evidence gate — feature flag OFF", () => {
  it("does NOT call gate when prePublicationEvidenceAlignmentV1 is false", async () => {
    mockFlagValue = false;

    await writeCanonicalTerminalStatus({
      sessionId: 1,
      reason: "clean_completion",
      inputs: buildCertifyInputs(),
      storage: STORAGE_STUB,
    });

    expect(mockRunGate).not.toHaveBeenCalled();
  });
});

describe("NW-3: evidence gate — invalid_alignment downgrade", () => {
  it("sets certificationBlocked when gate returns invalid_alignment for certify candidate", async () => {
    mockFlagValue = true;
    mockRunGate.mockResolvedValue({ verdict: "invalid_alignment" });

    await writeCanonicalTerminalStatus({
      sessionId: 1,
      reason: "clean_completion",
      inputs: buildCertifyInputs(),
      storage: STORAGE_STUB,
    });

    expect(mockPatch).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ evidenceAlignmentPrePublicationDowngrade: true }),
    );
  });

  it("does NOT set certificationBlocked when gate returns valid_alignment", async () => {
    mockFlagValue = true;
    mockRunGate.mockResolvedValue({ verdict: "valid_alignment" });

    await writeCanonicalTerminalStatus({
      sessionId: 1,
      reason: "clean_completion",
      inputs: buildCertifyInputs(),
      storage: STORAGE_STUB,
    });

    const patchCall = mockPatch.mock.calls[0]?.[1] as Record<string, unknown> | undefined;
    expect(patchCall?.evidenceAlignmentPrePublicationDowngrade).toBeUndefined();
  });
});
