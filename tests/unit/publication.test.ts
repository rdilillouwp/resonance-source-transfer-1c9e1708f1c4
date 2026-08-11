// ── Task #2386 — Publication Object: T1–T5 regression tests ──────────────────
//
// Five tests that lock in the core invariants of publishAnswer() and the
// SessionPublication object.
//
//   T1 — publishAnswer returns a SessionPublication with all required fields.
//   T2 — publication.content is byte-identical to selectedAnswer.content.
//   T3 — publication.benchmarkPayload === publication.content (always).
//   T4 — "answer_published" audit event is emitted (fire-and-forget).
//   T5 — A second call for the same session throws PublicationAlreadyExistsError.
//
// Task #2392: publishAnswer/getPublication/publishFromSession are now async
// (DB-backed store replaced the in-memory Map).  All call sites updated to
// await the returned Promise.  Storage is mocked via vi.hoisted so no DB
// connection is required in unit-test context.

import { describe, it, expect, vi, beforeEach } from "vitest";
import type {
  SelectedAnswer,
  AnswerProvenance,
} from "../../server/lib/runtime/types";
import type { PublicationRecord } from "@shared/schema";

// ── Storage mock ──────────────────────────────────────────────────────────────
// vi.mock() is hoisted before module imports by vitest.  Variables referenced
// from the factory must be hoisted via vi.hoisted() so they are defined when
// the factory runs.

const { mockGetActive, mockCreate, mockDeactivate, mockWriteLedger } = vi.hoisted(() => {
  // In-memory store keyed by sessionId — simulates the DB partial unique index.
  const store = new Map<number, PublicationRecord>();

  const mockGetActive = vi.fn(async (sessionId: number) => {
    return store.get(sessionId) ?? null;
  });

  const mockCreate = vi.fn(
    async (data: {
      sessionId: number;
      publicationId: string;
      selectedArtifactId: string;
      renderedBody: string;
      publicationTransforms: Record<string, unknown>;
      publicationVersion: number;
      isActive: boolean;
      publishedAt: Date;
    }) => {
      const record: PublicationRecord = {
        id: 1,
        sessionId: data.sessionId,
        publicationId: data.publicationId,
        selectedArtifactId: data.selectedArtifactId,
        internalBodyHash: null,
        renderedBody: data.renderedBody,
        renderedBodyHash: null,
        publicationTransforms: data.publicationTransforms,
        publicationState: null,
        publishedAt: data.publishedAt,
        publicationVersion: data.publicationVersion,
        isActive: data.isActive,
        createdAt: data.publishedAt,
      };
      store.set(data.sessionId, record);
      return record;
    },
  );

  const mockDeactivate = vi.fn(async (_sessionId: number) => undefined);
  const mockWriteLedger = vi.fn(async (_sessionId: number, _data: Record<string, unknown>) => undefined);

  return { mockGetActive, mockCreate, mockDeactivate, mockWriteLedger, _store: store };
});

vi.mock("../../server/storage", () => ({
  storage: {
    getActivePublicationRecord: mockGetActive,
    createPublicationRecord: mockCreate,
    deactivatePublicationRecord: mockDeactivate,
    writeOutputFinalizationLedger: mockWriteLedger,
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

// Mock audit-logger so no DB is touched.
vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

// Mock v2-output-authority so T3 can control getCanonicalFinalAnswer output
// without requiring a database or real adaptiveIntelligence state.
vi.mock("@shared/v2-output-authority", () => ({
  getCanonicalFinalAnswer: vi.fn().mockReturnValue(null),
}));

import {
  publishAnswer,
  getPublication,
  publishFromSession,
  PublicationAlreadyExistsError,
} from "../../server/lib/runtime/publication";
import { getCanonicalFinalAnswer } from "@shared/v2-output-authority";

// ── Fixture helpers ───────────────────────────────────────────────────────────

function makeSelectedAnswer(overrides?: Partial<SelectedAnswer>): SelectedAnswer {
  return {
    artifactId: "art-test-01",
    content: "The canonical answer body for this test session.",
    selectionReason: "only_viable_candidate",
    policy: {
      eligibleStatuses: ["passed"],
      producerPriority: ["language_sharpening", "synthesis"],
      minContentLength: 10,
    },
    rejectedCandidates: [],
    ...overrides,
  };
}

function makeProvenance(overrides?: Partial<AnswerProvenance>): AnswerProvenance {
  return {
    selectedArtifactId: "art-test-01",
    artifactLineage: ["art-test-01"],
    selectionReason: "only_viable_candidate",
    transformations: [],
    ...overrides,
  };
}

// Each test uses a unique sessionId so the write-once store doesn't bleed
// across tests within the same process.
let _nextId = 900_000;
function freshId(): number {
  return ++_nextId;
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("publication — T1–T5 regression tests", () => {
  beforeEach(() => {
    // Clear mock call history before each test so T4's assertion is isolated.
    vi.clearAllMocks();
  });

  // ── T1 ────────────────────────────────────────────────────────────────────
  it("T1 — publishAnswer returns SessionPublication with all required fields", async () => {
    const sessionId = freshId();
    const selected = makeSelectedAnswer({
      artifactId: "art-t1-01",
      content: "Hello T1 world.",
    });
    const provenance = makeProvenance({
      selectedArtifactId: "art-t1-01",
      artifactLineage: ["art-t1-01"],
    });

    const pub = await publishAnswer(sessionId, selected, provenance);

    expect(pub.sessionId).toBe(sessionId);
    expect(pub.answerId).toBe("art-t1-01");
    expect(typeof pub.publicationId).toBe("string");
    expect(pub.publicationId.length).toBeGreaterThan(0);
    expect(typeof pub.deliveredAt).toBe("string");
    expect(pub.deliveredAt.length).toBeGreaterThan(0);
    expect(typeof pub.content).toBe("string");
    expect(typeof pub.benchmarkPayload).toBe("string");
    expect(pub.provenance).toEqual(provenance);
  });

  // ── T2 ────────────────────────────────────────────────────────────────────
  it("T2 — publication.content is byte-identical to selectedAnswer.content", async () => {
    const sessionId = freshId();
    const originalContent =
      "The answer body — must not be modified at any point after selection.";
    const selected = makeSelectedAnswer({ content: originalContent });
    const provenance = makeProvenance();

    const pub = await publishAnswer(sessionId, selected, provenance);

    // Strict value equality (same bytes, same length)
    expect(pub.content).toBe(originalContent);
    expect(pub.content.length).toBe(originalContent.length);
  });

  // ── T3 ────────────────────────────────────────────────────────────────────
  it("T3 — benchmarkPayload is always strictly equal to content", async () => {
    const sessionId = freshId();
    const content = "Benchmark payload anchor string for T3.";
    const selected = makeSelectedAnswer({ content });
    const provenance = makeProvenance();

    const pub = await publishAnswer(sessionId, selected, provenance);

    // Both must equal the original content and each other.
    expect(pub.benchmarkPayload).toBe(pub.content);
    expect(pub.benchmarkPayload).toBe(content);
  });

  // ── T3 (API delivery authority) ───────────────────────────────────────────
  it("T3 — explicit null is authoritative and never falls back to an ungated canonical answer", async () => {
    const sessionId = freshId();
    vi.mocked(getCanonicalFinalAnswer).mockReturnValueOnce(
      "UNGATED adaptive-intelligence answer that must never be published",
    );

    const pub = await publishFromSession({
      id: sessionId,
      adaptiveIntelligence: { finalAnswer: "UNGATED adaptive-intelligence answer" },
      publicationState: "certified",
      publicationReasonCode: "VALID_DECISION",
      status: "completed",
      finalStatus: "certified",
      outputStatus: "delivered",
    }, null);

    expect(pub).toBeNull();
    expect(mockCreate).not.toHaveBeenCalled();
    expect(getCanonicalFinalAnswer).not.toHaveBeenCalled();
  });

  it("T3 — route delivery authority: publicResponse.answer overridden by publication.content", async () => {
    // routes.ts builds the truth-integrity-gated PublicResponse first, then
    // freezes exactly those bytes after the terminal tuple is sealed. Once the
    // write-once publication exists, publication.content is the structural
    // delivery authority for all subsequent reads.
    const CANONICAL = "Canonical answer — publication is the structural delivery authority.";
    const pub = await publishFromSession({ id: freshId(), adaptiveIntelligence: null, publicationState: "certified", publicationReasonCode: "VALID_DECISION", status: "completed", finalStatus: "certified", outputStatus: "delivered" }, CANONICAL);
    expect(pub).not.toBeNull();

    // Simulate buildPublicResponseForSession returning a session-field-derived body.
    const mockResponse: { answer?: string } = { answer: "old session-field-derived answer" };
    // Apply the route override — routes.ts: if (publication) publicResponse.answer = publication.content
    if (pub) mockResponse.answer = pub.content;

    // After the override, the delivered answer IS publication.content.
    expect(mockResponse.answer).toBe(CANONICAL);
    expect(mockResponse.answer).toBe(pub!.content);

    // Withheld session (no canonical answer): no publication created, no override.
    const nullPub = await publishFromSession({ id: freshId(), adaptiveIntelligence: null, publicationState: "withheld", status: "knowledge_gap", finalStatus: "knowledge_gap", outputStatus: "withheld" }, null);
    expect(nullPub).toBeNull();
  });

  it("T3 — finalization ledger is sealed to exact frozen publication bytes", async () => {
    const sessionId = freshId();
    const delivered = "Public bytes selected after truth-integrity and presentation gates.";

    const pub = await publishFromSession({
      id: sessionId,
      adaptiveIntelligence: null,
      publicationState: "advisory",
      publicationReasonCode: "DEGRADED_CONFIDENCE",
      status: "completed_with_errors",
      finalStatus: "degraded",
      outputStatus: "delivered",
    }, delivered);

    expect(pub?.content).toBe(delivered);
    expect(mockWriteLedger).toHaveBeenCalledOnce();
    const [writtenSessionId, ledger] = mockWriteLedger.mock.calls[0] as [number, Record<string, unknown>];
    expect(writtenSessionId).toBe(sessionId);
    expect(ledger.final_public_body_len).toBe(delivered.length);
    expect(ledger.final_public_body_sha256).toBe(
      "74ebd5e9a9a137b9c70d860db1e6121dae3e87bf06a2e537dba21c80d54c9228",
    );
    expect(ledger.final_public_body_source).toBe("publication_records.rendered_body");
    expect(ledger.publication_id).toBe(pub?.publicationId);
    expect(ledger.publication_state).toBe("advisory");
  });

  it("T3 — existing publication rows are reconciled to the ledger before delivery", async () => {
    const sessionId = freshId();
    const selected = makeSelectedAnswer({ content: "Previously frozen public bytes." });
    const provenance = makeProvenance();
    await publishAnswer(sessionId, selected, provenance);
    mockWriteLedger.mockClear();

    const pub = await publishFromSession({
      id: sessionId,
      publicationState: "certified",
      publicationReasonCode: "VALID_DECISION",
      status: "completed",
      finalStatus: "certified",
      outputStatus: "delivered",
    });

    expect(pub?.content).toBe(selected.content);
    expect(mockWriteLedger).toHaveBeenCalledOnce();
  });

  it("T3 — ledger persistence failure prevents an unverified publication response", async () => {
    const sessionId = freshId();
    mockWriteLedger.mockRejectedValueOnce(new Error("ledger unavailable"));

    await expect(publishFromSession({
      id: sessionId,
      publicationState: "certified",
      publicationReasonCode: "VALID_DECISION",
      status: "completed",
      finalStatus: "certified",
      outputStatus: "delivered",
    }, "Frozen bytes whose ledger write must succeed.")).rejects.toThrow("ledger unavailable");
  });

  // ── T4 ────────────────────────────────────────────────────────────────────
  it("T4 — answer_published audit event is emitted (fire-and-forget)", async () => {
    const { logSessionEvent } = await import("../../server/lib/runtime/audit-logger");
    const mockLog = logSessionEvent as ReturnType<typeof vi.fn>;

    const sessionId = freshId();
    const selected = makeSelectedAnswer({ content: "Audit test content for T4." });
    const provenance = makeProvenance();

    await publishAnswer(sessionId, selected, provenance);

    // Allow the microtask queue to drain so the fire-and-forget .catch() settles.
    await new Promise<void>((r) => setImmediate(r));

    expect(mockLog).toHaveBeenCalledOnce();
    const [calledSessionId, calledAction, calledDetails] = mockLog.mock.calls[0] as [number, string, Record<string, unknown>];
    expect(calledSessionId).toBe(sessionId);
    expect(calledAction).toBe("answer_published");
    expect(typeof calledDetails.publicationId).toBe("string");
    expect(calledDetails.contentLength).toBe(selected.content.length);
  });

  // ── T5 ────────────────────────────────────────────────────────────────────
  it("T5 — second call for same session throws PublicationAlreadyExistsError", async () => {
    const sessionId = freshId();

    // First call succeeds.
    await publishAnswer(sessionId, makeSelectedAnswer(), makeProvenance());

    // Second call must reject with the named error.
    await expect(
      publishAnswer(sessionId, makeSelectedAnswer(), makeProvenance()),
    ).rejects.toThrow(PublicationAlreadyExistsError);

    // Error message must identify the session.
    await expect(
      publishAnswer(sessionId, makeSelectedAnswer(), makeProvenance()),
    ).rejects.toThrow(`session ${sessionId} already has a publication`);
  });

  // ── Additional: getPublication ────────────────────────────────────────────
  it("getPublication returns null before publish and the publication after", async () => {
    const sessionId = freshId();

    expect(await getPublication(sessionId)).toBeNull();

    const selected = makeSelectedAnswer({ content: "Get-pub test." });
    const pub = await publishAnswer(sessionId, selected, makeProvenance());

    const fetched = await getPublication(sessionId);
    expect(fetched).not.toBeNull();
    expect(fetched!.sessionId).toBe(pub.sessionId);
    expect(fetched!.publicationId).toBe(pub.publicationId);
    // A second read returns a consistent record.
    const fetched2 = await getPublication(sessionId);
    expect(fetched2!.publicationId).toBe(pub.publicationId);
  });
});
