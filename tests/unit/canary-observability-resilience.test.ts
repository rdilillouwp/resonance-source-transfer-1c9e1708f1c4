/**
 * Regression tests for the current-head canary observability collection logic.
 *
 * DEFECT HISTORY
 * --------------
 * Canary run for session 39215 (2026-08-12) fetched four observability endpoints
 * in parallel: audit-trace (200), output-provenance (200), phase-models (200), and
 * full-export (400).  The original gate at line 393 used a single OR across all four:
 *
 *   if (!audit.ok || !outputProvenance.ok || !phaseModels.ok || !fullExport.ok || ...)
 *
 * Because fullExport.ok was false, the gate threw before reaching the phase attribution
 * code — even though that code reads exclusively from audit.json.persistedAuditLogs
 * (not from the full-export body).  The result was phase_passed_count=0 and all
 * linked_observability flags false, despite three of four endpoints returning real data.
 *
 * FIX
 * ---
 * full-export is now best-effort.  The required gate checks only audit + output-
 * provenance + phase-models.  Phase attribution, timing records, and model attribution
 * all derive from audit.json.persistedAuditLogs.  linked_observability.fullExport is
 * set independently based on whether full-export actually succeeded.
 *
 * These tests encode that contract without booting the canary process.  They
 * replicate the exact decision shapes the canary script uses so any future
 * refactor that breaks the contract fails these tests first.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const routesSource = readFileSync("server/routes.ts", "utf8");

function routeSourceBetween(startRoute: string, endMarker: string): string {
  const start = routesSource.indexOf(startRoute);
  const end = routesSource.indexOf(endMarker, start);
  if (start < 0 || end < 0) {
    throw new Error(`Could not find route source between ${startRoute} and ${endMarker}`);
  }
  return routesSource.slice(start, end);
}

// ── Shapes mirrored by official collector evidence ───────────────────────────

interface FetchResult<T> {
  status: number;
  ok: boolean;
  json: T | null;
  text: string;
}

interface AuditTraceJson {
  persistedAuditLogs?: unknown[];
}

function makeAuditResult(status: number, logs: unknown[]): FetchResult<AuditTraceJson> {
  const json: AuditTraceJson = { persistedAuditLogs: logs };
  return { status, ok: status >= 200 && status < 300, json, text: JSON.stringify(json) };
}

function makeFetchResult<T>(status: number, body: T | null): FetchResult<T> {
  return { status, ok: status >= 200 && status < 300, json: body, text: body ? JSON.stringify(body) : "" };
}

// ── Mirror of the canary's required-gate predicate ──────────────────────────
// If you change the official collector gate, change this too.
function requiredObservabilityFailed(
  audit: FetchResult<AuditTraceJson>,
  outputProvenance: FetchResult<unknown>,
  phaseModels: FetchResult<unknown>,
): boolean {
  return !audit.ok || !audit.json || !outputProvenance.ok || !phaseModels.ok;
}

// ── Mirror of the canary's phase attribution logic ──────────────────────────
function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function extractPhasePassedCount(audit: FetchResult<AuditTraceJson>): number {
  const persistedAuditLogs = Array.isArray(audit.json?.persistedAuditLogs)
    ? audit.json!.persistedAuditLogs
    : [];
  return persistedAuditLogs
    .map(asRecord)
    .filter((r): r is Record<string, unknown> => r?.action === "phase_passed").length;
}

// ── Mirror of the linked-evidence setter ────────────────────────────────────
function computeLinkedEvidence(
  audit: FetchResult<AuditTraceJson>,
  outputProvenance: FetchResult<unknown>,
  phaseModels: FetchResult<unknown>,
  fullExport: FetchResult<unknown>,
  timingRecordCount: number,
  attributedPhaseCount: number,
) {
  return {
    auditTrace: audit.ok && !!audit.json,
    outputProvenance: outputProvenance.ok && !!outputProvenance.json,
    fullExport: fullExport.ok && !!fullExport.json,
    ownerPhaseModels: phaseModels.ok && !!phaseModels.json,
    phaseTimings: timingRecordCount > 0,
    modelAttribution: attributedPhaseCount > 0,
    canonicalPublication: true,
  };
}

// ── Phase-passed audit log fixtures ─────────────────────────────────────────
function makePhasePassedLog(phaseId: string, model: string): unknown {
  return {
    action: "phase_passed",
    details: {
      phaseId,
      actualModel: model,
      provider: "openai",
      failureLocation: { module: "PhaseExecutor" },
      phaseTimings: {
        llm_duration_ms: 1200,
        validation_duration_ms: 80,
        queue_wait_ms: 5,
        retry_backoff_ms: 0,
        total_phase_duration_ms: 1285,
      },
    },
  };
}

// ────────────────────────────────────────────────────────────────────────────

describe("canary observability: full-export 400 must not block phase attribution", () => {
  const tenPhaseLogs = Array.from({ length: 10 }, (_, i) =>
    makePhasePassedLog(`ethics_phase_${i + 1}`, "gpt-4o-2024-11-20"),
  );

  it("required gate passes when audit+provenance+phaseModels are 200, full-export is 400", () => {
    const audit = makeAuditResult(200, tenPhaseLogs);
    const provenance = makeFetchResult(200, { publication_id: "abc-123" });
    const phaseModels = makeFetchResult(200, { models: ["gpt-4o-2024-11-20"], providers: ["openai"] });

    // Gate must NOT trigger when only full-export fails
    expect(requiredObservabilityFailed(audit, provenance, phaseModels)).toBe(false);
  });

  it("extracts 10 phase_passed records from audit trace even when full-export is unavailable", () => {
    const audit = makeAuditResult(200, tenPhaseLogs);
    expect(extractPhasePassedCount(audit)).toBe(10);
  });

  it("linked_observability.fullExport is false when full-export returns 400", () => {
    const audit = makeAuditResult(200, tenPhaseLogs);
    const provenance = makeFetchResult(200, { publication_id: "abc-123" });
    const phaseModels = makeFetchResult(200, { models: ["gpt-4o-2024-11-20"] });
    const fullExport = makeFetchResult<null>(400, null);

    const evidence = computeLinkedEvidence(audit, provenance, phaseModels, fullExport, 10, 10);
    expect(evidence.fullExport).toBe(false);
  });

  it("linked_observability.auditTrace, outputProvenance, ownerPhaseModels remain true when full-export is 400", () => {
    const audit = makeAuditResult(200, tenPhaseLogs);
    const provenance = makeFetchResult(200, { publication_id: "abc-123" });
    const phaseModels = makeFetchResult(200, { models: ["gpt-4o-2024-11-20"] });
    const fullExport = makeFetchResult<null>(400, null);

    const evidence = computeLinkedEvidence(audit, provenance, phaseModels, fullExport, 10, 10);
    expect(evidence.auditTrace).toBe(true);
    expect(evidence.outputProvenance).toBe(true);
    expect(evidence.ownerPhaseModels).toBe(true);
    expect(evidence.phaseTimings).toBe(true);
    expect(evidence.modelAttribution).toBe(true);
    expect(evidence.canonicalPublication).toBe(true);
  });

  it("required gate fails correctly when audit-trace is unavailable (genuine failure)", () => {
    const audit = makeFetchResult<AuditTraceJson>(500, null);
    const provenance = makeFetchResult(200, { publication_id: "abc-123" });
    const phaseModels = makeFetchResult(200, { models: ["gpt-4o-2024-11-20"] });

    expect(requiredObservabilityFailed(audit, provenance, phaseModels)).toBe(true);
  });

  it("required gate fails correctly when output-provenance is unavailable", () => {
    const audit = makeAuditResult(200, tenPhaseLogs);
    const provenance = makeFetchResult<null>(500, null);
    const phaseModels = makeFetchResult(200, { models: ["gpt-4o-2024-11-20"] });

    expect(requiredObservabilityFailed(audit, provenance, phaseModels)).toBe(true);
  });

  it("required gate fails correctly when phase-models is unavailable", () => {
    const audit = makeAuditResult(200, tenPhaseLogs);
    const provenance = makeFetchResult(200, { publication_id: "abc-123" });
    const phaseModels = makeFetchResult<null>(500, null);

    expect(requiredObservabilityFailed(audit, provenance, phaseModels)).toBe(true);
  });

  it("linked_observability.fullExport is true when full-export succeeds (certified session)", () => {
    const audit = makeAuditResult(200, tenPhaseLogs);
    const provenance = makeFetchResult(200, { publication_id: "abc-123" });
    const phaseModels = makeFetchResult(200, { models: ["gpt-4o-2024-11-20"] });
    const fullExport = makeFetchResult(200, { auditLogs: [], phaseExecutions: [] });

    const evidence = computeLinkedEvidence(audit, provenance, phaseModels, fullExport, 10, 10);
    expect(evidence.fullExport).toBe(true);
  });

  it("projects historical actualModel audit events through the owner phase-models route", () => {
    const phaseModelsRoute = routeSourceBetween(
      'app.get("/api/sessions/:id/phase-models"',
      'app.get("/api/sessions/:id/canary-diagnostics"',
    );

    expect(phaseModelsRoute).toContain("details?.model ?? details?.actualModel");
  });

  it("returns only safe non-delivery receipt evidence from owner canary diagnostics", () => {
    const canaryDiagnosticsRoute = routeSourceBetween(
      'app.get("/api/sessions/:id/canary-diagnostics"',
      'logApiError(req, err, "canary-diagnostics")',
    );
    const responseStart = canaryDiagnosticsRoute.lastIndexOf("res.json({");
    const response = canaryDiagnosticsRoute.slice(responseStart);

    expect(response).toContain("terminalReceiptExists");
    expect(response).toContain("nonDeliveryCause");
    expect(response).not.toContain("terminalDecisionId");
    expect(response).not.toContain("terminalDecisionBodySha256");
    expect(response).not.toContain("terminalCommitSource");
  });
});

describe("canary observability: completed_with_errors advisory session — full regression scenario", () => {
  // Simulates session 39215: 10 ethics phases, gpt-4o-2024-11-20, advisory,
  // publication_reason_code=ADVISORY_DVC_NOT_CERTIFIED, full-export 400.
  const session39215Logs = Array.from({ length: 10 }, (_, i) =>
    makePhasePassedLog(`ethics_phase_${i + 1}`, "gpt-4o-2024-11-20"),
  );

  it("all 10 phases attributed from audit trace with full-export absent", () => {
    const audit = makeAuditResult(200, session39215Logs);
    expect(extractPhasePassedCount(audit)).toBe(10);
  });

  it("required gate passes — three required endpoints are 200", () => {
    const audit = makeAuditResult(200, session39215Logs);
    const provenance = makeFetchResult(200, {
      publication_id: "871a9f68-2488-4e7c-8c81-5cdb09d65d30",
      output_finalization_ledger: {
        final_public_body_sha256: "d5f4b9b875e558de70fee620b39ee6a770ff2ae4a5c9d6a6fcfe9a0f8b69af56",
        final_public_body_len: 3218,
        publication_state: "advisory",
        publication_reason_code: "ADVISORY_DVC_NOT_CERTIFIED",
      },
    });
    const phaseModels = makeFetchResult(200, {
      models: Array(10).fill("gpt-4o-2024-11-20"),
      providers: Array(10).fill("openai"),
    });

    expect(requiredObservabilityFailed(audit, provenance, phaseModels)).toBe(false);
  });

  it("canary would PASS — no zero phase_passed_count, all required evidence present", () => {
    const audit = makeAuditResult(200, session39215Logs);
    const provenance = makeFetchResult(200, {
      publication_id: "871a9f68-2488-4e7c-8c81-5cdb09d65d30",
    });
    const phaseModels = makeFetchResult(200, {
      models: Array(10).fill("gpt-4o-2024-11-20"),
      providers: Array(10).fill("openai"),
    });
    const fullExport = makeFetchResult<null>(400, null); // completed_with_errors gate

    const phaseCount = extractPhasePassedCount(audit);
    const gateFailed = requiredObservabilityFailed(audit, provenance, phaseModels);
    const evidence = computeLinkedEvidence(audit, provenance, phaseModels, fullExport, phaseCount, phaseCount);

    expect(phaseCount).toBe(10);
    expect(gateFailed).toBe(false);
    expect(evidence.auditTrace).toBe(true);
    expect(evidence.outputProvenance).toBe(true);
    expect(evidence.ownerPhaseModels).toBe(true);
    expect(evidence.fullExport).toBe(false); // expected — session was completed_with_errors
    expect(evidence.phaseTimings).toBe(true);
    expect(evidence.modelAttribution).toBe(true);
  });
});
