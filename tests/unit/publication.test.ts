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

import { describe, it, expect, vi, beforeEach } from "vitest";
import type {
  SelectedAnswer,
  AnswerProvenance,
} from "../../server/lib/runtime/types";

// Mock audit-logger before importing the module under test so the DB is never
// touched in unit-test context.
vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: vi.fn().mockResolvedValue(undefined),
}));

// Mock v2-output-authority so T3 can control getCanonicalFinalAnswer output
// without requiring a database or real adaptiveIntelligence state.
vi.mock("@shared/v2-output-authority", () => ({
  getCanonicalFinalAnswer: vi.fn().mockReturnValue(null),
}));

// The module must be imported AFTER vi.mock() so the mock is wired before the
// module-level import of logSessionEvent / getCanonicalFinalAnswer runs.
const {
  publishAnswer,
  getPublication,
  publishFromSession,
  PublicationAlreadyExistsError,
} = await import("../../server/lib/runtime/publication");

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

// Each test must use a unique sessionId so the write-once store doesn't bleed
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
  it("T1 — publishAnswer returns SessionPublication with all required fields", () => {
    const sessionId = freshId();
    const selected = makeSelectedAnswer({
      artifactId: "art-t1-01",
      content: "Hello T1 world.",
    });
    const provenance = makeProvenance({
      selectedArtifactId: "art-t1-01",
      artifactLineage: ["art-t1-01"],
    });

    const pub = publishAnswer(sessionId, selected, provenance);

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
  it("T2 — publication.content is byte-identical to selectedAnswer.content", () => {
    const sessionId = freshId();
    const originalContent =
      "The answer body — must not be modified at any point after selection.";
    const selected = makeSelectedAnswer({ content: originalContent });
    const provenance = makeProvenance();

    const pub = publishAnswer(sessionId, selected, provenance);

    // Strict value equality (same bytes, same length)
    expect(pub.content).toBe(originalContent);
    expect(pub.content.length).toBe(originalContent.length);
  });

  // ── T3 ────────────────────────────────────────────────────────────────────
  it("T3 — benchmarkPayload is always strictly equal to content", () => {
    const sessionId = freshId();
    const content = "Benchmark payload anchor string for T3.";
    const selected = makeSelectedAnswer({ content });
    const provenance = makeProvenance();

    const pub = publishAnswer(sessionId, selected, provenance);

    // Both must equal the original content and each other.
    expect(pub.benchmarkPayload).toBe(pub.content);
    expect(pub.benchmarkPayload).toBe(content);
  });

  // ── T3 (API delivery) ─────────────────────────────────────────────────────
  it("T3 (API delivery) — publication.content equals the client-rendered answer body", () => {
    // routes.ts selects the delivered body and passes it as deliveredContent:
    //   const pres = publicResponse.presentation;
    //   const deliveredAnswer = pres != null && pres.resolutionApplied
    //     ? pres.resolvedPublicAnswer : (publicResponse.answer ?? null);
    //   const publication = publishFromSession(session, deliveredAnswer);
    //
    // Case A — normal (no resolution): publication.content === publicResponse.answer.
    const ANSWER = "T3 case-A: the answer field body delivered to the client.";
    const pubA = publishFromSession({ id: freshId(), adaptiveIntelligence: null }, ANSWER);
    expect(pubA).not.toBeNull();
    expect(pubA!.content).toBe(ANSWER);
    expect(pubA!.benchmarkPayload).toBe(ANSWER);

    // Case B — resolution applied: publication.content === presentation.resolvedPublicAnswer.
    const RESOLVED = "T3 case-B: the confidence-resolved body that the client renders.";
    const pubB = publishFromSession({ id: freshId(), adaptiveIntelligence: null }, RESOLVED);
    expect(pubB).not.toBeNull();
    expect(pubB!.content).toBe(RESOLVED);
    expect(pubB!.benchmarkPayload).toBe(RESOLVED);

    // Case C — withheld (null deliveredContent): no publication created.
    expect(publishFromSession({ id: freshId(), adaptiveIntelligence: null }, null)).toBeNull();
  });

  // ── T4 ────────────────────────────────────────────────────────────────────
  it("T4 — answer_published audit event is emitted (fire-and-forget)", async () => {
    const { logSessionEvent } = await import("../../server/lib/runtime/audit-logger");
    const mockLog = logSessionEvent as ReturnType<typeof vi.fn>;

    const sessionId = freshId();
    const selected = makeSelectedAnswer({ content: "Audit test content for T4." });
    const provenance = makeProvenance();

    publishAnswer(sessionId, selected, provenance);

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
  it("T5 — second call for same session throws PublicationAlreadyExistsError", () => {
    const sessionId = freshId();

    // First call succeeds.
    publishAnswer(sessionId, makeSelectedAnswer(), makeProvenance());

    // Second call must throw the named error.
    expect(() =>
      publishAnswer(sessionId, makeSelectedAnswer(), makeProvenance()),
    ).toThrow(PublicationAlreadyExistsError);

    // Error message must identify the session.
    expect(() =>
      publishAnswer(sessionId, makeSelectedAnswer(), makeProvenance()),
    ).toThrow(`session ${sessionId} already has a publication`);
  });

  // ── Additional: getPublication ────────────────────────────────────────────
  it("getPublication returns null before publish and the publication after", () => {
    const sessionId = freshId();

    expect(getPublication(sessionId)).toBeNull();

    const selected = makeSelectedAnswer({ content: "Get-pub test." });
    const pub = publishAnswer(sessionId, selected, makeProvenance());

    expect(getPublication(sessionId)).toBe(pub);
    // A second read returns the same reference (cached store).
    expect(getPublication(sessionId)).toBe(pub);
  });
});
