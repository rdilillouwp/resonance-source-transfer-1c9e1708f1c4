/**
 * Task #834 — Output tail-cleanup, required-sections detector, and finalization
 * watchdog predicates.
 *
 * Pure, side-effect-free helpers extracted so they can be unit-tested without
 * touching the database or the LLM stack.
 *
 * Three concerns are addressed here:
 *
 *  1. cleanOutputTail — strips stopping-sequence artifacts, dangling
 *     formatting, and trailing assistant-style coda lines that long-context
 *     generations occasionally leave at the very end of the synthesized
 *     answer (~last ~1500 chars).
 *
 *  2. scanRequiredSections + buildPartialOutputSignal — when the user's
 *     prompt explicitly enumerates required sections (e.g. "include sections
 *     X, Y, Z" or numbered/bulleted "section: X" requests), check the final
 *     output for matching headings and emit a `partial_output: true` advisory
 *     signal listing any sections that were not detected.  Non-blocking — the
 *     answer is still released, but the gap is surfaced to downstream UI /
 *     audit so the user knows the run was structurally short of what they
 *     asked for.
 *
 *  3. decideStuckFinalizationAction — predicate used by the periodic
 *     finalization watchdog to decide whether a session that has been sitting
 *     in the `finalizing` status past the threshold should be force-finalized.
 *     Mirrors the boot-time recovery sweep in server/index.ts.
 *
 * ─── Single canonical cleanup path ────────────────────────────────────────
 * `cleanOutputTail` is the authoritative implementation.  All three defect
 * classes (stop-token residue, dangling formatting, assistant coda) share
 * one merged pattern stack and one safety budget.  `cleanupOutputTail` is a
 * thin compatibility shim that returns the same result with the legacy
 * struct shape used by the synthesizer-boundary call site in
 * `phase-controller.ts` — both paths exercise the SAME engine.
 */

// ─── Single merged pattern stacks ───────────────────────────────────────────

const STOP_TOKEN_PATTERNS: RegExp[] = [
  // OpenAI / Llama / chat-template control tokens
  /<\|im_(?:start|end|sep)\|>/gi,
  /<\|endoftext\|>/gi,
  /<\|end\|>/gi,
  /<\|eot_id\|>/gi,
  /<\|eos\|>/gi,
  /<\|start_header_id\|>/gi,
  /<\|end_header_id\|>/gi,
  /<\|fim_(?:prefix|middle|suffix)\|>/gi,
  /<\|reserved_special_token_\d+\|>/gi,
  /<\|return\|>/gi,
  /<\|done\|>/gi,
  /<\|finish\|>/gi,
  /<\|stop\|>/gi,
  // SentencePiece BOS/EOS
  /<\/?s>/g,
  // Llama instruction markers
  /\[\/?INST\]/g,
  /\[\/?SYS\]/g,
  /\[\/?ASSISTANT\]/gi,
  /\[\/?USER\]/gi,
  // Trailing role labels
  /\bHuman:\s*$/i,
  /\bAssistant:\s*$/i,
  // Bracketed end-markers at the very tail
  /\[\s*END\s*\]\s*$/i,
  /\[\s*STOP\s*\]\s*$/i,
  /\[\s*DONE\s*\]\s*$/i,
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

// Trailing assistant-style coda lines, anchored against a leading newline
// boundary so they only match when they appear AT THE TAIL of the document.
const TRAILING_CODA_PATTERNS: RegExp[] = [
  /\n\s*(I\s+hope\s+(this|that)\s+helps|Hope\s+(this|that)\s+helps)[^\n]*\.?\s*$/i,
  /\n\s*If\s+you\s+have\s+any\s+(more|further|additional|other)?\s*questions[^\n]*\.?\s*$/i,
  /\n\s*(Please\s+)?Let\s+me\s+know\s+if[^\n]*\.?\s*$/i,
  /\n\s*(Please\s+)?Feel\s+free\s+to\s+(ask|reach\s+out|contact)[^\n]*\.?\s*$/i,
  /\n\s*As\s+(an\s+AI|a\s+language\s+model)[^\n]*\.?\s*$/i,
  /\n\s*I['’]m\s+here\s+to\s+help[^\n]*\.?\s*$/i,
  /\n\s*Thank\s+you\s+for\s+(using|reading|your\s+(time|patience|question))[^\n]*\.?\s*$/i,
];

const TAIL_INSPECTION_BYTES = 1500;
const MAX_CLEANUP_REMOVAL_RATIO = 0.20;

export interface TailCleanupReport {
  cleaned: string;
  changed: boolean;
  stopTokensStripped: number;
  trailingLinesRemoved: number;
  codaLinesRemoved: number;
  bytesRemoved: number;
  reverted: boolean;
  appliedStopTokenStrip: boolean;
  appliedCodaStrip: boolean;
  removedBytes: number;
}

/**
 * Canonical synthesizer-tail cleanup. Pure, idempotent, conservative.
 *
 *   - inspects only the trailing window (default 1500 chars)
 *   - strips recognised stop-token residue anywhere in the tail
 *   - strips a small whitelist of junk trailing lines (bare fences,
 *     dangling bullets, repeated punctuation runs, "[cutoff]" stubs)
 *   - strips trailing assistant-style coda lines ("I hope this helps",
 *     "Feel free to reach out", etc.)
 *   - if the candidate trim would remove more than `maxRatio` of the
 *     original length OR more than `maxBytes` characters, the input is
 *     returned UNCHANGED (safety net against catastrophic over-trimming).
 *   - whitespace-only result also returns the input unchanged.
 */
export function cleanOutputTailWithReport(
  input: string,
  opts: { tailWindow?: number; maxBytes?: number; maxRatio?: number } = {},
): TailCleanupReport {
  if (typeof input !== "string" || input.length === 0) {
    return {
      cleaned: input ?? "",
      changed: false,
      stopTokensStripped: 0,
      trailingLinesRemoved: 0,
      codaLinesRemoved: 0,
      bytesRemoved: 0,
      reverted: false,
      appliedStopTokenStrip: false,
      appliedCodaStrip: false,
      removedBytes: 0,
    };
  }

  const tailWindow = opts.tailWindow ?? TAIL_INSPECTION_BYTES;
  const maxRatio = opts.maxRatio ?? MAX_CLEANUP_REMOVAL_RATIO;
  // Default byte budget scales with the tail window so a small window
  // can't be defeated by a giant document. The legacy call site passes
  // an explicit `maxBytes` to lock in the prior behavior in tests.
  const defaultMaxBytes = Math.max(600, Math.floor(tailWindow * 0.6));
  const maxBytes = opts.maxBytes ?? defaultMaxBytes;

  const split = Math.max(0, input.length - tailWindow);
  const head = input.slice(0, split);
  let tail = input.slice(split);
  const originalTail = tail;

  // 1. Strip stop-token residue anywhere within the tail window.
  let stopTokensStripped = 0;
  for (const re of STOP_TOKEN_PATTERNS) {
    tail = tail.replace(re, () => {
      stopTokensStripped += 1;
      return "";
    });
  }

  // 2. Strip trailing assistant coda lines (anchored to end-of-string).
  //    Each pattern matches at most once per pass; loop until stable.
  let codaLinesRemoved = 0;
  for (let i = 0; i < 8; i += 1) {
    let matched = false;
    for (const re of TRAILING_CODA_PATTERNS) {
      const next = tail.replace(re, "");
      if (next !== tail) {
        tail = next.replace(/[\s\u00A0]+$/, "");
        codaLinesRemoved += 1;
        matched = true;
      }
    }
    if (!matched) break;
  }

  // 3. Collapse trailing "junk" lines one at a time until the bottom line
  //    is either substantive or whitespace.
  let trailingLinesRemoved = 0;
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
    // Long run of repeated punctuation (e.g. 40+ "▁" or 12+ identical
    // non-alphanum chars at the very end).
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
  const removalRatio = bytesRemoved / Math.max(1, input.length);
  const reverted = bytesRemoved > maxBytes || removalRatio > maxRatio;

  const appliedStopTokenStrip = stopTokensStripped > 0;
  const appliedCodaStrip = codaLinesRemoved > 0;

  if (reverted) {
    return {
      cleaned: input,
      changed: false,
      stopTokensStripped: 0,
      trailingLinesRemoved: 0,
      codaLinesRemoved: 0,
      bytesRemoved: 0,
      removedBytes: 0,
      reverted: true,
      appliedStopTokenStrip,
      appliedCodaStrip,
    };
  }

  const cleaned = head + tail;
  // Whitespace-only result: keep the original input.
  if (cleaned.replace(/[\s\u00A0]+/g, "").length === 0 && input.replace(/[\s\u00A0]+/g, "").length > 0) {
    return {
      cleaned: input,
      changed: false,
      stopTokensStripped: 0,
      trailingLinesRemoved: 0,
      codaLinesRemoved: 0,
      bytesRemoved: 0,
      removedBytes: 0,
      reverted: true,
      appliedStopTokenStrip,
      appliedCodaStrip,
    };
  }

  return {
    cleaned,
    changed: cleaned !== input,
    stopTokensStripped,
    trailingLinesRemoved,
    codaLinesRemoved,
    bytesRemoved,
    removedBytes: bytesRemoved,
    reverted: false,
    appliedStopTokenStrip,
    appliedCodaStrip,
  };
}

/**
 * Convenience wrapper for callers that only need the cleaned string.
 * Used by the storage chokepoint in `updateSessionSynthesizedOutput`.
 */
export function cleanOutputTail(input: string): string {
  return cleanOutputTailWithReport(input).cleaned;
}

// ─── Legacy compatibility shim ──────────────────────────────────────────────
//
// The synthesizer-boundary call site in phase-controller.ts uses this older
// struct shape. It now delegates to the canonical engine — one
// implementation, two surfaces. Do not add new logic here; extend
// `cleanOutputTailWithReport` instead.

export interface TailCleanupResult {
  cleaned: string;
  changed: boolean;
  stopTokensStripped: number;
  trailingLinesRemoved: number;
  bytesRemoved: number;
}

export function cleanupOutputTail(
  input: string,
  opts: { tailWindow?: number; maxBytes?: number } = {},
): TailCleanupResult {
  const r = cleanOutputTailWithReport(input, {
    tailWindow: opts.tailWindow ?? 1024,
    maxBytes: opts.maxBytes ?? 600,
    // Legacy callers enforce only `maxBytes`, not a ratio cap. Disable the
    // ratio guard here so behaviour matches the pre-consolidation API.
    maxRatio: 1,
  });
  return {
    cleaned: r.cleaned,
    changed: r.changed,
    stopTokensStripped: r.stopTokensStripped,
    // Legacy callers folded coda-line removal into trailingLinesRemoved.
    trailingLinesRemoved: r.trailingLinesRemoved + r.codaLinesRemoved,
    bytesRemoved: r.bytesRemoved,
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
    if (/^(the|a|an|this|that|these|those|it|them|some|any|all|each)$/i.test(label)) return;
    const key = label.toLowerCase().replace(/[\s_\-–—]+/g, " ").replace(/[^a-z0-9 ]/g, "").trim();
    if (key.length === 0 || seen.has(key)) return;
    seen.add(key);
    collected.push({ label, key });
  };

  const listIntro = /(?:required|include[ds]?|including|with|contain[s]?|must (?:have|contain|include)|should (?:have|contain|include))\s+(?:the\s+)?(?:following\s+)?sections?\s*[:\-—]?\s*([^.?!\n]{4,400})/gi;
  let m: RegExpExecArray | null;
  while ((m = listIntro.exec(text)) !== null) {
    const segment = m[1];
    const items = segment.split(/\s*(?:,|;|\band\b|\bor\b|\u2022|\|)\s*/i);
    for (const it of items) push(it);
  }

  const listBlock = /(?:include|contain|with sections?)\s*(?:the\s+)?(?:following\s+)?sections?\s*[:\-—]?\s*\n((?:\s*(?:[-*+•]|\d+[.)])\s+[^\n]{2,80}\n?){2,20})/gi;
  while ((m = listBlock.exec(text)) !== null) {
    const block = m[1];
    const lines = block.split(/\n+/);
    for (const line of lines) {
      const stripped = line.replace(/^\s*(?:[-*+•]|\d+[.)])\s+/, "").trim();
      if (stripped.length > 0) push(stripped);
    }
  }

  const explicitSection = /\b(?:include|add|provide|with|having)\s+(?:a|an|the)?\s*["“']?([A-Z][A-Za-z0-9 /&\-]{2,60})["”']?\s+section\b/g;
  while ((m = explicitSection.exec(text)) !== null) {
    push(m[1]);
  }

  return collected;
}

/**
 * Returns true if the output appears to contain a heading or labelled
 * occurrence of `section.key`.
 */
export function outputContainsSection(output: string, section: RequiredSection): boolean {
  if (typeof output !== "string" || output.length === 0) return false;
  const norm = (s: string): string =>
    s.toLowerCase().replace(/[\s_\-–—]+/g, " ").replace(/[^a-z0-9 ]/g, "").trim();

  const lines = output.split(/\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (line.length === 0 || line.length > 200) continue;
    let candidate: string | null = null;
    const mdHeading = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/);
    if (mdHeading) candidate = mdHeading[1];
    if (!candidate) {
      const bold = line.match(/^(?:\*\*|__)([^*_]{2,80})(?:\*\*|__)\s*:?\s*$/);
      if (bold) candidate = bold[1];
    }
    if (!candidate) {
      const colon = line.match(/^([A-Z][A-Za-z0-9 /&\-]{2,60})\s*:\s*$/);
      if (colon) candidate = colon[1];
    }
    if (!candidate) continue;
    if (norm(candidate) === section.key) return true;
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
 * Pure predicate for the periodic finalization watchdog.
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
