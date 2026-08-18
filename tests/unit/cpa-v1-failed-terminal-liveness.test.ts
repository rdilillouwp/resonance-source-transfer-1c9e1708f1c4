/**
 * Regression coverage for the session-34999 failed-terminal liveness path.
 *
 * The old fix exempted `failed` writes from a CPA-ID gate. Terminal authority
 * is now stricter: every atomic write carries a decision ID and an exact body
 * hash, while storage-owned failure/withhold closures obtain those fields only
 * through persistNonDeliveryTerminalDecision. Positive answer bytes remain
 * exclusively owned by canonical publication authority.
 */

import fs from "fs";
import path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { committedTerminalTruthReceipt } from "./terminal-truth-write-receipt-fixture";

const REPO_ROOT = path.resolve(__dirname, "../..");
const readSource = (rel: string) => fs.readFileSync(path.join(REPO_ROOT, rel), "utf8");
const EMPTY_BODY_SHA256 =
  "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

function atomicWriterSource(): string {
  const source = readSource("server/storage.ts");
  const start = source.indexOf("async persistTerminalTruthAtomic(payload:");
  const end = source.indexOf("async updateSessionExecutionPath(", start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("A. terminal storage requires decision/body evidence for every state", () => {
  it("declares canonicalPublicationDecisionId and selectedBodySha256 as required atomic inputs", () => {
    const source = atomicWriterSource();
    expect(source).toContain("canonicalPublicationDecisionId: string;");
    expect(source).toContain("selectedBodySha256: string;");
    expect(source).toContain("const decisionId = payload.canonicalPublicationDecisionId.trim()");
    expect(source).toContain("canonicalPublicationDecisionId is required");
    expect(source).toContain("selectedBodySha256 must be 64 lowercase hex chars");
  });

  it("has no legacy compatibility bypass inside the single atomic writer", () => {
    const source = atomicWriterSource();
    expect(source).not.toContain("canonicalPublicationCompatibility");
    expect(source).not.toContain("legacy_or_resumed_session");
    expect(source).not.toMatch(/publicationState\s*!==\s*["']failed["']/);
  });

  it.each(["failed", "withheld", "advisory", "certified"])(
    "rejects %s with a blank decision ID before database work",
    async (publicationState) => {
      process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
      const { storage } = await import("../../server/storage");
      const isPositive = publicationState === "advisory" || publicationState === "certified";
      const publicBody = isPositive ? "Exact candidate bytes." : null;

      await expect(storage.persistTerminalTruthAtomic({
        sessionId: 34999,
        publicationState,
        publicationReasonCode:
          publicationState === "failed"
            ? "RUNTIME_FAILURE"
            : publicationState === "withheld"
              ? "WITHHELD_OTHER"
              : publicationState === "certified"
                ? "CERTIFIED"
                : "ADVISORY_SYNTHESIS",
        synthValidationState:
          publicationState === "failed"
            ? "FAILED"
            : publicationState === "withheld"
              ? "WITHHELD"
              : publicationState === "certified"
                ? "CERTIFIED"
                : "ADVISORY",
        advisoryReason: null,
        withholdReason: publicationState === "withheld" ? "withheld" : null,
        finalAnswer: publicBody,
        finalStatus:
          publicationState === "failed"
            ? "failed"
            : publicationState === "withheld"
              ? "knowledge_gap"
              : publicationState === "certified"
                ? "certified"
                : "degraded",
        outputStatus:
          publicationState === "failed"
            ? "failed"
            : publicationState === "withheld"
              ? "withheld"
              : publicationState === "certified"
                ? "delivered"
                : "degraded",
        failureReason: publicationState === "failed" ? "watchdog recovery" : null,
        targetStatus:
          publicationState === "failed"
            ? "failed"
            : publicationState === "withheld"
              ? "knowledge_gap"
              : publicationState === "certified"
                ? "completed"
                : "completed_with_errors",
        mirror: {},
        canonicalPublicationDecisionId: "",
        selectedBodySha256: EMPTY_BODY_SHA256,
      })).rejects.toThrow("canonicalPublicationDecisionId is required");
    },
  );

  it("rejects a missing body hash even when the decision ID is present", async () => {
    process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
    const { storage } = await import("../../server/storage");

    await expect(storage.persistTerminalTruthAtomic({
      sessionId: 34999,
      publicationState: "failed",
      publicationReasonCode: "RUNTIME_FAILURE",
      synthValidationState: "FAILED",
      advisoryReason: null,
      withholdReason: null,
      finalAnswer: null,
      finalStatus: "failed",
      outputStatus: "failed",
      failureReason: "watchdog recovery",
      targetStatus: "failed",
      mirror: {},
      canonicalPublicationDecisionId: "terminal-34999-evidence-required",
      selectedBodySha256: "",
    })).rejects.toThrow("selectedBodySha256 must be 64 lowercase hex chars");
  });

  it("retires raw positive persistence and routes positive bytes through CPA", () => {
    const persistSource = readSource(
      "server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts",
    );
    const cpaSource = readSource(
      "server/lib/runtime/terminal-outcome/canonical-publication-decision.ts",
    );
    expect(persistSource).toContain("positive publication is retired");
    expect(cpaSource).toContain("canonicalPublicationDecisionId: decisionId");
    expect(cpaSource).toContain("selectedBodySha256: _selectedBodySha256");
  });
});

describe("B. clearFinalizationClaim atomically clears only the matching lease", () => {
  it("owner-qualifies the SQL and removes finalizationLease only when claim IDs match", () => {
    const source = readSource("server/storage.ts");
    const fnIndex = source.indexOf("async clearFinalizationClaim(");
    const execIndex = source.indexOf("db.execute(", fnIndex);
    const sqlRegion = source.slice(execIndex, execIndex + 800);

    expect(fnIndex).toBeGreaterThan(0);
    expect(execIndex).toBeGreaterThan(fnIndex);
    expect(sqlRegion).toContain("finalization_claimed_at = NULL");
    expect(sqlRegion).toContain("finalization_claimed_by = NULL");
    expect(sqlRegion).toContain("CASE");
    expect(sqlRegion).toContain("adaptive_intelligence::jsonb -> 'finalizationLease' ->> 'claimId'");
    expect(sqlRegion).toContain("- 'finalizationLease'");
    expect(sqlRegion).toContain("ELSE adaptive_intelligence");
    expect(sqlRegion).toContain("AND finalization_claimed_by");
  });

  it("coalesces nullable adaptive intelligence before removing the lease", () => {
    const source = readSource("server/storage.ts");
    const fnIndex = source.indexOf("async clearFinalizationClaim(");
    const execIndex = source.indexOf("db.execute(", fnIndex);
    expect(source.slice(execIndex, execIndex + 800)).toContain(
      "COALESCE(adaptive_intelligence",
    );
  });
});

describe("C. session-34999 failure closes through canonical non-delivery authority", () => {
  it("markSessionFailedWithRetry delegates to persistNonDeliveryTerminalDecision", () => {
    const source = readSource("server/storage.ts");
    const start = source.indexOf("async markSessionFailedWithRetry(");
    const end = source.indexOf("async repairNullPublicationStates(", start);
    const methodSource = source.slice(start, end);
    expect(methodSource).toContain("this.persistNonDeliveryTerminalDecision({");
    expect(methodSource).toContain('publicationState: "failed"');
    expect(methodSource).toContain('source: "storage.markSessionFailedWithRetry"');
  });

  it("derives exact empty-body ID/hash evidence for the failed watchdog closure", async () => {
    process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
    const { storage } = await import("../../server/storage");
    const atomicSpy = vi
      .spyOn(storage, "persistTerminalTruthAtomic")
      .mockImplementation(async (payload) => committedTerminalTruthReceipt(payload));

    const receipt = await storage.persistNonDeliveryTerminalDecision({
      sessionId: 34999,
      publicationState: "failed",
      failureReason:
        "Session has been in_progress with currentPhaseIndex=0 for 51 min (heartbeat age).",
      source: "storage.markSessionFailedWithRetry",
      currentPhaseIndex: 0,
      standardError: "watchdog no_phase_progress_watchdog",
    });

    expect(atomicSpy).toHaveBeenCalledOnce();
    const payload = atomicSpy.mock.calls[0][0];
    expect(payload).toMatchObject({
      sessionId: 34999,
      publicationState: "failed",
      finalAnswer: null,
      finalStatus: "failed",
      outputStatus: "failed",
      targetStatus: "failed",
      selectedBodySha256: EMPTY_BODY_SHA256,
      synthesizedOutputMode: "preserve_and_mark_stale",
      terminalCommitSource: "storage.markSessionFailedWithRetry",
      currentPhaseIndex: 0,
      standardError: "watchdog no_phase_progress_watchdog",
    });
    expect(payload.canonicalPublicationDecisionId).toMatch(
      /^terminal-34999-[0-9a-f]{40}$/,
    );
    expect(payload.mirror).toMatchObject({
      finalPublicAnswer: null,
      finalPublicAnswerSha256: EMPTY_BODY_SHA256,
      selectedBodySha256: EMPTY_BODY_SHA256,
      canonicalPublicationDecisionId: payload.canonicalPublicationDecisionId,
      terminalOutcome: {
        publicationState: "failed",
        finalAnswer: null,
        proofHash: EMPTY_BODY_SHA256,
      },
      publicResponse: { finalAnswer: null, outputStatus: "failed" },
    });
    expect(receipt).toMatchObject({
      disposition: "committed",
      sessionId: 34999,
      canonicalPublicationDecisionId: payload.canonicalPublicationDecisionId,
      selectedBodySha256: EMPTY_BODY_SHA256,
    });
  });

  it("derives the same empty-body evidence contract for withheld closure", async () => {
    process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
    const { storage } = await import("../../server/storage");
    const atomicSpy = vi
      .spyOn(storage, "persistTerminalTruthAtomic")
      .mockImplementation(async (payload) => committedTerminalTruthReceipt(payload));

    await storage.persistNonDeliveryTerminalDecision({
      sessionId: 35000,
      publicationState: "withheld",
      failureReason: "canonical input missing",
      source: "terminal-closure",
    });

    const payload = atomicSpy.mock.calls[0][0];
    expect(payload).toMatchObject({
      publicationState: "withheld",
      finalAnswer: null,
      finalStatus: "knowledge_gap",
      outputStatus: "withheld",
      targetStatus: "knowledge_gap",
      selectedBodySha256: EMPTY_BODY_SHA256,
    });
    expect(payload.canonicalPublicationDecisionId).toMatch(
      /^terminal-35000-[0-9a-f]{40}$/,
    );
  });

  it("rejects an incompatible terminal class before invoking the atomic writer", async () => {
    process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
    const { storage } = await import("../../server/storage");
    const atomicSpy = vi.spyOn(storage, "persistTerminalTruthAtomic");

    await expect(storage.persistNonDeliveryTerminalDecision({
      sessionId: 35001,
      publicationState: "withheld",
      terminalClass: "failed",
      failureReason: "invalid tuple",
      source: "test",
    })).rejects.toThrow("failed requires publicationState='failed'");
    expect(atomicSpy).not.toHaveBeenCalled();
  });
});
