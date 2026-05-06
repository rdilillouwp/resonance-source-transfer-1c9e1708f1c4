/**
 * Task #1325E / #1337 — Retrieval Module
 *
 * Scores and selects document chunks for a given user prompt and token budget.
 * All retrieval decisions are auditable — no silent fallbacks.
 *
 * Retrieval strategy (per RETRIEVAL_AND_CONTEXT_POLICY.md):
 *   - Ranking: BM25 (Okapi BM25) over the full chunk corpus, with a small
 *     positional-bias tiebreaker preserved from the prior implementation.
 *     BM25 promotes chunks whose query terms are rare across the corpus
 *     (IDF) and appear at a saturation-bounded rate within the chunk (TF),
 *     normalised by chunk length — outperforming simple keyword overlap on
 *     paraphrases and synonym-shifted queries.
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

// ── Tokenisation ──────────────────────────────────────────────────────────────
// Stop words excluded from BM25 computation.
const STOP_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "in", "on", "at", "to", "for",
  "of", "with", "by", "from", "is", "it", "be", "as", "was", "are",
  "were", "been", "have", "has", "had", "not", "that", "this", "its",
  "which", "who", "what", "how", "when", "where", "why", "will", "would",
  "could", "should", "may", "might", "can", "do", "does", "did",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .split(/\s+/)
    .filter(w => w.length > 2 && !STOP_WORDS.has(w));
}

// ── BM25 scoring ──────────────────────────────────────────────────────────────
// Okapi BM25 parameters (industry-standard defaults).
const BM25_K1 = 1.5;   // Term-frequency saturation point
const BM25_B  = 0.75;  // Document-length normalisation factor

/**
 * Score all chunks against the query using BM25.
 *
 * BM25(q, d) = Σ_t [ IDF(t) × (tf(t,d) × (k1+1)) / (tf(t,d) + k1×(1−b+b×|d|/avgdl)) ]
 *
 * IDF(t) = log( (N − df(t) + 0.5) / (df(t) + 0.5) + 1 )   [Robertson-Spärck Jones variant]
 *
 * A small positional bias (decaying over the first 10 chunks) is added as a
 * tiebreaker to preserve the prior behaviour when BM25 scores are equal.
 */
function scoreBM25(
  queryTokens: string[],
  chunkContents: string[],
): number[] {
  const N = chunkContents.length;
  if (N === 0) return [];

  // Tokenise every chunk once.
  const tokenisedChunks = chunkContents.map(tokenize);

  // Document lengths and average document length.
  const docLengths = tokenisedChunks.map(t => t.length);
  const totalLen = docLengths.reduce((sum, l) => sum + l, 0);
  const avgdl = totalLen / N || 1;

  // Document-frequency table: how many chunks contain each term at least once.
  const df: Map<string, number> = new Map();
  for (const tokens of tokenisedChunks) {
    for (const term of new Set(tokens)) {
      df.set(term, (df.get(term) ?? 0) + 1);
    }
  }

  // Per-query-term IDF (Robertson-Spärck Jones variant, always ≥ 0).
  const idf: Map<string, number> = new Map();
  for (const term of new Set(queryTokens)) {
    const termDf = df.get(term) ?? 0;
    idf.set(term, Math.log((N - termDf + 0.5) / (termDf + 0.5) + 1));
  }

  // Score each chunk.
  return tokenisedChunks.map((tokens, chunkIdx) => {
    // Term-frequency map for this chunk.
    const tf: Map<string, number> = new Map();
    for (const t of tokens) {
      tf.set(t, (tf.get(t) ?? 0) + 1);
    }

    const dl = docLengths[chunkIdx];
    const lenNorm = 1 - BM25_B + BM25_B * (dl / avgdl);

    let bm25 = 0;
    for (const term of queryTokens) {
      const termTf = tf.get(term) ?? 0;
      if (termTf === 0) continue;
      const termIdf = idf.get(term) ?? 0;
      const tfComponent = (termTf * (BM25_K1 + 1)) / (termTf + BM25_K1 * lenNorm);
      bm25 += termIdf * tfComponent;
    }

    // Positional bias: earlier chunks get a small bonus as a tiebreaker.
    // chunkIndex 0 → +0.05, chunkIndex 9 → +0.005, chunkIndex ≥ 10 → 0
    // Scaled down (÷10) relative to the old implementation so BM25 dominates.
    const positionalBias = chunkIdx < 10 ? Math.max(0, 0.05 - chunkIdx * 0.005) : 0;

    return bm25 + positionalBias;
  });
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
  selectionStrategy: "bm25";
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
 * @param userPrompt        The user's original question (unchanged).
 * @param sourceDocumentId  The `source_documents.id` row.
 * @param provider          Provider name for context-window budget selection.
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
    const queryTokens = tokenize(userPrompt);

    // Score every chunk with BM25.
    const chunkContents = rawChunks.map(c => c.content);
    const scores = scoreBM25(queryTokens, chunkContents);

    const scored = rawChunks.map((chunk, i) => ({ chunk, score: scores[i] }));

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
      selectionStrategy: "bm25",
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
