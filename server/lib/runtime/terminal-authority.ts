// V2-bypassed at the entry point (line ~206); under V2 the V1 column-write
// branches are unreachable. File kept for V1 sessions; no new mirrors added.
/**
 * ═══════════════════════════════════════════════════════════════════════════
 * TERMINAL AUTHORITY LAYER
 *
 * Single source of truth that runs AFTER synthesis and BEFORE persistence /
 * response serialization. Guarantees that exactly ONE final verdict
 * (`certified` | `advisory` | `withheld` | `failed`) governs every
 * user-facing field on a session.
 *
 *  - publicationState
 *  - finalStatus / outputStatus
 *  - synthesizedOutput (the body the user reads)
 *  - terminalAssessment.delivery_tier / certification_passed / blocking_failures
 *  - adaptiveIntelligence.confidenceLevel / confidenceJustification
 *
 * The spec uses `session.publication_state`, `session.synthesized_output.standard_output`,
 * `session.adaptive_intelligence`, etc. Those are illustrative names — the
 * real Drizzle columns are camelCase (`publicationState`, `synthesizedOutput`,
 * `adaptiveIntelligence`). The mapping is preserved 1:1 in semantics; only
 * the field-access syntax is adapted to the real schema.
 *
 * Note: `standardOutput` is the protected vanilla-AI BASELINE and is never
 * overwritten here (see schema comment at `shared/schema.ts:62`). The
 * outgoing answer body is `synthesizedOutput`.
 * ═══════════════════════════════════════════════════════════════════════════
 */

import type { Session } from "@shared/schema";
import { isNonDecisionAdvisoryFamilyString } from "./phase-classification";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

export type TerminalVerdict = "certified" | "advisory" | "withheld" | "failed";

export interface TerminalAuthorityResult {
  verdict: TerminalVerdict;
  rewritten: boolean;
  reasons: string[];
  changedFields: string[];
}

/**
 * STEP 3 — Rewrite the body so a `certified` recommendation is replaced with
 * advisory framing. Removes high-confidence verbs and rewrites known canonical
 * blocks (BLOCK_EXECUTIVE_BRIEF, BLOCK_CONFIDENCE).
 *
 * Task #2192: `routeFamily` parameter added. For non-decision advisory sessions
 * (grief, relationship, personal reflection), the `\bshould\b → "may"` replacement
 * is suppressed because "should" is natural and correct in supportive language
 * ("you should not blame yourself"). Other replacements remain active for all routes.
 */
export function rewriteToAdvisory(
  text: string,
  _confidence: string = "low",
  routeFamily?: string | null,
  opts?: { earned?: boolean; downgradeCause?: string[] },
): string {
  if (!text) return text;
  let out = text;

  // Task #2231 (R3): an EARNED downgrade (measured Medium/High confidence and
  // no answer-critical failures — the downgrade cause is a non-answer
  // formality) keeps the recommendations the analysis actually earned. Only
  // certification-level claims are rewritten: the body may still recommend,
  // but it must not claim certified/high-confidence status.
  const earned = opts?.earned === true;

  if (!earned) {
    // Remove recommendation language. Word-boundary protected so we don't mangle
    // longer words that contain these substrings.
    out = out.replace(/\brecommended\b/gi, "tentatively considered");
    out = out.replace(/\brecommendation\b/gi, "tentative consideration");
    // Task #2192: skip "should" → "may" replacement for non-decision advisory routes.
    // Supportive language like "you should not blame yourself" or "you should take the
    // time you need" is semantically correct in grief/relationship contexts — replacing
    // it with "may" degrades the output without adding advisory accuracy.
    if (!isNonDecisionAdvisoryFamilyString(routeFamily)) {
      out = out.replace(/\bshould\b/gi, "may");
    }
    out = out.replace(/\bbest option\b/gi, "tentative option");
  }

  const confidenceWord = earned && /^(medium|high)$/i.test(_confidence) ? _confidence.toLowerCase() : "low";
  out = out.replace(/\bhigh confidence\b/gi, `${confidenceWord === "high" ? "measured" : confidenceWord} confidence`);

  if (!earned) {
    // Replace executive brief
    out = out.replace(
      /<!--\s*BLOCK_EXECUTIVE_BRIEF\s*-->[\s\S]*?<!--\s*\/BLOCK_EXECUTIVE_BRIEF\s*-->/,
      `<!-- BLOCK_EXECUTIVE_BRIEF -->
No definitive recommendation can be made under current uncertainty.
The situation requires further validation before action.
<!-- /BLOCK_EXECUTIVE_BRIEF -->`,
    );
  }

  // Replace confidence block
  const causeText = (opts?.downgradeCause ?? []).filter(Boolean).slice(0, 4).join(", ");
  out = out.replace(
    /<!--\s*BLOCK_CONFIDENCE\s*-->[\s\S]*?<!--\s*\/BLOCK_CONFIDENCE\s*-->/,
    earned
      ? `<!-- BLOCK_CONFIDENCE -->
Measured confidence: ${_confidence}. This output is advisory rather than certified${causeText ? ` because of non-answer issues: ${causeText}` : ""}. The recommendation itself reflects the completed analysis.
<!-- /BLOCK_CONFIDENCE -->`
      : `<!-- BLOCK_CONFIDENCE -->
Confidence is insufficient for a definitive recommendation due to unresolved uncertainty and incomplete validation.
<!-- /BLOCK_CONFIDENCE -->`,
  );

  return out;
}

/**
 * STEP 4 — Inject the system's confidence level into the body if a confidence
 * block is present. Idempotent: rewrites the BLOCK_CONFIDENCE contents in-place.
 */
export function injectConfidence(text: string, confidenceLevel: string): string {
  if (!text || !confidenceLevel) return text;
  return text.replace(
    /(<!--\s*BLOCK_CONFIDENCE\s*-->)[\s\S]*?(<!--\s*\/BLOCK_CONFIDENCE\s*-->)/,
    `$1\nSystem confidence: ${confidenceLevel}.\n$2`,
  );
}

/**
 * STEP 10 — Hard invariant. Throws if an advisory body still contains
 * recommendation language. Used at the very end of `enforceTerminalAuthority`.
 */
export function assertAdvisoryInvariant(verdict: TerminalVerdict, body: string, earned: boolean = false): void {
  if (verdict !== "advisory") return;
  if (!body) return;
  // Task #2231 (R3): earned advisory bodies legitimately keep recommendation
  // language — the invariant for them is only that no certification-level
  // confidence claim survives.
  if (earned) {
    if (/\bhigh confidence\b/i.test(body)) {
      throw new Error(
        "[TERMINAL-AUTHORITY] Invariant violation: earned advisory output still claims high confidence",
      );
    }
    return;
  }
  if (/\brecommended\b|\bbest option\b|\bhigh confidence\b/i.test(body)) {
    throw new Error(
      "[TERMINAL-AUTHORITY] Invariant violation: advisory output contains recommendation language",
    );
  }
}

/**
 * STEP 6 — Choose the canonical outgoing answer body for a session.
 * Spec ordering: `synthesized_output.standard_output || protocolOutput || standard_output`.
 * Real columns: `synthesizedOutput || (adaptiveIntelligence.finalPublicAnswer) || standardOutput`.
 */
export function selectCanonicalBody(session: Session): { body: string; source: string } {
  const ai = (session.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || {};
  const synth = (session.synthesizedOutput || "") as string;
  // Task #1250 (PUBLISH_MATRIX rule #3 — finalPublicAnswerSource leak):
  // The legacy V1 terminal-authority writer mirrors `source` into
  // `adaptiveIntelligence.finalPublicAnswerSource`, which is the same
  // field the canonical FinalPublicAnswerSource enum
  // (server/lib/runtime/final-answer-resolver.ts:104) governs. Emit
  // canonical labels here so the V1-active path matches V2's vocab and
  // the matrix harness's Rule #3 allowlist
  // (`canonical_synthesized_output | validated_public_decision_output |
  //  verified_phase_output | advisory_recovery`) accepts the row.
  // The non-canonical legacy strings ("synthesizedOutput",
  // "adaptiveIntelligence.finalPublicAnswer", "standardOutput") leaked
  // straight onto the live PUBLISH_MATRIX row #4 source column when V2
  // was off — this is the leak that close.
  if (synth && synth.length >= 10) return { body: synth, source: "canonical_synthesized_output" };
  // Decision-logic V2-only read on terminalOutcome.finalAnswer.
  // Under steady-state V2 this branch is dead (enforceTerminalAuthority
  // is V2-bypassed at line ~222); on rollback the V2 envelope is absent
  // and the function falls through to standardOutput.
  const env = (ai as { terminalOutcome?: { finalAnswer?: string | null } | null }).terminalOutcome;
  const fpa = typeof env?.finalAnswer === "string" && env.finalAnswer.length >= 10 ? env.finalAnswer : "";
  if (fpa) return { body: fpa, source: "validated_public_decision_output" };
  const std = (session.standardOutput || "") as string;
  if (std && std.length >= 10) return { body: std, source: "provisional_baseline_fallback" };
  return { body: "", source: "none" };
}

/**
 * STEP 1 / STEP 9 — Single entrypoint. Reads the session, computes the
 * authoritative verdict, applies all required rewrites, persists every
 * touched field, and asserts the invariant.
 *
 * Returns a structured summary; the persisted session is the source of truth.
 */
export async function enforceTerminalAuthority(
  sessionId: number,
): Promise<TerminalAuthorityResult> {
  // Permanent no-op: the V2 write path owns the full verdict pipeline.
  // persistTerminalOutcome is the sole terminal writer for all new sessions;
  // this pre-finalization writer must not race with it.
  return {
    verdict: "certified",
    rewritten: false,
    reasons: ["v2_terminal_outcome_active_bypass"],
    changedFields: [],
  };

}
