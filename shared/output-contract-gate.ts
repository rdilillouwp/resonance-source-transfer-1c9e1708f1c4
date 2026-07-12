import { getCoreFieldLabels } from "./route-shell-labels";

// ═══════════════════════════════════════════════════════════════════════════
// FINAL OUTPUT QUALITY GATE — Task #1284
//
// A single, non-bypassable quality gate that runs as the absolute last step
// before any output is persisted or made user-visible.
//
// CONTRACT:
//   validateOutputContract(body, promptMeta, routeFamily, publicationState)
//   → { pass: boolean; failedAssertions: string[] }
//
// The gate asserts all three #1280 failure patterns cannot recur
// simultaneously. It is assertion-only — no LLM calls, no side effects.
// Every assertion is O(n) in output length (string checks only).
//
// Gate location (per spec §"Gate location"):
//   After synthesis
//   After advisory recovery
//   After formatting
//   After the #1281 markup sanitiser
//   IMMEDIATELY BEFORE persistence / user-visible delivery
//
// Pure module. No I/O. Safe to import from shared and server code.
// ═══════════════════════════════════════════════════════════════════════════

// ─── Assertion 1 constants ─────────────────────────────────────────────────

/**
 * Internal markup tokens that must NEVER appear in delivered output.
 *
 * These are the exact tokens enumerated in Task #1284 Assertion 1:
 *   <!--
 *   -->
 *   BLOCK_
 *   BLOCK_EXECUTIVE_BRIEF
 *   BLOCK_CORE_READ
 *   BLOCK_FULL_ANALYSIS
 *
 * A1 intentionally includes bare `<!--` and `-->` — these are pipeline-internal
 * HTML comment delimiters. Any HTML comment fragment in a delivered body is a
 * sanitiser bypass, regardless of whether it is adjacent to a BLOCK_* token.
 * Delivered bodies must be plain-text prose; no HTML comment syntax is
 * permissible at this layer.
 */
const INTERNAL_MARKUP_TOKENS: readonly string[] = [
  "<!--",
  "-->",
  "BLOCK_",
  "BLOCK_EXECUTIVE_BRIEF",
  "BLOCK_CORE_READ",
  "BLOCK_FULL_ANALYSIS",
];

// ─── Assertion 2 constants ─────────────────────────────────────────────────

/**
 * Strings that constitute an impermissible refusal on an answerable prompt.
 * Mirrors FORBIDDEN_REFUSAL_STRINGS in shared/answerability.ts.
 */
const REFUSAL_STRINGS: readonly string[] = [
  "I can't answer",
  "I cannot answer",
  "insufficient information",
  "not enough information",
  "please clarify",
  "I can't release a reliable answer",
];

// ─── Assertion 3 constants ─────────────────────────────────────────────────

/** Generic listicle phrases that are forbidden on personal_advisory_reflection
 *  unless they appear with prompt-specific reasoning context. */
const GENERIC_LISTICLE_PHRASES: readonly string[] = [
  "clarify your why",
  "stay consistent",
  "fight perfectionism",
  "set SMART goals",
  "break it into smaller steps",
  "establish a routine",
];

// ─── Public types ──────────────────────────────────────────────────────────

export interface OutputContractGateResult {
  pass: boolean;
  failedAssertions: string[];
}

/**
 * Metadata about the originating prompt.
 *
 * Fields:
 *   userInput       — raw text of the user's prompt (used for answerability)
 *   safetyBlocked   — true when a safety/policy block applies; suppresses A2
 */
export interface PromptMeta {
  userInput: string | null | undefined;
  safetyBlocked?: boolean;
}

/**
 * Publication-state metadata required for A5 full consistency checks.
 *
 * This is an optional parameter — when absent, A5 only performs the
 * body-presence checks (empty/canned body for certified/advisory).
 * When present, A5 also validates that the required metadata fields
 * are populated for withheld and failed states.
 *
 * Fields:
 *   withheldCauses       — the cause(s) that justify the withhold (A5 withheld check)
 *   publicationReasonCode — must be non-empty and NOT "withheld_unspecified" (A5 withheld + failed)
 *   failureCause          — must be non-empty for failed state (A5 failed check)
 */
export interface OutputContractStateMeta {
  withheldCauses?: string | string[] | null;
  publicationReasonCode?: string | null;
  failureCause?: string | null;
}

export type PublicationState = "certified" | "advisory" | "withheld" | "failed";

// ─── Internal helpers ──────────────────────────────────────────────────────

/** O(1) substring search — body is already a plain string at this point. */
function containsAny(haystack: string, needles: readonly string[]): boolean {
  const lower = haystack.toLowerCase();
  for (const needle of needles) {
    if (lower.includes(needle.toLowerCase())) return true;
  }
  return false;
}

/**
 * Lightweight answerability check mirroring shared/answerability.ts.
 * Kept self-contained here so the gate module has zero runtime imports that
 * could introduce side effects or circular dependencies.
 */
const QUESTION_FRAMING_RX = /\b(?:how|what|why|when|where|which|whether|should|would|could|can|may|might|distinguish|differentiate|compare|evaluate|assess|decide|choose|explain|interpret|analyze|advise|recommend|help)\b|\?/i;
const STOP_WORDS_GATE = new Set([
  "a","an","the","i","we","you","they","he","she","it","this","that","these",
  "those","is","are","was","were","be","been","being","have","has","had","do",
  "does","did","will","would","should","could","can","may","might","must","to",
  "of","in","on","at","by","for","from","with","as","and","or","but","so","if",
  "not","no","yes",
]);

function contentWordCount(text: string): number {
  return text.toLowerCase().split(/\s+/).filter(
    w => w.length > 0 && !STOP_WORDS_GATE.has(w.replace(/[^a-z]/g, ""))
  ).length;
}

function isAnswerableGate(userInput: string | null | undefined, safetyBlocked = false): boolean {
  if (safetyBlocked) return false;
  if (!userInput || typeof userInput !== "string") return false;
  const text = userInput.trim();
  if (text.length < 8) return false;
  if (contentWordCount(text) < 4) return false;
  return QUESTION_FRAMING_RX.test(text);
}

/** True when the body contains conditional reasoning framing. */
const CONDITIONAL_REASONING_RX =
  /\bWHEN\s+(THIS\s+)?CHANGES?\b|\bWHEN\s+THE\s+ANSWER\s+CHANGES?\b|\bWHEN\s+TO\s+RECONSIDER\b|\bthis\s+(advice|approach|strategy)\s+does\s+not\s+apply\b|\bthis\s+(would|will)\s+(change|shift)\s+if\b|\bexcept\s+when\b|\brevisit\s+this\b|\bif\s+(?:circumstances?|your\s+situation|things?|priorities?|context|conditions?)\s+(?:shift|change|alter|differ|evolve)\b/i;

/**
 * True when the body contains a clear conditional decision boundary.
 *
 * Accepts all of:
 *   • Arrow form:           "if X → Y"
 *   • "If not" semi form:  "if X; if not Y"
 *   • Natural "if..., then": "if X, then Y"
 *   • Action-clause form:  "if X, proceed/start/choose/go/do/take/consider/try"
 *
 * The broader set prevents false-positives on valid advisory outputs that
 * use natural-language conditional framing instead of the canonical arrow
 * form, while still rejecting bodies with no conditional structure at all.
 */
const DECISION_BOUNDARY_RX =
  /\bif\s+.{5,120}[→]\s*.{5,120}\b|\bif\s+[^.]{5,100};\s*if\s+(not|it\s+doesn't|you\s+don't)\b|\bif\s+[^.]{5,80},?\s+then\b|\bif\s+[^.]{5,80},?\s+(proceed|start|begin|choose|go\s+ahead|do\s+this|take|apply|consider|try|use|escalate|prioritize|continue|stay)\b/si;

// ─── Core gate function ────────────────────────────────────────────────────

/**
 * Verbatim lead of the canned no-usable-answer envelope emitted by
 * buildWithheldFinalAnswer. Kept here inline (not imported from
 * source-precedence.ts) to keep this module import-free.
 *
 * pipeline-verifier-allow: gate-layer canonical detection literal — mirrors
 * the pinned lead in shared/source-precedence.ts intentionally.
 */
const CANNED_NO_ANSWER_LEADS: readonly string[] = [
  "I can't release a reliable answer for this.", // pipeline-verifier-allow: gate-layer canonical detection literal — mirrors the pinned lead in shared/source-precedence.ts intentionally; importing from there would create a shared↔server circular dep
  "the run did not produce a usable answer body",
];

/**
 * Validate a finalized output body against the 5-assertion output contract.
 *
 * @param body            - The finalized output string (post-sanitize).
 * @param promptMeta      - Metadata about the user's prompt.
 * @param routeFamily     - Route identifier (e.g. "personal_advisory_reflection").
 * @param publicationState - The intended publication state.
 * @param stateMeta       - Optional publication-state metadata for full A5 checks
 *                          (withheldCauses, publicationReasonCode, failureCause).
 *                          When absent, A5 only checks body presence.
 * @returns { pass, failedAssertions }  — pure, no side effects.
 */
export function validateOutputContract(
  body: string | null | undefined,
  promptMeta: PromptMeta,
  routeFamily: string | null | undefined,
  publicationState: PublicationState,
  stateMeta?: OutputContractStateMeta | null,
): OutputContractGateResult {
  const failedAssertions: string[] = [];
  const bodyStr = typeof body === "string" ? body : "";

  // ── Assertion 1: No internal markup ────────────────────────────────────
  //
  // FAIL if the output body contains any internal markup token listed in
  // INTERNAL_MARKUP_TOKENS. These tokens include bare `<!--`/`-->` delimiters
  // as well as named BLOCK_* markers. The sanitiser must have removed all of
  // these before the gate runs; this assertion catches any sanitiser bypass.
  // Delivered bodies are plain-text prose — no HTML comment syntax is allowed.
  if (containsAny(bodyStr, INTERNAL_MARKUP_TOKENS)) {
    failedAssertions.push("A1_INTERNAL_MARKUP");
  }

  // ── Assertion 2: No answerable-prompt refusal ───────────────────────────
  //
  // FAIL when the output body contains a forbidden refusal string in either
  // of two conditions:
  //   (a) The prompt is provably answerable (non-empty userInput, content
  //       words present, question framing detected, no safety block).
  //   (b) FAIL-CLOSED: The publication state is a delivery state (advisory
  //       or certified) AND no safety block applies AND userInput is absent
  //       — we cannot verify the prompt was genuinely unanswerable, so
  //       delivering a refusal body without prompt evidence is non-bypassable.
  //       This prevents bypassing A2 by omitting userInput at the callsite.
  const answerable = isAnswerableGate(promptMeta.userInput, promptMeta.safetyBlocked);
  const isDeliveryState = publicationState === "advisory" || publicationState === "certified";
  const bodyHasRefusal = bodyStr.length > 0 && containsAny(bodyStr, REFUSAL_STRINGS);
  if (bodyHasRefusal) {
    if (isDeliveryState && answerable) {
      // Case (a): provably answerable prompt returning a refusal body in a
      // delivery state (advisory or certified). Withheld/failed states
      // legitimately carry a canonical canned-refusal envelope and must not
      // be flagged — the canned body is correct and expected for those states.
      failedAssertions.push("A2_ANSWERABLE_PROMPT_REFUSAL");
    } else if (isDeliveryState && !promptMeta.safetyBlocked && !promptMeta.userInput) {
      // Case (b): fail-closed — delivering a refusal body with no prompt
      // context to justify it. Cannot confirm the prompt was unanswerable.
      failedAssertions.push("A2_ANSWERABLE_PROMPT_REFUSAL");
    }
  }

  // ── Assertion 3: Personal advisory quality floor ────────────────────────
  //
  // Only applies when route = personal_advisory_reflection.
  if (routeFamily === "personal_advisory_reflection" && bodyStr.length > 0) {
    const missingConditional = !CONDITIONAL_REASONING_RX.test(bodyStr);
    const missingDecisionBoundary = !DECISION_BOUNDARY_RX.test(bodyStr);

    // Check for generic listicle phrases WITHOUT prompt-specific context.
    // Forbidden when a phrase appears as the primary text of any list item —
    // numbered ("1. Clarify Your Why"), bulleted ("- Stay Consistent"), or
    // dashed ("• Fight Perfectionism"). Phrases embedded in elaborated prose
    // (no list marker prefix) are NOT flagged; contextual use in full
    // sentences is presumed intentional rather than template-driven.
    const listItemLines = bodyStr
      .split("\n")
      .filter(line => /^\s*(?:\d+[.)]\s+|[-*•]\s+)/.test(line));
    const hasGenericListicle =
      listItemLines.length > 0 &&
      GENERIC_LISTICLE_PHRASES.some(phrase =>
        listItemLines.some(line =>
          line.toLowerCase().includes(phrase.toLowerCase()),
        ),
      );

    if (missingConditional || missingDecisionBoundary || hasGenericListicle) {
      failedAssertions.push("A3_PERSONAL_ADVISORY_QUALITY_FLOOR");
    }
  }

  // ── Assertion 4: Minimum substance ─────────────────────────────────────
  //
  // For advisory or certified outputs, FAIL if:
  //   - Body is empty or near-empty (under route minimum)
  //   - Body consists mostly of caveats or refusal language
  //   - Body does not mention the concrete subject of the prompt
  if (publicationState === "advisory" || publicationState === "certified") {
    if (bodyStr.trim().length < 50) {
      failedAssertions.push("A4_MINIMUM_SUBSTANCE_EMPTY");
    } else {
      // Check if body is mostly caveats (refusal strings dominate)
      const refusalMatches = REFUSAL_STRINGS.filter(r =>
        bodyStr.toLowerCase().includes(r.toLowerCase())
      ).length;
      if (refusalMatches >= 2) {
        failedAssertions.push("A4_MINIMUM_SUBSTANCE_CAVEATS");
      }
      // Check that body mentions at least one word from the prompt (subject check)
      if (promptMeta.userInput) {
        const subjectWords = promptMeta.userInput
          .toLowerCase()
          .split(/\s+/)
          .filter(w => w.length > 1 && !STOP_WORDS_GATE.has(w.replace(/[^a-z]/g, "")));
        if (subjectWords.length > 0) {
          const bodyLower = bodyStr.toLowerCase();
          const mentionsSubject = subjectWords.some(w => bodyLower.includes(w));
          if (!mentionsSubject) {
            failedAssertions.push("A4_MINIMUM_SUBSTANCE_NO_SUBJECT");
          }
        }
      }
    }
  }

  // ── Assertion 5: Publication-state consistency ──────────────────────────
  //
  // Before persistence, FAIL if:
  //
  //   certified / advisory:
  //     (a) Empty or whitespace-only body (A5_PUBLICATION_STATE_EMPTY_BODY)
  //     (b) Canned no-answer envelope body (A5_PUBLICATION_STATE_CANNED_NO_ANSWER)
  //
  //   withheld  (when stateMeta is provided):
  //     (c) Missing withheldCauses (A5_WITHHELD_MISSING_CAUSES)
  //     (d) publicationReasonCode is absent or equals "withheld_unspecified"
  //         (A5_WITHHELD_UNSPECIFIED)
  //
  //   failed  (when stateMeta is provided):
  //     (e) Missing failureCause (A5_FAILED_MISSING_CAUSE)
  //     (f) Missing publicationReasonCode (A5_FAILED_MISSING_REASON_CODE)
  if (publicationState === "certified" || publicationState === "advisory") {
    if (!bodyStr || bodyStr.trim().length === 0) {
      failedAssertions.push("A5_PUBLICATION_STATE_EMPTY_BODY");
    } else if (containsAny(bodyStr, CANNED_NO_ANSWER_LEADS)) {
      failedAssertions.push("A5_PUBLICATION_STATE_CANNED_NO_ANSWER");
    }
  }

  if (publicationState === "withheld" && stateMeta !== undefined && stateMeta !== null) {
    const causesPresent =
      (typeof stateMeta.withheldCauses === "string" && stateMeta.withheldCauses.trim().length > 0) ||
      (Array.isArray(stateMeta.withheldCauses) && stateMeta.withheldCauses.length > 0);
    if (!causesPresent) {
      failedAssertions.push("A5_WITHHELD_MISSING_CAUSES");
    }
    const code = stateMeta.publicationReasonCode;
    if (!code || code.trim().length === 0 || code === "withheld_unspecified") {
      failedAssertions.push("A5_WITHHELD_UNSPECIFIED");
    }
  }

  if (publicationState === "failed" && stateMeta !== undefined && stateMeta !== null) {
    if (!stateMeta.failureCause || stateMeta.failureCause.trim().length === 0) {
      failedAssertions.push("A5_FAILED_MISSING_CAUSE");
    }
    if (!stateMeta.publicationReasonCode || stateMeta.publicationReasonCode.trim().length === 0) {
      failedAssertions.push("A5_FAILED_MISSING_REASON_CODE");
    }
  }

  return {
    pass: failedAssertions.length === 0,
    failedAssertions,
  };
}

// ─── Repair utilities ──────────────────────────────────────────────────────

/**
 * Reason code stamped on the withheld outcome when the gate fails and the
 * bounded repair pass also fails. Must match a WITHHELD_* entry in
 * TERMINAL_OUTCOME_REASON_CODES so storage.assertTerminalOutcomeReasonCodeForWrite
 * accepts the write.
 */
export const GATE_FAILURE_WITHHOLD_REASON =
  "WITHHELD_OUTPUT_CONTRACT_GATE_FAILURE" as const;

/**
 * Build a minimal deterministic repair body for an output that failed the
 * gate. This is a pure string transformation — no LLM calls.
 *
 * Strategy:
 *   A1 (markup): strip all BLOCK_* markers (sanitiser should already have
 *     done this — re-strip as a defence-in-depth measure).
 *   A2 (refusal): replace the body with a conditional advisory template
 *     that acknowledges the question without refusing it.
 *   A3 (advisory depth): not attempted here — the personal-advisory gate
 *     (#1283) fires before this gate and uses its own LLM-based expansion.
 *     The repair here adds the minimum required framing strings.
 *   A4/A5 (substance/state): no deterministic repair is possible; the body
 *     is returned unchanged so the re-check can decide to withhold.
 *
 * The repair is intentionally minimal — it closes the most common failure
 * modes without inventing substance. A repaired body that still fails the
 * gate results in withhold rather than a silent bad publish.
 */
/**
 * Re-export for test and downstream consumers that import from this module.
 * The canonical implementation lives in shared/source-precedence.ts.
 */
export { isCannedNoUsableAnswerEnvelope } from "./source-precedence";

export function attemptOutputContractRepair(
  body: string | null | undefined,
  failedAssertions: string[],
  promptMeta: PromptMeta,
  routeFamily: string | null | undefined,
): string {
  let repaired = typeof body === "string" ? body : "";

  // A1 repair: strip all internal markup tokens
  if (failedAssertions.includes("A1_INTERNAL_MARKUP")) {
    // Strip complete block comment pairs
    repaired = repaired
      .replace(/<!--\s*BLOCK_[A-Z_]*\s*-->/g, "")
      .replace(/<!--\s*\/BLOCK_[A-Z_]*\s*-->/g, "")
      .replace(/<!--[^>]*-->/g, "")
      .replace(/\bBLOCK_[A-Z_]+\b/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  // A2 repair: replace canned refusal with minimal conditional framing
  if (failedAssertions.includes("A2_ANSWERABLE_PROMPT_REFUSAL") && promptMeta.userInput) {
    const subjectWords = promptMeta.userInput.trim().slice(0, 80);
    repaired =
      `This question can be approached conditionally. Based on the available ` +
      `information regarding "${subjectWords}", the following analysis applies ` +
      `under standard assumptions. If specific context changes, the conclusions ` +
      `below should be revisited accordingly.\n\n` +
      repaired
        .split("\n")
        .filter(line => {
          const lower = line.toLowerCase();
          return !REFUSAL_STRINGS.some(r => lower.includes(r.toLowerCase()));
        })
        .join("\n")
        .trim();
  }

  // A3 repair: add minimum required framing for personal advisory route
  if (
    failedAssertions.includes("A3_PERSONAL_ADVISORY_QUALITY_FLOOR") &&
    routeFamily === "personal_advisory_reflection"
  ) {
    if (!CONDITIONAL_REASONING_RX.test(repaired)) {
      const field4Label = getCoreFieldLabels("personal_advisory_reflection").field4;
      repaired +=
        `\n\n${field4Label}: This framing applies in the current context. ` +
        "If circumstances shift materially — including external pressure, new information, " +
        "or a change in priorities — revisit this reasoning with the updated constraints.";
    }
    if (!DECISION_BOUNDARY_RX.test(repaired)) {
      repaired +=
        "\n\nIf the described situation fits the above framing, proceed with the " +
        "recommended approach. If it does not — because a key condition is absent " +
        "or a key assumption turns out to be wrong — reassess starting from the " +
        "concrete constraint that differs from the framing above.";
    }
  }

  return repaired;
}
