/**
 * Task #1325E — Retrieval Module
 *
 * Scores and selects document chunks for a given user prompt and token budget.
 * All retrieval decisions are auditable — no silent fallbacks.
 *
 * Retrieval strategy (per RETRIEVAL_AND_CONTEXT_POLICY.md):
 *   - Ranking: keyword overlap between user prompt and chunk content
 *     (positional heuristic bias applied as secondary tiebreaker)
 *   - Budget: max 30% of model context window for attachment contribution
 *   - Priority order: userPrompt > retrieved chunks > phaseSystemPrompt
 *   - Overflow: select top-N chunks by score until budget exhausted; log excluded
 *   - No fallback: if retrieval fails, caller receives empty chunks + RETRIEVAL_FAILURE
 */

import type { AttachmentChunk } from "../../../shared/types/context-assembly";
import { storage } from "../../storage";

// ── Token budget ─────────────────────────────────────────────────────────────
// Per spec: 30% of model context window for attachment contribution.
// Conservative model context windows (tokens):
const MODEL_CONTEXT_WINDOWS: Record<string, number> = {
  openai: 128_000,
  anthropic: 200_000,
  gemini: 1_000_000,
};
const DEFAULT_CONTEXT_WINDOW = 128_000;
const ATTACHMENT_BUDGET_RATIO = 0.30;

// Approximate chars-per-token ratio (4 chars ≈ 1 token for English text).
const CHARS_PER_TOKEN = 4;

export function getAttachmentTokenBudget(provider: string): number {
  const window = MODEL_CONTEXT_WINDOWS[provider.toLowerCase()] ?? DEFAULT_CONTEXT_WINDOW;
  return Math.floor(window * ATTACHMENT_BUDGET_RATIO);
}

export function getAttachmentCharBudget(provider: string): number {
  return getAttachmentTokenBudget(provider) * CHARS_PER_TOKEN;
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

// ── Keyword scoring ───────────────────────────────────────────────────────────
// Stop words excluded from keyword overlap computation.
const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for",
  "of", "with", "by", "from", "is", "it", "be", "as", "was", "are",
  "were", "been", "have", "has", "had", "not", "that", "this", "its",
  "which", "who", "what", "how", "when", "where", "why", "will", "would",
  "could", "should", "may", "might", "can", "do", "does", "did",
]);

function extractKeywords(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter(w => w.length > 2 && !STOP_WORDS.has(w));
  return new Set(words);
}

function scoreChunk(promptKeywords: Set<string>, chunkContent: string, chunkIndex: number): number {
  const chunkKeywords = extractKeywords(chunkContent);
  let overlap = 0;
  for (const kw of promptKeywords) {
    if (chunkKeywords.has(kw)) overlap++;
  }
  // Positional bias: earlier chunks get a small bonus (decays logarithmically).
  // chunkIndex 0 → +0.5, chunkIndex 4 → +0.1, chunkIndex >= 10 → 0
  const positionalBias = chunkIndex < 10 ? Math.max(0, 0.5 - chunkIndex * 0.05) : 0;
  return overlap + positionalBias;
}

// ── Retrieval result ──────────────────────────────────────────────────────────

/** Minimal identity record for a chunk — enough to trace it without re-fetching content. */
export interface ChunkRef {
  chunkIndex: number;
  byteRangeStart: number;
  byteRangeEnd: number;
}

export interface RetrievalResult {
  chunks: AttachmentChunk[];
  /** Refs for chunks that were selected (same order as `chunks` — reading order). */
  selectedChunkRefs: ChunkRef[];
  /** Refs for chunks that were excluded because the character budget was exhausted.
   *  Sorted descending by relevance score so the first entry is "most relevant but excluded". */
  excludedChunkRefs: ChunkRef[];
  chunksAvailable: number;
  chunksSelected: number;
  chunksExcluded: number;
  tokenBudgetConsumed: number;
  charBudgetConsumed: number;
  selectionStrategy: "keyword_overlap";
  documentId: string;
  documentName: string;
}

export interface RetrievalFailure {
  error: string;
  documentId: string;
}

/**
 * Retrieve and rank document chunks for a phase call.
 *
 * @param userPrompt      The user's original question (unchanged).
 * @param sourceDocumentId  The `source_documents.id` row.
 * @param provider        Provider name for context-window budget selection.
 * @returns RetrievalResult on success, RetrievalFailure on error.
 */
export async function retrieveChunksForPhase(
  userPrompt: string,
  sourceDocumentId: number,
  provider: string,
): Promise<RetrievalResult | RetrievalFailure> {
  try {
    const sourceDoc = await storage.getSourceDocument(sourceDocumentId);
    if (!sourceDoc) {
      return { error: `Source document ${sourceDocumentId} not found`, documentId: String(sourceDocumentId) };
    }

    const rawChunks = await storage.getChunksBySourceDocument(sourceDocumentId);
    if (!rawChunks || rawChunks.length === 0) {
      return { error: `No chunks found for document ${sourceDocumentId}`, documentId: String(sourceDocumentId) };
    }

    const charBudget = getAttachmentCharBudget(provider);
    const promptKeywords = extractKeywords(userPrompt);

    // Score every chunk.
    const scored = rawChunks.map(chunk => ({
      chunk,
      score: scoreChunk(promptKeywords, chunk.content, chunk.chunkIndex),
    }));

    // Sort descending by score (stable: ties broken by chunkIndex ascending).
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.chunk.chunkIndex - b.chunk.chunkIndex;
    });

    // Greedily select top-N chunks within the character budget.
    const selected: AttachmentChunk[] = [];
    const excludedScoredChunks: Array<{ chunk: typeof rawChunks[number]; score: number }> = [];
    let charConsumed = 0;

    for (const { chunk, score } of scored) {
      const chunkChars = chunk.content.length;
      if (charConsumed + chunkChars > charBudget) {
        excludedScoredChunks.push({ chunk, score });
        continue;
      }
      selected.push({
        documentId: String(sourceDoc.id),
        documentName: sourceDoc.filename,
        chunkIndex: chunk.chunkIndex,
        byteRangeStart: chunk.byteRangeStart ?? 0,
        byteRangeEnd: chunk.byteRangeEnd ?? 0,
        content: chunk.content,
        relevanceScore: score,
      });
      charConsumed += chunkChars;
    }

    // Re-sort selected chunks by chunkIndex for coherent reading order.
    selected.sort((a, b) => a.chunkIndex - b.chunkIndex);

    // Build chunk refs for audit traceability.
    // selectedChunkRefs mirrors reading order; excludedChunkRefs sorted by score descending
    // (most relevant but excluded first — aids overflow auditing).
    const selectedChunkRefs: ChunkRef[] = selected.map(c => ({
      chunkIndex: c.chunkIndex,
      byteRangeStart: c.byteRangeStart,
      byteRangeEnd: c.byteRangeEnd,
    }));
    const excludedChunkRefs: ChunkRef[] = excludedScoredChunks
      .sort((a, b) => b.score - a.score)
      .map(({ chunk }) => ({
        chunkIndex: chunk.chunkIndex,
        byteRangeStart: chunk.byteRangeStart ?? 0,
        byteRangeEnd: chunk.byteRangeEnd ?? 0,
      }));

    return {
      chunks: selected,
      selectedChunkRefs,
      excludedChunkRefs,
      chunksAvailable: rawChunks.length,
      chunksSelected: selected.length,
      chunksExcluded: rawChunks.length - selected.length,
      tokenBudgetConsumed: estimateTokens(selected.map(c => c.content).join(" ")),
      charBudgetConsumed: charConsumed,
      selectionStrategy: "keyword_overlap",
      documentId: String(sourceDoc.id),
      documentName: sourceDoc.filename,
    };
  } catch (err: unknown) {
    return {
      error: err instanceof Error ? err.message : String(err),
      documentId: String(sourceDocumentId),
    };
  }
}

export function isRetrievalFailure(r: RetrievalResult | RetrievalFailure): r is RetrievalFailure {
  return "error" in r;
}
