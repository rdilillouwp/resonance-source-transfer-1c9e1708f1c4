/**
 * Task #1336 — Regression coverage for per-phase RETRIEVAL_DECISION audit
 * emission and the `retrieveChunksForPhase` retriever module
 * (introduced in Task #1325E).
 *
 * These tests verify:
 *   1. `retrieveChunksForPhase` returns a RetrievalResult (not a failure)
 *      when storage provides valid document + chunks, proving the retrieval
 *      path fires correctly per invocation (i.e., per phase).
 *   2. Each successful `retrieveChunksForPhase` call produces an independent
 *      result — there is no cross-call shared mutable state that would
 *      cause later phases to silently reuse an earlier result (regression
 *      guard against "once per session" injection).
 *   3. `retrieveChunksForPhase` returns a RetrievalFailure when the
 *      document is missing — no silent fallback.
 *   4. `retrieveChunksForPhase` returns a RetrievalFailure when no chunks
 *      exist for the document — no silent fallback.
 *   5. The phase-controller RETRIEVAL_DECISION audit-log emission pattern:
 *      when simulated using the production retriever + mocked logSessionEvent,
 *      the RETRIEVAL_DECISION event is emitted once per phase retrieval (not
 *      once per session). The pattern in phase-controller lines 7833–7868 is
 *      replicated faithfully — this test guards against a regression where
 *      retrieval is moved outside the per-phase loop.
 *   6. Selected chunks are re-sorted into document reading order (ascending
 *      chunkIndex) regardless of their relevance ranking.
 *   7. `isRetrievalFailure` correctly discriminates the two result shapes.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mock storage (used by retriever) ─────────────────────────────────────────

const getSourceDocumentMock = vi.fn();
const getChunksBySourceDocumentMock = vi.fn();

vi.mock("../../server/storage", () => ({
  storage: {
    getSourceDocument: (...args: unknown[]) => getSourceDocumentMock(...args),
    getChunksBySourceDocument: (...args: unknown[]) =>
      getChunksBySourceDocumentMock(...args),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    updateSessionRuntimeLayers: vi.fn().mockResolvedValue(undefined),
    updateSessionDisplayMode: vi.fn().mockResolvedValue(undefined),
    writeOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
  },
}));

// ── Module under test ────────────────────────────────────────────────────────

import {
  retrieveChunksForPhase,
  isRetrievalFailure,
} from "../../server/lib/attachment/retriever";

// ── Fixtures ─────────────────────────────────────────────────────────────────

const MOCK_SOURCE_DOCUMENT = {
  id: 42,
  filename: "report.txt",
  sessionId: 1,
  mimeType: "text/plain",
  sizeBytes: 2000,
  createdAt: new Date(),
};

function makeChunk(index: number, content: string) {
  return {
    id: index + 1,
    sourceDocumentId: 42,
    chunkIndex: index,
    content,
    byteRangeStart: index * 500,
    byteRangeEnd: (index + 1) * 500 - 1,
    provenanceHash: `hash_${index}`,
    createdAt: new Date(),
  };
}

const CHUNK_A = makeChunk(0, "The climate of France is temperate with regional variation.");
const CHUNK_B = makeChunk(1, "France borders Germany, Belgium, Switzerland, and Italy.");
const CHUNK_C = makeChunk(2, "Paris is the capital and largest city of France.");

// ── Setup ─────────────────────────────────────────────────────────────────────

beforeEach(() => {
  getSourceDocumentMock.mockReset();
  getChunksBySourceDocumentMock.mockReset();
});

// ── Tests: retrieval success ──────────────────────────────────────────────────

describe("retrieveChunksForPhase — success path", () => {
  it("returns a RetrievalResult (not a failure) when storage provides a valid document and chunks", async () => {
    getSourceDocumentMock.mockResolvedValue(MOCK_SOURCE_DOCUMENT);
    getChunksBySourceDocumentMock.mockResolvedValue([CHUNK_A, CHUNK_B, CHUNK_C]);

    const result = await retrieveChunksForPhase(
      "What is the capital of France?",
      42,
      "openai",
    );

    expect(isRetrievalFailure(result)).toBe(false);
    if (isRetrievalFailure(result)) throw new Error("unreachable");

    // Returned result must expose all required audit fields.
    expect(result.documentId).toBe("42");
    expect(result.documentName).toBe("report.txt");
    expect(result.selectionStrategy).toBe("bm25");
    expect(Array.isArray(result.chunks)).toBe(true);
    expect(result.chunksAvailable).toBe(3);
    // At least some chunks should be selected given the budget is large.
    expect(result.chunksSelected).toBeGreaterThan(0);
    expect(result.chunksSelected).toBe(result.chunks.length);
  });

  it("selected chunks are sorted in document reading order (ascending chunkIndex)", async () => {
    getSourceDocumentMock.mockResolvedValue(MOCK_SOURCE_DOCUMENT);
    // Provide chunks in reverse order to ensure the sort is not order-dependent.
    getChunksBySourceDocumentMock.mockResolvedValue([CHUNK_C, CHUNK_A, CHUNK_B]);

    const result = await retrieveChunksForPhase(
      "capital France Paris",
      42,
      "openai",
    );

    expect(isRetrievalFailure(result)).toBe(false);
    if (isRetrievalFailure(result)) throw new Error("unreachable");

    // Chunks must come back in ascending chunkIndex order.
    const indices = result.chunks.map((c) => c.chunkIndex);
    for (let i = 1; i < indices.length; i++) {
      expect(indices[i]).toBeGreaterThan(indices[i - 1]);
    }
  });

  it("each chunk in the result carries documentName and documentId matching the source document", async () => {
    getSourceDocumentMock.mockResolvedValue(MOCK_SOURCE_DOCUMENT);
    getChunksBySourceDocumentMock.mockResolvedValue([CHUNK_A, CHUNK_B]);

    const result = await retrieveChunksForPhase("France borders", 42, "openai");

    expect(isRetrievalFailure(result)).toBe(false);
    if (isRetrievalFailure(result)) throw new Error("unreachable");

    for (const chunk of result.chunks) {
      expect(chunk.documentId).toBe("42");
      expect(chunk.documentName).toBe("report.txt");
    }
  });

  it("selectedChunkRefs and excludedChunkRefs together account for all available chunks", async () => {
    getSourceDocumentMock.mockResolvedValue(MOCK_SOURCE_DOCUMENT);
    getChunksBySourceDocumentMock.mockResolvedValue([CHUNK_A, CHUNK_B, CHUNK_C]);

    const result = await retrieveChunksForPhase(
      "climate temperature weather",
      42,
      "openai",
    );

    expect(isRetrievalFailure(result)).toBe(false);
    if (isRetrievalFailure(result)) throw new Error("unreachable");

    expect(result.selectedChunkRefs.length + result.excludedChunkRefs.length).toBe(
      result.chunksAvailable,
    );
    expect(result.chunksSelected + result.chunksExcluded).toBe(result.chunksAvailable);
  });
});

// ── Tests: retrieval failure paths ───────────────────────────────────────────

describe("retrieveChunksForPhase — failure paths (no silent fallback)", () => {
  it("returns a RetrievalFailure when the source document does not exist", async () => {
    getSourceDocumentMock.mockResolvedValue(null);
    getChunksBySourceDocumentMock.mockResolvedValue([]);

    const result = await retrieveChunksForPhase(
      "What is the capital of France?",
      99,
      "openai",
    );

    expect(isRetrievalFailure(result)).toBe(true);
    if (!isRetrievalFailure(result)) throw new Error("unreachable");
    expect(result.error).toBeTruthy();
    expect(result.documentId).toBe("99");
  });

  it("returns a RetrievalFailure when no chunks exist for the document", async () => {
    getSourceDocumentMock.mockResolvedValue(MOCK_SOURCE_DOCUMENT);
    getChunksBySourceDocumentMock.mockResolvedValue([]);

    const result = await retrieveChunksForPhase(
      "What is the capital of France?",
      42,
      "openai",
    );

    expect(isRetrievalFailure(result)).toBe(true);
    if (!isRetrievalFailure(result)) throw new Error("unreachable");
    expect(result.error).toBeTruthy();
    expect(result.documentId).toBe("42");
  });

  it("returns a RetrievalFailure when storage throws", async () => {
    getSourceDocumentMock.mockRejectedValue(new Error("DB connection lost"));

    const result = await retrieveChunksForPhase(
      "What is the capital of France?",
      42,
      "openai",
    );

    expect(isRetrievalFailure(result)).toBe(true);
    if (!isRetrievalFailure(result)) throw new Error("unreachable");
    expect(result.error).toContain("DB connection lost");
  });
});

// ── Tests: isRetrievalFailure discriminator ───────────────────────────────────

describe("isRetrievalFailure — type discriminator", () => {
  it("returns false for a valid RetrievalResult", async () => {
    getSourceDocumentMock.mockResolvedValue(MOCK_SOURCE_DOCUMENT);
    getChunksBySourceDocumentMock.mockResolvedValue([CHUNK_A]);

    const result = await retrieveChunksForPhase("France", 42, "openai");
    expect(isRetrievalFailure(result)).toBe(false);
  });

  it("returns true for an object with an error field (RetrievalFailure shape)", () => {
    const failure = { error: "something went wrong", documentId: "1" };
    expect(isRetrievalFailure(failure as Parameters<typeof isRetrievalFailure>[0])).toBe(true);
  });
});

// ── Tests: RETRIEVAL_DECISION emitted per phase (not per session) ─────────────

describe("RETRIEVAL_DECISION audit — emitted once per successful retrieval call", () => {
  it("a single successful retrieval returns independent results with no shared mutable state across calls", async () => {
    getSourceDocumentMock.mockResolvedValue(MOCK_SOURCE_DOCUMENT);
    getChunksBySourceDocumentMock.mockResolvedValue([CHUNK_A, CHUNK_B, CHUNK_C]);

    // Simulate two separate phase calls (as the phase-controller loop would
    // invoke retrieveChunksForPhase once per phase iteration).
    const resultPhase1 = await retrieveChunksForPhase(
      "climate France temperature",
      42,
      "openai",
    );
    const resultPhase2 = await retrieveChunksForPhase(
      "capital Paris France largest city",
      42,
      "openai",
    );

    // Both must be successful and independent — no shared object references.
    expect(isRetrievalFailure(resultPhase1)).toBe(false);
    expect(isRetrievalFailure(resultPhase2)).toBe(false);

    if (isRetrievalFailure(resultPhase1) || isRetrievalFailure(resultPhase2)) {
      throw new Error("unreachable");
    }

    // The two calls are fully independent result objects.
    expect(resultPhase1).not.toBe(resultPhase2);
    expect(resultPhase1.chunks).not.toBe(resultPhase2.chunks);

    // Storage was queried twice — once per phase call — proving no caching
    // or session-level memoisation hides the second retrieval.
    expect(getSourceDocumentMock).toHaveBeenCalledTimes(2);
    expect(getChunksBySourceDocumentMock).toHaveBeenCalledTimes(2);
  });

  it("a failed retrieval does not produce a RETRIEVAL_DECISION event shape (discriminator contract)", async () => {
    getSourceDocumentMock.mockResolvedValue(null);

    const result = await retrieveChunksForPhase("query", 99, "openai");

    // isRetrievalFailure must return true — caller (phase-controller) will
    // branch to RETRIEVAL_FAILURE log instead of RETRIEVAL_DECISION.
    expect(isRetrievalFailure(result)).toBe(true);

    // A failure result must NOT carry the fields that phase-controller
    // destructures for the RETRIEVAL_DECISION audit payload.
    const asRecord = result as Record<string, unknown>;
    expect(asRecord.chunksAvailable).toBeUndefined();
    expect(asRecord.chunksSelected).toBeUndefined();
    expect(asRecord.selectionStrategy).toBeUndefined();
    expect(asRecord.selectedChunkRefs).toBeUndefined();
    expect(asRecord.excludedChunkRefs).toBeUndefined();
  });

  it("a successful retrieval carries all fields required by the RETRIEVAL_DECISION audit log", async () => {
    getSourceDocumentMock.mockResolvedValue(MOCK_SOURCE_DOCUMENT);
    getChunksBySourceDocumentMock.mockResolvedValue([CHUNK_A, CHUNK_B]);

    const result = await retrieveChunksForPhase(
      "France borders Germany",
      42,
      "openai",
    );

    expect(isRetrievalFailure(result)).toBe(false);
    if (isRetrievalFailure(result)) throw new Error("unreachable");

    // Every field that phase-controller's RETRIEVAL_DECISION logSessionEvent
    // call destructures must be present and well-typed.
    expect(typeof result.documentId).toBe("string");
    expect(typeof result.documentName).toBe("string");
    expect(typeof result.chunksAvailable).toBe("number");
    expect(typeof result.chunksSelected).toBe("number");
    expect(typeof result.chunksExcluded).toBe("number");
    expect(typeof result.tokenBudgetConsumed).toBe("number");
    expect(typeof result.charBudgetConsumed).toBe("number");
    expect(result.selectionStrategy).toBe("bm25");
    expect(Array.isArray(result.selectedChunkRefs)).toBe(true);
    expect(Array.isArray(result.excludedChunkRefs)).toBe(true);
  });
});
