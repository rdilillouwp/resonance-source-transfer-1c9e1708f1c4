/**
 * Task #2832 — Benchmark timeout root-cause classification (P4)
 *
 * Unit tests for buildTimeoutDiagnostic() in collect-control-pairs.ts.
 *
 * The function is a pure builder — no HTTP calls, no filesystem access.
 * Tests cover:
 *   - session_id and elapsed_ms are always present regardless of endpoint availability
 *   - Fields populated from each endpoint source when data is available
 *   - Fields default to null when endpoint responses are unavailable (null sources)
 *   - last_output_status comes from audit-trace outputStatus (not publicationState)
 *   - last_phase_id / last_phase_status parsed from last phase event in audit-trace logs
 *   - synthesis_attempted is true/false/null depending on canary source availability
 *   - sampled_at_iso is preserved from the caller
 */

import { describe, it, expect } from "vitest";
import {
  buildTimeoutDiagnostic,
  type TimeoutDiagnosticSources,
} from "../../../scripts/benchmarks/competitive/timeout-diagnostic-builder";

// ── Helpers ───────────────────────────────────────────────────────────────────

const SESSION_ID = 9999;
const ELAPSED_MS = 1_234_567;
const LAST_STATUS = "in_progress";
const SAMPLED_AT = "2026-08-10T02:00:00.000Z";

function noSources(): TimeoutDiagnosticSources {
  return { poll: null, canary: null, auditTrace: null };
}

// ── Always-present fields ────────────────────────────────────────────────────

describe("buildTimeoutDiagnostic: always-present fields", () => {
  it("always populates session_id and elapsed_ms", () => {
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, noSources(), SAMPLED_AT);
    expect(diag["session_id"]).toBe(SESSION_ID);
    expect(diag["elapsed_ms"]).toBe(ELAPSED_MS);
  });

  it("preserves sampled_at_iso from the caller", () => {
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, null, noSources(), SAMPLED_AT);
    expect(diag["sampled_at_iso"]).toBe(SAMPLED_AT);
  });

  it("falls back to lastKnownSessionStatus when poll source is null", () => {
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, noSources(), SAMPLED_AT);
    expect(diag["last_session_status"]).toBe(LAST_STATUS);
  });

  it("sets last_session_status to null when both poll and lastKnownSessionStatus are null", () => {
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, null, noSources(), SAMPLED_AT);
    expect(diag["last_session_status"]).toBeNull();
  });
});

// ── Poll source fields ────────────────────────────────────────────────────────

describe("buildTimeoutDiagnostic: poll source", () => {
  it("uses poll status over lastKnownSessionStatus", () => {
    const sources: TimeoutDiagnosticSources = {
      poll: { status: "completed", publicationState: "advisory" },
      canary: null,
      auditTrace: null,
    };
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, "in_progress", sources, SAMPLED_AT);
    expect(diag["last_session_status"]).toBe("completed");
    expect(diag["last_publication_state"]).toBe("advisory");
  });

  it("sets last_publication_state to null when poll is null", () => {
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, noSources(), SAMPLED_AT);
    expect(diag["last_publication_state"]).toBeNull();
  });

  it("sets last_publication_state to null when poll.publicationState is null", () => {
    const sources: TimeoutDiagnosticSources = {
      poll: { status: "in_progress", publicationState: null },
      canary: null,
      auditTrace: null,
    };
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, sources, SAMPLED_AT);
    expect(diag["last_publication_state"]).toBeNull();
  });
});

// ── Canary source fields ──────────────────────────────────────────────────────

describe("buildTimeoutDiagnostic: canary source (synthesisStatus)", () => {
  it("populates last_synthesis_status when canary is available", () => {
    const sources: TimeoutDiagnosticSources = {
      poll: null,
      canary: { synthesisStatus: "completed" },
      auditTrace: null,
    };
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, sources, SAMPLED_AT);
    expect(diag["last_synthesis_status"]).toBe("completed");
    expect(diag["synthesis_attempted"]).toBe(true);
  });

  it("sets synthesis_attempted=false when synthesisStatus is null (not started)", () => {
    const sources: TimeoutDiagnosticSources = {
      poll: null,
      canary: { synthesisStatus: null },
      auditTrace: null,
    };
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, sources, SAMPLED_AT);
    expect(diag["last_synthesis_status"]).toBeNull();
    expect(diag["synthesis_attempted"]).toBe(false);
  });

  it("sets synthesis_attempted=null when canary is null (endpoint unavailable)", () => {
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, noSources(), SAMPLED_AT);
    expect(diag["synthesis_attempted"]).toBeNull();
    expect(diag["last_synthesis_status"]).toBeNull();
  });
});

// ── Audit-trace source fields ─────────────────────────────────────────────────

describe("buildTimeoutDiagnostic: audit-trace source (admin-only)", () => {
  it("sets last_output_status from audit-trace outputStatus (not publicationState)", () => {
    const sources: TimeoutDiagnosticSources = {
      poll: { status: "completed", publicationState: "certified" },
      canary: null,
      auditTrace: {
        outputStatus: "delivered",
        persistedAuditLogs: [],
      },
    };
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, sources, SAMPLED_AT);
    // last_output_status must come from outputStatus, NOT from publicationState
    expect(diag["last_output_status"]).toBe("delivered");
    // last_publication_state is distinct — from poll, not audit-trace
    expect(diag["last_publication_state"]).toBe("certified");
  });

  it("sets last_output_status to null when audit-trace is null (403 for non-admin)", () => {
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, noSources(), SAMPLED_AT);
    expect(diag["last_output_status"]).toBeNull();
  });

  it("sets last_output_status to null when audit-trace outputStatus is null", () => {
    const sources: TimeoutDiagnosticSources = {
      poll: null,
      canary: null,
      auditTrace: { outputStatus: null, persistedAuditLogs: [] },
    };
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, sources, SAMPLED_AT);
    expect(diag["last_output_status"]).toBeNull();
  });

  it("extracts last_phase_id and last_phase_status from the last phase_passed event", () => {
    const sources: TimeoutDiagnosticSources = {
      poll: null,
      canary: null,
      auditTrace: {
        outputStatus: null,
        persistedAuditLogs: [
          { action: "phase_passed", details: { phaseId: "phase_3", model: "gpt-4o" } },
          { action: "phase_passed", details: { phaseId: "phase_7", model: "gpt-4o" } },
          { action: "phase_failed", details: { phaseId: "phase_8" } },
        ],
      },
    };
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, sources, SAMPLED_AT);
    expect(diag["last_phase_id"]).toBe("phase_8");
    expect(diag["last_phase_status"]).toBe("phase_failed");
  });

  it("extracts last_phase_id using phase_id key when phaseId is absent", () => {
    const sources: TimeoutDiagnosticSources = {
      poll: null,
      canary: null,
      auditTrace: {
        outputStatus: null,
        persistedAuditLogs: [
          { action: "phase_passed", details: { phase_id: "phase_12" } },
        ],
      },
    };
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, sources, SAMPLED_AT);
    expect(diag["last_phase_id"]).toBe("phase_12");
    expect(diag["last_phase_status"]).toBe("phase_passed");
  });

  it("keeps last_phase_id/last_phase_status null when audit log has no phase events", () => {
    const sources: TimeoutDiagnosticSources = {
      poll: null,
      canary: null,
      auditTrace: {
        outputStatus: null,
        persistedAuditLogs: [
          { action: "session_created", details: {} },
          { action: "synthesis_started", details: {} },
        ],
      },
    };
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, sources, SAMPLED_AT);
    expect(diag["last_phase_id"]).toBeNull();
    expect(diag["last_phase_status"]).toBeNull();
  });

  it("keeps last_phase_id/last_phase_status null when audit-trace is null (403)", () => {
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, noSources(), SAMPLED_AT);
    expect(diag["last_phase_id"]).toBeNull();
    expect(diag["last_phase_status"]).toBeNull();
  });

  it("keeps last_phase_id/last_phase_status null when persistedAuditLogs is null", () => {
    const sources: TimeoutDiagnosticSources = {
      poll: null,
      canary: null,
      auditTrace: { outputStatus: "advisory", persistedAuditLogs: null },
    };
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, sources, SAMPLED_AT);
    expect(diag["last_phase_id"]).toBeNull();
    expect(diag["last_phase_status"]).toBeNull();
    // But outputStatus should still be populated
    expect(diag["last_output_status"]).toBe("advisory");
  });
});

// ── All sources null (both endpoints fail) ────────────────────────────────────

describe("buildTimeoutDiagnostic: all sources null (both endpoints fail / return non-200)", () => {
  it("still returns an object with session_id and elapsed_ms when all HTTP calls fail", () => {
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, noSources(), SAMPLED_AT);
    expect(diag).toBeDefined();
    expect(typeof diag).toBe("object");
    expect(diag["session_id"]).toBe(SESSION_ID);
    expect(diag["elapsed_ms"]).toBe(ELAPSED_MS);
  });

  it("all nullable fields are null when no sources are available", () => {
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, null, noSources(), SAMPLED_AT);
    expect(diag["last_session_status"]).toBeNull();
    expect(diag["last_publication_state"]).toBeNull();
    expect(diag["last_output_status"]).toBeNull();
    expect(diag["last_synthesis_status"]).toBeNull();
    expect(diag["synthesis_attempted"]).toBeNull();
    expect(diag["last_phase_id"]).toBeNull();
    expect(diag["last_phase_status"]).toBeNull();
  });
});

// ── synthesis_started_at must NOT be present ──────────────────────────────────

describe("buildTimeoutDiagnostic: synthesis_started_at must not be present", () => {
  it("does not include synthesis_started_at in the diagnostic object", () => {
    // synthesis_started_at is in the AI blob but not exposed by any session-owner
    // endpoint. It must not appear in the diagnostic — even as null — to avoid
    // implying the field is populated.
    const diag = buildTimeoutDiagnostic(SESSION_ID, ELAPSED_MS, LAST_STATUS, noSources(), SAMPLED_AT);
    expect(Object.keys(diag)).not.toContain("synthesis_started_at");
  });
});
