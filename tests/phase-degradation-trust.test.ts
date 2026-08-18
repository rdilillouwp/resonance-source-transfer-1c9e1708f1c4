import { createHash } from "node:crypto";
import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  buildPhaseDegradation,
  hasRequiredPhaseDegradation,
  getRequiredPhaseDegradations,
  getRequiredFallenBackLayers,
  summarizeDegradationsForUser,
  sanitizeDegradationReason,
  REQUIRED_ENFORCEMENT_LAYERS,
} from "../server/lib/runtime/phase-degradation-tracker";
import type { PhaseDegradation } from "../shared/canonical-types";

describe("phase-degradation-tracker (Task #753)", () => {
  it("buildPhaseDegradation produces the canonical envelope shape", () => {
    const d = buildPhaseDegradation({
      layer: "semantic-verifier.fail-open",
      reason: "LLM call timed out after 3 retries",
      severity: "required",
      phaseId: "phase_03",
    });
    expect(d.used).toBe(true);
    expect(d.layer).toBe("semantic-verifier.fail-open");
    expect(d.severity).toBe("required");
    expect(d.phaseId).toBe("phase_03");
    expect(typeof d.timestamp).toBe("number");
    expect(d.reason.length).toBeGreaterThan(0);
  });

  it("sanitizeDegradationReason strips stack frames and file:line:col tokens", () => {
    const noisy =
      "TypeError: x is undefined\n    at /home/runner/workspace/server/lib/runtime/foo.ts:123:45\n    at process.processTicksAndRejections";
    const clean = sanitizeDegradationReason(noisy);
    expect(clean).not.toMatch(/at\s+\//);
    expect(clean).not.toMatch(/:\d+:\d+/);
    expect(clean.length).toBeLessThanOrEqual(500);
  });

  it("hasRequiredPhaseDegradation only fires on required severity", () => {
    const aiOptionalOnly: Record<string, unknown> = {
      phaseDegradations: [
        buildPhaseDegradation({
          layer: "telemetry.fail-open",
          reason: "metrics push failed",
          severity: "optional",
        }),
      ],
    };
    expect(hasRequiredPhaseDegradation(aiOptionalOnly)).toBe(false);

    const aiRequired: Record<string, unknown> = {
      phaseDegradations: [
        buildPhaseDegradation({
          layer: "semantic-verifier.fail-open",
          reason: "LLM unreachable",
          severity: "required",
        }),
      ],
    };
    expect(hasRequiredPhaseDegradation(aiRequired)).toBe(true);
  });

  it("REQUIRED_ENFORCEMENT_LAYERS contains all phases the task spec audits", () => {
    // Spot-check the layers we instrumented in this task.
    const expectedSubstrings = [
      "semantic-verifier",
      "retry-manager",
      "absolute-decision-enforcer",
      "final-answer-synthesizer",
      "phase-controller",
    ];
    const layerList = Array.from(REQUIRED_ENFORCEMENT_LAYERS);
    for (const sub of expectedSubstrings) {
      expect(
        layerList.some(l => l.includes(sub)),
        `REQUIRED_ENFORCEMENT_LAYERS should include a layer matching "${sub}", got: ${layerList.join(", ")}`,
      ).toBe(true);
    }
  });

  it("getRequiredFallenBackLayers deduplicates repeated layer entries", () => {
    const ai: Record<string, unknown> = {
      phaseDegradations: [
        buildPhaseDegradation({ layer: "semantic-verifier.fail-open", reason: "first", severity: "required" }),
        buildPhaseDegradation({ layer: "semantic-verifier.fail-open", reason: "second", severity: "required" }),
        buildPhaseDegradation({ layer: "retry-manager.exhausted-best-available", reason: "x", severity: "required" }),
      ],
    };
    const layers = getRequiredFallenBackLayers(ai);
    expect(layers).toEqual([
      "semantic-verifier.fail-open",
      "retry-manager.exhausted-best-available",
    ]);
  });

  it("summarizeDegradationsForUser accepts both an AI record and an array", () => {
    const d: PhaseDegradation = buildPhaseDegradation({
      layer: "final-answer-synthesizer.uncertainty-fallback",
      reason: "synthesis budget exhausted",
      severity: "required",
      phaseId: "phase_07",
    });
    const fromArray = summarizeDegradationsForUser([d]);
    const fromAi = summarizeDegradationsForUser({ phaseDegradations: [d] });
    expect(fromArray.length).toBe(1);
    expect(fromAi.length).toBe(1);
    expect(fromArray[0]).toContain("uncertainty-fallback");
    expect(fromAi[0]).toContain("uncertainty-fallback");
  });
});

// ─────────────────────────────────────────────────────────────────────────
// Regression: fallback path → certificate is issued as `degraded`,
// validationResults._meta carries the fallen-back layers, and the audit
// log records trustClass="degraded".
// ─────────────────────────────────────────────────────────────────────────

interface InMemorySession {
  id: number;
  status: string;
  finalStatus: string | null;
  outputStatus: string | null;
  publicationState: string | null;
  publicationReasonCode: string | null;
  terminalDecisionId: string | null;
  terminalDecisionBodySha256: string | null;
  terminalCommittedAt: Date | null;
  terminalCommitSource: string | null;
  synthesizedOutput: string | null;
  adaptiveIntelligence: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

interface InMemoryAuditLog {
  sessionId: number;
  action: string;
  prompt?: string;
  output?: string;
  details?: Record<string, unknown> | null;
  createdAt: Date;
}

interface InMemoryCertificate {
  id: number;
  sessionId: number;
  certificateHash: string;
  inputHash: string;
  constraintSelectionSnapshot: unknown;
  validatedFields: unknown;
  v2Output: string;
  validationResults: Record<string, unknown>;
  timestampChain: unknown;
  generatedAt: Date;
}

const sessions = new Map<number, InMemorySession>();
const auditLogs: InMemoryAuditLog[] = [];
const certificates = new Map<number, InMemoryCertificate>();
const publications = new Map<number, Record<string, unknown>>();
let nextCertId = 1;

vi.mock("../server/storage", () => ({
  storage: {
    getDecisionCertificateBySession: async (sessionId: number) => certificates.get(sessionId) ?? null,
    getSession: async (sessionId: number) => sessions.get(sessionId) ?? null,
    getActivePublicationRecord: async (sessionId: number) => publications.get(sessionId) ?? null,
    getAuditLogs: async (sessionId: number) => auditLogs.filter(l => l.sessionId === sessionId),
    getPhaseExecutions: async (_sessionId: number) => [],
    createDecisionCertificate: async (input: Omit<InMemoryCertificate, "id" | "generatedAt">) => {
      const cert: InMemoryCertificate = { ...input, id: nextCertId++, generatedAt: new Date() };
      certificates.set(input.sessionId, cert);
      return cert;
    },
    createAuditLog: async (input: Omit<InMemoryAuditLog, "createdAt">) => {
      auditLogs.push({ ...input, createdAt: new Date() });
    },
    updateSessionAdaptiveIntelligence: async (sessionId: number, patch: Record<string, unknown>) => {
      const s = sessions.get(sessionId);
      if (!s) return;
      s.adaptiveIntelligence = { ...s.adaptiveIntelligence, ...patch };
    },
  },
}));

describe("decision-certificate-generator + degradation downgrade (Task #753)", () => {
  beforeEach(() => {
    sessions.clear();
    auditLogs.length = 0;
    certificates.clear();
    publications.clear();
    nextCertId = 1;
  });

  function buildCleanDecisionState() {
    return {
      sessionId: 999,
      finalDecision: "ship the launch",
      primaryRisk: "engagement drop",
      dominantConstraint: "user trust",
      why: "trust dominates short-term gain",
      stability: { confidenceScore: 80, reversalThreshold: "if NPS < 40, halt" },
      pressure: { criticalFailureMode: "regulator action", breakpoint: "30 days" },
      execution: { doThisNow: "send email", doThisNext: null, criticalActions: ["send email"] },
    };
  }

  function buildCleanAi(extra: Record<string, unknown> = {}) {
    return {
      decisionState: buildCleanDecisionState(),
      decisionValidation: {
        allPassed: true,
        results: {
          requiredFieldsHard: { valid: true, errorCount: 0, warningCount: 0 },
          stateCompleteness: { valid: true, errorCount: 0, warningCount: 0 },
        },
      },
      publicDecisionOutput: "Decision: ship the launch (full reasoning attached).",
      terminalState: "VALID_DECISION",
      ...extra,
    };
  }

  function terminalBinding(
    sessionId: number,
    body: string,
    publicationState: "certified" | "advisory",
  ) {
    const hash = createHash("sha256").update(body, "utf8").digest("hex");
    const publicationId = `cpd-v2-${sessionId}`;
    publications.set(sessionId, {
      id: sessionId,
      sessionId,
      publicationId,
      selectedArtifactId: `artifact:${sessionId}`,
      internalBodyHash: hash,
      renderedBody: body,
      renderedBodyHash: hash,
      publicationTransforms: null,
      publicationState,
      publishedAt: new Date("2026-08-18T12:00:00.000Z"),
      publicationVersion: 1,
      isActive: true,
      createdAt: new Date("2026-08-18T12:00:00.000Z"),
    });
    return {
      publicationState,
      publicationReasonCode: publicationState === "certified"
        ? "CERTIFIED"
        : "ADVISORY_REQUIRED_PHASE_DEGRADATION",
      terminalDecisionId: publicationId,
      terminalDecisionBodySha256: hash,
      terminalCommittedAt: new Date("2026-08-18T12:00:00.000Z"),
      terminalCommitSource: "canonical-publication-decision",
    };
  }

  it("clean run → certificate is issued as `certified` with empty fallenBackLayers", async () => {
    const body = "Canonical certified decision: ship the launch.";
    sessions.set(1, {
      id: 1,
      status: "completed",
      finalStatus: "certified",
      outputStatus: "delivered",
      ...terminalBinding(1, body, "certified"),
      synthesizedOutput: "Decision: ship the launch.",
      adaptiveIntelligence: buildCleanAi(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const { generateDecisionCertificate } = await import("../server/lib/runtime/decision-certificate-generator");
    const result = await generateDecisionCertificate(1);

    expect(result.certificate).not.toBeNull();
    expect(result.skipCategory).toBeNull();
    const meta = (result.certificate?.validationResults as Record<string, unknown>)?._meta as
      | { trustClass: string; fallenBackLayers: string[] }
      | undefined;
    expect(meta?.trustClass).toBe("certified");
    expect(meta?.fallenBackLayers).toEqual([]);
    expect(result.certificate?.v2Output).toBe(body);
    expect((result.certificate?.validatedFields as Record<string, unknown>)?.publicationId).toBe("cpd-v2-1");

    const certLog = auditLogs.find(l => l.action === "decision_certificate_generated");
    expect((certLog?.details as Record<string, unknown>)?.trustClass).toBe("certified");
  });

  it("required-layer fail-open → certificate is issued as `degraded` and surfaces fallen-back layers", async () => {
    const phaseDegradations = [
      buildPhaseDegradation({
        layer: "semantic-verifier.fail-open",
        reason: "LLM call timed out — best-available answer accepted",
        severity: "required",
      }),
      buildPhaseDegradation({
        layer: "retry-manager.exhausted-best-available",
        reason: "all 3 retry attempts failed; best partial output used",
        severity: "required",
      }),
    ];

    const body = "Canonical advisory decision: ship the launch with safeguards.";
    sessions.set(2, {
      id: 2,
      status: "completed_with_errors",
      finalStatus: "degraded",
      outputStatus: "degraded",
      ...terminalBinding(2, body, "advisory"),
      synthesizedOutput: "Decision: ship the launch (degraded).",
      adaptiveIntelligence: buildCleanAi({ phaseDegradations }),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const { generateDecisionCertificate } = await import("../server/lib/runtime/decision-certificate-generator");
    const result = await generateDecisionCertificate(2);

    expect(result.certificate).not.toBeNull();
    expect(result.skipCategory).toBeNull();

    const meta = (result.certificate?.validationResults as Record<string, unknown>)?._meta as
      | { trustClass: string; fallenBackLayers: string[]; degradationSummary: string[] }
      | undefined;
    expect(meta).toBeDefined();
    expect(meta?.trustClass).toBe("degraded");
    expect(meta?.fallenBackLayers).toContain("semantic-verifier.fail-open");
    expect(meta?.fallenBackLayers).toContain("retry-manager.exhausted-best-available");
    expect(meta?.degradationSummary?.length).toBeGreaterThan(0);

    const certLog = auditLogs.find(l => l.action === "decision_certificate_generated");
    const details = certLog?.details as Record<string, unknown> | undefined;
    expect(details?.trustClass).toBe("degraded");
    expect(Array.isArray(details?.fallenBackLayers)).toBe(true);
    expect((details?.fallenBackLayers as string[]).length).toBe(2);
  });

  it("optional-only degradation does NOT downgrade the certificate", async () => {
    const phaseDegradations = [
      buildPhaseDegradation({
        layer: "telemetry.metrics-push",
        reason: "metrics endpoint unavailable",
        severity: "optional",
      }),
    ];
    const body = "Canonical certified decision: proceed after optional telemetry loss.";
    sessions.set(3, {
      id: 3,
      status: "completed",
      finalStatus: "certified",
      outputStatus: "delivered",
      ...terminalBinding(3, body, "certified"),
      synthesizedOutput: "Decision: ship the launch.",
      adaptiveIntelligence: buildCleanAi({ phaseDegradations }),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const { generateDecisionCertificate } = await import("../server/lib/runtime/decision-certificate-generator");
    const result = await generateDecisionCertificate(3);
    expect(result.certificate).not.toBeNull();
    const meta = (result.certificate?.validationResults as Record<string, unknown>)?._meta as
      | { trustClass: string; fallenBackLayers: string[] }
      | undefined;
    expect(meta?.trustClass).toBe("certified");
    expect(meta?.fallenBackLayers).toEqual([]);
  });
});
