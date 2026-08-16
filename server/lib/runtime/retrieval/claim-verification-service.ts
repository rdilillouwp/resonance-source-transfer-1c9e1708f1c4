// Claim Verification Service
//
// This is the missing bridge between the Exa/web retrieval infrastructure and
// the evidence grounding gate. The original design intent was that NO claim —
// user-stated, LLM-generated, or system-generated — should be treated as
// verified without being checked against real external sources. This service
// implements that intent.
//
// Flow per claim:
//   1. Filter: factual/causal claims with critical/important relevance that
//      match verifiable patterns (legal, medical, authority, statistics) and
//      do NOT match subjective skip patterns (feelings, personal preferences).
//      Task #2261: ALSO catches bare, unhedged authority claims in a scoped
//      set of high-risk categories (medical/legal/safety/financial-consequential)
//      even without a rhetorical trigger phrase, and even at decision_relevance
//      "supporting" — gated by featureFlags.authorityClaimVerificationV2.
//   2. Split: a compound claim ("X is good for you and Y tastes great") is
//      split so only its non-subjective, high-risk half is sent for checking.
//   3. Search: Exa (if key available) or DuckDuckGo fallback. One retry on a
//      transient retrieval_error (provider threw/non-2xx), never on a clean
//      no_results.
//   4. Assess: small LLM call → SUPPORTED / CONTRADICTED / INSUFFICIENT_EVIDENCE
//      (+ a short evidence-backed rationale when CONTRADICTED). One retry on a
//      transient (timeout/abort) failure.
//   5. Update claim entry:
//        SUPPORTED       → grounding_class=verified, verification_status=verified
//        CONTRADICTED    → verification_status=failed (blocks certification gate)
//        INSUFFICIENT    → grounding_class=unknown, verification_status=unverified
//      Every claim actually run through steps 3-4 is tagged
//      `authority_claim_checked=true` so downstream certification gating
//      (finalization-gate.ts) can distinguish "checked and still unresolved"
//      from the many claims that were never in scope for verification.
//
// Non-blocking: hard budget (Task #2261: raised 12s -> 45s to accommodate the
// one-retry-on-transient-failure policy), 3s per search call, 5s per LLM call.
// Any per-claim failure leaves the claim demoted toward NOT-grounded and
// continues — never throws out of this function.

import type { ClaimRegistry, ClaimRegistryEntry } from "../evidence-grounding";
import { promoteClaimToVerified } from "../evidence-grounding";
import { callModel } from "../providers/index";
import { featureFlags } from "../feature-flags";

const VERIFIABLE_PATTERNS: RegExp[] = [
  /\b(legally?|under\s+the\s+law|illegal|law\s+says?|statute|court\s+rules?|legally\s+binding|legally\s+required|not\s+legally)\b/i,
  /\b(medically?|clinical(ly)?|doctors?\s+(say|recommend|advise)|diagnosis|treatment\s+requires?|medical\s+consensus)\b/i,
  /\b(research\s+shows?|studies?\s+(show|prove|indicate|found|suggest)|scientifically|evidence\s+(shows?|indicates?))\b/i,
  /\b(experts?\s+(say|agree|recommend|confirm)|professionals?\s+(say|recommend)|authorities?\s+say|according\s+to\s+(the\s+)?(law|research|experts?|doctors?))\b/i,
  /\b(\d+\s*%|\bpercent\b|statistics?\s+show|data\s+(shows?|indicates?)|numbers?\s+show)\b/i,
  /\b(it\s+is\s+a\s+fact|fact\s+is|proven\s+that|has\s+been\s+proven|scientifically\s+proven)\b/i,
  /\b(the\s+rule\s+is|policy\s+(requires?|states?|says?)|regulations?\s+(require|state|say))\b/i,
];

const SUBJECTIVE_SKIP_PATTERNS: RegExp[] = [
  /\b(I\s+feel|I\s+felt|I\s+think|I\s+believe|in\s+my\s+opinion|personally|my\s+(feeling|belief|sense|view))\b/i,
  /\b(my\s+(goal|priority|value|preference|choice|decision|situation|experience|relationship|income|rent|salary|conversation|circumstances?))\b/i,
  /\b(I\s+want|I\s+prefer|I\s+need|I\s+love|I\s+hate|I\s+make|I\s+earn|I\s+pay)\b/i,
  /\b(she\s+(feels?|thinks?|wants?|believes?)|he\s+(feels?|thinks?|wants?|believes?))\b/i,
  /\b(we\s+(feel|think|believe|want)|our\s+(feeling|belief|preference))\b/i,
  // Task #2261: taste/aesthetic opinion markers — needed so the non-authority
  // half of a compound claim ("X and fish is delicious") is excluded from
  // verification by splitCompoundClaim/buildVerificationUnits below.
  /\b(delicious|tasty|disgusting|(?:is|are|looks?)\s+beautiful|(?:is|are|looks?)\s+ugly|(?:is|are)\s+fun|(?:is|are)\s+boring|enjoyable|entertaining)\b/i,
];

// Task #2261: bare, unhedged authority-claim patterns, scoped to categories
// where an incorrect claim materially changes what someone should do —
// medical, legal, safety, and financial-consequential outcomes. These do NOT
// require a rhetorical trigger phrase ("studies show", "legally...") — a bare
// "diabetes will make you live forever" must be caught too. Deliberately
// narrow: general trivia, hypotheticals, and non-consequential claims are not
// matched.
const HEDGE_PATTERNS: RegExp =
  /\b(may|might|could|possibly|reportedly|allegedly|some\s+(?:people\s+)?(?:say|believe|think)|I\s+(?:think|believe|feel)|in\s+my\s+opinion|it'?s\s+possible|not\s+necessarily|generally|often|sometimes|typically|I'?ve\s+heard)\b/i;

const MEDICAL_OUTCOME_CLAIM: RegExp =
  /\b(diabetes|cancer|smoking|alcohol|vaccines?|vaccination|chemotherapy|insulin|medication|surgery|hiv|aids|stroke|heart\s+disease|antibiotics|overdose|tumor)\b[\s\S]{0,60}\b(will|is|are|does|can)\b[\s\S]{0,40}\b(cure|prevent|cause|kill|heal|reverse|eliminate|guarantee|good\s+for\s+you|bad\s+for\s+you|safe|dangerous|deadly|fatal|live\s+forever|extend\s+your\s+life|make\s+you\s+(?:live|healthier|sicker))\b/i;

const LEGAL_ABSOLUTE_CLAIM: RegExp =
  /\b(it\s+is|it'?s|this\s+is|that\s+is)\s+(?:always\s+|never\s+)?(?:legal|illegal|a\s+felony|a\s+crime|fraud|malpractice)\b/i;

const FINANCIAL_ABSOLUTE_CLAIM: RegExp =
  /\b(guaranteed\s+(?:return|profit|income)|risk-free\s+investment|can'?t\s+lose\s+money|will\s+double\s+your\s+money|is\s+tax-free)\b/i;

const SAFETY_ABSOLUTE_CLAIM: RegExp =
  /\b(is|are)\s+(?:completely\s+)?(?:safe|dangerous|toxic|poisonous|fatal|lethal|deadly)\s+(?:to|for)\b/i;

const HIGH_RISK_AUTHORITY_PATTERNS: RegExp[] = [
  MEDICAL_OUTCOME_CLAIM,
  LEGAL_ABSOLUTE_CLAIM,
  FINANCIAL_ABSOLUTE_CLAIM,
  SAFETY_ABSOLUTE_CLAIM,
];

/**
 * Task #2261: true when `text` is a bare, unhedged claim in a scoped
 * high-risk authority category (medical/legal/safety/financial-consequential).
 * Hedged language ("might", "some people say") is explicitly excluded — this
 * function only targets claims stated as flat, unqualified fact.
 */
function isBareHighRiskAuthorityClaim(text: string): boolean {
  if (HEDGE_PATTERNS.test(text)) return false;
  return HIGH_RISK_AUTHORITY_PATTERNS.some(p => p.test(text));
}

/**
 * Task #2261: true only when EVERY conjunctive part of `text` matches a
 * subjective-skip pattern. A compound claim mixing an objective, high-risk
 * half with a subjective half ("diabetes is good for you and fish is
 * delicious") must NOT be skipped wholesale just because one half is
 * subjective — that would let the subjective half shield the objective half
 * from verification. isVerifiableClaim uses this (not a whole-text match)
 * so compound claims fall through to buildVerificationUnits, which does the
 * actual per-part subjective filtering.
 */
function isEntirelySubjectiveClaim(text: string): boolean {
  const parts = splitCompoundClaim(text);
  return parts.every(p => SUBJECTIVE_SKIP_PATTERNS.some(re => re.test(p.text)));
}

export function isVerifiableClaim(claim: ClaimRegistryEntry): boolean {
  if (claim.claim_type !== "factual" && claim.claim_type !== "causal") return false;
  if (claim.grounding_class !== "user_stated" && claim.grounding_class !== "inferred") return false;
  if (claim.verification_status === "verified") return false;
  if (isEntirelySubjectiveClaim(claim.claim_text)) return false;

  // Task #2261: scoped high-risk bare-claim detection, gated by its own kill
  // switch. Preserved behind the flag so disabling it fully reverts to the
  // pre-#2261 trigger-phrase-only detection below.
  const isHighRiskBareClaim = featureFlags.authorityClaimVerificationV2
    && isBareHighRiskAuthorityClaim(claim.claim_text);

  if (claim.decision_relevance !== "critical" && claim.decision_relevance !== "important") {
    // A scoped high-risk category match is treated as materially decision-relevant
    // on its own — a false "diabetes will make you live forever" claim matters
    // regardless of how the upstream cognitive pipeline classified its structural
    // relevance. Claims outside the high-risk categories still require the
    // pipeline's own critical/important classification (unchanged behavior).
    if (!isHighRiskBareClaim) return false;
  }

  if (isHighRiskBareClaim) return true;
  return VERIFIABLE_PATTERNS.some(p => p.test(claim.claim_text));
}

interface ClaimSplitPart {
  text: string;
  isSubjective: boolean;
}

const COMPOUND_SPLIT_PATTERN = /\s+(?:and|but)\s+/i;

/**
 * Task #2261: splits a compound claim into its conjunctive parts so that only
 * the non-subjective, risk-bearing half is sent for verification. A claim
 * with no compound conjunction returns a single part unchanged.
 */
function splitCompoundClaim(text: string): ClaimSplitPart[] {
  const parts = text.split(COMPOUND_SPLIT_PATTERN).map(p => p.trim()).filter(p => p.length > 0);
  if (parts.length <= 1) {
    return [{ text, isSubjective: false }];
  }
  return parts.map(p => ({
    text: p,
    isSubjective: SUBJECTIVE_SKIP_PATTERNS.some(re => re.test(p)),
  }));
}

interface VerificationUnit {
  parentClaimId: string;
  /** The specific (possibly sub-part) text actually sent for verification. */
  text: string;
  /** True when `text` is a split sub-part of a compound claim_text. */
  isSplitPart: boolean;
}

/**
 * Task #2261: builds the list of verification units for a claim that already
 * passed isVerifiableClaim. For non-compound claims this is just the claim's
 * full text. For compound claims, only the non-subjective part(s) that
 * themselves match a verifiable/high-risk pattern are checked — the
 * subjective half (e.g. "fish is delicious") is never sent for verification
 * and never affects the claim's grounding.
 */
function buildVerificationUnits(claim: ClaimRegistryEntry): VerificationUnit[] {
  const parts = splitCompoundClaim(claim.claim_text);
  if (parts.length === 1) {
    return [{ parentClaimId: claim.claim_id, text: claim.claim_text, isSplitPart: false }];
  }

  const objectiveParts = parts.filter(p => !p.isSubjective);
  const candidateParts = objectiveParts.length > 0 ? objectiveParts : parts;

  return candidateParts
    .filter(p => isBareHighRiskAuthorityClaim(p.text) || VERIFIABLE_PATTERNS.some(re => re.test(p.text)))
    .map(p => ({ parentClaimId: claim.claim_id, text: p.text, isSplitPart: true }));
}

function throwIfParentAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  const error = new Error("Operation aborted");
  error.name = "AbortError";
  throw error;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  ms: number,
  parentSignal?: AbortSignal,
): Promise<Response> {
  throwIfParentAborted(parentSignal);
  const controller = new AbortController();
  const onParentAbort = () => controller.abort(parentSignal?.reason);
  if (parentSignal) parentSignal.addEventListener("abort", onParentAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (parentSignal) parentSignal.removeEventListener("abort", onParentAbort);
  }
}

type ClaimSearchOutcome = "results" | "no_results" | "retrieval_error";

interface ClaimSearchResult {
  /** Joined evidence text, or "" when no usable evidence was retrieved. */
  text: string;
  /**
   * Task #2230 (WS4): results = usable evidence; no_results = provider(s) ran
   * cleanly but found nothing; retrieval_error = a provider failed (non-2xx,
   * network, timeout) so "no evidence" cannot be trusted and the claim must
   * fail toward NOT grounded rather than be recorded as genuinely unsupported.
   */
  outcome: ClaimSearchOutcome;
}

async function searchForClaim(claimText: string, signal?: AbortSignal): Promise<ClaimSearchResult> {
  const exaKey = process.env.AI_INTEGRATIONS_EXA_API_KEY ?? process.env.EXA_API_KEY ?? null;
  const query = claimText.slice(0, 300);
  // Track whether any provider FAILED (threw or returned a non-2xx) as distinct
  // from cleanly returning no results.
  let retrievalErrored = false;

  if (exaKey) {
    try {
      const resp = await fetchWithTimeout(
        "https://api.exa.ai/search",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${exaKey}`,
          },
          body: JSON.stringify({
            query,
            numResults: 4,
            highlights: { numSentences: 2, highlightsPerUrl: 1 },
          }),
        },
        3000,
        signal,
      );
      if (resp.ok) {
        const data = await resp.json() as {
          results?: Array<{ title?: string; url?: string; highlights?: string[]; text?: string }>;
        };
        const lines = (data.results ?? [])
          .filter(r => r.url)
          .map(r => `• ${r.title ?? r.url}\n  ${(r.highlights?.[0] ?? r.text?.slice(0, 200) ?? "").trim()}`)
          .filter(l => l.trim().length > 5)
          .join("\n");
        if (lines) return { text: lines, outcome: "results" };
      } else {
        retrievalErrored = true;
      }
    } catch {
      throwIfParentAborted(signal);
      // Provider threw (network/timeout/abort) — a retrieval failure, not a
      // clean "no results". Fall through to DuckDuckGo but remember the failure.
      retrievalErrored = true;
    }
  }

  try {
    const resp = await fetchWithTimeout(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
      { method: "GET" },
      3000,
      signal,
    );
    if (resp.ok) {
      const data = await resp.json() as {
        Abstract?: string;
        RelatedTopics?: Array<{ Text?: string }>;
      };
      const parts: string[] = [];
      if (data.Abstract) parts.push(data.Abstract.slice(0, 400));
      for (const t of (data.RelatedTopics ?? []).slice(0, 3)) {
        if (t.Text) parts.push(t.Text.slice(0, 200));
      }
      if (parts.length > 0) return { text: parts.join("\n"), outcome: "results" };
    } else {
      retrievalErrored = true;
    }
  } catch {
    throwIfParentAborted(signal);
    // Provider threw — retrieval failure (see above).
    retrievalErrored = true;
  }

  // Fail toward NOT grounded, but distinguish a provider failure
  // (retrieval_error) from a clean empty result (no_results).
  return { text: "", outcome: retrievalErrored ? "retrieval_error" : "no_results" };
}

/**
 * Task #2261: retry-once wrapper around searchForClaim. Only retries on a
 * transient `retrieval_error` (provider threw / non-2xx) — never on a clean
 * `no_results`, which already means the provider ran successfully and simply
 * found nothing. This preserves the retrieval_error vs no_results distinction
 * end-to-end: a retry that also fails is still reported as retrieval_error.
 */
async function searchForClaimWithRetry(claimText: string, signal?: AbortSignal): Promise<ClaimSearchResult> {
  const first = await searchForClaim(claimText, signal);
  if (first.outcome !== "retrieval_error") return first;
  throwIfParentAborted(signal);
  return searchForClaim(claimText, signal);
}

type VerificationVerdict = "SUPPORTED" | "CONTRADICTED" | "INSUFFICIENT_EVIDENCE";

interface ClaimAssessmentResult {
  verdict: VerificationVerdict;
  /** One-line evidence-backed rationale — only populated for CONTRADICTED. */
  rationale?: string;
  /** True when the call failed transiently (timeout/abort) rather than the
   *  model producing a real (if garbled) verdict. Drives the retry-once policy. */
  transientError?: boolean;
}

async function assessClaimAgainstSources(
  claimText: string,
  sources: string,
  parentSignal?: AbortSignal,
): Promise<ClaimAssessmentResult> {
  try {
    throwIfParentAborted(parentSignal);
    const controller = new AbortController();
    const onParentAbort = () => controller.abort(parentSignal?.reason);
    if (parentSignal) parentSignal.addEventListener("abort", onParentAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const result = await callModel({
        provider: "openai",
        role: "claim_verification",
        maxTokens: 120,
        noCoalesce: true,
        subcallType: "claim_verification",
        signal: controller.signal,
        messages: [
          {
            role: "system",
            content:
              "You are a claim verifier. Given search results and a claim, respond in EXACTLY this two-line format:\n" +
              "VERDICT: <SUPPORTED|CONTRADICTED|INSUFFICIENT_EVIDENCE>\n" +
              "REASON: <one short sentence citing what the search results show, or NONE if VERDICT is not CONTRADICTED>\n" +
              "No other text.",
          },
          {
            role: "user",
            content: `CLAIM: ${claimText}\n\nSEARCH RESULTS:\n${sources.slice(0, 1500)}`,
          },
        ],
      });
      const raw = (result.output ?? "").trim();
      const verdictMatch = /VERDICT:\s*(SUPPORTED|CONTRADICTED|INSUFFICIENT_EVIDENCE)/i.exec(raw);
      let verdict: VerificationVerdict;
      if (verdictMatch) {
        verdict = verdictMatch[1].toUpperCase() as VerificationVerdict;
      } else {
        const upper = raw.toUpperCase();
        verdict = upper.includes("CONTRADICTED")
          ? "CONTRADICTED"
          : upper.includes("SUPPORTED")
            ? "SUPPORTED"
            : "INSUFFICIENT_EVIDENCE";
      }

      let rationale: string | undefined;
      if (verdict === "CONTRADICTED") {
        const reasonMatch = /REASON:\s*(.+)/is.exec(raw);
        const reasonText = reasonMatch?.[1]?.trim();
        if (reasonText && reasonText.toUpperCase() !== "NONE") {
          rationale = reasonText.slice(0, 300);
        }
      }

      return { verdict, rationale };
    } finally {
      clearTimeout(timer);
      if (parentSignal) parentSignal.removeEventListener("abort", onParentAbort);
    }
  } catch (err) {
    // A parent cognitive timeout is cancellation authority, not a retriable
    // "insufficient evidence" result. Propagate it so the enclosing pipeline
    // stops spending provider calls immediately.
    throwIfParentAborted(parentSignal);
    const isTransient = err instanceof Error && (err.name === "AbortError" || /timeout|network|fetch/i.test(err.message));
    return { verdict: "INSUFFICIENT_EVIDENCE", transientError: isTransient };
  }
}

/**
 * Task #2261: retry-once wrapper around assessClaimAgainstSources. Only
 * retries when the first attempt failed transiently (timeout/abort/network) —
 * never when the model produced a real INSUFFICIENT_EVIDENCE verdict, since
 * that is a genuine assessment outcome, not a failure.
 */
async function assessClaimAgainstSourcesWithRetry(
  claimText: string,
  sources: string,
  signal?: AbortSignal,
): Promise<ClaimAssessmentResult> {
  const first = await assessClaimAgainstSources(claimText, sources, signal);
  if (!first.transientError) return first;
  throwIfParentAborted(signal);
  return assessClaimAgainstSources(claimText, sources, signal);
}

export interface ClaimVerificationSummary {
  claimsChecked: number;
  supported: number;
  contradicted: number;
  insufficient: number;
  /** Task #2230 (WS4): claims left unverified specifically because retrieval
   *  FAILED (provider down), as distinct from a clean no-evidence result. */
  retrievalErrors: number;
  skipped: number;
  durationMs: number;
}

function demoteToUnverified(entry: ClaimRegistryEntry): ClaimRegistryEntry {
  return {
    ...entry,
    verification_status: "unverified",
    authority_claim_checked: true,
    grounding_class: entry.grounding_class === "user_stated" ? "unknown" : entry.grounding_class,
    grounding_type: entry.grounding_class === "user_stated" ? "SPECULATIVE" : entry.grounding_type,
  };
}

/**
 * Task #2239 (WS4 outer-catch extension): When the outer verifyClaimsAgainstSources
 * call throws before any per-claim result is available, this function applies the same
 * WS4 fail-toward-caution invariant at the boundary level. Every claim whose
 * grounding_class is "user_stated" is demoted to grounding_class="unknown",
 * grounding_type="SPECULATIVE", verification_status="unverified". All other claims
 * (inferred, verified, assumed, unknown) are returned unchanged. This mirrors the
 * per-claim catch inside verifyClaimsAgainstSources without re-running LLM calls.
 * Pure and synchronous — no side effects.
 */
export function demoteUserStatedClaims(registry: ClaimRegistry): ClaimRegistry {
  return {
    ...registry,
    claims: registry.claims.map(claim =>
      claim.grounding_class === "user_stated"
        ? {
            ...claim,
            grounding_class: "unknown" as const,
            grounding_type: "SPECULATIVE" as const,
            verification_status: "unverified" as const,
          }
        : claim,
    ),
  };
}

export async function verifyClaimsAgainstSources(
  registry: ClaimRegistry,
  sessionId: number,
  signal?: AbortSignal,
): Promise<{ registry: ClaimRegistry; summary: ClaimVerificationSummary }> {
  // Task #2261: raised from 12000 -> 45000 to accommodate the one-retry
  // policy on both the search and assessment calls without starving the
  // budget after a single transient failure.
  const TOTAL_BUDGET_MS = 45000;
  const t0 = Date.now();

  const verifiableClaims = registry.claims.filter(isVerifiableClaim);
  const skipped = registry.claims.length - verifiableClaims.length;

  let supported = 0;
  let contradicted = 0;
  let insufficient = 0;
  let retrievalErrors = 0;

  const updatedClaims: ClaimRegistryEntry[] = registry.claims.map(c => ({ ...c }));

  // Task #2261: expand each verifiable claim into its verification unit(s) —
  // usually one (the full claim text), but a compound claim yields one unit
  // per non-subjective risk-bearing part.
  const allUnits: VerificationUnit[] = [];
  for (const claim of verifiableClaims) {
    allUnits.push(...buildVerificationUnits(claim));
  }
  const claimsChecked = allUnits.length;

  for (const unit of allUnits) {
    throwIfParentAborted(signal);
    const elapsed = Date.now() - t0;
    if (elapsed >= TOTAL_BUDGET_MS) {
      // Task #2261 fail-closed requirement: a claim that never got verified
      // because the budget ran out must NOT be indistinguishable from a claim
      // that was never flagged as high-risk in the first place. Leaving it
      // untouched would let it silently reach the finalization gate still
      // looking "unchecked" (authority_claim_checked=false), which does NOT
      // block certification — exactly the fail-open hole this task closes.
      // Demote every remaining not-yet-processed unit's parent claim to
      // unverified + authority_claim_checked=true so it is treated with the
      // same certification-blocking severity as a genuine INSUFFICIENT_EVIDENCE
      // outcome, distinguishable in logs as a budget timeout rather than a
      // retrieval error or a clean no-results.
      const remainingIdx = allUnits.indexOf(unit);
      const remainingUnits = allUnits.slice(remainingIdx);
      const remainingClaimIds = new Set(remainingUnits.map(u => u.parentClaimId));
      for (const claimId of remainingClaimIds) {
        const cIdx = updatedClaims.findIndex(c => c.claim_id === claimId);
        if (cIdx === -1) continue;
        // A compound claim can split into multiple verification units sharing
        // one claim_id. If an EARLIER sibling unit already found a
        // contradiction, that "failed" verdict is the strongest possible
        // signal and must not be softened by a later sibling running out of
        // budget — leave it as failed. But if an earlier sibling merely came
        // back "verified"/"unverified", a later sibling of the SAME claim
        // still never got checked, so the claim as a whole is NOT fully
        // resolved — it must fail-closed to unverified regardless of the
        // authority_claim_checked flag set by that earlier sibling. Silently
        // trusting the earlier sibling's authority_claim_checked=true here
        // would let an unchecked authority sub-claim slip through as if the
        // whole compound claim had been confirmed.
        if (updatedClaims[cIdx].verification_status === "failed" && updatedClaims[cIdx].authority_claim_checked) {
          continue;
        }
        updatedClaims[cIdx] = demoteToUnverified(updatedClaims[cIdx]);
        insufficient++;
      }
      console.log(
        `[CLAIM-VERIFY] Session ${sessionId}: budget exhausted after ${elapsed}ms — ` +
        `${remainingClaimIds.size} claim(s) fail-closed as unverified (budget_exhausted)`,
      );
      break;
    }

    const idx = updatedClaims.findIndex(c => c.claim_id === unit.parentClaimId);
    if (idx === -1) continue;

    // A sibling unit of the same compound claim already found a contradiction —
    // "failed" is the strongest signal for that parent claim; do not let a
    // later SUPPORTED/INSUFFICIENT unit soften it.
    if (updatedClaims[idx].verification_status === "failed" && updatedClaims[idx].authority_claim_checked) {
      continue;
    }

    try {
      const searchResult = await searchForClaimWithRetry(unit.text, signal);
      const sources = searchResult.text;

      if (!sources) {
        // Task #2230 (WS4): fail toward NOT grounded in BOTH cases — a
        // user_stated claim is demoted to unknown/SPECULATIVE regardless — but
        // distinguish a genuine no-results (insufficient evidence) from a
        // retrieval failure (provider down) so a provider outage is not
        // silently recorded as "we checked and found nothing".
        updatedClaims[idx] = demoteToUnverified(updatedClaims[idx]);
        if (searchResult.outcome === "retrieval_error") {
          retrievalErrors++;
        } else {
          insufficient++;
        }
        continue;
      }

      const assessment = await assessClaimAgainstSourcesWithRetry(unit.text, sources, signal);

      if (assessment.verdict === "SUPPORTED") {
        // Precedence across sibling units of the same compound claim must be
        // failed > unverified > verified. A prior sibling unit may already
        // have come back "failed" (guarded above) or "unverified" — in
        // either case this claim is not fully confirmed, and a later
        // sibling's SUPPORTED verdict must NOT upgrade the parent claim back
        // to "verified". Overwriting here would let a partially-unresolved
        // compound authority claim (one part contradicted/insufficient-
        // evidence, one part supported) look fully verified and bypass the
        // fail-closed certification gate.
        if (updatedClaims[idx].authority_claim_checked && updatedClaims[idx].verification_status !== "verified") {
          continue;
        }
        // Task #2623: use promoteClaimToVerified to atomically set all three
        // interdependent fields (verification_status, grounding_class,
        // grounding_type) — never spread them manually here. authority_claim_checked
        // is outcome metadata and stays as a separate field.
        updatedClaims[idx] = {
          ...promoteClaimToVerified(updatedClaims[idx]),
          authority_claim_checked: true,
        };
        supported++;
      } else if (assessment.verdict === "CONTRADICTED") {
        updatedClaims[idx] = {
          ...updatedClaims[idx],
          verification_status: "failed",
          authority_claim_checked: true,
          contradicted_claim_text: unit.text,
          contradiction_rationale: assessment.rationale,
        };
        contradicted++;
      } else {
        updatedClaims[idx] = demoteToUnverified(updatedClaims[idx]);
        insufficient++;
      }
    } catch (err) {
      // Parent cognitive/session cancellation is authoritative. Do not convert
      // it into a claim-level retrieval failure and keep spending work.
      throwIfParentAborted(signal);
      console.warn(
        `[CLAIM-VERIFY] Session ${sessionId}: claim ${unit.parentClaimId} error (non-blocking):`,
        err instanceof Error ? err.message : String(err),
      );
      // Task #2230 (WS4): a thrown verification is an ERRORED retrieval, not a
      // clean no-evidence result. Fail toward NOT grounded — demote a
      // user_stated claim to unknown/SPECULATIVE (mirroring the retrieval_error
      // path above) and record it as a retrieval error. Leaving the claim at
      // its pre-verification grounding would let an unverified claim keep
      // counting as grounded (fail-open).
      updatedClaims[idx] = demoteToUnverified(updatedClaims[idx]);
      retrievalErrors++;
    }
  }

  const durationMs = Date.now() - t0;
  console.log(
    `[CLAIM-VERIFY] Session ${sessionId}: ` +
    `checked=${claimsChecked} supported=${supported} contradicted=${contradicted} ` +
    `insufficient=${insufficient} retrieval_errors=${retrievalErrors} skipped=${skipped} duration=${durationMs}ms`,
  );

  return {
    registry: { ...registry, claims: updatedClaims },
    summary: { claimsChecked, supported, contradicted, insufficient, retrievalErrors, skipped, durationMs },
  };
}
