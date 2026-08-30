import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const storageMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  getActivePublicationRecord: vi.fn(),
}));

vi.mock("../../../server/storage", () => ({ storage: storageMocks }));

import {
  buildPublicResponseForSession,
  projectCanonicalPublicResponse,
} from "../../../server/lib/runtime/output/public-response-for-session";
import type { CanonicalPublicDeliveryResult } from "../../../server/lib/runtime/canonical-public-delivery";
import {
  createFailureAuthorityEnvelope,
  appendFailureAuthoritySecondaryCause,
  projectFailureAuthorityForOwnerAdmin,
} from "../../../shared/failure-authority";

const SESSION_ID = 91_001;
const PUBLICATION_ID = "canonical-publication-91001";
const BODY = "  Exact canonical bytes, including boundary whitespace.\n";

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function session(overrides: Record<string, unknown> = {}) {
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
    synthesizedOutput: "STALE SYNTHESIS MUST NOT LEAK",
    standardOutput: "Comparison-only baseline",
    adaptiveIntelligence: {
      publicDecisionOutput: "STALE MIRROR MUST NOT LEAK",
      whyImLeaningThisWay: ["STALE NARRATIVE MUST NOT LEAK"],
      whatWouldChangeThisAnswer: ["STALE REVERSAL MUST NOT LEAK"],
    },
    ...overrides,
  };
}

function publication(overrides: Record<string, unknown> = {}) {
  return {
    sessionId: SESSION_ID,
    publicationId: PUBLICATION_ID,
    renderedBody: BODY,
    renderedBodyHash: sha256(BODY),
    internalBodyHash: sha256(BODY),
    publicationState: "certified",
    isActive: true,
    ...overrides,
  };
}

function sourceSlice(source: string, start: string, end: string): string {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  expect(startIndex, `missing start marker: ${start}`).toBeGreaterThanOrEqual(0);
  expect(endIndex, `missing end marker: ${end}`).toBeGreaterThan(startIndex);
  return source.slice(startIndex, endIndex);
}

describe("canonical public answer surfaces P0", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storageMocks.getSession.mockResolvedValue(session());
    storageMocks.getActivePublicationRecord.mockResolvedValue(publication());
  });

  it("builds PublicResponse from exact active-record bytes and strips every unbound narrative field", async () => {
    const response = await buildPublicResponseForSession(SESSION_ID);

    expect(response).toEqual({
      answer: BODY,
      confidencePosture: "strongly_supported",
      confidenceReason: "This is the active certified publication.",
    });
    expect(response?.answer).toBe(BODY);
    expect(JSON.stringify(response)).not.toMatch(/STALE|whyImLeaning|whatWouldChange|presentation/);
  });

  it("is not bypassed by the legacy PublicResponse feature flag", async () => {
    const previous = process.env.PUBLIC_RESPONSE_V2;
    process.env.PUBLIC_RESPONSE_V2 = "0";
    try {
      await expect(buildPublicResponseForSession(SESSION_ID)).resolves.toMatchObject({ answer: BODY });
    } finally {
      if (previous === undefined) delete process.env.PUBLIC_RESPONSE_V2;
      else process.env.PUBLIC_RESPONSE_V2 = previous;
    }
  });

  it("returns no PublicResponse for non-delivery or integrity failure", async () => {
    storageMocks.getSession.mockResolvedValueOnce(session({
      status: "hardlocked",
      finalStatus: "hardlocked",
      outputStatus: "hardlocked",
      publicationState: "withheld",
      publicationReasonCode: "GOVERNANCE_REFUSAL",
      terminalDecisionId: "withheld-decision",
      terminalDecisionBodySha256: sha256(""),
    }));
    storageMocks.getActivePublicationRecord.mockResolvedValueOnce(null);
    await expect(buildPublicResponseForSession(SESSION_ID)).resolves.toBeNull();

    storageMocks.getSession.mockResolvedValueOnce(session());
    storageMocks.getActivePublicationRecord.mockResolvedValueOnce(
      publication({ renderedBodyHash: sha256("different") }),
    );
    await expect(buildPublicResponseForSession(SESSION_ID)).resolves.toBeNull();
  });

  it("pure projection preserves exact advisory bytes and carries no optional narrative", () => {
    const delivery: CanonicalPublicDeliveryResult = {
      kind: "deliverable",
      body: BODY,
      bodySha256: sha256(BODY),
      publicationId: PUBLICATION_ID,
      publicationState: "advisory",
    };
    expect(projectCanonicalPublicResponse(delivery)).toEqual({
      answer: BODY,
      confidencePosture: "useful_but_conditional",
      confidenceReason: "This is the active advisory publication.",
    });
  });

  it("retains owner/admin diagnostics internally but excludes them from the public response", async () => {
    const internalDiagnostics = {
      routeFailureClass: "REQUIRED_PHASE_CONTRACT_VALIDATION",
      contractIssues: [{
        code: "PHASE_REQUEST_REQUIRES_MATERIAL_APPLICABILITY",
        path: "$.cognitiveAssessment.dimensions[0].requestedPhaseIds",
      }],
      infraFailure: {
        errorClassName: "FinalizationLeaseLostError",
        errorMessage: "INTERNAL LEASE DETAIL MUST NOT LEAK",
        stackPreview: "INTERNAL STACK MUST NOT LEAK",
      },
      protocolDiagnostic: "INTERNAL COGNITIVE CONTRACT DETAIL MUST NOT LEAK",
      rejectedValue: "REJECTED VALUE MUST NOT LEAK",
      repairText: "REPAIR TEXT MUST NOT LEAK",
      systemPrompt: "SYSTEM PROMPT MUST NOT LEAK",
      providerDetails: "PROVIDER DETAIL MUST NOT LEAK",
      internalError: "INTERNAL ERROR MUST NOT LEAK",
    };
    const internalSession = session({ adaptiveIntelligence: internalDiagnostics });
    storageMocks.getSession.mockResolvedValueOnce(internalSession);

    const response = await buildPublicResponseForSession(SESSION_ID);

    // The owner/admin source object still retains the diagnostic evidence.
    expect(internalSession.adaptiveIntelligence).toEqual(internalDiagnostics);
    // The public boundary remains an exact three-field canonical projection.
    expect(response).toEqual({
      answer: BODY,
      confidencePosture: "strongly_supported",
      confidenceReason: "This is the active certified publication.",
    });
    const serialized = JSON.stringify(response);
    expect(serialized).not.toMatch(
      /REQUIRED_PHASE_CONTRACT_VALIDATION|PHASE_REQUEST_REQUIRES_MATERIAL_APPLICABILITY|routeFailureClass|contractIssues|infraFailure|stackPreview|MUST NOT LEAK/,
    );
  });

  it("projects bounded owner/admin diagnostics from canonical primary data only", () => {
    const authority = appendFailureAuthoritySecondaryCause(
      createFailureAuthorityEnvelope({
        terminal: {
          publicationState: "withheld",
          terminalClass: "hardlocked",
          publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
        },
        primary: {
          class: "route",
          marker: "explicit_routeFailureClass=REQUIRED_PHASE_CONTRACT_VALIDATION",
          errorClassName: "RequiredPhaseContractValidationError",
          errorMessage: "raw rejected assessment and provider prompt",
          contractIssues: [{ code: "UNKNOWN_PHASE_ID", message: "raw rejected value" }],
        },
      }),
      {
        stage: "persistence",
        errorClassName: "DrizzleQueryError",
        errorMessage: "raw database connection detail",
      },
    );

    const projected = projectFailureAuthorityForOwnerAdmin(authority);
    expect(projected).toMatchObject({
      terminal: {
        publicationState: "withheld",
        terminalClass: "hardlocked",
        publicationReasonCode: "WITHHELD_VALIDATOR_BLOCKING",
      },
      primary: {
        class: "route",
        issueCodes: ["UNKNOWN_PHASE_ID"],
      },
      secondaryCauses: [{ stage: "persistence", errorClassName: "DrizzleQueryError" }],
    });
    expect(JSON.stringify(projected)).not.toMatch(
      /raw rejected|provider prompt|database connection|errorMessage|message/,
    );
  });

  it("contains no callable read-time synthesis, recovery, gate, or feature-flag path", () => {
    const source = readFileSync(
      new URL("../../../server/lib/runtime/output/public-response-for-session.ts", import.meta.url),
      "utf8",
    );
    const callable = sourceSlice(
      source,
      "export async function buildPublicResponseForSession(",
      "/**\n * Substring used to detect whether the uncertainty block",
    );

    expect(callable).toContain("resolveCanonicalPublicDelivery");
    expect(callable).toContain("delivery.body");
    expect(callable).not.toMatch(/truthIntegrityGate|assemblePublicResponse|recoverFromSnapshot|getAuditLogs|featureFlags|synthesizedOutput|publicDecisionOutput|_applyExpoUncerts/);
  });

  it("gates all high-risk route surfaces on canonical delivery", () => {
    const routes = readFileSync(new URL("../../../server/routes.ts", import.meta.url), "utf8");

    const publicResponse = sourceSlice(routes, 'app.get("/api/sessions/:id/public-response"', "// Benchmark/readiness publication-provenance endpoint");
    expect(publicResponse).toMatch(/resolveCanonicalRoutePublicDelivery\(session\)/);
    expect(publicResponse).toContain("resolveCanonicalPublicPendingStatus");
    expect(publicResponse).toContain('endpointState: "pending"');
    expect(publicResponse.indexOf("resolveCanonicalPublicPendingStatus")).toBeLessThan(
      publicResponse.indexOf("sendCanonicalPublicDeliveryFailure"),
    );
    expect(publicResponse).toMatch(/publishFromSession\(publicationSession\)/);
    expect(publicResponse).not.toContain("PUBLIC_RESPONSE_V2");

    const finalOutput = sourceSlice(routes, 'app.get("/api/session/:id/final-output"', "// Task #650: Admin snapshot correction endpoint");
    expect(finalOutput).toContain('source: "canonical_publication_record"');
    expect(finalOutput).toContain("renderedBody: delivery.body");
    expect(finalOutput.indexOf("return res.status(200).json({")).toBeLessThan(finalOutput.indexOf("getTerminalTruthSnapshot"));

    const artifact = sourceSlice(routes, 'app.get("/api/sessions/:id/artifact.txt"', 'app.get("/api/sessions/:id/artifact.pdf"');
    expect(artifact).toContain("body = loaded.canonicalPublicAnswer!");
    expect(artifact).not.toContain("synthesizedOutput");

    const bundle = sourceSlice(routes, 'app.get("/api/sessions/:id/output-bundle"', 'app.post("/api/admin/sessions/:id/recompute-bundle"');
    expect(bundle).toContain("protocolOutput: delivery.body");
    expect(bundle.indexOf("protocolOutput: delivery.body")).toBeLessThan(bundle.indexOf("getOutputBundleBySession"));

    const phases = sourceSlice(routes, 'app.get("/api/public/sessions/:id/phases"', "// Task #783: Read back the live-input flags");
    expect(phases).toContain("output: null");
    expect(phases).toContain("phasePublicDelivery.body");

    const proof = sourceSlice(routes, 'app.get("/api/public/session/:id/proof-payload"', 'app.get("/api/admin/sessions/:id/synthesized-report"');
    expect(proof).toContain("proofDelivery.kind !== \"deliverable\"");
    expect(proof).toContain("publicationBodySha256: proofDelivery.bodySha256");
  });

  it("strips draft/stream candidate content and binds shared/certificate surfaces", () => {
    const routes = readFileSync(new URL("../../../server/routes.ts", import.meta.url), "utf8");

    const autoRun = sourceSlice(routes, 'app.get("/api/public/sessions/:id/auto-run-status"', "// --- STOP: admin test run ---");
    expect(autoRun).toContain("preparedPhaseCount: draft.preparedFromPhases.length");
    expect(autoRun).not.toContain("headerLines");
    expect(autoRun).not.toContain("event.meta");
    expect(autoRun).toContain("resolveCanonicalRoutePublicDelivery(session)");

    const sharedExport = sourceSlice(routes, 'app.get("/api/shared-records/:recordId/export"', "// PUT /api/admin/orgs/:id/share-settings");
    expect(sharedExport).toContain("const rawOutput = sharedDelivery.body");
    expect(sharedExport).not.toContain("session?.synthesizedOutput");
    expect(sharedExport).toMatch(/payload\.publicationId !== sharedDelivery\.publicationId/);

    const certDownload = sourceSlice(routes, 'app.get("/api/public/sessions/:id/certificate"', "// GET /verify/:verificationId");
    expect(certDownload).toContain("generateDecisionCertificate(sessionId)");
    expect(certDownload).not.toContain("getDecisionCertificateBySession");

    const certVerify = sourceSlice(routes, 'app.get("/api/certificates/verify/:certificateHash"', 'app.get("/api/certificates/:sessionId"');
    expect(certVerify).toContain("generateDecisionCertificate(storedCert.sessionId)");
    expect(certVerify).toContain("narration: []");
    expect(certVerify).toContain("publicationBodySha256");
  });
});
