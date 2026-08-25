import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const storageMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getActivePublicationRecord: vi.fn(),
  getDecisionCertificateBySession: vi.fn(),
  getAuditLogs: vi.fn(),
  getPhaseExecutions: vi.fn(),
  createDecisionCertificate: vi.fn(),
  createAuditLog: vi.fn(),
  updateSessionAdaptiveIntelligence: vi.fn(),
  getSourceDocumentBySession: vi.fn(),
}));

vi.mock("../../../server/storage", () => ({ storage: storageMocks }));

import {
  generateDecisionCertificate,
  renderCertificateHtml,
  renderCertificateHtmlPublic,
  verifyCertificateIntegrity,
} from "../../../server/lib/runtime/decision-certificate-generator";
import { generateProofCertificate } from "../../../server/lib/runtime/certificate-generator";

const SESSION_ID = 64_001;
const PUBLICATION_ID = "cpd-v2-64001";
const BODY = "Canonical publication bytes are the only certificate answer.";
const STALE_SYNTH = "STALE SYNTHESIS MUST NOT LEAK";
const STALE_MIRROR = "STALE PUBLIC DECISION MIRROR MUST NOT LEAK";

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function decisionState() {
  return {
    sessionId: SESSION_ID,
    finalDecision: "Use canonical publication bytes",
    primaryRisk: "authority drift",
    dominantConstraint: "one public byte authority",
    why: "mirrors can become stale",
    stability: { confidenceScore: 95, reversalThreshold: "publication invalidated" },
    pressure: { criticalFailureMode: "stale answer leak", breakpoint: "immediate" },
    execution: {
      doThisNow: "read the committed publication",
      doThisNext: null,
      criticalActions: ["validate hashes"],
    },
  };
}

function positiveSession(overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION_ID,
    status: "completed",
    finalStatus: "certified",
    outputStatus: "delivered",
    publicationState: "certified",
    publicationReasonCode: "CERTIFIED",
    terminalDecisionId: PUBLICATION_ID,
    terminalDecisionBodySha256: sha256(BODY),
    terminalCommittedAt: new Date("2026-08-18T12:00:00.000Z"),
    terminalCommitSource: "canonical-publication-decision",
    synthesizedOutput: STALE_SYNTH,
    standardOutput: "Baseline output is comparison-only.",
    baselineSourceType: "single_call",
    baselineRequest: null,
    adaptiveIntelligence: {
      publicDecisionOutput: STALE_MIRROR,
      finalPublicAnswer: STALE_MIRROR,
      terminalOutcome: { finalAnswer: STALE_MIRROR },
      decisionState: decisionState(),
      decisionValidation: {
        allPassed: true,
        results: {
          requiredFieldsHard: { valid: true, errorCount: 0, warningCount: 0 },
          stateCompleteness: { valid: true, errorCount: 0, warningCount: 0 },
        },
      },
      terminalState: "VALID_DECISION",
    },
    objectiveScores: null,
    phaseRoute: [],
    provider: "openai",
    routeProfile: "full",
    executionPath: "deep",
    protocolVersion: "2",
    executionVersion: "2",
    mergedCapabilityDocument: null,
    createdAt: new Date("2026-08-18T11:00:00.000Z"),
    updatedAt: new Date("2026-08-18T12:00:00.000Z"),
    ...overrides,
  };
}

function publicationRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 1,
    sessionId: SESSION_ID,
    publicationId: PUBLICATION_ID,
    selectedArtifactId: "artifact:64001",
    internalBodyHash: sha256(BODY),
    renderedBody: BODY,
    renderedBodyHash: sha256(BODY),
    publicationTransforms: null,
    publicationState: "certified",
    publishedAt: new Date("2026-08-18T12:00:00.000Z"),
    publicationVersion: 1,
    isActive: true,
    createdAt: new Date("2026-08-18T12:00:00.000Z"),
    ...overrides,
  };
}

describe("certificate canonical publication authority", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storageMocks.getSession.mockResolvedValue(positiveSession());
    storageMocks.getActivePublicationRecord.mockResolvedValue(publicationRecord());
    storageMocks.getDecisionCertificateBySession.mockResolvedValue(null);
    storageMocks.getAuditLogs.mockResolvedValue([
      {
        id: 1,
        sessionId: SESSION_ID,
        action: "session_input",
        prompt: "Which answer is authoritative?",
        output: null,
        details: null,
        createdAt: new Date("2026-08-18T11:00:00.000Z"),
      },
    ]);
    storageMocks.getPhaseExecutions.mockResolvedValue([]);
    storageMocks.createDecisionCertificate.mockImplementation(async (input) => ({
      id: 1,
      ...input,
      generatedAt: new Date("2026-08-18T12:01:00.000Z"),
    }));
    storageMocks.createAuditLog.mockResolvedValue(undefined);
    storageMocks.updateSessionAdaptiveIntelligence.mockResolvedValue(undefined);
    storageMocks.getSourceDocumentBySession.mockResolvedValue(null);
  });

  it("contains no session-mirror, synthesis, or phase-artifact answer fallback", () => {
    const sources = [
      "../../../server/lib/runtime/decision-certificate-generator.ts",
      "../../../server/lib/runtime/certificate-generator.ts",
      "../../../server/lib/certificate-generator.ts",
    ].map((relativePath) => readFileSync(new URL(relativePath, import.meta.url), "utf8"));

    for (const source of sources) {
      expect(source).not.toContain("publicDecisionOutput");
      expect(source).not.toContain("synthesizedOutput");
      expect(source).not.toContain("finalPublicAnswer");
      expect(source).not.toContain("getCanonicalFinalAnswer");
      expect(source).not.toContain("selectLatestEligiblePhaseCandidate");
    }
  });

  it("decision certificate stores exact record bytes and hashes publication identity", async () => {
    const result = await generateDecisionCertificate(SESSION_ID);

    expect(result.certificate).not.toBeNull();
    expect(result.certificate?.v2Output).toBe(BODY);
    expect(result.certificate?.v2Output).not.toBe(STALE_SYNTH);
    expect(result.certificate?.v2Output).not.toBe(STALE_MIRROR);
    expect(result.certificate && verifyCertificateIntegrity(result.certificate)).toBe(true);
    expect(result.certificate?.validatedFields).toMatchObject({
      publicationId: PUBLICATION_ID,
      publicationBodySha256: sha256(BODY),
    });
    expect(storageMocks.createDecisionCertificate).toHaveBeenCalledWith(
      expect.objectContaining({ v2Output: BODY }),
    );
  });

  it("decision certificate fails closed on a publication hash mismatch", async () => {
    storageMocks.getActivePublicationRecord.mockResolvedValueOnce(
      publicationRecord({ internalBodyHash: sha256("wrong") }),
    );

    const result = await generateDecisionCertificate(SESSION_ID);

    expect(result).toMatchObject({
      certificate: null,
      skipCategory: "structural",
      skipCode: "CANONICAL_PUBLICATION_INTEGRITY_ERROR",
      skipReason: "publication_internal_hash_mismatch",
    });
    expect(storageMocks.createDecisionCertificate).not.toHaveBeenCalled();
  });

  it("does not persist when canonical publication changes during certificate assembly", async () => {
    storageMocks.getSession
      .mockResolvedValueOnce(positiveSession())
      .mockResolvedValueOnce(
        positiveSession({
          status: "failed",
          finalStatus: "failed",
          outputStatus: "failed",
          publicationState: "failed",
          publicationReasonCode: "RUNTIME_FAILURE",
          terminalDecisionBodySha256: sha256(""),
        }),
      );
    storageMocks.getActivePublicationRecord
      .mockResolvedValueOnce(publicationRecord())
      .mockResolvedValueOnce(null);

    const result = await generateDecisionCertificate(SESSION_ID);

    expect(result).toMatchObject({
      certificate: null,
      skipCode: "CANONICAL_PUBLICATION_CHANGED_DURING_GENERATION",
      skipReason: "publication_failed",
    });
    expect(storageMocks.createDecisionCertificate).not.toHaveBeenCalled();
  });

  it("rejects and refuses to render an existing certificate with stale binding", async () => {
    const generated = await generateDecisionCertificate(SESSION_ID);
    expect(generated.certificate).not.toBeNull();
    const stale = {
      ...generated.certificate!,
      validatedFields: {
        ...(generated.certificate!.validatedFields as Record<string, unknown>),
        publicationId: "cpd-v2-stale",
      },
    };
    storageMocks.getDecisionCertificateBySession.mockResolvedValueOnce(stale);

    const result = await generateDecisionCertificate(SESSION_ID);

    expect(result).toMatchObject({
      certificate: null,
      skipCode: "EXISTING_CERTIFICATE_PUBLICATION_MISMATCH",
    });
    expect(verifyCertificateIntegrity(stale)).toBe(false);
    expect(() => renderCertificateHtml(stale)).toThrow(/integrity validation failed/);
    expect(() => renderCertificateHtmlPublic(stale)).toThrow(/integrity validation failed/);
  });

  it.each([
    ["failed", "failed", "failed", "failed", "failed", "RUNTIME_FAILURE", "publication_failed"],
    ["withheld", "knowledge_gap", "knowledge_gap", "withheld", "withheld", "WITHHELD_KNOWLEDGE_GAP", "publication_withheld"],
    ["hardlock", "hardlocked", "hardlocked", "hardlocked", "failed", "HARDLOCKED", "publication_failed"],
  ] as const)("decision certificate cannot resurrect stale %s-session output", async (
    _label,
    status,
    finalStatus,
    outputStatus,
    publicationState,
    publicationReasonCode,
    expectedReason,
  ) => {
    storageMocks.getSession.mockResolvedValueOnce(
      positiveSession({
        status,
        finalStatus,
        outputStatus,
        publicationState,
        publicationReasonCode,
        terminalDecisionBodySha256: sha256(""),
      }),
    );
    storageMocks.getActivePublicationRecord.mockResolvedValueOnce(null);

    const result = await generateDecisionCertificate(SESSION_ID);

    expect(result).toMatchObject({
      certificate: null,
      skipCode: "CANONICAL_PUBLICATION_NOT_DELIVERABLE",
      skipReason: expectedReason,
    });
    expect(storageMocks.createDecisionCertificate).not.toHaveBeenCalled();
  });

  it("proof report card uses exact publication bytes and includes its binding", async () => {
    const { data, html } = await generateProofCertificate(
      SESSION_ID,
      "https://example.test",
      true,
    );

    expect(data.publicationId).toBe(PUBLICATION_ID);
    expect(data.publicationBodySha256).toBe(sha256(BODY));
    expect(data.publicationBindingHash).toMatch(/^[0-9a-f]{64}$/);
    expect(data.reportCard?.answer).toBe(BODY);
    expect(html).toContain(BODY);
    expect(html).toContain(PUBLICATION_ID);
    expect(html).toContain(sha256(BODY));
    expect(JSON.stringify(data)).not.toContain(STALE_SYNTH);
    expect(JSON.stringify(data)).not.toContain(STALE_MIRROR);
  });

  it("binds advisory certificates to the exact advisory publication tuple", async () => {
    storageMocks.getSession.mockResolvedValue(
      positiveSession({
        status: "completed_with_errors",
        finalStatus: "degraded",
        outputStatus: "degraded",
        publicationState: "advisory",
        publicationReasonCode: "ADVISORY_REQUIRED_PHASE_DEGRADATION",
      }),
    );
    storageMocks.getActivePublicationRecord.mockResolvedValue(
      publicationRecord({ publicationState: "advisory" }),
    );

    const decision = await generateDecisionCertificate(SESSION_ID);
    const proof = await generateProofCertificate(SESSION_ID, "https://example.test", true);
    const decisionMeta = (
      decision.certificate?.validationResults as Record<string, unknown>
    )?._meta as Record<string, unknown> | undefined;

    expect(decision.certificate?.v2Output).toBe(BODY);
    expect(decisionMeta?.publicationState).toBe("advisory");
    expect(proof.data).toMatchObject({
      publicationState: "advisory",
      certificationStatus: "advisory",
      validationResult: "ADVISORY",
    });
    expect(proof.data.reportCard?.answer).toBe(BODY);
  });

  it("proof/report-card generation rejects missing publication despite mirror bytes", async () => {
    storageMocks.getActivePublicationRecord.mockResolvedValueOnce(null);

    await expect(
      generateProofCertificate(SESSION_ID, "https://example.test", true),
    ).rejects.toThrow(/active_publication_missing/);
  });

  it("proof/report-card generation rejects failed sessions with stale answer mirrors", async () => {
    storageMocks.getSession.mockResolvedValueOnce(
      positiveSession({
        status: "failed",
        finalStatus: "failed",
        outputStatus: "failed",
        publicationState: "failed",
        publicationReasonCode: "RUNTIME_FAILURE",
        terminalDecisionBodySha256: sha256(""),
      }),
    );
    storageMocks.getActivePublicationRecord.mockResolvedValueOnce(null);

    await expect(
      generateProofCertificate(SESSION_ID, "https://example.test", true),
    ).rejects.toThrow(/publication_failed/);
  });
});
