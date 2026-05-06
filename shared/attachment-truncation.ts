// ═══════════════════════════════════════════════════════════════════════════
// ATTACHMENT TRUNCATION — Task #1311 / Task #1330 (regression-lock ratchet)
//
// Server-side context-budget truncation for uploaded source documents.
// Extracted from server/routes.ts so the truncation contract is independently
// testable as a regression fixture (ATTACH_TRUNC in REGRESSION_LOCK_MATRIX).
//
// CONTRACT:
//   • `wasTruncated` is derived from the ORIGINAL text length before slicing.
//   • The sliced text is exactly `MAX_SOURCE_DOCUMENT_CHARS` chars when
//     the original exceeds the cap; otherwise it is the original.
//   • This invariant must hold: (result.wasTruncated === true) iff
//     (original text length > MAX_SOURCE_DOCUMENT_CHARS).
//
// Pure module. No I/O. Idempotent. Safe to import in tests and on the server.
// ═══════════════════════════════════════════════════════════════════════════

/** Conservative cap that fits within typical model context windows after
 *  prompt overhead. Mirrors the inline constant in server/routes.ts. */
export const MAX_SOURCE_DOCUMENT_CHARS = 150_000;

export interface AttachmentTruncationResult {
  /** The (possibly truncated) text to persist. */
  extractedText: string;
  /** True iff the original text exceeded MAX_SOURCE_DOCUMENT_CHARS. */
  wasTruncated: boolean;
  /** Character count of the persisted text (post-truncation). */
  charCount: number;
}

/** Apply the server-side context-budget cap to raw extracted attachment text.
 *
 * `wasTruncated` is computed from `rawText.length` BEFORE slicing so callers
 * cannot accidentally derive a false-negative by evaluating the already-sliced
 * output. This is the canonical fix for the ATTACH_TRUNC regression:
 *
 *   // WRONG (pre-fix):
 *   extractedText = extractedText.slice(0, MAX);
 *   wasTruncated  = extractedText.length > MAX;  // always false after slice!
 *
 *   // CORRECT (this function):
 *   wasTruncated  = rawText.length > MAX;         // original length
 *   extractedText = wasTruncated ? rawText.slice(0, MAX) : rawText;
 */
export function applyAttachmentTruncation(rawText: string): AttachmentTruncationResult {
  const wasTruncated = rawText.length > MAX_SOURCE_DOCUMENT_CHARS;
  const extractedText = wasTruncated
    ? rawText.slice(0, MAX_SOURCE_DOCUMENT_CHARS)
    : rawText;
  return { extractedText, wasTruncated, charCount: extractedText.length };
}
