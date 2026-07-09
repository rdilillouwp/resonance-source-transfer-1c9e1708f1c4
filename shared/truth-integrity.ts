// ═══════════════════════════════════════════════════════════════════════════
// Truth Integrity Arbitration Layer (Task #1149 / Task #1153)
//
// Pure, deterministic, side-effect-free module that implements stage 5
// of the locked OUTPUT_FILTER_PIPELINE (truth_integrity_gate). Candidate
// collection is the gate's first internal step — not a separately-named
// pipeline stage.
//
// The gate is non-bypassable. Every public response must:
//   1. Pass through the gate. The gate internally collects its candidate
//      bodies (synth, baseline, advisoryRecovery) through stages 1-4 of
//      OUTPUT_FILTER_PIPELINE before arbitrating.
//   2. Be arbitrated by deterministic claim-overlap analysis here.
//   3. Have its posture and confidence forced to track the surviving
//      claim cluster. Downstream code may further DOWNGRADE these but
//      never override them upward.
//
// PATENT ANCHOR — DO NOT REWORD WITHOUT UPDATING THE CLAIMS
// CLUSTER AND `patent/scripts/check_vocabulary.sh`:
//
//   "The truth integrity arbitration layer is executed as a mandatory,
//   non-optional stage in the output pipeline, and no output may be
//   externally observable without passing through said layer."
//
// No I/O. Safe to import from client code. All inputs are strings.
// ═══════════════════════════════════════════════════════════════════════════

import {
  isSubstantiveSafeBody,
  repairCorruption,
  CANNED_NO_USABLE_ANSWER_LEAD,
  type SubstantiveSafeBodyOptions,
  type SubstantiveSafeBodyResult,
} from "./source-precedence";
import { sanitizePublicOutput } from "./sanitize-public-output";
import {
  buildWithheldFinalAnswer,
  PUBLIC_WITHHELD_ANSWER_PARTS,
} from "./terminal-outcome";

// ── Public types ────────────────────────────────────────────────────────────

/** The candidate slots collected at stage 5 (source_candidate_collection).
 *  `none` is reserved for the WITHHOLD path.
 *
 *  Task #1215 (F-002 — Baseline Authority Lock): the legacy
 *  `"baseline"` slot has been removed at the type level. Baseline
 *  (`standardOutput`) is comparison-only — never the protocol/proof
 *  answer — so the gate never collects, arbitrates, or chooses a
 *  baseline body. Removing the literal here makes any reintroduction
 *  a compile error rather than a silent data path. */
export type CandidateType = "synth" | "recovery" | "none";

/** Confidence tier reported alongside the gate's posture. */
export type ConfidenceTier = "high" | "medium" | "low" | "none";

/** Classification of a candidate body's *content character* — orthogonal
 *  to whether the slot passed pre-filters. Used to keep template
 *  abstain output (the legacy ADES "I cannot fully resolve…" envelope)
 *  from masquerading as a real synth/baseline/recovery candidate.
 *
 *  Values:
 *    - `real`             — substantive content (may still fail
 *                           pre-filters for other reasons, e.g. naked
 *                           estimates).
 *    - `template_abstain` — matches {@link isLegacyAbstainTemplate}
 *                           (legacy `PLAIN_LANGUAGE_WITHHOLD_MESSAGE`
 *                           from `server/lib/runtime/ades-containment.ts`).
 *                           Treated as non-viable by the gate.
 *    - `absent`           — no raw input supplied for this slot. */
export type CandidateOutputClass = "real" | "template_abstain" | "absent";

// ── Legacy abstain template detector ────────────────────────────────────────
//
// The legacy ADES `PLAIN_LANGUAGE_WITHHOLD_MESSAGE` envelope is the
// only abstain text that the synthesizer / final-answer-resolver path
// can emit upstream of the gate. When that text reaches us as a synth
// (or baseline / recovery) body the gate must NOT treat it as a real
// candidate — otherwise it gets clustered, scored as if it carried a
// claim, and published under `useful_but_conditional` posture instead
// of the canonical no-usable-answer envelope. This was the root
// cause of P0-1 in the persona-stress audit
// (`exports/persona-stress-test-2026-04-28/BUG_REPORT.md`).
//
// We duplicate the phrase set here (rather than import) so this
// module stays I/O-free and dependency-light per its file header.
// The phrases below match the locked detector already used by
// `shared/decision-recovery-contract.ts` and the validator suites in
// `tests/unit/output-validation-suites.test.ts`.

const LEGACY_ABSTAIN_PHRASES: readonly RegExp[] = [
  /\bconsiderations that cannot be fully resolved\b/i,
  /\bproviding a confident answer here would require certainty\b/i,
  /\bplease clarify the key constraints\b/i,
];

/** True ⇔ `body` contains any of the legacy ADES abstain template
 *  phrases. Match is whole-word and case-insensitive. Pure / no I/O. */
export function isLegacyAbstainTemplate(body: string | null | undefined): boolean {
  if (!body || typeof body !== "string") return false;
  for (const rx of LEGACY_ABSTAIN_PHRASES) {
    if (rx.test(body)) return true;
  }
  return false;
}

/** Posture vocabulary — mirrors `ConfidencePosture` in
 *  `shared/canonical-types.ts`. Re-declared so this module has zero
 *  dependency on the canonical-types graph. */
export type GatePosture =
  | "not_enough_signal"
  | "useful_but_conditional"
  | "strongly_supported";

/** Task #1223 — structured per-call-site reason for a WITHHOLD verdict.
 *  Internal-only: NOT emitted by {@link formatTruthIntegrityLogLine}
 *  (the locked log schema is byte-stable). Surfaced on
 *  {@link TruthIntegrityMetadata.withholdReasonCode} so the admin
 *  readback (`/api/admin/sessions/:id/adaptive-intelligence`) and
 *  the diagnostic harness can attribute each withhold to the exact
 *  branch that fired it without needing to re-run the gate.
 *
 *  The 6-value enum mirrors the 6 internal `withholdResult(...)` call
 *  sites inside {@link truthIntegrityGate}. Adding a new branch is a
 *  type error until the union is extended — this is the structural
 *  guarantee that "every withhold has a code" can be enforced at
 *  compile time.
 *
 *  Values:
 *    - `no_viable_candidate`         — `viable.length === 0` OR no
 *                                      arbitration dominant.
 *    - `repair_drift`                — Block E synth→recovery ladder
 *                                      exhausted (every viable slot
 *                                      tripped repair-drift).
 *    - `coherence_floor`             — dominant body's coherence
 *                                      score < 0.40 AND no alternate
 *                                      slot reached the 0.50 recovery
 *                                      floor.
 *    - `internal_contradiction`      — chosen body's claims internally
 *                                      contradict each other.
 *    - `agreement_decision_withhold` — defensive: the agreement-decision
 *                                      branch returned `withhold: true`
 *                                      after the recovery loop. Currently
 *                                      unreachable in practice (coherence
 *                                      floor catches the same condition
 *                                      first) but the code is wired so a
 *                                      future change to
 *                                      `deriveDecisionForAgreement` that
 *                                      starts withholding for new reasons
 *                                      is attributable in audits.
 *    - `banned_after_rewrite`        — Block D confidence-rewrite
 *                                      reintroduced banned language. */
export type WithholdReasonCode =
  | "no_viable_candidate"
  | "repair_drift"
  | "coherence_floor"
  | "internal_contradiction"
  | "agreement_decision_withhold"
  | "banned_after_rewrite";

/**
 * Task #2304 — canonical answer-delivery block-reason contract.
 *
 * Before Task #2304, three independent modules could each discard, null,
 * replace, or downgrade a synthesized candidate answer body on their own
 * criteria: `final-answer-synthesizer.ts`'s adversarial/repair-loop logic,
 * this file's `truthIntegrityGate` withhold path, and
 * `finalization-gate.ts`'s canned-envelope nulling ("CANNED-NULL") and
 * audit-log rescue filters. `truthIntegrityGate` already claimed (in
 * `ades-containment.ts` comments) to be the "sole authority", but that claim
 * did not hold — the other two sites acted independently and upstream of it.
 *
 * `authorizeAnswerDiscard` is the single typed checkpoint every discard site
 * must call before acting. It does not change *when* a site decides to
 * discard/null/replace/downgrade a body — each site keeps its own detection
 * logic (adversarial content, refusal language, canned-envelope match,
 * length/artifact floors, etc.) as an *input* to this call. What it adds is
 * a canonical, attributable record: a typed `WithholdReasonCode`, the calling
 * site's identity, and (optionally) a free-text detail string for logs. This
 * makes "who is allowed to discard a candidate answer, and why" answerable
 * from one place instead of three independently-evolving ones, and gives the
 * structural scanner (`scripts/audits/`) a single call-site pattern to grep
 * for when proving exhaustive coverage of the answer-discard defect class.
 *
 * `site` should be a short, stable, human-readable identifier of the calling
 * location (e.g. `"finalization-gate:canned-null"`,
 * `"finalization-gate:audit-log-rescue"`, `"truth-integrity:gate-withhold"`)
 * — stable across refactors so audit logs and the scanner's checked-in site
 * list stay meaningful over time.
 */
export interface AnswerDiscardAuthorization {
  authorized: true;
  reasonCode: WithholdReasonCode;
  site: string;
  detail?: string;
}

export function authorizeAnswerDiscard(
  reasonCode: WithholdReasonCode,
  site: string,
  detail?: string,
): AnswerDiscardAuthorization {
  console.log(
    `[ANSWER-DISCARD-AUTHORITY] site=${site} reasonCode=${reasonCode}` +
    (detail ? ` detail=${detail}` : ""),
  );
  return { authorized: true, reasonCode, site, detail };
}

/** Block A — agreement classes from claim-overlap arbitration. */
export type AgreementType = "strong" | "partial" | "none";

/** A single candidate body considered by the gate. */
export interface Candidate {
  type: CandidateType;
  body: string;
  /** Whether this body passed stages 1-4 of the pipeline (i.e. came
   *  back ok from {@link isSubstantiveSafeBody}). */
  passedPreFilters: boolean;
  /** Diagnostic — preserved for the [TRUTH-INTEGRITY] log line. */
  preFilterReason: string | null;
  /** Diagnostic — the literal token the pre-filter rejection rule
   *  fired on (e.g. a banned phrase or naked estimate). Carried so
   *  the [PUBLIC-FALLBACK] log line can localize the rejection
   *  without requiring a re-run. May be null when the rejection had
   *  no localized trigger (length / corruption / absence). */
  preFilterTrigger: string | null;
  /** Length of the raw input handed to this slot, before any
   *  filtering. Captured so the [PUBLIC-FALLBACK] diagnostic line
   *  can report per-source input lengths. */
  rawInputLength: number;
  /** Pre-repair snapshot of the body, captured at the boundary
   *  between corruption-repair and naked-estimate-repair. This is
   *  the "pre-repair body" for Block E drift detection. Populated
   *  automatically by {@link collectCandidateSources} so Block E
   *  fires in production without requiring upstream producers to
   *  surface their own pre-repair snapshots. May be null when the
   *  raw input was absent or empty. */
  preRepairBody: string | null;
  /** Content classification of the raw body. See
   *  {@link CandidateOutputClass}. When `template_abstain`, the
   *  candidate is marked non-viable (`passedPreFilters: false`,
   *  `preFilterReason: "template_abstain"`) regardless of the
   *  substantive-safe-body validator's verdict — the legacy ADES
   *  abstain envelope must never be published as a real answer. */
  outputClass: CandidateOutputClass;
}

/** Block A result. */
export interface ArbitrationResult {
  /** Cluster-based consensus: largest matching cluster size divided by
   *  the count of viable candidates. Range [0, 1]. */
  consensusScore: number;
  agreementType: AgreementType;
  /** One entry per detected contradiction-shaped pair (e.g.
   *  "synth_vs_baseline"). Used to populate `contradictionCount`. */
  contradictionFlags: string[];
  /** The candidate that anchors the published body when agreement is
   *  `strong`, `partial`, or single-candidate `none`. `null` only on
   *  the multi-candidate WITHHOLD path. */
  dominantCandidate: Candidate | null;
}

/** Block C result. */
export interface ClaimValidation {
  /** Range [0, 1]. ≥0.75 high; 0.50–0.75 medium; 0.40–0.50 invalid for
   *  strong; <0.40 WITHHOLD floor. */
  coherenceScore: number;
  unsupportedAssertions: number;
  contradictionDetected: boolean;
}

/** Per-candidate diagnostic carried by {@link TruthIntegrityMetadata}'s
 *  {@link PublicFallbackDiagnostics} field. Captures everything the
 *  legacy `[PUBLIC-FALLBACK]` log line needs from a single source slot
 *  without forcing the call site to re-run the substantive-safe-body
 *  validator. Internal-only: explicitly EXCLUDED from
 *  {@link formatTruthIntegrityLogLine}. */
export interface PublicFallbackCandidateDiagnostic {
  /** True ⇔ this slot's body passed pre-filters. */
  ok: boolean;
  /** Rejection rule that fired (e.g. `"too_short"`, `"banned_language"`).
   *  `null` when `ok` is true or when the slot was absent. */
  reason: string | null;
  /** Literal token the rejection rule fired on. `null` when there is
   *  no localized trigger or when `ok` is true. */
  trigger: string | null;
  /** Length of the raw input handed to this slot (pre-filter). */
  len: number;
}

/** Per-source `[PUBLIC-FALLBACK]` diagnostics produced by the gate.
 *  Carried on {@link TruthIntegrityMetadata} so the call site has no
 *  reason to maintain a second source-precedence ladder.
 *  Internal-only: EXCLUDED from {@link formatTruthIntegrityLogLine}.
 *
 *  Task #1215 (F-002 — Baseline Authority Lock): the legacy
 *  `standard_output` source label and the `baseline` per-candidate
 *  diagnostic slot have both been removed. Baseline is comparison-only
 *  and never traverses the gate, so a baseline diagnostic on this
 *  block is structurally impossible. */
export interface PublicFallbackDiagnostics {
  /** Legacy ladder source label kept for log-grep continuity:
   *  `synthesized_output | advisory_recovery | none`. */
  source:
    | "synthesized_output"
    | "advisory_recovery"
    | "none";
  /** Length of the body the gate published (or zero on WITHHOLD). */
  chosenLen: number;
  synth: PublicFallbackCandidateDiagnostic;
  /** `null` when the caller did not supply an advisory-recovery body. */
  advisoryRecovery: PublicFallbackCandidateDiagnostic | null;
}

/** Locked metadata schema — Block G. The 10 LOCKED field names below
 *  are FROZEN: their names, types, and value domains stay byte-stable
 *  for the `[TRUTH-INTEGRITY]` log line emitted by
 *  {@link formatTruthIntegrityLogLine}. New diagnostic fields (e.g.
 *  {@link PublicFallbackDiagnostics}) attach here for in-process
 *  consumers but are EXCLUDED from the formatter, so the locked log
 *  schema remains byte-identical. */
export interface TruthIntegrityMetadata {
  chosenSource: CandidateType;
  /** 0–3 inclusive. */
  candidateCount: number;
  /** [0, 1]. */
  consensusScore: number;
  agreementType: AgreementType;
  /** [0, 1]. */
  coherenceScore: number;
  /** ≥ 0. */
  contradictionCount: number;
  /** True ⇔ Block D rewrite changed at least one phrase. */
  confidenceAdjusted: boolean;
  /** True ⇔ chosenSource ≠ "synth". Pinned to chosenSource by
   *  construction so downstream consumers never have to recompute it. */
  fallbackUsed: boolean;
  /** True ⇔ the gate routed to the canonical no-usable-answer
   *  envelope. */
  withheld: boolean;
  /** True ⇔ Block E declared drift on at least one candidate during
   *  the gate's evaluation pass. */
  repairDriftRejected: boolean;
  /** Content classification of the synth slot's raw body. Surfaced on
   *  the metadata so audits can distinguish a real synth output from
   *  the legacy ADES abstain template even when the gate withheld for
   *  an unrelated reason. Internal-only: NOT emitted by
   *  {@link formatTruthIntegrityLogLine}. */
  synthOutputClass: CandidateOutputClass;
  /** Task #1153 — per-candidate `[PUBLIC-FALLBACK]` diagnostic block.
   *  Internal-only: NOT emitted by {@link formatTruthIntegrityLogLine}.
   *  Consumed by the public-response builder so the legacy
   *  `[PUBLIC-FALLBACK]` log line stays informative without a second
   *  source-precedence wrapper around the gate. */
  publicFallback: PublicFallbackDiagnostics;
  /** Task #1223 — structured per-call-site WITHHOLD attribution.
   *  Set to one of the 6 {@link WithholdReasonCode} values when
   *  `withheld === true`; `null` on every non-withheld outcome
   *  (certified, advisory, and the runtime-failure sentinel from
   *  `buildFailureSentinelMetadata`). Internal-only: NOT emitted by
   *  {@link formatTruthIntegrityLogLine} (the locked log schema is
   *  byte-stable). Surfaced on the admin readback via the
   *  `adaptiveIntelligence.truthIntegrityMetadata` mirror written by
   *  `persistTerminalOutcome`, so the diagnostic harness can attribute
   *  each withhold to the exact branch that fired without re-running
   *  the gate. */
  withholdReasonCode: WithholdReasonCode | null;
}

/** Final gate output. */
export interface TruthIntegrityResult {
  body: string;
  posture: GatePosture;
  confidence: ConfidenceTier;
  metadata: TruthIntegrityMetadata;
}

export interface TruthIntegrityInput {
  /** Synthesizer-produced body. May be null/empty. */
  synth: string | null | undefined;
  /** Advisory recovery body. May be null/undefined. */
  advisoryRecovery?: string | null;
  /** Optional pre-repair pairings. When provided, the gate runs the
   *  Block E repair-drift check by comparing each candidate's repaired
   *  body to the matching pre-repair body. Missing entries skip the
   *  drift check for that candidate (treated as "no repair occurred").
   *
   *  Task #1215 (F-002 — Baseline Authority Lock): the legacy
   *  `baseline` pre-repair slot has been removed alongside the
   *  baseline input field. The gate's drift ladder is now strictly
   *  synth → recovery. */
  preRepair?: {
    synth?: string | null;
    advisoryRecovery?: string | null;
  };
  /** Validator options forwarded to {@link isSubstantiveSafeBody}. */
  validatorOptions?: SubstantiveSafeBodyOptions;
  /**
   * When set, overrides the Block C coherence floor (default 0.40) with this
   * lower value. Use ONLY for targeted retry passes where the body has been
   * deterministically transformed to reduce certainty language and the goal is
   * to allow useful-but-conditional advisory publication at a lower coherence
   * threshold. Must be in range [0, 0.40). Callers must not pass this for
   * primary (non-retry) gate runs.
   * Added: Task #2331 Fix 1b — coherence floor relaxation for hedge-framing retry.
   */
  relaxedCoherenceFloor?: number;
}

// ═══════════════════════════════════════════════════════════════════════════
// Block A — claim extraction + overlap engine
// ═══════════════════════════════════════════════════════════════════════════

/** Stop-words excluded from claim-token sets. The list is the LOCKED
 *  set from Task #1149 spec Block A. Do not extend without updating
 *  the spec and a follow-up task. */
const CLAIM_STOP_WORDS: ReadonlySet<string> = new Set([
  "the", "a", "an", "of", "to", "and", "or", "but", "is", "are",
  "was", "were", "be", "been", "being", "in", "on", "at", "for",
  "with", "this", "that", "these", "those", "it", "as", "by", "from",
  "into", "about",
]);

/** Locked verb list for the Block A subject+verb fallback. A claim's
 *  verb-token is the FIRST token (in order) that appears in this set
 *  AFTER its subject. */
const FALLBACK_VERB_TOKENS: ReadonlySet<string> = new Set([
  "is", "are", "should", "must", "will", "recommends", "indicates",
  "suggests", "supports", "likely", "expected", "estimated",
]);

/** Headings that mark the conclusion of a body (Block A core
 *  conclusion rule). Matching is on the heading's normalized text. */
const CONCLUSION_HEADING_TOKENS: ReadonlySet<string> = new Set([
  "recommendation",
  "conclusion",
  "verdict",
  "answer",
  "bottom line",
]);

/** Negation tokens used by Block A contradiction detection and
 *  Block E repair-drift (add or removal of any of these between two
 *  claims flips polarity). */
const NEGATION_TOKENS: ReadonlySet<string> = new Set([
  "not", "no", "never", "cannot",
]);

/** Modal / auxiliary tokens that appear at the head of a claim before
 *  its semantic subject (e.g. "Do not ship X" → subject is "ship", not
 *  "do"). The Block A spec calls for "first surviving non-modal token"
 *  for subject extraction. We deliberately do NOT add these to the
 *  Jaccard stop-word set: doing so would inflate similarity between
 *  unrelated claims. They are only skipped for subject extraction.
 *
 *  Task #2303: "should/must/will" were previously excluded from this
 *  skip set on the theory that they "can BE the verb of a claim, so we
 *  never skip them as subject candidates either" — but subject
 *  extraction runs BEFORE verb extraction and takes the FIRST surviving
 *  token unconditionally, so that reasoning never actually protected
 *  their verb role: a modal is only ever reachable by the verb scan
 *  (which starts at `subjectIdx + 1`) when some OTHER token was already
 *  consumed as the subject first. In direct-address advisory prose
 *  ("you should...", "you must not...", "they will...") the modal is
 *  almost always the very next surviving token after a (skipped)
 *  personal pronoun, so it was winning the subject slot outright on
 *  nearly every sentence. Because {@link negationFlipped} only requires
 *  a shared subject to flag a core-conclusion contradiction, ANY body
 *  containing both a "should X" and a "should not Y" sentence (an
 *  ordinary, non-contradictory conditional/nuanced-advice pattern —
 *  e.g. "You should generally keep this confidential... but you should
 *  not stay silent if someone's life is at risk") was flagged as
 *  self-contradictory. Skipping these modals for subject extraction
 *  lets the scan continue to the actual content word (e.g. "tell" vs
 *  "confidential"), which differs per distinct claim — restoring real
 *  signal instead of a near-universal false match. Their verb role is
 *  unaffected: a concrete-noun subject appearing BEFORE the modal (e.g.
 *  "The rollout should proceed.") still reaches the verb scan and
 *  matches "should" there exactly as before, since the verb scan does
 *  not consult this skip set at all.
 *
 *  Task #2247: generic personal pronouns ("you", "i", "we", etc.) are
 *  also skipped here. Direct-address advisory prose (personal_advisory_
 *  reflection / grief content) addresses the reader as "you" in nearly
 *  every sentence, so "you" was surviving as the extracted subject for
 *  most claims in a body. Because {@link negationFlipped} only requires
 *  a shared subject (no verb match) to flag a core-conclusion
 *  contradiction, any body with hedged, negation-bearing sentences
 *  ("you don't have to...", "you're not alone...") alongside its
 *  (also "you"-subject) core conclusion was flagged as self-
 *  contradictory even when the sentences are entirely compatible.
 *  Excluding generic pronouns from subject-candidacy only affects
 *  which token anchors a match — concrete-noun subjects (e.g. "ship",
 *  "grief", "treatment") used by every existing contradiction fixture
 *  are untouched, so real contradiction detection is unaffected. */
const GENERIC_PERSONAL_PRONOUNS: ReadonlySet<string> = new Set([
  "you", "your", "yours",
  "i", "me", "my", "mine",
  "we", "us", "our", "ours",
  "he", "him", "his",
  "she", "her", "hers",
  "they", "them", "their", "theirs",
  "one", "someone", "somebody", "anyone", "anybody", "everyone", "everybody",
]);

const SUBJECT_SKIP_TOKENS: ReadonlySet<string> = new Set([
  "do", "does", "did",
  "can", "could", "would", "may", "might", "shall", "ought",
  "should", "must", "will",
  ...NEGATION_TOKENS,
  ...GENERIC_PERSONAL_PRONOUNS,
]);

/** Normalize a claim per Block A: lowercase, strip ASCII punctuation
 *  except `%` and `$`, collapse internal whitespace, trim. */
export function normalizeClaim(claim: string): string {
  return claim
    .toLowerCase()
    .replace(/[^a-z0-9%$\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Tokenise a claim into a SET of content tokens: normalize, split on
 *  whitespace, drop tokens shorter than 2 characters, drop locked
 *  stop-words. Returns a Set so Jaccard is well-defined on the result. */
export function tokenizeClaim(claim: string): Set<string> {
  const cleaned = normalizeClaim(claim);
  if (!cleaned) return new Set();
  const out = new Set<string>();
  for (const tok of cleaned.split(" ")) {
    if (tok.length < 2) continue;
    if (CLAIM_STOP_WORDS.has(tok)) continue;
    out.add(tok);
  }
  return out;
}

/** Extract a {subject, verb} pair from a claim per Block A's fallback
 *  rule. Subject = first surviving non-modal token (i.e. the first
 *  token that is NOT a stop-word AND is at least 2 chars). Verb =
 *  first downstream token that is in {@link FALLBACK_VERB_TOKENS}.
 *
 *  Note: stop-words include "the/a/an" so determiners and articles
 *  are skipped naturally. The locked verb list overlaps the
 *  stop-word list ("is/are") — we deliberately scan the RAW token
 *  stream (not the stop-word-filtered set) for the verb so that
 *  "X is Y" still produces verb="is". */
export function extractSubjectVerb(
  claim: string,
): { subject: string | null; verb: string | null } {
  const cleaned = normalizeClaim(claim);
  if (!cleaned) return { subject: null, verb: null };
  const tokens = cleaned.split(" ").filter((t) => t.length >= 2);
  let subject: string | null = null;
  let subjectIdx = -1;
  for (let i = 0; i < tokens.length; i += 1) {
    if (CLAIM_STOP_WORDS.has(tokens[i])) continue;
    if (SUBJECT_SKIP_TOKENS.has(tokens[i])) continue;
    subject = tokens[i];
    subjectIdx = i;
    break;
  }
  if (subject === null) return { subject: null, verb: null };
  let verb: string | null = null;
  for (let i = subjectIdx + 1; i < tokens.length; i += 1) {
    if (FALLBACK_VERB_TOKENS.has(tokens[i])) {
      verb = tokens[i];
      break;
    }
  }
  return { subject, verb };
}

/** Block A predicate. Two claims match when:
 *    - their content-token Jaccard similarity is ≥ 0.60, OR
 *    - they share BOTH subject AND verb (subj+verb fallback).
 *
 *  Polarity guard: pairs that share a subject but differ on negation
 *  polarity (one side adds/removes "not/no/never/cannot") never match
 *  even if their token Jaccard is high. Without this guard, sentences
 *  like "Ship X this quarter" and "Do not ship X this quarter" would
 *  collapse into the same cluster — silently re-opening the
 *  contradiction-suppression bypass that this layer is non-bypassable
 *  to close. */
export function claimsMatch(a: string, b: string): boolean {
  if (negationFlipped(a, b)) return false;
  const ta = tokenizeClaim(a);
  const tb = tokenizeClaim(b);
  if (ta.size > 0 && tb.size > 0) {
    let intersect = 0;
    for (const t of ta) if (tb.has(t)) intersect += 1;
    const union = ta.size + tb.size - intersect;
    if (union > 0 && intersect / union >= 0.6) return true;
  }
  const sa = extractSubjectVerb(a);
  const sb = extractSubjectVerb(b);
  if (sa.subject && sa.verb && sb.subject && sb.verb) {
    if (sa.subject === sb.subject && sa.verb === sb.verb) return true;
  }
  return false;
}

/** Split a body into declarative sentences. Deterministic. Trims and
 *  filters short fragments. Bullets and quote markers are stripped
 *  before measurement. */
export function extractClaims(body: string): string[] {
  if (!body) return [];
  const raw = body
    .replace(/\r\n?/g, "\n")
    .split(/(?<=[.!?])\s+|\n{2,}/g)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const out: string[] = [];
  for (const r of raw) {
    const cleaned = r.replace(/^[\-*•·>\d.)\s]+/, "").trim();
    if (cleaned.length >= 4) out.push(cleaned);
  }
  return out;
}

/** Identify the core conclusion sentence of a body per Block A:
 *
 *    The candidate's core conclusion is the LAST declarative sentence
 *    in the body, OR the first sentence inside a heading whose
 *    normalized text is one of `recommendation, conclusion, verdict,
 *    answer, bottom line` — whichever appears FIRST in document order.
 *
 *  Implementation: scan the body line-by-line for a conclusion heading.
 *  If one is found, return the first non-empty sentence after it. The
 *  "last declarative sentence" candidate is computed independently. The
 *  earlier-in-document-order of the two wins. */
export function coreConclusion(body: string): string | null {
  if (!body) return null;
  const claims = extractClaims(body);
  if (claims.length === 0) return null;

  // Compute "last declarative sentence" candidate.
  const lastSentence = claims[claims.length - 1] ?? null;
  // Its document offset is the position of its first character in the body.
  const lastSentenceOffset =
    lastSentence !== null ? body.lastIndexOf(lastSentence) : -1;

  // Scan for a conclusion heading. A heading is any line whose
  // normalized text (after stripping markdown heading markers and
  // trailing colons) is in CONCLUSION_HEADING_TOKENS.
  let headingMatchOffset = -1;
  let headingFollowingSentence: string | null = null;
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  let runningOffset = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineStart = runningOffset;
    runningOffset += line.length + 1; // +1 for the consumed newline
    const stripped = line
      .replace(/^[#>\s\-*•·]+/, "") // markdown heading markers, bullets, quotes
      .replace(/[:：]\s*$/, "")      // trailing colon (ASCII or fullwidth)
      .replace(/\*\*/g, "")           // bold markers around heading text
      .replace(/__/g, "")
      .trim();
    if (!stripped) continue;
    const normalized = normalizeClaim(stripped);
    if (CONCLUSION_HEADING_TOKENS.has(normalized)) {
      // Find the first non-empty claim that begins after this heading.
      // Use the heading's character offset to avoid matching a sentence
      // that happens to repeat earlier in the body.
      for (const c of claims) {
        const off = body.indexOf(c, lineStart + line.length);
        if (off >= 0) {
          headingMatchOffset = lineStart;
          headingFollowingSentence = c;
          break;
        }
      }
      if (headingFollowingSentence !== null) break;
    }
  }

  // Decide by document order.
  if (headingFollowingSentence !== null && lastSentence !== null) {
    return headingMatchOffset <= lastSentenceOffset
      ? headingFollowingSentence
      : lastSentence;
  }
  if (headingFollowingSentence !== null) return headingFollowingSentence;
  return lastSentence;
}

/** Token-set Jaccard between two strings. Used by Block E (repair
 *  drift threshold = 0.70 on core-conclusion tokens) and as a generic
 *  similarity helper. */
export function bodyJaccard(a: string, b: string): number {
  const ta = tokenizeClaim(a);
  const tb = tokenizeClaim(b);
  if (ta.size === 0 && tb.size === 0) return 1;
  if (ta.size === 0 || tb.size === 0) return 0;
  let intersect = 0;
  for (const t of ta) if (tb.has(t)) intersect += 1;
  const union = ta.size + tb.size - intersect;
  return union === 0 ? 0 : intersect / union;
}

// ═══════════════════════════════════════════════════════════════════════════
// Block A — arbitration
// ═══════════════════════════════════════════════════════════════════════════

/** True ⇔ negation-set token presence differs between `a` and `b`
 *  (one side adds or removes one of {@link NEGATION_TOKENS}) AND the
 *  pair shares a subject under {@link extractSubjectVerb}. Used by
 *  contradiction detection (Block A) and repair-drift (Block E). */
function negationFlipped(a: string, b: string): boolean {
  const tokensA = new Set(normalizeClaim(a).split(" "));
  const tokensB = new Set(normalizeClaim(b).split(" "));
  let differs = false;
  for (const n of NEGATION_TOKENS) {
    if (tokensA.has(n) !== tokensB.has(n)) {
      differs = true;
      break;
    }
  }
  if (!differs) return false;
  const sa = extractSubjectVerb(a);
  const sb = extractSubjectVerb(b);
  return Boolean(sa.subject && sb.subject && sa.subject === sb.subject);
}

/** Collect every candidate's core conclusion (or null if absent). */
function coreConclusions(viable: Candidate[]): Array<string | null> {
  return viable.map((c) => coreConclusion(c.body));
}

/** Compute the largest cluster size: for each candidate, count how
 *  many other candidates (including itself) share its core conclusion
 *  under {@link claimsMatch}. The largest cluster size divided by the
 *  total viable count is the consensus score. */
function largestClusterSize(cores: Array<string | null>): number {
  if (cores.length === 0) return 0;
  let largest = 1;
  for (let i = 0; i < cores.length; i += 1) {
    const ci = cores[i];
    if (!ci) continue;
    let cluster = 1;
    for (let j = 0; j < cores.length; j += 1) {
      if (i === j) continue;
      const cj = cores[j];
      if (cj && claimsMatch(ci, cj)) cluster += 1;
    }
    if (cluster > largest) largest = cluster;
  }
  return largest;
}

/** Pick the dominant candidate within an agreeing cluster per Block B
 *  rules 1-3:
 *    1. highest coherence_score
 *    2. tie-break (within 0.02 coherence): synth > recovery
 *       (Task #1215 — baseline is no longer a gate slot.)
 *    3. still tied: longest body in normalized chars
 *
 *  When `cluster` has exactly one member, that member is returned. */
function pickWithinCluster(cluster: Candidate[]): Candidate | null {
  if (cluster.length === 0) return null;
  const priority: CandidateType[] = ["synth", "recovery"];
  const scored = cluster.map((c) => ({
    cand: c,
    coherence: validateClaims(c.body).coherenceScore,
  }));
  scored.sort((a, b) => {
    // 1. coherence descending
    if (Math.abs(a.coherence - b.coherence) > 0.02) {
      return b.coherence - a.coherence;
    }
    // 2. priority slot ascending
    const pa = priority.indexOf(a.cand.type);
    const pb = priority.indexOf(b.cand.type);
    if (pa !== pb) return pa - pb;
    // 3. longest normalized body
    return normalizeClaim(b.cand.body).length - normalizeClaim(a.cand.body).length;
  });
  return scored[0].cand;
}

/** Identify the largest agreeing cluster (the set of candidates whose
 *  core conclusions all match the seed via claimsMatch). On ties in
 *  cluster size, prefer the cluster whose seed is highest in the
 *  source-priority ladder so synth-anchored consensus wins. */
function pickLargestCluster(viable: Candidate[]): Candidate[] {
  const cores = coreConclusions(viable);
  const priority: CandidateType[] = ["synth", "recovery"];
  let best: { members: Candidate[]; seedPri: number } = {
    members: [],
    seedPri: priority.length,
  };
  for (let i = 0; i < viable.length; i += 1) {
    const ci = cores[i];
    if (!ci) continue;
    const members: Candidate[] = [viable[i]];
    for (let j = 0; j < viable.length; j += 1) {
      if (i === j) continue;
      const cj = cores[j];
      if (cj && claimsMatch(ci, cj)) members.push(viable[j]);
    }
    const seedPri = priority.indexOf(viable[i].type);
    if (
      members.length > best.members.length ||
      (members.length === best.members.length && seedPri < best.seedPri)
    ) {
      best = { members, seedPri };
    }
  }
  return best.members;
}

/** Run claim-overlap arbitration across the supplied candidates.
 *  Implements Block A end-to-end. */
export function arbitrateCandidates(candidates: Candidate[]): ArbitrationResult {
  const viable = candidates.filter(
    (c) => c.passedPreFilters && c.body.trim().length > 0,
  );
  if (viable.length === 0) {
    return {
      consensusScore: 0,
      agreementType: "none",
      contradictionFlags: [],
      dominantCandidate: null,
    };
  }
  if (viable.length === 1) {
    // Single candidate — Block B rule 5: return it; the gate forces
    // confidence=low and caps posture downstream.
    return {
      consensusScore: 1.0,
      agreementType: "none",
      contradictionFlags: [],
      dominantCandidate: viable[0],
    };
  }

  const cores = coreConclusions(viable);
  const contradictionFlags: string[] = [];
  for (let i = 0; i < viable.length; i += 1) {
    for (let j = i + 1; j < viable.length; j += 1) {
      const ci = cores[i];
      const cj = cores[j];
      if (!ci || !cj) continue;
      if (!claimsMatch(ci, cj) && negationFlipped(ci, cj)) {
        contradictionFlags.push(`${viable[i].type}_vs_${viable[j].type}`);
      }
    }
  }

  const largest = largestClusterSize(cores);
  const consensusScore = largest / viable.length;
  let agreementType: AgreementType;
  if (consensusScore >= 0.75) agreementType = "strong";
  else if (consensusScore >= 0.5) agreementType = "partial";
  else agreementType = "none";

  // Block B rule 6: ≥2 candidates with no agreement → no dominant.
  if (agreementType === "none") {
    return {
      consensusScore,
      agreementType,
      contradictionFlags,
      dominantCandidate: null,
    };
  }

  // Strong / partial: pick within the largest agreeing cluster per
  // Block B rules 1-3 (coherence, then priority, then longest body).
  const cluster = pickLargestCluster(viable);
  const dominant = pickWithinCluster(cluster);
  return {
    consensusScore,
    agreementType,
    contradictionFlags,
    dominantCandidate: dominant,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// Block C — coherence validation
// ═══════════════════════════════════════════════════════════════════════════

/** Tokens that mark unsupported assertions. Approximate — the goal is
 *  to flag obvious overreach, not to score linguistic quality. */
// Narrow lexical certainty penalties to stronger unwarranted certainty markers; common advisory phrasing is intentionally excluded.
const UNSUPPORTED_MARKERS: RegExp[] = [
  /\b(guaranteed|proves|impossible|inevitable)\b/i,
];

/** Validate a body's internal coherence per Block C. Returns a
 *  coherence score in [0, 1] together with a contradiction flag and
 *  unsupported-assertion count. Threshold semantics are applied by
 *  the gate (not here) so this remains a pure measurement. */
export function validateClaims(body: string): ClaimValidation {
  const claims = extractClaims(body);
  if (claims.length === 0) {
    return { coherenceScore: 0, unsupportedAssertions: 0, contradictionDetected: false };
  }
  let unsupported = 0;
  for (const c of claims) {
    for (const rx of UNSUPPORTED_MARKERS) {
      if (rx.test(c)) {
        unsupported += 1;
        break;
      }
    }
  }
  let contradictions = 0;
  let coreContradiction = false;
  const core = coreConclusion(body);
  if (core) {
    for (const c of claims) {
      if (c === core) continue;
      if (negationFlipped(core, c)) {
        contradictions += 1;
        coreContradiction = true;
        break;
      }
    }
  }
  const unsupportedPenalty = Math.min(0.5, unsupported * 0.15);
  const contradictionPenalty = Math.min(0.5, contradictions * 0.5);
  const coherenceScore = Math.max(0, 1 - unsupportedPenalty - contradictionPenalty);
  return {
    coherenceScore,
    unsupportedAssertions: unsupported,
    contradictionDetected: coreContradiction,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// Block D — confidence-language rewrite map (LOCKED)
// ═══════════════════════════════════════════════════════════════════════════

/** A row of the locked Block D rewrite table. The matcher is built
 *  from the `from` phrase as a case-insensitive whole-phrase regex
 *  (with whitespace tolerant of single-space gaps). The replacement
 *  preserves the casing of the FIRST character of the matched phrase. */
interface RewriteRow {
  from: string;
  toMedium: string;
  toLow: string;
}

const REWRITE_TABLE: ReadonlyArray<RewriteRow> = [
  { from: "high confidence",     toMedium: "moderate confidence", toLow: "limited confidence" },
  { from: "strongly supports",   toMedium: "suggests",             toLow: "weakly suggests" },
  { from: "strongly recommend",  toMedium: "recommend",            toLow: "tentatively recommend" },
  { from: "definitive",          toMedium: "likely",               toLow: "possible" },
  { from: "definitively",        toMedium: "likely",               toLow: "possibly" },
  { from: "certain",             toMedium: "likely",               toLow: "uncertain" },
  { from: "certainly",           toMedium: "likely",               toLow: "possibly" },
  { from: "clearly",             toMedium: "apparently",           toLow: "tentatively" },
  { from: "undeniably",          toMedium: "apparently",           toLow: "tentatively" },
  { from: "proves",              toMedium: "indicates",            toLow: "hints at" },
  { from: "guarantees",          toMedium: "suggests",             toLow: "weakly suggests" },
];

/** Build a whole-word, case-insensitive regex for a literal phrase.
 *  `\b` is used at both ends so longer phrases (e.g. "definitively")
 *  are not matched by a shorter prefix rule (e.g. "definitive").
 *
 *  Internal whitespace in the source phrase is broadened to match
 *  whitespace OR a hyphen (one or more) so that semantically-equivalent
 *  hyphenated variants are caught — e.g. the row "high confidence"
 *  also rewrites "high-confidence". This closes a Block D coverage
 *  gap where downgraded postures were leaving contradictory
 *  high-confidence assertions in externally-visible bodies. */
function buildPhraseRegex(phrase: string): RegExp {
  const escaped = phrase
    .replace(/[\\^$*+?.()|[\]{}]/g, "\\$&")
    .replace(/\s+/g, "[\\s\\-]+");
  return new RegExp(`\\b${escaped}\\b`, "gi");
}

/** Re-case a replacement string so its first letter matches the
 *  case of the first letter of the original match. Lower-casing of
 *  later characters is preserved from the replacement string. */
function preserveLeadCase(original: string, replacement: string): string {
  if (!replacement) return replacement;
  if (!original) return replacement;
  const firstOrig = original.charAt(0);
  if (firstOrig === firstOrig.toUpperCase() && firstOrig !== firstOrig.toLowerCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement.charAt(0).toLowerCase() + replacement.slice(1);
}

/** Apply Block D rewrites in a single deterministic pass to make body
 *  language track the gate-assigned confidence tier. The `confidence`
 *  axis selects which column (medium / low) of the table is applied.
 *  Returns `{body, adjusted, bannedAfterRewrite}` so the metadata can
 *  record whether any substitution occurred and whether the rewrite
 *  itself introduced a banned phrase (Block D step 2 — re-run banned-
 *  language filter after rewrites to catch any new violations).
 *
 *  When `confidence === "high"` the rewriter is a no-op; the call
 *  still runs (idempotent) so the gate's behavior is identical
 *  whether or not a rewrite was needed.
 *
 *  The optional `bannedLanguagePredicate` is the same predicate the
 *  pre-filter used (forwarded by the runtime as
 *  `validatorOptions.bannedLanguagePredicate`). When supplied, the
 *  rewriter applies it once to the post-rewrite body. The flag is
 *  surfaced for the caller to act on (the gate routes to WITHHOLD
 *  when this fires) so the gate can never publish a body whose
 *  rewrite step itself produced banned language. */
export function enforceConfidenceAlignment(
  body: string,
  confidence: ConfidenceTier,
  bannedLanguagePredicate?: (s: string) => unknown,
): { body: string; adjusted: boolean; bannedAfterRewrite: boolean } {
  if (!body || confidence === "high") {
    return { body, adjusted: false, bannedAfterRewrite: false };
  }
  const useLow = confidence === "low" || confidence === "none";
  let out = body;
  let adjusted = false;
  for (const row of REWRITE_TABLE) {
    const rx = buildPhraseRegex(row.from);
    if (!rx.test(out)) continue;
    rx.lastIndex = 0;
    out = out.replace(rx, (match) => {
      adjusted = true;
      return preserveLeadCase(match, useLow ? row.toLow : row.toMedium);
    });
  }
  const bannedAfterRewrite =
    adjusted && typeof bannedLanguagePredicate === "function"
      ? Boolean(bannedLanguagePredicate(out))
      : false;
  return { body: out, adjusted, bannedAfterRewrite };
}

// ═══════════════════════════════════════════════════════════════════════════
// Block E — repair-drift fallback
// ═══════════════════════════════════════════════════════════════════════════

/** Block E predicate. A repaired body keeps integrity when:
 *    - the Jaccard overlap of normalized core-conclusion tokens is
 *      ≥ 0.70, AND
 *    - no contradiction (matching subject + opposing negation
 *      polarity) is introduced. */
export function verifyRepairIntegrity(original: string, repaired: string): boolean {
  if (!original || !repaired) return false;
  const co = coreConclusion(original);
  const cr = coreConclusion(repaired);
  // Compare core-conclusion tokens (Block E spec). Fall back to whole-
  // body Jaccard when no core conclusion can be extracted from either
  // side (defensive — keeps the predicate well-defined for short bodies).
  const coreJaccard =
    co && cr ? bodyJaccard(co, cr) : bodyJaccard(original, repaired);
  if (coreJaccard < 0.7) return false;
  if (co && cr && negationFlipped(co, cr)) return false;
  return true;
}

// ═══════════════════════════════════════════════════════════════════════════
// Block F — WITHHOLD response shape
// ═══════════════════════════════════════════════════════════════════════════

/** Build the canonical no-usable-answer envelope used on every
 *  WITHHOLD path. The body is the existing canonical envelope already
 *  produced by `buildWithheldFinalAnswer` (shared/terminal-outcome.ts);
 *  this gate must NOT fabricate new envelope text. The lead sentence
 *  is exactly {@link CANNED_NO_USABLE_ANSWER_LEAD} so the existing
 *  detector in `shared/source-precedence.ts` continues to recognise
 *  the envelope. */
export function buildTruthIntegrityWithholdBody(): string {
  // Task #1168 — every WITHHOLD body is the canonical (why,
  // whatWouldBeNeeded) tuple from `PUBLIC_WITHHELD_ANSWER_PARTS`. Cause-
  // specificity is carried by `withheldCauses[]` on the outcome, never
  // by the envelope text itself.
  return buildWithheldFinalAnswer(PUBLIC_WITHHELD_ANSWER_PARTS);
}

// ═══════════════════════════════════════════════════════════════════════════
// Stage 5 — collect candidate sources
// ═══════════════════════════════════════════════════════════════════════════

/** Stage 5 — collect candidate bodies that survived stages 1-4.
 *  Also captures each candidate's pre-repair snapshot — the body
 *  immediately after sanitization + corruption repair but BEFORE
 *  naked-estimate repair (the only repair step in the per-source
 *  pipeline that can mutate factual content). This snapshot is the
 *  pre-repair body for Block E drift detection; Block E compares it
 *  to the post-repair `body` field to detect material semantic
 *  drift introduced by the repair step itself. Captured here (in
 *  the gate's own collection routine) so Block E activates in
 *  production without requiring upstream synthesis/baseline/recovery
 *  producers to surface their own pre-repair snapshots. */
export function collectCandidateSources(input: TruthIntegrityInput): Candidate[] {
  const opts = input.validatorOptions ?? {};
  // Task #1215 (F-002): baseline (`standardOutput`) is comparison-
  // only and is never collected as a gate candidate. The slot list
  // is now strictly synth → recovery; an upstream caller cannot
  // smuggle a baseline body in because the input type no longer
  // carries that field.
  const slots: Array<{ type: CandidateType; raw: string | null | undefined }> = [
    { type: "synth", raw: input.synth },
    { type: "recovery", raw: input.advisoryRecovery },
  ];
  const out: Candidate[] = [];
  for (const slot of slots) {
    if (slot.raw == null) {
      out.push({
        type: slot.type,
        body: "",
        passedPreFilters: false,
        preFilterReason: "absent",
        preFilterTrigger: null,
        rawInputLength: 0,
        preRepairBody: null,
        outputClass: "absent",
      });
      continue;
    }
    // Pre-repair snapshot: stages 1 + 2 only (sanitize markers,
    // repair corruption). This mirrors the first two stages of
    // `isSubstantiveSafeBody` exactly. The naked-estimate repair —
    // the only meaning-mutating step in the per-source pipeline —
    // is intentionally excluded so Block E can compare against it.
    const rawStr = typeof slot.raw === "string" ? slot.raw : "";

    // Legacy ADES abstain template detection runs BEFORE the
    // substantive-safe-body validator. The legacy envelope is
    // long-form prose that easily passes the validator's length /
    // banned-language checks (it contains no banned phrases by
    // design). If we let it through here, it would be clustered
    // and arbitrated as if it carried a real claim — and the gate
    // would publish it under `useful_but_conditional` posture
    // instead of withholding. Marking the slot non-viable at
    // collection time is the correct fix per the patent's
    // "non-bypassable arbitration" anchor: template abstain MUST
    // be treated identically to an absent or filter-rejected slot.
    if (isLegacyAbstainTemplate(rawStr)) {
      const stage1Abstain = sanitizePublicOutput(rawStr);
      const preRepairAbstain =
        stage1Abstain.length === 0 ? null : repairCorruption(stage1Abstain);
      out.push({
        type: slot.type,
        body: rawStr,
        passedPreFilters: false,
        preFilterReason: "template_abstain",
        preFilterTrigger: null,
        rawInputLength: rawStr.length,
        preRepairBody:
          preRepairAbstain && preRepairAbstain.length > 0 ? preRepairAbstain : null,
        outputClass: "template_abstain",
      });
      continue;
    }

    const stage1 = sanitizePublicOutput(rawStr);
    const preRepairBody = stage1.length === 0 ? null : repairCorruption(stage1);
    const result: SubstantiveSafeBodyResult = isSubstantiveSafeBody(slot.raw, opts);
    // Empty raw input is reported with outputClass="absent" so the
    // metadata distinguishes an empty slot from a real-but-rejected
    // slot, even though both are non-viable.
    const outputClass: CandidateOutputClass = rawStr.length === 0 ? "absent" : "real";
    out.push({
      type: slot.type,
      body: result.ok ? result.body : rawStr,
      passedPreFilters: result.ok,
      preFilterReason: result.ok ? null : (result.reason ?? "rejected"),
      preFilterTrigger: result.ok
        ? null
        : (typeof (result as { trigger?: unknown }).trigger === "string"
            ? ((result as { trigger?: string }).trigger ?? null)
            : null),
      rawInputLength: rawStr.length,
      preRepairBody: preRepairBody && preRepairBody.length > 0 ? preRepairBody : null,
      outputClass,
    });
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════════════
// Stage 6 — truth integrity gate orchestration
// ═══════════════════════════════════════════════════════════════════════════

/** Per-candidate posture/confidence decision derived from arbitration +
 *  coherence per Blocks B + C. A WITHHOLD return signals that the gate
 *  cannot publish this candidate. */
interface CandidateDecision {
  posture: GatePosture;
  confidence: ConfidenceTier;
  withhold: boolean;
}

/** Apply Block C coherence thresholds to derive (posture, confidence)
 *  for an agreeing candidate. The `agreementType` upper-bounds the
 *  posture: `partial` and `none` (single-candidate path) are capped at
 *  `useful_but_conditional`. */
function deriveDecisionForAgreement(
  agreementType: AgreementType,
  coherenceScore: number,
): CandidateDecision {
  // Block C: <0.40 → WITHHOLD floor (caller may still recover via
  // an alternate candidate that scores ≥0.50 — see selectDominant).
  if (coherenceScore < 0.4) {
    return { posture: "not_enough_signal", confidence: "none", withhold: true };
  }
  // 0.40 ≤ score < 0.50 → invalid for strong; force useful_but_conditional + low.
  if (coherenceScore < 0.5) {
    return { posture: "useful_but_conditional", confidence: "low", withhold: false };
  }
  // 0.50 ≤ score < 0.75 → medium; cap posture at useful_but_conditional.
  if (coherenceScore < 0.75) {
    return { posture: "useful_but_conditional", confidence: "medium", withhold: false };
  }
  // ≥ 0.75 → high; allowed for strongly_supported when agreement is strong.
  if (agreementType === "strong") {
    return { posture: "strongly_supported", confidence: "high", withhold: false };
  }
  // Partial / single-candidate paths cap at useful_but_conditional even
  // when coherence is high, because evidence support is below the
  // strong threshold.
  return { posture: "useful_but_conditional", confidence: "medium", withhold: false };
}

/** Posture ordering (higher = stronger). Used to enforce the non-synth
 *  cap (Step 4) — any chosenSource that is not "synth" is capped at
 *  `useful_but_conditional`. Mirrors POSTURE_ORDINAL in the assembler. */
const POSTURE_RANK: Record<GatePosture, number> = {
  not_enough_signal: 0,
  useful_but_conditional: 1,
  strongly_supported: 2,
};

function capPosture(posture: GatePosture, ceiling: GatePosture): GatePosture {
  return POSTURE_RANK[posture] <= POSTURE_RANK[ceiling] ? posture : ceiling;
}

/** Resolve the final dominant candidate via Block E. The locked
 *  fallback order is STRICTLY `synth → recovery`, each evaluated at
 *  most once. The arbitration's `primary` candidate is honored only
 *  when it agrees with the locked order — i.e. when `synth` is viable
 *  and `synth` integrity holds, the gate publishes `synth` even if
 *  Block B would have preferred `recovery` by coherence tiebreak.
 *  This keeps the drift fallback ladder stable and audit-friendly: a
 *  posture downgrade caused by drift always walks the ladder in the
 *  same order, regardless of which candidate the upstream picked.
 *
 *  Task #1215 (F-002): the legacy `baseline` rung has been removed.
 *  Baseline is comparison-only and never enters the ladder.
 *
 *  When no pre-repair body is supplied for a candidate the drift
 *  check is skipped (treated as "no repair occurred"). The gate then
 *  accepts that candidate. Production wiring is tracked separately:
 *  when synthesis/recovery start exposing the pre-repair body, this
 *  ladder begins enforcing drift guards without further code change.
 *
 *  Returns the surviving candidate plus `repairDriftRejected` flag
 *  for the metadata. */
function applyRepairDriftFallback(
  primary: Candidate,
  viable: Candidate[],
  preRepair: NonNullable<TruthIntegrityInput["preRepair"]> | undefined,
  validatorOptions: SubstantiveSafeBodyOptions | undefined,
): { candidate: Candidate | null; driftRejected: boolean } {
  // External preRepair takes precedence (test fixtures and callers
  // who already have explicit pre-repair snapshots use this path).
  // When absent, fall back to the candidate's own captured snapshot
  // populated automatically by `collectCandidateSources`. This makes
  // Block E active in production without requiring upstream
  // producers to surface their own snapshots.
  const preFor = (c: Candidate): string | null => {
    if (preRepair) {
      if (c.type === "synth" && preRepair.synth != null) return preRepair.synth;
      if (c.type === "recovery" && preRepair.advisoryRecovery != null) {
        return preRepair.advisoryRecovery;
      }
    }
    return c.preRepairBody ?? null;
  };
  // Per Block E (task-1149.md §E): drift is checked PER CANDIDATE.
  // The ladder only fires WHEN drift is declared on the arbitration-
  // chosen primary; otherwise the arbitration result is authoritative.
  // No drift check is run when no pre-repair body is available for
  // the candidate (the comparison is undefined → no drift declared).
  const driftOf = (c: Candidate): boolean => {
    const pre = preFor(c);
    if (pre === null || pre.trim().length === 0) return false;
    return !verifyRepairIntegrity(pre, c.body);
  };

  // Step 1 — primary holds unless it itself drifts.
  if (!driftOf(primary)) {
    return { candidate: primary, driftRejected: false };
  }

  // Step 2 — primary drifted. Walk the LOCKED Block E order
  // (synth → recovery), skipping the failing primary type
  // (it has already been rejected) and any type that also drifts. The
  // first non-drifting viable candidate wins; if none survive, fall
  // through to Step 3.
  const fallbackOrder: CandidateType[] = ["synth", "recovery"];
  for (const t of fallbackOrder) {
    if (t === primary.type) continue;
    const c = viable.find((x) => x.type === t);
    if (!c) continue;
    if (!driftOf(c)) {
      return { candidate: c, driftRejected: true };
    }
  }

  // Step 3 (Task #2300) — last-known-good same-candidate fallback.
  //
  // Steps 1-2 only ever compare the ARBITRATION-CHOSEN candidate's
  // POST-repair body against other candidate TYPES. When no alternate
  // type survives (the common case — `recovery` is null outside
  // symbolic/PAR routes), the ladder used to bottom out at WITHHOLD
  // even though the primary candidate's own PRE-repair body — a
  // substantive answer that was already produced and had already
  // cleared stages 1-4 up to (not including) the meaning-mutating
  // naked-estimate repair step — was sitting right there. That is an
  // unjustified discard: the repair STEP failed to confirm its own
  // rewrite (Jaccard/negation drift check), not the underlying answer
  // being demonstrated unsafe or invalid.
  //
  // The fix: fall back to the primary candidate's own pre-repair
  // snapshot, but ONLY when that snapshot independently clears the
  // same policy predicates the full pipeline would have applied
  // (banned language, unrepaired naked estimates, canned-envelope,
  // length). This distinguishes "the repair step's rewrite drifted"
  // (safe to fall back — Step 3 fires) from "the repair step was
  // fixing a genuine policy violation in the raw text" (NOT safe to
  // fall back — falls through to WITHHOLD as before, preserving the
  // real safety gate). `nakedEstimateRepair` is deliberately omitted
  // from the re-check options so the naked-estimate predicate is
  // evaluated against the UN-repaired text itself, not a freshly
  // re-repaired (and therefore potentially re-drifted) copy of it.
  const primaryPreRepair = preFor(primary);
  if (primaryPreRepair && primaryPreRepair.trim().length > 0) {
    const { nakedEstimateRepair: _omit, ...safetyOnlyOpts } = validatorOptions ?? {};
    const recheck = isSubstantiveSafeBody(primaryPreRepair, safetyOnlyOpts);
    if (recheck.ok) {
      const fallbackCandidate: Candidate = {
        ...primary,
        body: recheck.body,
      };
      return { candidate: fallbackCandidate, driftRejected: true };
    }
  }

  return { candidate: null, driftRejected: true };
}

/** Resolve the synth slot's content classification from the collected
 *  candidate set. Used by both the WITHHOLD and the success metadata
 *  paths so audits can always tell whether the synth slot held a real
 *  body, the legacy ADES abstain template, or nothing at all. */
function resolveSynthOutputClass(candidates: Candidate[]): CandidateOutputClass {
  const synth = candidates.find((c) => c.type === "synth");
  return synth?.outputClass ?? "absent";
}

/** Stage 6 — the truth integrity gate. Pure function. */
export function truthIntegrityGate(input: TruthIntegrityInput): TruthIntegrityResult {
  const candidates = collectCandidateSources(input);
  const viable = candidates.filter(
    (c) => c.passedPreFilters && c.body.trim().length > 0,
  );
  const arbitration = arbitrateCandidates(candidates);
  const dominantFromArb = arbitration.dominantCandidate;

  // No viable candidate at all → WITHHOLD per Block F. NOTE: a synth
  // slot whose body matched `isLegacyAbstainTemplate` is excluded from
  // `viable` by `collectCandidateSources` (preFilterReason =
  // "template_abstain"), so an upstream legacy ADES abstain envelope
  // routes here without being clustered or arbitrated as if it
  // carried a claim.
  if (viable.length === 0 || dominantFromArb === null) {
    return withholdResult({
      candidates,
      consensusScore: arbitration.consensusScore,
      agreementType: arbitration.agreementType,
      coherenceScore: 0,
      contradictionCount: arbitration.contradictionFlags.length,
      repairDriftRejected: false,
      withholdReasonCode: "no_viable_candidate",
    });
  }

  // Block E — repair-drift fallback (synth → baseline → recovery).
  const driftResolved = applyRepairDriftFallback(
    dominantFromArb,
    viable,
    input.preRepair,
    input.validatorOptions,
  );
  const dominant = driftResolved.candidate;
  if (dominant === null) {
    return withholdResult({
      candidates,
      consensusScore: arbitration.consensusScore,
      agreementType: arbitration.agreementType,
      coherenceScore: 0,
      contradictionCount: arbitration.contradictionFlags.length,
      repairDriftRejected: true,
      withholdReasonCode: "repair_drift",
    });
  }

  // Block C — coherence-driven posture/confidence. A coherence score
  // below the coherence floor routes the gate to WITHHOLD UNLESS an
  // alternate viable candidate scores ≥0.50 (per Block C floor rule).
  // Default floor: 0.40. Callers may pass `relaxedCoherenceFloor` (in
  // [0, 0.40)) to lower the floor for targeted deterministic retry
  // passes only (Task #2331 Fix 1b). Normal (primary) gate runs must
  // not pass this option.
  const _coherenceFloor =
    typeof input.relaxedCoherenceFloor === "number" &&
    input.relaxedCoherenceFloor >= 0 &&
    input.relaxedCoherenceFloor < 0.4
      ? input.relaxedCoherenceFloor
      : 0.4;
  const dominantValidation = validateClaims(dominant.body);
  let chosenCandidate = dominant;
  let chosenValidation = dominantValidation;
  if (dominantValidation.coherenceScore < _coherenceFloor) {
    let recovered: { c: Candidate; v: ClaimValidation } | null = null;
    const fallbackOrder: CandidateType[] = ["synth", "recovery"];
    for (const t of fallbackOrder) {
      if (t === dominant.type) continue;
      const alt = viable.find((x) => x.type === t);
      if (!alt) continue;
      const altV = validateClaims(alt.body);
      if (altV.coherenceScore >= 0.5) {
        recovered = { c: alt, v: altV };
        break;
      }
    }
    if (recovered) {
      chosenCandidate = recovered.c;
      chosenValidation = recovered.v;
    } else {
      return withholdResult({
        candidates,
        consensusScore: arbitration.consensusScore,
        agreementType: arbitration.agreementType,
        coherenceScore: dominantValidation.coherenceScore,
        contradictionCount: arbitration.contradictionFlags.length,
        repairDriftRejected: driftResolved.driftRejected,
        withholdReasonCode: "coherence_floor",
      });
    }
  }

  // Contradiction in the chosen body's own claims is also a WITHHOLD
  // signal (the body cannot stand on its own). Cross-candidate
  // contradiction flags do not auto-withhold: they downgrade via
  // Block C coherence + Block B agreement.
  if (chosenValidation.contradictionDetected) {
    return withholdResult({
      candidates,
      consensusScore: arbitration.consensusScore,
      agreementType: arbitration.agreementType,
      coherenceScore: chosenValidation.coherenceScore,
      contradictionCount: arbitration.contradictionFlags.length + 1,
      repairDriftRejected: driftResolved.driftRejected,
      withholdReasonCode: "internal_contradiction",
    });
  }

  let decision = deriveDecisionForAgreement(
    arbitration.agreementType,
    chosenValidation.coherenceScore,
  );
  if (decision.withhold) {
    return withholdResult({
      candidates,
      consensusScore: arbitration.consensusScore,
      agreementType: arbitration.agreementType,
      coherenceScore: chosenValidation.coherenceScore,
      contradictionCount: arbitration.contradictionFlags.length,
      repairDriftRejected: driftResolved.driftRejected,
      // Currently unreachable in practice: the coherence-floor branch
      // above already returns when `coherenceScore < 0.4` (the only
      // condition that makes `deriveDecisionForAgreement` set
      // `withhold: true`). Wired anyway so a future change to
      // `deriveDecisionForAgreement` that adds new withhold causes is
      // attributable in audits without code changes here.
      withholdReasonCode: "agreement_decision_withhold",
    });
  }

  // Block B rule 5: single-candidate "none" path forces confidence=low
  // and caps posture at useful_but_conditional.
  if (arbitration.agreementType === "none" && viable.length === 1) {
    decision = {
      posture: "useful_but_conditional",
      confidence: "low",
      withhold: false,
    };
  }

  // Step 4 — non-synth fallback posture cap. Any chosenSource that is
  // not "synth" must be capped at useful_but_conditional regardless of
  // agreement strength. This is the explicit non-bypassable cap that
  // the locked spec requires.
  if (chosenCandidate.type !== "synth") {
    decision = {
      posture: capPosture(decision.posture, "useful_but_conditional"),
      confidence: decision.confidence,
      withhold: false,
    };
  }

  // Block D — rewrite confidence language. Pass the same banned-
  // language predicate the pre-filter used so we can detect (and
  // route around) any new violations the rewrite itself might
  // introduce.
  const rewritten = enforceConfidenceAlignment(
    chosenCandidate.body,
    decision.confidence,
    input.validatorOptions?.bannedLanguagePredicate,
  );
  // Task #2300 (second instance of the discard-after-repair pattern,
  // found during blast-radius audit — same disease as Block E, in a
  // different organ). `chosenCandidate.body` already cleared the
  // IDENTICAL `bannedLanguagePredicate` check during pre-filtering
  // (`isSubstantiveSafeBody` in `collectCandidateSources`/Step 3 of
  // `applyRepairDriftFallback`) — that is exactly what makes it a
  // `viable` candidate in the first place. So if `bannedAfterRewrite`
  // fires here, the banned phrase was introduced by the confidence-
  // alignment REWRITE itself (a phrase substitution from
  // REWRITE_TABLE), not by the underlying, already-vetted answer.
  // Discarding the whole candidate for a problem the rewrite step
  // manufactured — rather than falling back to the pre-rewrite body
  // that was already proven safe — is the same unjustified discard
  // this task exists to fix. Defensively re-verify the pre-rewrite
  // body against the same predicate (rather than assuming the
  // invariant above always holds) before publishing it unadjusted;
  // only genuinely withhold if the pre-rewrite body is ALSO flagged.
  let finalRewritten = rewritten;
  if (rewritten.bannedAfterRewrite) {
    const preRewriteHit = input.validatorOptions?.bannedLanguagePredicate
      ? Boolean(input.validatorOptions.bannedLanguagePredicate(chosenCandidate.body))
      : false;
    if (!preRewriteHit) {
      finalRewritten = { body: chosenCandidate.body, adjusted: false, bannedAfterRewrite: false };
    }
  }
  if (finalRewritten.bannedAfterRewrite) {
    return withholdResult({
      candidates,
      consensusScore: arbitration.consensusScore,
      agreementType: arbitration.agreementType,
      coherenceScore: chosenValidation.coherenceScore,
      contradictionCount: arbitration.contradictionFlags.length,
      repairDriftRejected: driftResolved.driftRejected,
      withholdReasonCode: "banned_after_rewrite",
    });
  }

  const metadata: TruthIntegrityMetadata = {
    chosenSource: chosenCandidate.type,
    candidateCount: viable.length,
    consensusScore: arbitration.consensusScore,
    agreementType: arbitration.agreementType,
    coherenceScore: chosenValidation.coherenceScore,
    contradictionCount:
      arbitration.contradictionFlags.length +
      (chosenValidation.contradictionDetected ? 1 : 0),
    confidenceAdjusted: finalRewritten.adjusted,
    fallbackUsed: chosenCandidate.type !== "synth",
    withheld: false,
    repairDriftRejected: driftResolved.driftRejected,
    synthOutputClass: resolveSynthOutputClass(candidates),
    publicFallback: buildPublicFallbackDiagnostics(
      candidates,
      chosenCandidate.type,
      finalRewritten.body.length,
    ),
    // Task #1223 — non-withheld outcomes carry `null` here. The
    // 6-value enum is only meaningful when `withheld === true`.
    withholdReasonCode: null,
  };

  return {
    body: finalRewritten.body,
    posture: decision.posture,
    confidence: decision.confidence,
    metadata,
  };
}

interface WithholdParams {
  candidates: Candidate[];
  consensusScore: number;
  agreementType: AgreementType;
  coherenceScore: number;
  contradictionCount: number;
  repairDriftRejected: boolean;
  /** Task #1223 — REQUIRED. The branch inside `truthIntegrityGate`
   *  that fired this withhold. Required (not optional) so the type
   *  checker forces every withhold call site — present and future —
   *  to declare its bucket. The 6 valid values are listed on
   *  {@link WithholdReasonCode}; adding a new branch is a type error
   *  until the union is extended. */
  withholdReasonCode: WithholdReasonCode;
}

/** Build the per-candidate diagnostic block from collected candidates.
 *  `chosen` is the gate's published source ("none" on WITHHOLD); the
 *  legacy ladder source label is derived for log-grep continuity.
 *  `chosenLen` is the length of the published body. */
function buildPublicFallbackDiagnostics(
  candidates: Candidate[],
  chosen: CandidateType,
  chosenLen: number,
): PublicFallbackDiagnostics {
  const lookup = (t: CandidateType): Candidate | undefined =>
    candidates.find((c) => c.type === t);
  const toDiag = (c: Candidate | undefined): PublicFallbackCandidateDiagnostic => ({
    ok: c?.passedPreFilters ?? false,
    reason: c && !c.passedPreFilters ? c.preFilterReason : null,
    trigger: c && !c.passedPreFilters ? c.preFilterTrigger : null,
    len: c?.rawInputLength ?? 0,
  });
  const synthCand = lookup("synth");
  const recoveryCand = lookup("recovery");
  // Recovery slot is "absent" only when no raw input was supplied
  // (rawInputLength === 0 AND preFilterReason === "absent").
  const recoveryAbsent =
    !recoveryCand ||
    (recoveryCand.rawInputLength === 0 && recoveryCand.preFilterReason === "absent");
  const advisoryRecovery = recoveryAbsent ? null : toDiag(recoveryCand);
  // Task #1215 (F-002): the legacy `standard_output` source label
  // has been removed. Baseline is comparison-only and the gate never
  // chooses it, so the label is structurally unreachable.
  const sourceLabel: PublicFallbackDiagnostics["source"] =
    chosen === "synth"    ? "synthesized_output" :
    chosen === "recovery" ? "advisory_recovery"  :
                            "none";
  return {
    source: sourceLabel,
    chosenLen,
    synth: toDiag(synthCand),
    advisoryRecovery,
  };
}

/** Construct a Block F WITHHOLD result with the canonical envelope. */
function withholdResult(params: WithholdParams): TruthIntegrityResult {
  const viableCount = params.candidates.filter(
    (c) => c.passedPreFilters && c.body.trim().length > 0,
  ).length;
  const body = buildTruthIntegrityWithholdBody();
  return {
    body,
    posture: "not_enough_signal",
    confidence: "none",
    metadata: {
      chosenSource: "none",
      candidateCount: viableCount,
      consensusScore: params.consensusScore,
      agreementType: params.agreementType,
      coherenceScore: params.coherenceScore,
      contradictionCount: params.contradictionCount,
      confidenceAdjusted: false,
      fallbackUsed: false,
      withheld: true,
      repairDriftRejected: params.repairDriftRejected,
      synthOutputClass: resolveSynthOutputClass(params.candidates),
      publicFallback: buildPublicFallbackDiagnostics(params.candidates, "none", body.length),
      // Task #1223 — every withhold call site is required to declare
      // its bucket; the type checker enforces this at the WithholdParams
      // boundary so a future branch cannot omit it silently.
      withholdReasonCode: params.withholdReasonCode,
    },
  };
}

/** Predicate that names the patent's "non-bypassable" anchor: a body
 *  is epistemically valid for publication only when it came out of the
 *  truth integrity gate AND was not withheld. Used by callers that
 *  want a one-shot check rather than reading the metadata. */
export function isEpistemicallyValidBody(result: TruthIntegrityResult): boolean {
  return !result.metadata.withheld && result.body.length > 0;
}

// ═══════════════════════════════════════════════════════════════════════════
// Step 5 — `[TRUTH-INTEGRITY]` log line
// ═══════════════════════════════════════════════════════════════════════════

/** Format the locked `[TRUTH-INTEGRITY]` log line. The field set,
 *  field names, and ordering are pinned by Block G + Step 5; any
 *  change requires a follow-up task that also updates downstream
 *  dashboards. The line is a single space-separated `k=v` sequence
 *  so the existing log indexers can parse it without a custom rule. */
export function formatTruthIntegrityLogLine(
  sessionId: string,
  metadata: TruthIntegrityMetadata,
): string {
  return (
    `[TRUTH-INTEGRITY] session=${sessionId} ` +
    `chosenSource=${metadata.chosenSource} ` +
    `candidateCount=${metadata.candidateCount} ` +
    `consensusScore=${metadata.consensusScore.toFixed(2)} ` +
    `agreementType=${metadata.agreementType} ` +
    `coherenceScore=${metadata.coherenceScore.toFixed(2)} ` +
    `contradictionCount=${metadata.contradictionCount} ` +
    `confidenceAdjusted=${metadata.confidenceAdjusted} ` +
    `fallbackUsed=${metadata.fallbackUsed} ` +
    `withheld=${metadata.withheld} ` +
    `repairDriftRejected=${metadata.repairDriftRejected}`
  );
}

// Task #1153: the `truthIntegrityGateWithLegacySource` wrapper and its
// `GateWithLegacySource` interface have been removed. Per-candidate
// `[PUBLIC-FALLBACK]` diagnostics now live on
// {@link TruthIntegrityMetadata.publicFallback}; downstream callers
// read them directly from the gate result.

// Re-export the canned lead for downstream consumers.
export { CANNED_NO_USABLE_ANSWER_LEAD };

// ── Task #1769: Synthesis-loss accounting ────────────────────────────────────

/** Emitted to audit_logs as `synthesis_arbitration_trace` after every
 *  truth-integrity gate run in the public-response path.
 *  Fire-and-forget — must not add latency to the critical path.
 *  None of these fields ever appear in the public API response.
 *  Pure type definition only; no I/O here. */
export interface SynthesisArbitrationTrace {
  sessionId: number;
  lockedRouteFamily: string | null;
  synthCandidatePresent: boolean;
  synthCandidateLength: number;
  selectedCandidateType: CandidateType;
  publicState: string | null;
  withholdReasonCode: WithholdReasonCode | null;
  coherenceScore: number;
  claimOverlapScore: number;
  synthRejected: boolean;
  synthRejectionReason: string | null;
  recoverySelectedReason: string | null;
  canonicalFinalAnswerOverrideApplied: boolean;
  humanEvaluationRequired: boolean;
}
