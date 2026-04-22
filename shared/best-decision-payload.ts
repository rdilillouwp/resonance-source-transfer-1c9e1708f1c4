// ═══════════════════════════════════════════════════════════════════════════
// BEST DECISION PAYLOAD — Task #989
//
// Single source of truth for the "freeze meaning after first acceptable
// synthesis" contract. The payload is captured ONCE at the entry to
// post-synthesis processing and is then carried through every downstream
// stage. Layers may surface-clean wording but MUST NOT replace the
// conclusion / action / rationale fields recorded here.
//
// Used by:
//   - server/lib/runtime/final-answer-synthesizer.ts
//   - server/lib/runtime/output/public-response-assembler.ts
//   - server/lib/runtime/output/public-response-for-session.ts
//   - server/lib/runtime/output/artifact-for-session.ts
//   - server/lib/artifact-quality/build-artifact.ts
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Immutable record of the first synthesis output that satisfied the
 * "usable decision" contract. Once locked, downstream layers may only
 * reference these fields — never overwrite them.
 *
 * Field-size caps are enforced at capture time so a malformed synthesis
 * cannot poison the snapshot.
 */
export interface BestDecisionPayload {
  conclusion: string;
  action: string;
  rationale: string;
  decisiveFactor?: string;
  /** Verbatim raw output the snapshot was lifted from. Capped to 16 KB. */
  rawOutput: string;
  capturedAt: number;
}

/**
 * Per-run debug record. Persists the three artifacts that, together,
 * let an operator audit "did the snapshot survive the pipeline?":
 *   - rawSynthesis : the synthesizer output the snapshot was lifted from
 *   - parsedSnapshot : the locked BestDecisionPayload (or null if none)
 *   - finalRendered : the public-facing answer string actually shipped
 *
 * Logged once per run via `logPipelinePreserveTriple`. Designed so
 * a grep for the run id in production logs surfaces the full trail.
 */
export interface PipelinePreserveTriple {
  runId: string;
  rawSynthesis: string;
  parsedSnapshot: BestDecisionPayload | null;
  finalRendered: string;
}

export function logPipelinePreserveTriple(t: PipelinePreserveTriple): void {
  const snap = t.parsedSnapshot;
  const conclusionMatch = snap
    ? t.finalRendered.includes(snap.conclusion)
    : null;
  const actionMatch = snap
    ? t.finalRendered.includes(snap.action)
    : null;
  console.log(
    `[PIPELINE-PRESERVE-TRIPLE] run=${t.runId}` +
    ` raw_len=${t.rawSynthesis.length}` +
    ` snapshot=${snap ? "locked" : "none"}` +
    ` final_len=${t.finalRendered.length}` +
    ` conclusion_preserved=${conclusionMatch}` +
    ` action_preserved=${actionMatch}`,
  );
  // Truncated body lines so a grep can pull the actual content too.
  console.log(`[PIPELINE-PRESERVE-TRIPLE] run=${t.runId} raw=${truncate(t.rawSynthesis, 400)}`);
  if (snap) {
    console.log(`[PIPELINE-PRESERVE-TRIPLE] run=${t.runId} snap_conclusion=${truncate(snap.conclusion, 200)}`);
    console.log(`[PIPELINE-PRESERVE-TRIPLE] run=${t.runId} snap_action=${truncate(snap.action, 200)}`);
  }
  console.log(`[PIPELINE-PRESERVE-TRIPLE] run=${t.runId} final=${truncate(t.finalRendered, 400)}`);
}

function truncate(s: string, n: number): string {
  if (!s) return "";
  return s.length <= n ? s : s.slice(0, n) + "…";
}

/** Hard size caps — defensive against malformed synthesis. */
const CAP_CONCLUSION = 2_000;   // 2 KB
const CAP_ACTION = 2_000;       // 2 KB
const CAP_RATIONALE = 4_000;    // 4 KB
const CAP_DECISIVE = 1_000;     // 1 KB
const CAP_RAW = 16_000;         // 16 KB

function clamp(s: string, max: number): string {
  if (!s) return "";
  return s.length <= max ? s : s.slice(0, max);
}

/**
 * Result of the "is this synthesis output usable?" gate.
 *
 *   usable === true  ⇒ caller MUST capture/preserve via bestDecisionPayload
 *   usable === false ⇒ caller may continue running normal repair stages
 */
export interface UsableDecision {
  usable: boolean;
  conclusion: string;
  action: string;
  rationale: string;
  decisiveFactor?: string;
}

// ── Detection helpers ────────────────────────────────────────────────────

/**
 * Generous label-based extractor. Looks for the canonical labels first,
 * then plain-language equivalents. Returns the body of the first matching
 * paragraph (capped to 800 chars) or empty string.
 */
function grabBody(text: string, rxs: RegExp[]): string {
  for (const rx of rxs) {
    const m = text.match(rx);
    if (m && m[1] && m[1].trim().length > 0) {
      // Take everything until the next label-style line, blank-line, or
      // canonical-shell HTML comment. Strip leading bullet whitespace.
      return m[1].trim().split(/\n{2,}|\n[A-Z][A-Z ]{2,}:|<!--/)[0].trim().slice(0, 800);
    }
  }
  return "";
}

const RX_CONCLUSION: RegExp[] = [
  /BOTTOM LINE\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
  /(?:^|\n)\s*DECISION\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
  /CONCLUSION\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
  /VERDICT\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
];

const RX_ACTION: RegExp[] = [
  /NEXT\s+(?:\d+\s+)?ACTIONS?\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
  /RECOMMENDED\s+ACTION\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
  /(?:^|\n)\s*(?:DO|ACTION)\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
  /WHAT\s+TO\s+DO\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
];

const RX_RATIONALE: RegExp[] = [
  /WHAT\s+MATTERS\s+MOST\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
  /RATIONALE(?:\s*\([^)]*\))?\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
  /(?:^|\n)\s*WHY\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
  /BECAUSE\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
];

const RX_DECISIVE: RegExp[] = [
  /DECISIVE\s+FACTOR\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
  /KEY\s+INSIGHT\s*:?\s*\n?([\s\S]+?)(?=\n[A-Z][A-Z ]{2,}\s*:|\n\n|<!--|$)/i,
];

/**
 * Heuristic: an "actionable" recommendation is a concrete instruction the
 * user can act on now, not a neutral reflection. Per Task #989 spec:
 *   - proceed / do not proceed / hold / delay pending X / verify Y / sign /
 *     reject / approve / launch / wait / stop / etc.
 *   - "Consider X", "You may want to think about Y", neutral summaries ⇒
 *     NOT actionable.
 */
const ACTIONABLE_VERBS = /\b(?:proceed|do not proceed|don'?t proceed|hold|delay|wait|stop|reject|accept|sign|do not sign|don'?t sign|approve|deny|verify|confirm|cancel|withdraw|advance|launch|ship|escalate|disclose|negotiate|pause|continue|start|begin|defer|abandon|invest|divest|hire|fire|exit|stay|go|leave|buy|sell|file|notify|report|remove|retain|raise|cut|raise prices|cut prices|switch|migrate|adopt|reject the offer|accept the offer)\b/i;
const NON_ACTIONABLE_PATTERNS: RegExp[] = [
  /^\s*(?:consider|you may want to|you might want to|it may be worth|reflect on|think about|here are some)/i,
];

function looksActionable(s: string): boolean {
  if (!s || s.trim().length < 4) return false;
  if (NON_ACTIONABLE_PATTERNS.some(rx => rx.test(s))) return false;
  return ACTIONABLE_VERBS.test(s);
}

/**
 * Public gate: does this synthesized output contain a clear conclusion +
 * a clear (actionable) recommendation + a coherent rationale tied to that
 * action? Returns the extracted fields when usable.
 *
 * Per Task #989 lock rule: we never accept fallback filler, generic
 * advisory text, or summaries — `looksActionable` enforces that on the
 * action field, and we require all three fields to be present.
 */
export function evaluateUsableDecision(text: string): UsableDecision {
  const empty: UsableDecision = { usable: false, conclusion: "", action: "", rationale: "" };
  if (!text || text.trim().length < 80) return empty;

  const conclusion = grabBody(text, RX_CONCLUSION);
  const action = grabBody(text, RX_ACTION);
  const rationale = grabBody(text, RX_RATIONALE);
  const decisiveFactor = grabBody(text, RX_DECISIVE);

  // Fallback for conclusion only — labels can be imperfect, but content
  // must still be substantial. Action and rationale are NEVER inferred
  // from a missing label; that would weaken the lock rule.
  let finalConclusion = conclusion;
  if (!finalConclusion && text.length > 240) {
    const firstPara = text.replace(/<!--[\s\S]*?-->/g, " ").trim().split(/\n{2,}/)[0].trim();
    if (firstPara.length >= 40 && firstPara.length <= 600) finalConclusion = firstPara;
  }

  if (!finalConclusion || !action || !rationale) return empty;
  if (!looksActionable(action)) {
    return { usable: false, conclusion: finalConclusion, action, rationale };
  }

  return {
    usable: true,
    conclusion: finalConclusion,
    action,
    rationale,
    decisiveFactor: decisiveFactor || undefined,
  };
}

/**
 * Lock a snapshot. Caller must have already verified `evaluateUsableDecision(...).usable`.
 * Enforces field-size caps. Read-only by convention — never mutate the
 * returned object after capture.
 */
export function lockBestDecisionPayload(
  rawOutput: string,
  d: { conclusion: string; action: string; rationale: string; decisiveFactor?: string },
): BestDecisionPayload {
  return Object.freeze({
    conclusion: clamp(d.conclusion, CAP_CONCLUSION),
    action: clamp(d.action, CAP_ACTION),
    rationale: clamp(d.rationale, CAP_RATIONALE),
    decisiveFactor: d.decisiveFactor ? clamp(d.decisiveFactor, CAP_DECISIVE) : undefined,
    rawOutput: clamp(rawOutput, CAP_RAW),
    capturedAt: Date.now(),
  }) as BestDecisionPayload;
}

/**
 * Defensive parser for snapshots loaded from session storage. Returns
 * null when the input is missing required fields or fails type checks.
 */
export function readBestDecisionPayloadFromUnknown(v: unknown): BestDecisionPayload | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const conclusion = typeof o.conclusion === "string" ? o.conclusion : "";
  const action = typeof o.action === "string" ? o.action : "";
  const rationale = typeof o.rationale === "string" ? o.rationale : "";
  if (!conclusion || !action || !rationale) return null;
  return {
    conclusion: clamp(conclusion, CAP_CONCLUSION),
    action: clamp(action, CAP_ACTION),
    rationale: clamp(rationale, CAP_RATIONALE),
    decisiveFactor: typeof o.decisiveFactor === "string" ? clamp(o.decisiveFactor, CAP_DECISIVE) : undefined,
    rawOutput: typeof o.rawOutput === "string" ? clamp(o.rawOutput, CAP_RAW) : "",
    capturedAt: typeof o.capturedAt === "number" ? o.capturedAt : 0,
  };
}

// ── Recovery helper (the one shared chokepoint) ──────────────────────────

/**
 * Result of a snapshot-driven public field rebuild. All fields are
 * literal slices of `payload`; we never paraphrase, summarize, or
 * reinterpret. Callers decide what to do with `recoverable === false`.
 */
export interface RecoveryResult {
  recoverable: boolean;
  answer?: string;
  confidenceReason?: string;
  recommendedAction?: string;
  decisiveFactor?: string;
  rationaleBullets?: string[];
}

/**
 * Mandatory-recovery contract (Task #989, §5):
 *   "Before any downgrade or collapse, attempt to rebuild the public
 *    answer from bestDecisionPayload. If conclusion and action can be
 *    restored from snapshot, the run must not collapse."
 *
 * This helper is the SINGLE place that performs that rebuild. Used by
 * both the synthesizer-side preservation logic and the assembler-side
 * recovery path so they cannot drift.
 *
 * Recovery rules:
 *   - Literal preservation only — no paraphrasing.
 *   - `recoverable === true` requires conclusion + action both intact.
 *   - Missing rationale or decisiveFactor does not block recovery; they
 *     are simply omitted from the rebuilt fields.
 */
export function recoverFromSnapshot(payload: BestDecisionPayload | null | undefined): RecoveryResult {
  if (!payload || !payload.conclusion || !payload.action) {
    return { recoverable: false };
  }
  const result: RecoveryResult = {
    recoverable: true,
    answer: payload.conclusion,
    recommendedAction: payload.action,
  };
  if (payload.rationale) {
    result.confidenceReason = payload.rationale;
    // Split rationale into bullets if it already contains them; otherwise
    // hand back a single-element list. Splitting is mechanical, not
    // semantic — we only break on actual bullet markers.
    const bullets = payload.rationale
      .split(/\n+/)
      .map(l => l.replace(/^\s*[-•*]\s*/, "").trim())
      .filter(l => l.length > 0);
    result.rationaleBullets = bullets.length > 0 ? bullets : [payload.rationale];
  }
  if (payload.decisiveFactor) result.decisiveFactor = payload.decisiveFactor;
  return result;
}
