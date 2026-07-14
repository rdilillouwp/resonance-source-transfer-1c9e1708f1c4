// ── Task #2386 — Publication Object ──────────────────────────────────────────
//
// Single canonical "what was delivered" record for a session.
//
// PUBLIC API
// ──────────
//   publishAnswer(sessionId, selectedAnswer, provenance) → SessionPublication
//     Write-once.  Throws PublicationAlreadyExistsError on a second call for
//     the same sessionId.  Emits "answer_published" audit event (fire-and-
//     forget).
//
//   getPublication(sessionId) → SessionPublication | null
//     Read-only accessor.  Returns null when publishAnswer has never been
//     called for this session.
//
//   publishFromSession(session) → SessionPublication | null
//     Lazy helper: returns the existing publication or constructs one from
//     the session's canonical final answer.  Safe to call multiple times.
//     Returns null when no canonical final answer is available.
//
// INVARIANTS
// ──────────
//   • publication.content === selectedAnswer.content   (no modification)
//   • publication.benchmarkPayload === publication.content
//   • Write-once per session

import { randomUUID } from "crypto";
import type {
  SelectedAnswer,
  AnswerProvenance,
  SessionPublication,
  ArtifactGraph,
} from "./types";
import { logSessionEvent } from "./audit-logger";
import { getCanonicalFinalAnswer } from "@shared/v2-output-authority";

// ── In-process store ──────────────────────────────────────────────────────────
// Write-once per session (key = sessionId).  Capped at MAX_PUBLICATION_STORE_ENTRIES
// to prevent unbounded memory growth; oldest entry is evicted when at capacity.
//
// KNOWN LIMITATION: write-once is enforced only within a single process lifetime.
// After process restart or Map eviction the same session may be re-published.
// Durable write-once requires a DB-backed column (e.g. sessions.publication_content)
// with a unique constraint — deferred because it requires a migration task outside
// this module's current ownership scope.
const MAX_PUBLICATION_STORE_ENTRIES = 10_000;
const _publicationStore = new Map<number, SessionPublication>();

/**
 * Creates and stores the canonical `SessionPublication` for a session.
 *
 * Invariants enforced:
 *   1. Write-once per session.  Throws `PublicationAlreadyExistsError` if
 *      called a second time for the same `sessionId`.
 *   2. `publication.content === selectedAnswer.content` — content is stored
 *      verbatim; no downstream transformation is applied here.
 *   3. `publication.benchmarkPayload === publication.content`.
 *
 * Emits an `answer_published` audit event (fire-and-forget; never throws on
 * audit failure — a warn is logged instead).
 */
export function publishAnswer(
  sessionId: number,
  selectedAnswer: SelectedAnswer,
  provenance: AnswerProvenance,
): SessionPublication {
  if (_publicationStore.has(sessionId)) {
    throw new PublicationAlreadyExistsError(sessionId);
  }

  // Evict oldest entry when store is at capacity (prevents unbounded growth).
  if (_publicationStore.size >= MAX_PUBLICATION_STORE_ENTRIES) {
    const oldestKey = _publicationStore.keys().next().value;
    if (oldestKey !== undefined) _publicationStore.delete(oldestKey);
  }

  const publication: SessionPublication = {
    publicationId: randomUUID(),
    sessionId,
    answerId: selectedAnswer.artifactId,
    content: selectedAnswer.content,
    provenance,
    deliveredAt: new Date().toISOString(),
    benchmarkPayload: selectedAnswer.content,
  };

  _publicationStore.set(sessionId, publication);

  // Fire-and-forget: emit audit event — must not throw or block the caller.
  logSessionEvent(sessionId, "answer_published", {
    publicationId: publication.publicationId,
    answerId: publication.answerId,
    contentLength: publication.content.length,
    selectionReason: provenance.selectionReason,
    artifactLineage: provenance.artifactLineage,
  }).catch((err: unknown) => {
    console.warn(
      `[PUBLICATION] answer_published audit emit failed (non-fatal) for session ${sessionId}:`,
      err instanceof Error ? err.message : String(err),
    );
  });

  return publication;
}

/**
 * Returns the `SessionPublication` for `sessionId`, or `null` if
 * `publishAnswer()` has not been called for it yet.
 */
export function getPublication(sessionId: number): SessionPublication | null {
  return _publicationStore.get(sessionId) ?? null;
}

/**
 * Lazy publication helper.
 *
 * Returns the existing publication when one has already been created.
 * Otherwise constructs and stores a new one.
 *
 * PRIMARY USAGE (routes.ts): call WITHOUT `deliveredContent` BEFORE building
 * the `publicResponse` object.  Publication is derived from
 * `getCanonicalFinalAnswer(ai)`.  After `publicResponse` is built, the route
 * overrides its answer field:
 *   `if (publication) publicResponse.answer = publication.content;`
 * This makes `publication.content` the structural delivery authority — the
 * client receives `publication.content` as the answer body.
 *
 * When `deliveredContent` is provided it is used directly (explicit override;
 * useful for testing and callers that have already resolved the answer).
 *
 * Returns `null` when:
 *   - `deliveredContent` is null/empty (withheld session).
 *   - The session has no canonical final answer.
 *
 * Safe to call multiple times — subsequent calls return the cached publication.
 */
export function publishFromSession(
  session: {
    id: number;
    adaptiveIntelligence?: Record<string, unknown> | null | unknown;
  },
  deliveredContent?: string | null,
): SessionPublication | null {
  const existing = getPublication(session.id);
  if (existing) return existing;

  const ai = (session.adaptiveIntelligence ?? null) as Record<string, unknown> | null;
  // Use the pre-gated delivered content when provided; otherwise fall back to
  // getCanonicalFinalAnswer (legacy code paths that don't have the gated answer).
  const finalAnswer =
    deliveredContent !== undefined && deliveredContent !== null
      ? deliveredContent
      : getCanonicalFinalAnswer(ai);
  if (!finalAnswer || finalAnswer.trim().length === 0) return null;

  // Attempt to locate the selected artifact in the artifact graph for
  // provenance.  Fall back to "legacy_api_publication" when the graph is
  // absent (pre-Task-#2384 sessions) or has no selected/published node.
  let artifactId = "legacy_api_publication";
  let artifactLineage: string[] = ["legacy_api_publication"];

  const graph = ai?.artifactGraph as ArtifactGraph | undefined | null;
  if (graph?.artifacts && Array.isArray(graph.artifacts)) {
    const selected = graph.artifacts.find(
      (a) => a.status === "selected" || a.status === "published",
    );
    if (selected) {
      artifactId = selected.artifactId;
      artifactLineage = [selected.artifactId];
    }
  }

  const syntheticSelected: SelectedAnswer = {
    artifactId,
    content: finalAnswer,
    selectionReason: "only_viable_candidate",
    policy: {
      eligibleStatuses: ["passed"],
      producerPriority: [
        "language_sharpening",
        "synthesis",
        "recovery",
        "phase_output",
        "pre_baked",
      ],
      minContentLength: 10,
    },
    rejectedCandidates: [],
  };

  const provenance: AnswerProvenance = {
    selectedArtifactId: artifactId,
    artifactLineage,
    selectionReason: "only_viable_candidate",
    transformations: [],
  };

  return publishAnswer(session.id, syntheticSelected, provenance);
}

/**
 * Thrown by `publishAnswer()` when called more than once for the same session.
 */
export class PublicationAlreadyExistsError extends Error {
  readonly sessionId: number;
  constructor(sessionId: number) {
    super(
      `publishAnswer: session ${sessionId} already has a publication — write-once invariant violated`,
    );
    this.name = "PublicationAlreadyExistsError";
    this.sessionId = sessionId;
  }
}
