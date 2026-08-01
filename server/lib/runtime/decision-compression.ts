/**
 * Task #1702 — Decision Compression
 *
 * A post-synthesis pass that compresses clean decision output to 200–450 words
 * without losing substance. Compression is achieved by two sequential passes:
 *
 *   1. Deterministic artifact removal — strips construction artifact phrases
 *      that the LLM generates to signal effort ("it's important to note",
 *      "at the end of the day", etc.). Reliable, zero-latency.
 *
 *   2. Targeted LLM compression call — semantically consolidates the WHY
 *      section (the main source of verbosity) to the domain-appropriate
 *      word-count target while preserving all 7 structural elements.
 *      If this call fails for any reason, the deterministic pre-pass output
 *      is returned instead. Compression cannot break structure.
 *
 * Compression is domain-aware via `classifyCompressionMode()` which returns
 * a mode that determines the word-count target range. The function is a
 * hook for Task #1701 (Cognitive modes — domain-aware delivery layer) to
 * override with a richer classification when available.
 *
 * SCOPE: decision-format outputs only (outputs containing LOCKED_SECTION_TITLES).
 *        Non-decision outputs are returned unchanged.
 * FLOOR: 200 words minimum. No output is compressed below 200 words.
 */

import { callOpenAI } from "./providers/openai";
import { PROVIDER_DEFAULT_MODELS } from "./providers";
import { withConcurrencyThrottle, WorkloadClass, acquireProviderSlot } from "./concurrency-throttle";
import { LOCKED_SECTION_TITLES, validateLockedFormat } from "./decision-serializers";
import { detectCognitiveMode as _detectCognitiveMode1701 } from "./cognitive-mode";

// ── Compression modes ────────────────────────────────────────────────────────────────────────────

/**
 * Compression modes correspond to rhetorical registers where different
 * word-count targets apply. Task #1701 (Cognitive modes) will add a richer
 * classification; until then, `classifyCompressionMode` does a simple
 * lexical pass over the user input.
 */
export type CompressionMode =
  | "decisive"      // Binary decision, career, financial — compress most aggressively
  | "strategic"     // Startup, business strategy — compress aggressively
  | "clinical"      // Health/values/ethical — moderate compression
  | "reflective"    // Philosophical, introspective — lighter compression
  | "compassionate" // Grief/loss, relationship — lightest compression (emotional space needed)
  | "general";      // Default fallback

/**
 * Classifies the compression mode for a user input.
 *
 * Task #1701 (Cognitive modes) — now delegates to `detectCognitiveMode` from
 * the richer cognitive-mode classifier, mapping the 7-mode result to the 6
 * compression-mode vocabulary. This eliminates the previous duplicate lexical
 * detector and ensures compression targets stay consistent with delivery mode.
 *
 * Mapping:
 *   compassionate → compassionate
 *   reflective    → reflective
 *   clinical      → clinical
 *   strategic     → strategic
 *   decisive      → decisive
 *   adversarial   → decisive (adversarial prompts are structurally decision-shaped)
 *   philosophical → reflective (philosophical prompts need lighter compression)
 */
export function classifyCompressionMode(userInput: string): CompressionMode {
  try {
    const { mode } = _detectCognitiveMode1701(userInput);
    switch (mode) {
      case "compassionate": return "compassionate";
      case "reflective":    return "reflective";
      case "clinical":      return "clinical";
      case "strategic":     return "strategic";
      case "decisive":      return "decisive";
      case "adversarial":   return "decisive";
      case "philosophical": return "reflective";
      default:              return "general";
    }
  } catch (err: unknown) {
    console.warn('[DECISION-COMPRESSION] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    // Defensive fallback — should never fire unless cognitive-mode is broken.
    return "general";
  }
}

/**
 * Returns the target word-count range for compressed output, per mode.
 * These are TOTAL output word counts (including section headers).
 * Section headers contribute approximately 35–50 words; the floor
 * accounts for that overhead.
 */
export function getCompressionTarget(mode: CompressionMode): { minWords: number; maxWords: number } {
  switch (mode) {
    case "decisive":    return { minWords: 200, maxWords: 350 };
    case "strategic":   return { minWords: 220, maxWords: 370 };
    case "clinical":    return { minWords: 250, maxWords: 420 };
    case "reflective":  return { minWords: 280, maxWords: 450 };
    case "compassionate": return { minWords: 300, maxWords: 450 };
    case "general":     return { minWords: 230, maxWords: 400 };
  }
}

// ── Artifact phrase removal ──────────────────────────────────────────────────────────────────────

/**
 * Construction artifact phrases that the LLM adds to signal reasoning effort
 * but carry no informational content. Stripped deterministically before the
 * LLM compression call so the model has less work to do.
 *
 * Exported for unit testing and audit purposes.
 */
export const COMPRESSION_ARTIFACT_PHRASES: ReadonlyArray<{
  pattern: RegExp;
  label: string;
}> = [
  // "it's important to X" variations
  { pattern: /[Ii]t['']?s (important|worth noting|worth considering|critical|crucial|key|essential) to (note|consider|mention|recognize|understand|acknowledge|remember|be aware|keep in mind)(,?\s+that)?/g, label: "importance-signal" },

  // "it is important / it is worth"
  { pattern: /[Ii]t is (important|worth noting|worth considering|critical|crucial|key|essential) to (note|consider|mention|recognize|understand|acknowledge|remember|be aware|keep in mind)(,?\s+that)?/g, label: "importance-signal-v2" },

  // "at the end of the day"
  { pattern: /[Aa]t the end of the day,?\s*/g, label: "filler-eod" },

  // "ultimately, it depends" (cadence non-answer — should have been caught before, but defense-in-depth)
  { pattern: /[Uu]ltimately,?\s+it (depends|comes down to) on (your|the) (values?|situation|priorities?|circumstances?|specific case)(,?\s+and| —|\.|;)/g, label: "filler-depends" },

  // "this is a (complex|nuanced|complicated|challenging) situation/decision/question"
  { pattern: /[Tt]his (is a|presents a|represents a)? ?(complex|nuanced|complicated|challenging|difficult|multifaceted) (situation|decision|question|problem|tradeoff|trade-off|dilemma|issue|case|matter)(\.?)/g, label: "complexity-signal" },

  // "it's worth noting that" / "it's worth mentioning"
  { pattern: /[Ii]t['']?s worth (noting|mentioning|remembering|considering|emphasizing|highlighting|stressing|pointing out)(,?\s+that)?/g, label: "worth-noting" },

  // "there are several factors to consider"
  { pattern: /[Tt]here are (several|multiple|a (few|number of)|many|various|different) (factors|considerations|aspects|dimensions|elements|things|points) to (consider|weigh|think about|keep in mind|take into account|be aware of)(\.?)/g, label: "factors-signal" },

  // "in order to" → "to"
  { pattern: /[Ii]n order to\b/g, label: "in-order-to" },

  // "in terms of" (filler connector)
  { pattern: /\bin terms of\b/g, label: "in-terms-of" },

  // "having said that" / "that being said" / "that said"
  { pattern: /[Tt]hat (being said|said|is to say),?\s*/g, label: "that-said" },
  { pattern: /[Hh]aving said that,?\s*/g, label: "having-said-that" },

  // "needless to say"
  { pattern: /[Nn]eedless to say,?\s*/g, label: "needless-to-say" },

  // "to put it (simply|plainly|bluntly|differently)"
  { pattern: /[Tt]o put it (simply|plainly|bluntly|differently|another way|in perspective),?\s*/g, label: "to-put-it" },

  // "without further ado" / "with that in mind"
  { pattern: /[Ww]ith that (in mind|said),?\s*/g, label: "with-that-in-mind" },

  // "when all is said and done"
  { pattern: /[Ww]hen all is said and done,?\s*/g, label: "all-said-done" },

  // "the bottom line is" / "the key takeaway is"
  { pattern: /[Tt]he (bottom line|key takeaway|main takeaway|core takeaway|key insight|core insight|key point|main point|point) (here |)is(:\s*|\s+that\s*)?/g, label: "bottom-line" },

  // "it goes without saying"
  { pattern: /[Ii]t (goes without saying|should be noted|should be emphasized|should be clear|should be understood)(,?\s+that)?/g, label: "goes-without-saying" },

  // "to summarize" / "in summary" / "to recap" (these may appear at section starts - careful)
  { pattern: /^[Tt]o (summarize|recap|conclude|reiterate),?\s+/gm, label: "summary-opener" },
  { pattern: /^[Ii]n (summary|conclusion|brief|short),?\s+/gm, label: "in-summary" },

  // "the reality is" / "the truth is" / "the fact is"
  { pattern: /[Tt]he (reality|truth|fact|honest truth|hard truth|simple truth) (is|here is)(,?\s+that|\s+that)?/g, label: "reality-is" },

  // "it is clear that" / "it is evident that" / "it is obvious that"
  { pattern: /[Ii]t (is|should be) (clear|evident|obvious|apparent|plain) (to see |)(that\s*)?/g, label: "it-is-clear" },

  // Clean up resulting double spaces
  { pattern: /  +/g, label: "_cleanup-spaces" },
];

/**
 * Applies the deterministic artifact removal pre-pass to a decision output string.
 * Only operates on content lines (not section title lines) to avoid stripping
 * the structural titles that validateLockedFormat requires.
 *
 * Safe to call on any string; returns the input unchanged if it contains
 * no artifact patterns.
 */
export function applyArtifactRemoval(text: string): string {
  const SECTION_TITLE_SET = new Set(LOCKED_SECTION_TITLES as readonly string[]);
  const lines = text.split("\n");

  const processedLines = lines.map(line => {
    const trimmed = line.trim();
    if (SECTION_TITLE_SET.has(trimmed)) {
      return line; // Never touch section title lines
    }

    let processed = line;
    for (const { pattern } of COMPRESSION_ARTIFACT_PHRASES) {
      pattern.lastIndex = 0;
      processed = processed.replace(pattern, (match, ...rest) => {
        // Preserve trailing period when stripping — e.g. "this is a complex situation."
        // becomes "" but we don't want to lose the sentence terminator.
        const lastRestArg = rest[rest.length - 2]; // captured period group if present
        if (typeof lastRestArg === "string" && lastRestArg.trim() === ".") return ". ";
        return " ";
      });
      pattern.lastIndex = 0;
    }

    // Collapse multiple spaces to single; trim only internal space (preserve indentation context)
    processed = processed.replace(/  +/g, " ");
    // Fix sentence boundary gaps that artifact removal can create: ". X" → ". X" (already fine)
    // But sometimes removal leaves "  ." → "." — fix double-space before period
    processed = processed.replace(/ \./g, ".");
    return processed;
  });

  return processedLines.join("\n");
}

// ── Decision format detection ────────────────────────────────────────────────────────────────────

/**
 * Returns true if the output is a locked decision output — i.e., it contains
 * all 7 LOCKED_SECTION_TITLES in order. Non-decision outputs return false and
 * skip the compression pass entirely.
 */
export function isDecisionFormatOutput(output: string): boolean {
  if (!output || output.length < 50) return false;
  const lines = output.split("\n").map(l => l.trim());
  const sectionTitles = LOCKED_SECTION_TITLES as readonly string[];
  let searchFrom = 0;
  for (const title of sectionTitles) {
    const idx = lines.indexOf(title, searchFrom);
    if (idx === -1) return false;
    searchFrom = idx + 1;
  }
  return true;
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(w => w.length > 0).length;
}

// ── LLM compression prompt ───────────────────────────────────────────────────────────────────────

function buildCompressionPrompt(
  preCompressedOutput: string,
  targetMinWords: number,
  targetMaxWords: number,
): string {
  return `You are a precision compression editor. Your task is to compress the following decision output to between ${targetMinWords} and ${targetMaxWords} total words.

RULES — all are non-negotiable:
1. Preserve the 7 section title lines EXACTLY as they appear (copy them character-for-character):
   - "Status strip"
   - "Decision"
   - "Why this is the right call"
   - "Main risk"
   - "What would change the answer"
   - "What to do next"
   - "Trust line"
2. Preserve the Status strip line content (the "Decision: X  |  Confidence: Y  |  ..." formatted line) — do not change it.
3. Preserve the Decision sentence exactly — do not alter it.
4. Compress the "Why this is the right call" section most aggressively. This is where verbosity lives. Two sentences that make the same point become one. Remove transitional filler.
5. Keep Main risk, What to do next, and Trust line as single concise sentences. Do not expand them.
6. Keep "What would change the answer" as 2–3 short bullets separated by semicolons.
7. Do NOT add new content. Do NOT add new sentences that were not in the input.
8. Do NOT produce output outside the 7-section format. Output ONLY the compressed text in the same structure.
9. Strip these artifact phrases wherever they appear in the content (not section titles):
   - "it's important to note", "it's worth noting", "it is important to"
   - "at the end of the day", "having said that", "that being said", "that said"
   - "this is a complex situation", "this is a nuanced situation", "this is a nuanced decision"
   - "there are several factors to consider", "needless to say"
   - "in order to" → "to", "when all is said and done"
   - "the bottom line is", "the key takeaway is"
   - "to put it simply", "to put it plainly", "to put it bluntly"
10. Output the compressed text and nothing else — no preamble, no explanation, no markdown fences.

INPUT TO COMPRESS:

${preCompressedOutput}`;
}

// ── Main compression function ────────────────────────────────────────────────────────────────────

const COMPRESSION_SYSTEM_PROMPT =
  "You are a precision compression editor. You compress structured decision output to a target word count while preserving all structural elements exactly. You output only the compressed text — no explanations, no preamble, no markdown fences.";

/**
 * Task #1702 — Main decision compression entry point.
 *
 * 1. Checks if output is decision-format. If not, returns unchanged.
 * 2. Applies deterministic artifact removal (always runs for decision outputs).
 * 3. If post-artifact output is already within the target word range, returns it.
 * 4. Makes a targeted LLM call to semantically compress the WHY section.
 * 5. Validates structural format of compressed output. If invalid, falls back to
 *    the artifact-removed (pre-LLM) text.
 * 6. Returns the compressed output.
 *
 * Never throws — all errors produce the pre-compression fallback.
 */
export async function compressDecisionOutput(
  output: string,
  userInput: string,
  options?: { sessionId?: number | null; skipLlm?: boolean; externalSignal?: AbortSignal },
): Promise<string> {
  if (!output || output.trim().length === 0) return output;

  // Only compress decision-format outputs
  if (!isDecisionFormatOutput(output)) {
    return output;
  }

  const mode = classifyCompressionMode(userInput);
  const { minWords, maxWords } = getCompressionTarget(mode);
  const currentWordCount = countWords(output);

  // Step 1: Always apply deterministic artifact removal
  const artifactRemoved = applyArtifactRemoval(output);
  const postArtifactWordCount = countWords(artifactRemoved);

  console.log(`[DECISION-COMPRESSION] mode=${mode} target=${minWords}–${maxWords}w currentWc=${currentWordCount} postArtifactWc=${postArtifactWordCount}`);

  // If artifact removal alone got us within range, or skipLlm is set, return it
  if (postArtifactWordCount <= maxWords || options?.skipLlm) {
    if (postArtifactWordCount <= maxWords) {
      console.log(`[DECISION-COMPRESSION] artifact removal sufficient (${postArtifactWordCount}w ≤ ${maxWords}w max) — skipping LLM call`);
    }
    return artifactRemoved;
  }

  // Step 2: LLM compression call
  const prompt = buildCompressionPrompt(artifactRemoved, minWords, maxWords);
  const maxTokens = 700; // Sufficient for a 200–480 word compressed output

  let compressed: string;
  try {
    const messages = [
      { role: "system" as const, content: COMPRESSION_SYSTEM_PROMPT },
      { role: "user" as const, content: prompt },
    ];

    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), 30_000);
    // Task #2516 — compose the external session-abort signal with the local 30s
    // timeout so a client disconnect or session force-close cancels this call.
    const { externalSignal } = options ?? {};
    if (externalSignal) {
      if (externalSignal.aborted) {
        abortController.abort();
      } else {
        externalSignal.addEventListener("abort", () => abortController.abort(), { once: true });
      }
    }

    try {
      // Per-provider cap: wrap inside withConcurrencyThrottle + acquireProviderSlot
      // so this compression call counts against the OpenAI ceiling along with all
      // other provider calls in the same session.
      const result = await withConcurrencyThrottle(async () => {
        const _relProvSlot = await acquireProviderSlot("openai");
        try {
          return await callOpenAI(messages, PROVIDER_DEFAULT_MODELS.openai, maxTokens, abortController.signal);
        } finally {
          _relProvSlot();
        }
      }, { sessionId: options?.sessionId ?? undefined, workloadClass: WorkloadClass.PHASE });
      compressed = result.output?.trim() ?? "";
    } finally {
      clearTimeout(timeoutId);
    }
  } catch (llmErr: unknown) {
    const errMsg = llmErr instanceof Error ? llmErr.message : String(llmErr);
    console.warn(`[DECISION-COMPRESSION] LLM call failed (${errMsg}) — returning artifact-removed text`);
    return artifactRemoved;
  }

  if (!compressed) {
    console.warn(`[DECISION-COMPRESSION] LLM returned empty output — returning artifact-removed text`);
    return artifactRemoved;
  }

  // Step 3: Validate compressed output structure
  const formatCheck = validateLockedFormat(compressed);
  if (!formatCheck.valid) {
    console.warn(`[DECISION-COMPRESSION] Compressed output failed format validation (${formatCheck.errors.join("; ")}) — returning artifact-removed text`);
    return artifactRemoved;
  }

  const compressedWordCount = countWords(compressed);

  // Sanity check: compressed output must have fewer words than input (or be within range)
  if (compressedWordCount > postArtifactWordCount) {
    console.warn(`[DECISION-COMPRESSION] LLM expanded output (${postArtifactWordCount}→${compressedWordCount}w) — returning artifact-removed text`);
    return artifactRemoved;
  }

  // Floor check: never produce output below 200 words (task spec)
  if (compressedWordCount < 200) {
    console.warn(`[DECISION-COMPRESSION] LLM compressed below 200w floor (${compressedWordCount}w) — returning artifact-removed text`);
    return artifactRemoved;
  }

  console.log(`[DECISION-COMPRESSION] success: ${currentWordCount}→${compressedWordCount}w (target ${minWords}–${maxWords}w, mode=${mode})`);
  return compressed;
}
