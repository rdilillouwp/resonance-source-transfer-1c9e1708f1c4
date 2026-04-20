/**
 * Task #834 — Output tail-cleanup, required-sections detector, and finalization
 * watchdog predicates.
 *
 * Pure, side-effect-free helpers extracted so they can be unit-tested without
 * touching the database or the LLM stack.
 *
 * Three concerns are addressed here:
 *
 *  1. cleanupOutputTail — strips stopping-sequence artifacts and dangling
 *     formatting that long-context generations occasionally leave at the
 *     very end of the synthesized answer (~last few hundred chars).
 *
 *  2. detectRequiredSections + buildPartialOutputSignal — when the user's
 *     prompt explicitly enumerates required sections (e.g. "include sections
 *     X, Y, Z" or numbered/bulleted "section: X" requests), check the final
 *     output for matching headings and emit a `partial_output: true` advisory
 *     signal listing any sections that were not detected.  Non-blocking — the
 *     answer is still released, but the gap is surfaced to downstream UI /
 *     audit so the user knows the run was structurally short of what they
 *     asked for.
 *
 *  3. shouldRescueStuckFinalization — predicate used by the periodic
 *     finalization watchdog to decide whether a session that has been sitting
 *     in the `finalizing` status past the threshold should be force-finalized.
 *     Mirrors the boot-time recovery sweep in server/index.ts.
 */

const STOP_TOKEN_PATTERNS: RegExp[] = [
  /<\|im_(?:start|end|sep)\|>/gi,
  /<\|endoftext\|>/gi,
  /<\|eot_id\|>/gi,
  /<\|eos\|>/gi,
  /<\|start_header_id\|>/gi,
  /<\|end_header_id\|>/gi,
  /<\|fim_(?:prefix|middle|suffix)\|>/gi,
  /<\|reserved_special_token_\d+\|>/gi,
  /<\/?s>/g,
  /\[\/?INST\]/g,
  /\[\/?SYS\]/g,
  /\[\/?ASSISTANT\]/gi,
  /\[\/?USER\]/gi,
  /\bHuman:\s*$/i,
  /\bAssistant:\s*$/i,
];

const TRAILING_BAD_LINE_PATTERNS: RegExp[] = [
  /^[`~]{3,}\s*$/,                    // dangling code fence with no language
  /^\s*[-*_]{3,}\s*$/,                 // bare horizontal rule at end
  /^\s*[#>]+\s*$/,                     // empty heading or quote marker
  /^\s*\d+\.\s*$/,                     // dangling list number
  /^\s*[-*+]\s*$/,                     // dangling bullet
  /^\s*\(\s*continued\s*\)\s*$/i,     // "(continued)" stub
  /^\s*\.{3,}\s*$/,                    // bare ellipsis line
  /^\s*\[?cut(?:off)?\]?\s*$/i,       // "[cut]" / "cutoff" stub
];

export interface TailCleanupResult {
  cleaned: string;
  changed: boolean;
  /** Number of stop-token instances removed. */
  stopTokensStripped: number;
  /** Number of trailing junk lines removed. */
  trailingLinesRemoved: number;
  /** Bytes removed from the original tail (positive = shrunk). */
  bytesRemoved: number;
}

/**
 * Strip stopping-sequence artifacts and dangling formatting from the end of
 * a long synthesized answer.  Conservative by design:
 *   - only inspects the trailing portion of the text (default 1024 chars)
 *   - only removes recognised stop-token strings or single trailing lines
 *     that match a small whitelist of "junk" patterns (bare fences, dangling
 *     bullets, repeated punctuation runs, etc.)
 *   - never removes more than `maxBytes` characters total — if the candidate
 *     trim would exceed that budget, we abort and return the input unchanged
 *     so we never silently truncate substantive content
 */
export function cleanupOutputTail(
  input: string,
  opts: { tailWindow?: number; maxBytes?: number } = {},
): TailCleanupResult {
  const tailWindow = opts.tailWindow ?? 1024;
  const maxBytes = opts.maxBytes ?? 600;

  if (typeof input !== "string" || input.length === 0) {
    return { cleaned: input ?? "", changed: false, stopTokensStripped: 0, trailingLinesRemoved: 0, bytesRemoved: 0 };
  }

  const split = Math.max(0, input.length - tailWindow);
  const head = input.slice(0, split);
  let tail = input.slice(split);
  const originalTail = tail;

  // 1. Strip stop-token artifacts anywhere within the tail window.
  let stopTokensStripped = 0;
  for (const re of STOP_TOKEN_PATTERNS) {
    tail = tail.replace(re, () => {
      stopTokensStripped += 1;
      return "";
    });
  }

  // 2. Collapse trailing "junk" lines one at a time until the bottom line
  //    is either substantive or whitespace.
  let trailingLinesRemoved = 0;
  // Bound the loop iterations defensively so a pathological input cannot
  // spin forever; the trailing-junk patterns each shrink the tail by at
  // least one character per match, so 32 is a safe upper bound for any
  // realistic answer ending.
  for (let i = 0; i < 32; i += 1) {
    const trimmed = tail.replace(/[\s\r\n]+$/, "");
    if (trimmed.length === 0) {
      tail = trimmed;
      break;
    }
    const lastNl = trimmed.lastIndexOf("\n");
    const lastLine = lastNl >= 0 ? trimmed.slice(lastNl + 1) : trimmed;
    let matched = false;
    for (const re of TRAILING_BAD_LINE_PATTERNS) {
      if (re.test(lastLine)) {
        matched = true;
        break;
      }
    }
    // Detect "long run of repeated punctuation" tail (e.g., 40+ "▁" chars or
    // 12+ identical non-alphanum chars at the very end).
    if (!matched && /([\W_])\1{11,}\s*$/u.test(lastLine)) {
      matched = true;
    }
    if (!matched) {
      tail = trimmed;
      break;
    }
    tail = lastNl >= 0 ? trimmed.slice(0, lastNl) : "";
    trailingLinesRemoved += 1;
  }

  const bytesRemoved = originalTail.length - tail.length;
  if (bytesRemoved > maxBytes) {
    // Refuse to remove more than the configured budget — the input is likely
    // structurally different from what these patterns are designed for and we
    // do not want to silently truncate substantive content.
    return {
      cleaned: input,
      changed: false,
      stopTokensStripped: 0,
      trailingLinesRemoved: 0,
      bytesRemoved: 0,
    };
  }

  const cleaned = head + tail;
  return {
    cleaned,
    changed: cleaned !== input,
    stopTokensStripped,
    trailingLinesRemoved,
    bytesRemoved,
  };
}

// ─── Required-sections detector ─────────────────────────────────────────────

export interface RequiredSection {
  /** The label as the user wrote it (used for matching against output). */
  label: string;
  /** Lowercased + punctuation-normalised matching key. */
  key: string;
}

export interface RequiredSectionsScan {
  required: RequiredSection[];
  presentLabels: string[];
  missingLabels: string[];
}

/**
 * Pull explicit section requirements out of the user's prompt.  Recognises
 * a few common shapes:
 *
 *   - "include the following sections: A, B, C"
 *   - "with sections X, Y and Z"
 *   - "must contain: <label>", "should include <label> section"
 *   - bulleted/numbered enumerations like "1. Executive Summary  2. Risks"
 *     when introduced by a section-list verb ("include", "contain",
 *     "with sections").
 *
 * The detector is intentionally conservative — false positives are worse
 * than misses here, since a stray match would emit a noisy
 * `partial_output` signal on every run.
 */
export function extractRequiredSectionsFromPrompt(prompt: string): RequiredSection[] {
  if (typeof prompt !== "string" || prompt.length === 0) return [];
  const text = prompt.replace(/\r/g, "");

  const collected: RequiredSection[] = [];
  const seen = new Set<string>();
  const push = (raw: string) => {
    const stripped = raw
      .trim()
      .replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, "")
      .replace(/^["“'`]+|["”'`]+$/g, "")
      .trim();
    const label = stripped.replace(/[\s.,;:!?\-–—]+$/g, "").trim();
    if (label.length < 3 || label.length > 80) return;
    // Reject obvious non-section noise (pronouns, articles, etc.)
    if (/^(the|a|an|this|that|these|those|it|them|some|any|all|each)$/i.test(label)) return;
    const key = label.toLowerCase().replace(/[\s_\-–—]+/g, " ").replace(/[^a-z0-9 ]/g, "").trim();
    if (key.length === 0 || seen.has(key)) return;
    seen.add(key);
    collected.push({ label, key });
  };

  // Pattern A: "sections: X, Y, and Z" / "include sections X, Y, Z"
  // Capture up to the next sentence terminator.
  const listIntro = /(?:required|include[ds]?|including|with|contain[s]?|must (?:have|contain|include)|should (?:have|contain|include))\s+(?:the\s+)?(?:following\s+)?sections?\s*[:\-—]?\s*([^.?!\n]{4,400})/gi;
  let m: RegExpExecArray | null;
  while ((m = listIntro.exec(text)) !== null) {
    const segment = m[1];
    const items = segment.split(/\s*(?:,|;|\band\b|\bor\b|\u2022|\|)\s*/i);
    for (const it of items) push(it);
  }

  // Pattern B: numbered/bulleted list directly after a section-list verb on
  // its own line.  e.g.:
  //   "Please include the following sections:\n1. Executive Summary\n2. Risks"
  const listBlock = /(?:include|contain|with sections?)\s*(?:the\s+)?(?:following\s+)?sections?\s*[:\-—]?\s*\n((?:\s*(?:[-*+•]|\d+[.)])\s+[^\n]{2,80}\n?){2,20})/gi;
  while ((m = listBlock.exec(text)) !== null) {
    const block = m[1];
    const lines = block.split(/\n+/);
    for (const line of lines) {
      const stripped = line.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, "").trim();
      if (stripped.length > 0) push(stripped);
    }
  }

  // Pattern C: explicit "<label> section" callouts.
  // e.g. "make sure to include a Risk Analysis section"
  const explicitSection = /\b(?:include|add|provide|with|having)\s+(?:a|an|the)?\s*["“']?([A-Z][A-Za-z0-9 /&\-]{2,60})["”']?\s+section\b/g;
  while ((m = explicitSection.exec(text)) !== null) {
    push(m[1]);
  }

  return collected;
}

/**
 * Returns true if the output appears to contain a heading or labelled
 * occurrence of `section.key`.  We look for:
 *   - markdown/setext headings whose normalised text matches the key
 *   - bold/italic single-line labels at the start of a paragraph
 *   - "Label:" colon-introduced lines
 */
export function outputContainsSection(output: string, section: RequiredSection): boolean {
  if (typeof output !== "string" || output.length === 0) return false;
  const norm = (s: string): string =>
    s.toLowerCase().replace(/[\s_\-–—]+/g, " ").replace(/[^a-z0-9 ]/g, "").trim();

  // Scan candidate "heading-like" lines only (cheap + avoids matching the
  // keyword inside body prose, which would falsely declare a section
  // present).
  const lines = output.split(/\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (line.length === 0 || line.length > 200) continue;
    let candidate: string | null = null;
    // Markdown heading: # ... / ## ...
    const mdHeading = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
    if (mdHeading) candidate = mdHeading[1];
    // Bold / italic single-line label
    if (!candidate) {
      const bold = line.match(/^(?:\*\*|__)([^*_]{2,80})(?:\*\*|__)\s*:?\s*$/);
      if (bold) candidate = bold[1];
    }
    // "Label:" colon line
    if (!candidate) {
      const colon = line.match(/^([A-Z][A-Za-z0-9 /&\-]{2,60})\s*:\s*$/);
      if (colon) candidate = colon[1];
    }
    if (!candidate) continue;
    if (norm(candidate) === section.key) return true;
    // Allow looser containment for multi-word labels (e.g., "Risk Analysis"
    // matches a heading "## 3. Risk Analysis").
    const ck = norm(candidate);
    if (section.key.split(" ").length >= 2 && ck.includes(section.key)) return true;
  }
  return false;
}

export function scanRequiredSections(prompt: string, output: string): RequiredSectionsScan {
  const required = extractRequiredSectionsFromPrompt(prompt);
  const presentLabels: string[] = [];
  const missingLabels: string[] = [];
  for (const section of required) {
    if (outputContainsSection(output, section)) presentLabels.push(section.label);
    else missingLabels.push(section.label);
  }
  return { required, presentLabels, missingLabels };
}

export interface PartialOutputSignal {
  partial_output: true;
  reason: "required_sections_missing";
  missing_sections: string[];
  present_sections: string[];
  total_required: number;
}

/**
 * Build the advisory signal payload to merge into adaptiveIntelligence when a
 * required-sections gap is detected.  Returns null when the detector found no
 * required sections OR all required sections were present.
 */
export function buildPartialOutputSignal(scan: RequiredSectionsScan): PartialOutputSignal | null {
  if (scan.required.length === 0) return null;
  if (scan.missingLabels.length === 0) return null;
  return {
    partial_output: true,
    reason: "required_sections_missing",
    missing_sections: scan.missingLabels,
    present_sections: scan.presentLabels,
    total_required: scan.required.length,
  };
}

// ─── Finalization-stall watchdog predicate ──────────────────────────────────

export interface StuckFinalizationDecision {
  rescue: boolean;
  /**
   * Recommended action for the watchdog:
   *  - "atomic_finalize": run atomicFinalizeSession (synthesized output is
   *    present, the session just never crossed the boundary).
   *  - "force_failed": no synthesized output and the session has sat in
   *    finalizing past the hard cutoff — mark failed.
   *  - "wait": still inside the soft-recovery window; leave alone.
   */
  action: "atomic_finalize" | "force_failed" | "wait";
  reason: string;
}

/**
 * Pure predicate for the periodic finalization watchdog.  The watchdog reads
 * sessions whose status === "finalizing" and have not received a heartbeat
 * for `softThresholdMs`, then asks this predicate what to do with each.
 *
 *   - synthesized output present + over soft threshold → atomic_finalize
 *   - no synthesized output + over hard threshold → force_failed
 *   - otherwise → wait
 *
 * Defaults: softThresholdMs = 5 min, hardThresholdMs = 15 min.
 */
export function decideStuckFinalizationAction(opts: {
  status: string;
  synthesizedOutputPresent: boolean;
  msSinceLastActivity: number;
  softThresholdMs?: number;
  hardThresholdMs?: number;
}): StuckFinalizationDecision {
  const soft = opts.softThresholdMs ?? 5 * 60_000;
  const hard = opts.hardThresholdMs ?? 15 * 60_000;
  if (opts.status !== "finalizing") {
    return { rescue: false, action: "wait", reason: `status '${opts.status}' is not finalizing` };
  }
  if (opts.msSinceLastActivity < soft) {
    return { rescue: false, action: "wait", reason: `inside soft window (${opts.msSinceLastActivity}ms < ${soft}ms)` };
  }
  if (opts.synthesizedOutputPresent) {
    return {
      rescue: true,
      action: "atomic_finalize",
      reason: `finalizing >${Math.round(opts.msSinceLastActivity / 1000)}s with synthesized output present — boundary crossing missed`,
    };
  }
  if (opts.msSinceLastActivity >= hard) {
    return {
      rescue: true,
      action: "force_failed",
      reason: `finalizing >${Math.round(opts.msSinceLastActivity / 1000)}s with no synthesized output — past hard cutoff`,
    };
  }
  return {
    rescue: false,
    action: "wait",
    reason: `no synthesized output but inside hard window (${opts.msSinceLastActivity}ms < ${hard}ms)`,
  };
}
// ═══════════════════════════════════════════════════════════════════════════
// OUTPUT TAIL CLEANUP — synthesizer boundary post-processor.
//
// Strips two narrow defect classes from the END of synthesized output before
// it is committed to a session:
//
//   1. Stop-token residue. Some providers leak chat/control tokens
//      (`<|end|>`, `</s>`, `<|im_end|>`, `<|eot_id|>`, etc.) into the
//      visible answer when the stop-token is misconfigured or when the
//      template renderer fails to filter them.
//
//   2. Decoherent assistant-style coda lines. Models sometimes append
//      generic conversational sign-offs after the structured answer is
//      complete ("If you have any more questions, let me know.", "I hope
//      this helps.", "As an AI assistant, ..."). These are not part of the
//      synthesis contract and degrade the .txt / .pdf artifact tail.
//
// Design constraints:
//   - Pure function: no I/O, no async, fully deterministic.
//   - Idempotent: cleanOutputTail(cleanOutputTail(x)) === cleanOutputTail(x).
//   - Conservative: only inspects the last ~1500 chars; never rewrites the
//     middle or head of the document. If cleanup would remove more than 20%
//     of the input length, the original input is returned unmodified.
//   - Whitespace-only after-cleanup yields the original input unmodified.
//
// Wired into storage.updateSessionSynthesizedOutput as the single chokepoint
// so every code path that writes synthesized output gets the same cleanup.
// ═══════════════════════════════════════════════════════════════════════════

const STOP_TOKEN_PATTERNS_CODA: RegExp[] = [
  /<\|endoftext\|>/gi,
  /<\|end\|>/gi,
  /<\|im_end\|>/gi,
  /<\|im_start\|>/gi,
  /<\|eot_id\|>/gi,
  /<\|start_header_id\|>/gi,
  /<\|end_header_id\|>/gi,
  /<\|return\|>/gi,
  /<\|done\|>/gi,
  /<\|finish\|>/gi,
  /<\|stop\|>/gi,
  /<\/s>/gi,
  /<s>/gi,
  /\[\s*END\s*\]\s*$/i,
  /\[\s*STOP\s*\]\s*$/i,
  /\[\s*DONE\s*\]\s*$/i,
];

// Regexes that match *trailing* assistant-style coda lines. Each is anchored
// loosely against a leading newline boundary; we only attempt to strip them
// when they appear in the last TAIL_INSPECTION_BYTES of the document.
const TRAILING_CODA_PATTERNS: RegExp[] = [
  // "I hope this helps", "Hope that helps", optionally followed by a line
  /\n\s*(I\s+hope\s+(this|that)\s+helps|Hope\s+(this|that)\s+helps)[^\n]*\.?\s*$/i,
  // "If you have any (more|further|additional|other) questions, ..."
  /\n\s*If\s+you\s+have\s+any\s+(more|further|additional|other)?\s*questions[^\n]*\.?\s*$/i,
  // "Let me know if ..." / "Please let me know ..."
  /\n\s*(Please\s+)?Let\s+me\s+know\s+if[^\n]*\.?\s*$/i,
  // "Feel free to ask ..."
  /\n\s*(Please\s+)?Feel\s+free\s+to\s+(ask|reach\s+out|contact)[^\n]*\.?\s*$/i,
  // "As an AI ..." or "As a language model ..." disclaimers at the tail
  /\n\s*As\s+(an\s+AI|a\s+language\s+model)[^\n]*\.?\s*$/i,
  // "I'm here to help ..." closing line
  /\n\s*I['’]m\s+here\s+to\s+help[^\n]*\.?\s*$/i,
  // "Thank you for ..." at the very tail (e.g. "Thank you for using ...")
  /\n\s*Thank\s+you\s+for\s+(using|reading|your\s+(time|patience|question))[^\n]*\.?\s*$/i,
];

const TAIL_INSPECTION_BYTES = 1500;
const MAX_CLEANUP_REMOVAL_RATIO = 0.20;

function stripStopTokens(text: string): string {
  let out = text;
  for (const pattern of STOP_TOKEN_PATTERNS_CODA) {
    out = out.replace(pattern, "");
  }
  return out;
}

function stripTrailingCoda(text: string): string {
  if (text.length <= TAIL_INSPECTION_BYTES) {
    let out = text;
    let changed = true;
    let safety = 8;
    while (changed && safety-- > 0) {
      changed = false;
      for (const pattern of TRAILING_CODA_PATTERNS) {
        const next = out.replace(pattern, "");
        if (next !== out) {
          out = next.replace(/\s+$/, "");
          changed = true;
        }
      }
    }
    return out;
  }

  // For long texts, only operate on the trailing slice so we never touch
  // earlier content. Reattach the unchanged head verbatim.
  const headLen = text.length - TAIL_INSPECTION_BYTES;
  const head = text.slice(0, headLen);
  let tail = text.slice(headLen);
  let changed = true;
  let safety = 8;
  while (changed && safety-- > 0) {
    changed = false;
    for (const pattern of TRAILING_CODA_PATTERNS) {
      const next = tail.replace(pattern, "");
      if (next !== tail) {
        tail = next.replace(/\s+$/, "");
        changed = true;
      }
    }
  }
  return head + tail;
}

export interface CodaTailCleanupResult {
  cleaned: string;
  removedBytes: number;
  appliedStopTokenStrip: boolean;
  appliedCodaStrip: boolean;
  reverted: boolean;
}

/**
 * Apply tail cleanup and return both the cleaned text and a small report.
 * Used by tests and audit logs; production callers should prefer
 * {@link cleanOutputTail} which returns just the cleaned string.
 */
export function cleanOutputTailWithReport(input: string): CodaTailCleanupResult {
  if (typeof input !== "string" || input.length === 0) {
    return { cleaned: input ?? "", removedBytes: 0, appliedStopTokenStrip: false, appliedCodaStrip: false, reverted: false };
  }

  const afterStopTokens = stripStopTokens(input);
  const afterCoda = stripTrailingCoda(afterStopTokens);
  const trimmed = afterCoda.replace(/[\s\u00A0]+$/, "");

  // Safety: if cleanup would remove more than MAX_CLEANUP_REMOVAL_RATIO of the
  // input length, treat the input as suspicious and return it unmodified.
  const removed = input.length - trimmed.length;
  const removalRatio = removed / Math.max(1, input.length);
  const reverted = removalRatio > MAX_CLEANUP_REMOVAL_RATIO;

  if (reverted) {
    return {
      cleaned: input,
      removedBytes: 0,
      appliedStopTokenStrip: afterStopTokens !== input,
      appliedCodaStrip: afterCoda !== afterStopTokens,
      reverted: true,
    };
  }

  // Whitespace-only result: keep original.
  if (trimmed.length === 0) {
    return {
      cleaned: input,
      removedBytes: 0,
      appliedStopTokenStrip: afterStopTokens !== input,
      appliedCodaStrip: afterCoda !== afterStopTokens,
      reverted: true,
    };
  }

  return {
    cleaned: trimmed,
    removedBytes: removed,
    appliedStopTokenStrip: afterStopTokens !== input,
    appliedCodaStrip: afterCoda !== afterStopTokens,
    reverted: false,
  };
}

/**
 * Strip stop-token residue and trailing assistant-style coda lines from
 * synthesized output. Pure, idempotent, conservative.
 *
 * Returns the cleaned string. If the input is empty, null/undefined-ish,
 * or cleanup would remove more than 20% of the input length, returns the
 * input unmodified.
 */
export function cleanOutputTail(input: string): string {
  return cleanOutputTailWithReport(input).cleaned;
}
