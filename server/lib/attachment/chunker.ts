/**
 * Task #1325D — Deterministic Chunking Module
 *
 * Splits extracted document text into fixed-size chunks with a defined overlap
 * window. All parameters match the ATTACHMENT_PIPELINE_SPEC.md §2 values exactly.
 * No randomness — given the same input the same chunk boundaries are always produced.
 *
 * Byte range semantics: byteRangeStart/End are UTF-8 byte offsets into the
 * original extracted text, computed via Buffer.byteLength so provenance is
 * accurate for non-ASCII content.
 */

// Spec §2.1 — Target chunk size: ~2,000 tokens (~8,000 chars at 4 chars/token)
export const CHUNK_SIZE_CHARS = 8_000;

// Spec §2.2 — Overlap window: ~200 tokens (~800 chars)
export const OVERLAP_CHARS = 800;

// Spec §2.3 — Maximum chunks per attachment
export const MAX_CHUNKS_PER_DOCUMENT = 500;

export interface DocumentChunkDraft {
  chunkIndex: number;
  content: string;
  charCount: number;
  byteRangeStart: number;
  byteRangeEnd: number;
}

export interface ChunkingResult {
  chunks: DocumentChunkDraft[];
  wasTruncated: boolean;
  totalChunksIfUnlimited: number;
  charsDiscarded: number;
}

/**
 * Segment `text` into deterministic, overlapping chunks.
 *
 * Algorithm:
 *   - Slide a window of CHUNK_SIZE_CHARS across the text.
 *   - Each successive chunk starts `stride` characters after the previous
 *     chunk's start (stride = CHUNK_SIZE_CHARS - OVERLAP_CHARS = 7,200).
 *   - When MAX_CHUNKS_PER_DOCUMENT is hit, materialisation stops and
 *     `wasTruncated = true`.  The caller is responsible for emitting the
 *     ATTACHMENT_TRUNCATION audit event.
 *
 * Byte ranges: UTF-8 byte offsets accumulated incrementally to avoid O(n²)
 * re-scanning. For each chunk, byteRangeStart is the cumulative byte count
 * up to startChar, and byteRangeEnd = byteRangeStart + chunk byte length.
 *
 * @param text  The extracted document text (post-extraction, pre-chunking,
 *              pre-truncation — chunking runs on the full extracted text).
 */
export function chunkDocument(text: string): ChunkingResult {
  const stride = CHUNK_SIZE_CHARS - OVERLAP_CHARS;
  const chunks: DocumentChunkDraft[] = [];

  // Pre-compute cumulative UTF-8 byte offsets for O(n) byte accounting.
  // We accumulate byte counts at each stride boundary to avoid slicing the
  // entire prefix string on every iteration.
  let startChar = 0;
  let chunkIndex = 0;
  let totalChunksIfUnlimited = 0;

  // Track the byte offset at the start of each new window.
  // We use Buffer.byteLength on each stride segment and accumulate.
  let byteOffsetAtStartChar = 0;
  let prevStartChar = 0;

  // Track the char end offset of the last stored chunk so charsDiscarded can
  // be computed in char units (not byte units) correctly.
  let lastStoredCharEnd = 0;

  while (startChar < text.length) {
    const endChar = Math.min(startChar + CHUNK_SIZE_CHARS, text.length);
    totalChunksIfUnlimited++;

    if (chunkIndex < MAX_CHUNKS_PER_DOCUMENT) {
      // Accumulate byte offset for the gap since last startChar.
      if (startChar > prevStartChar) {
        byteOffsetAtStartChar += Buffer.byteLength(
          text.slice(prevStartChar, startChar),
          "utf8",
        );
        prevStartChar = startChar;
      }

      const content = text.slice(startChar, endChar);
      const contentByteLength = Buffer.byteLength(content, "utf8");
      const byteRangeStart = byteOffsetAtStartChar;
      const byteRangeEnd = byteRangeStart + contentByteLength;

      chunks.push({
        chunkIndex,
        content,
        charCount: content.length,
        byteRangeStart,
        byteRangeEnd,
      });

      lastStoredCharEnd = endChar;
      chunkIndex++;
    }

    startChar += stride;
  }

  const wasTruncated = totalChunksIfUnlimited > MAX_CHUNKS_PER_DOCUMENT;
  // charsDiscarded: chars in the source text that were NOT materialised into
  // any chunk. Computed in char units (not byte units) to match the spec field.
  const charsDiscarded = wasTruncated ? text.length - lastStoredCharEnd : 0;

  return { chunks, wasTruncated, totalChunksIfUnlimited, charsDiscarded };
}
