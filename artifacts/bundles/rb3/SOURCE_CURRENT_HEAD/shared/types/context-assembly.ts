/**
 * Task #1325E — Retrieval & Context Assembly Replacement
 *
 * Defines the canonical ContextAssembly contract. Every LLM phase call MUST
 * be assembled from a ContextAssembly instance — raw string merging of
 * userPrompt + attachment is prohibited after this task merges.
 *
 * Priority order (per RETRIEVAL_AND_CONTEXT_POLICY.md):
 *   userPrompt > attachedChunks > phaseSystemPrompt
 */

export interface AttachmentChunk {
  documentId: string;
  documentName: string;
  chunkIndex: number;
  byteRangeStart: number;
  byteRangeEnd: number;
  content: string;
  relevanceScore: number;
}

export interface ContextAssembly {
  userPrompt: string;
  attachedChunks: AttachmentChunk[];
  phaseSystemPrompt: string;
}

/**
 * Formats the attached chunks into a structured context block for injection
 * into the LLM system message. Each chunk is labeled with its source reference
 * so validators and prompt hashes can trace every content fragment.
 *
 * Format per chunk:
 *   [Source: {documentName}, Chunk {chunkIndex}, Bytes {start}–{end}]
 *   {content}
 */
export function formatAttachedChunksBlock(chunks: AttachmentChunk[]): string {
  if (chunks.length === 0) return "";
  const parts: string[] = ["[CONTEXT DOCUMENTS]"];
  for (const chunk of chunks) {
    parts.push(
      `\n--- [Source: ${chunk.documentName}, Chunk ${chunk.chunkIndex}, Bytes ${chunk.byteRangeStart}–${chunk.byteRangeEnd}] ---\n${chunk.content}`
    );
  }
  parts.push("\n[END CONTEXT DOCUMENTS]");
  return parts.join("\n");
}
