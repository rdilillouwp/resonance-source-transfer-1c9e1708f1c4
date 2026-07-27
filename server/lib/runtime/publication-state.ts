// Task #854: Publication state engine.
//
// Decides — purely from already-resolved inputs — whether a finalized
// session should publish as `certified`, `advisory`, or `withheld`, and
// renders the user-visible payload for the advisory release path.
//
// The advisory eligibility predicate is intentionally strict (Task #854 §4):
// only fires when the SOLE blocking condition is the R6 certificate
// field-projection check (i.e. the analytical output is intact, but the
// referee couldn't confirm one or more required certificate fields). Any
// contradiction, decision-enforcement, safety, or missing-core-output
// blocker forces `withheld`.

import {
  CERTIFICATE_REQUIRED_FIELD_KEYS,
  PUBLICATION_TRUST_COPY,
  type CertificateRequiredFieldKey,
  type PublicationReasonCode,
  type PublicationState,
  type SynthValidationState,
} from "../../../shared/publication-contract";
import { detectDecisionShape } from "../../../shared/decision-recovery-contract";
import { isNonDecisionAdvisoryFamilyString } from "./phase-classification";

const R6_RULE_ID = "R6_CERTIFICATE_PRECONDITION_VIOLATION";

export interface PublicationDecisionInput {
  /** Blocking rule ids reported by the cross-phase referee (may be empty). */
  refereeBlockingRules: string[] | null | undefined;
  /** True when the Absolute Decision Enforcer issued a hard withhold. */
  adesBlocked: boolean;
  /** True when the delivery gate detected a structural failure unrelated to R6. */
  structuralFailure: boolean;
  /** True when this run experienced an infrastructure-level failure. */
  infrastructureFailed: boolean;
  /** Synthesizer output as it currently stands on the session. */
  synthesizedOutput: string | null | undefined;
  /** Certificate field projection (DecisionState → required fields), if any. */
  certificateFields:
    | Partial<Record<CertificateRequiredFieldKey, unknown>>
    | null
    | undefined;
  /** Original user prompt — used to detect decision-shape for the
   *  Task #995 advisory escape from CROSS_PHASE_CONTRADICTION. */
  promptText?: string | null;
  /** True when safety / decision-enforcement layer flagged the prompt. */
  safetyBlocked?: boolean;
  /**
   * Task #2192 — route family for the session. When populated with a
   * non-decision advisory family, the CROSS_PHASE_CONTRADICTION advisory
   * escape fires even when detectDecisionShape returns null.
   */
  routeFamily?: string | null;
  // ─── Task #1016: trust-degradation inputs ───────────────────────────────
  // These are the same signals computed by `isCertificationForbidden`,
  // `shouldForceDegraded`, and `hasRequiredPhaseDegradation` in the
  // finalization gate. When ANY is true, a run that would otherwise resolve
  // to `certified` is demoted: substantive output → advisory; no substantive
  // output → withheld. Never certified.
  /** True when `isCertificationForbidden(trustInputs, coverage)` returned true. */
  certificationForbidden?: boolean;
  /** True when `shouldForceDegraded(trustInputs)` returned true. */
  forceDegraded?: boolean;
  /** True when `hasRequiredPhaseDegradation(ai)` returned true. */
  requiredPhaseDegradationPresent?: boolean;
  /** True when `finalPublicAnswerSource === "advisory_recovery"` (Task #995).
   *  Forces `advisory` regardless of trust signals — the recovery contract
   *  is the canonical low-confidence channel and has its own
   *  handled-ambiguity semantics. */
  advisoryRecoveryDelivered?: boolean;
  /** Task #1244 — true when the resolver's verified-phase rescue rung will
   *  deliver (or did deliver) the body via `finalPublicAnswerSource ===
   *  "verified_phase_output"`. The caller MUST predict this BEFORE calling
   *  `decidePublicationState` by running the same gate checks the resolver
   *  will run, so the publication-state decision matches the resolver's
   *  actual delivery. When true (and not infrastructure-failed), this
   *  forces an `advisory` release with `ADVISORY_VERIFIED_PHASE_RESCUE`
   *  reason — bypassing the otherwise-fatal `WITHHELD_MISSING_CORE_OUTPUT`
   *  short-circuit since `synthesizedOutput` is empty by construction on
   *  the rescue path. F-002 baseline lock preserved: never derived from
   *  `standardOutput`. */
  verifiedPhaseRescueDelivered?: boolean;
  /**
   * The session's locked route family (authoritative, post-governor). When
   * set to "personal_advisory_reflection", bypasses the hasCoreDecisionFields
   * check inside the R6 gate and the detectDecisionShape check inside the
   * contradiction escape — non-decision advisory routes never have decision/
   * why/next_action certificate fields and never have a detectable decision
   * object by construction.
   *
   * Using the raw field (rather than a derived isNonDecisionAdvisory boolean)
   * ensures it propagates automatically through CoherenceResolverInput's
   * ...input spreads with zero changes to coherence-resolver.ts.
   */
  lockedRouteFamily?: string | null;
  /**
   * Task #2203 — explicit boolean flag for personal_advisory_reflection sessions.
   * When true, bypasses the decision-shape requirement in Gate 1 (contradiction
   * escape) and the hasCoreDecisionFields check in Gate 2 (R6 singleton block).
   * Complementary to lockedRouteFamily: callers that pass this boolean directly
   * get the same bypasses without needing to propagate lockedRouteFamily.
   */
  isNonDecisionAdvisory?: boolean;
  /**
   * Task #898 — Decision Validity Certifier (constraint synthesis validator) not_certified.
   * When true, the four-stage constraint validator explicitly rejected the synthesized
   * output (`ai.decisionValidation.allPassed === false`). Forces the run to advisory with
   * the dedicated `ADVISORY_DVC_NOT_CERTIFIED` reason code so the verified badge only
   * fires when the certifier confirmed every structural gate. Only acts as a demotion
   * gate when there is substantive output to deliver — no-output runs continue to the
   * existing `WITHHELD_MISSING_CORE_OUTPUT` path regardless of this flag.
   */
  dvcNotCertified?: boolean;
}

export interface PublicationDecision {
  state: PublicationState;
  reasonCode: PublicationReasonCode;
  /** True iff the advisory release path was chosen. */
  advisoryEligible: boolean;
  synthValidationState: SynthValidationState;
  missingCertificateFields: CertificateRequiredFieldKey[];
  rationale: string;
}

const MIN_SUBSTANTIVE_OUTPUT_LEN = 200;

function isSubstantiveOutput(s: string | null | undefined): boolean {
  if (!s || typeof s !== "string") return false;
  return s.trim().length >= MIN_SUBSTANTIVE_OUTPUT_LEN;
}

/** Task #854 §4: advisory release REQUIRES the three core decision fields
 *  to be present and non-empty. A missing decision/why/next_action means
 *  the analytical core is itself incomplete and we MUST withhold rather
 *  than ship guidance. Other fields (primary_risk, reversal_condition,
 *  confidence) may be missing — that is exactly the field-projection gap
 *  the advisory path is for. */
const CORE_FIELDS_REQUIRED_FOR_ADVISORY: CertificateRequiredFieldKey[] = [
  "decision",
  "why",
  "next_action",
];

function hasCoreDecisionFields(
  fields: PublicationDecisionInput["certificateFields"],
): boolean {
  if (!fields) return false;
  for (const key of CORE_FIELDS_REQUIRED_FOR_ADVISORY) {
    const v = (fields as Record<string, unknown>)[key];
    if (v === undefined || v === null) return false;
    if (typeof v === "string" && v.trim().length === 0) return false;
  }
  return true;
}

function listMissingFields(
  fields: PublicationDecisionInput["certificateFields"],
): CertificateRequiredFieldKey[] {
  const missing: CertificateRequiredFieldKey[] = [];
  for (const key of CERTIFICATE_REQUIRED_FIELD_KEYS) {
    const v = fields ? (fields as Record<string, unknown>)[key] : undefined;
    if (v === undefined || v === null) {
      missing.push(key);
      continue;
    }
    if (typeof v === "string" && v.trim().length === 0) missing.push(key);
  }
  return missing;
}

export function decidePublicationState(
  input: PublicationDecisionInput,
): PublicationDecision {
  const isNonDecisionAdvisory =
    input.lockedRouteFamily === "personal_advisory_reflection" ||
    input.isNonDecisionAdvisory === true;

  // Task #1016: advisory-recovery (Task #995) is preserved as the canonical
  // low-confidence channel. When the resolver chose `advisory_recovery`, the
  // state is `advisory` regardless of trust signals or referee blockers — the
  // recovery contract has its own handled-ambiguity semantics. We still let
  // the engine run for `infrastructureFailed` (truly nothing to release) and
  // for absent substantive output, since "no body" cannot be released as
  // advisory either.
  if (input.advisoryRecoveryDelivered === true && !input.infrastructureFailed) {
    if (isSubstantiveOutput(input.synthesizedOutput)) {
      return {
        state: "advisory",
        reasonCode: "ADVISORY_AMBIGUITY_ROUTED",
        advisoryEligible: true,
        synthValidationState: "passed",
        missingCertificateFields: listMissingFields(input.certificateFields),
        rationale:
          "Advisory delivered via decision-recovery (Task #995) — handled ambiguity, not degradation.",
      };
    }
  }

  // Task #1244 — verified-phase rescue rung delivered the body. Released
  // as advisory: `synthesizedOutput` is empty by construction on this path
  // (that's the rescue trigger), so we cannot certify; the body comes
  // from the last `phase_passed` audit-log row, validated by the same
  // non-deliverable scan and candidate contract the synthesizer applies.
  // Must run BEFORE the `!isSubstantiveOutput(input.synthesizedOutput)`
  // short-circuit below, otherwise that branch returns
  // `WITHHELD_MISSING_CORE_OUTPUT` (the exact symptom this rescue exists
  // to defend against). The caller is responsible for predicting the
  // rung's gates accurately so this advisory release matches the
  // resolver's actual delivery.
  if (
    input.verifiedPhaseRescueDelivered === true &&
    !input.infrastructureFailed
  ) {
    return {
      state: "advisory",
      reasonCode: "ADVISORY_VERIFIED_PHASE_RESCUE",
      advisoryEligible: true,
      synthValidationState: "passed",
      missingCertificateFields: listMissingFields(input.certificateFields),
      rationale:
        "Synthesized output was empty; verified-phase rescue rung promoted the last phase_passed audit-log body as the advisory body.",
    };
  }

  const blocking = (input.refereeBlockingRules ?? []).filter(
    (r): r is string => typeof r === "string" && r.length > 0,
  );

  if (input.infrastructureFailed) {
    return {
      state: "withheld",
      reasonCode: "WITHHELD_INFRASTRUCTURE",
      advisoryEligible: false,
      synthValidationState: "not_evaluated",
      missingCertificateFields: [],
      rationale: "Infrastructure-level failure prevented release.",
    };
  }

  if (!isSubstantiveOutput(input.synthesizedOutput)) {
    return {
      state: "withheld",
      reasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
      advisoryEligible: false,
      synthValidationState: "not_evaluated",
      missingCertificateFields: listMissingFields(input.certificateFields),
      rationale: "No substantive synthesized output available to release.",
    };
  }

  if (input.adesBlocked) {
    return {
      state: "withheld",
      reasonCode: "WITHHELD_DECISION_ENFORCEMENT",
      advisoryEligible: false,
      synthValidationState: "not_evaluated",
      missingCertificateFields: listMissingFields(input.certificateFields),
      rationale: "Decision-enforcement layer required a hold.",
    };
  }

  const nonR6Blockers = blocking.filter((r) => r !== R6_RULE_ID);

  if (nonR6Blockers.length > 0 || input.structuralFailure) {
    // Task #995 — advisory escape from CROSS_PHASE_CONTRADICTION.
    // When the prompt is decision-shaped and not safety-blocked AND the
    // failure is a content-level contradiction (NOT a structural failure
    // that maps to STRUCTURAL_INCOHERENCE in the strict-withhold whitelist),
    // route to advisory so the downstream resolver can produce a structured
    // conditional answer rather than the canned 371-char hardlock.
    const _isDecisionShaped =
      typeof input.promptText === "string" &&
      input.promptText.trim().length > 0 &&
      detectDecisionShape(input.promptText) !== null;
    const _isNonDecisionAdvisory = isNonDecisionAdvisoryFamilyString(input.routeFamily);
    const eligibleForAdvisoryEscape =
      nonR6Blockers.length > 0 &&
      !input.structuralFailure &&
      input.safetyBlocked !== true &&
      typeof input.promptText === "string" &&
      input.promptText.trim().length > 0 &&
      (_isDecisionShaped || _isNonDecisionAdvisory || input.isNonDecisionAdvisory === true);

    if (eligibleForAdvisoryEscape) {
      const rationale = _isDecisionShaped
        ? `Cross-phase blockers (${nonR6Blockers.join(", ")}) on a decision-shaped prompt — routed to advisory recovery (Task #995).`
        : `Cross-phase blockers (${nonR6Blockers.join(", ")}) on a non-decision advisory route (${input.routeFamily ?? "unknown"}) — routed to advisory recovery (Task #2192).`;
      return {
        state: "advisory",
        // Task #999: emit the dedicated ambiguity-routed code for Task #995
        // decision-recovery escapes (NOT the R6 field-projection-gap code).
        // Task #2192: also used for non-decision advisory route escapes.
        reasonCode: "ADVISORY_AMBIGUITY_ROUTED",
        advisoryEligible: true,
        synthValidationState: "field_projection_gap",
        missingCertificateFields: listMissingFields(input.certificateFields),
        rationale,
      };
    }

    return {
      state: "withheld",
      reasonCode: "WITHHELD_CROSS_PHASE_CONTRADICTION",
      advisoryEligible: false,
      synthValidationState: "not_evaluated",
      missingCertificateFields: listMissingFields(input.certificateFields),
      rationale:
        nonR6Blockers.length > 0
          ? `Cross-phase blockers present beyond field projection: ${nonR6Blockers.join(", ")}.`
          : "Structural delivery condition not met.",
    };
  }

  if (blocking.length === 1 && blocking[0] === R6_RULE_ID) {
    // Non-decision advisory routes (personal_advisory_reflection) never have
    // decision/why/next_action certificate fields; hasCoreDecisionFields always
    // returns false for them. Bypass directly to the ADVISORY_R6_FIELD_PROJECTION_GAP
    // return — the same destination reached when hasCoreDecisionFields passes.
    if (isNonDecisionAdvisory) {
      return {
        state: "advisory",
        reasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
        advisoryEligible: true,
        synthValidationState: "field_projection_gap",
        missingCertificateFields: listMissingFields(input.certificateFields),
        rationale:
          "Non-decision advisory route: certificate field gap is expected; releasing as advisory.",
      };
    }
    if (!hasCoreDecisionFields(input.certificateFields)) {
      return {
        state: "withheld",
        reasonCode: "WITHHELD_MISSING_CORE_OUTPUT",
        advisoryEligible: false,
        synthValidationState: "core_fields_missing",
        missingCertificateFields: listMissingFields(input.certificateFields),
        rationale:
          "Core decision fields (decision/why/next_action) missing — advisory release not eligible.",
      };
    }
    return {
      state: "advisory",
      reasonCode: "ADVISORY_R6_FIELD_PROJECTION_GAP",
      advisoryEligible: true,
      synthValidationState: "field_projection_gap",
      missingCertificateFields: listMissingFields(input.certificateFields),
      rationale:
        "Synthesized analysis intact; only the certificate field projection could not be confirmed.",
    };
  }

  // Task #898: Decision Validity Certifier (DVC) not_certified gate.
  // When the four-stage constraint validator explicitly rejected the synthesized
  // output (`ai.decisionValidation.allPassed === false`), surface the specific
  // ADVISORY_DVC_NOT_CERTIFIED reason code so the verified badge only fires when
  // the certifier confirmed every structural gate. This runs before the generic
  // ADVISORY_TRUST_DEGRADED gate so sessions flagged by the DVC get the specific
  // code rather than the generic trust-degradation bucket.
  // isCertificationForbidden also catches this via `dvc_not_certified` in
  // TrustInputs (certificationForbidden=true), so the two gates are consistent:
  // dvcNotCertified is the precise reason; certificationForbidden is the summary.
  if (input.dvcNotCertified === true) {
    return {
      state: "advisory",
      reasonCode: "ADVISORY_DVC_NOT_CERTIFIED",
      advisoryEligible: true,
      synthValidationState: "passed",
      missingCertificateFields: listMissingFields(input.certificateFields),
      rationale:
        "Decision Validity Certifier (constraint synthesis validator) returned not_certified — four-stage structural validation explicitly failed; released as advisory rather than certified.",
    };
  }

  // Task #1016: trust-degradation demotion gate.
  // Final gate before certified — if ANY of the trust signals fired (cert
  // forbidden, force-degraded, required phase degradation), the run cannot
  // be certified even if every preceding check passed. We already verified
  // substantive output above (would have returned WITHHELD_MISSING_CORE_OUTPUT
  // otherwise), so the demotion target is `advisory` with the dedicated
  // ADVISORY_TRUST_DEGRADED code.
  const trustDegraded =
    input.certificationForbidden === true ||
    input.forceDegraded === true ||
    input.requiredPhaseDegradationPresent === true;
  if (trustDegraded) {
    return {
      state: "advisory",
      reasonCode: "ADVISORY_TRUST_DEGRADED",
      advisoryEligible: true,
      synthValidationState: "passed",
      missingCertificateFields: listMissingFields(input.certificateFields),
      rationale:
        "Trust signal flagged degradation — substantive output released as advisory rather than certified.",
    };
  }

  return {
    state: "certified",
    reasonCode: "CERTIFIED",
    advisoryEligible: false,
    synthValidationState: "passed",
    missingCertificateFields: [],
    rationale: "All publication checks passed.",
  };
}

/** Task #1016: exported for shared substantive-output detection at write sites. */
export const PUBLICATION_MIN_SUBSTANTIVE_OUTPUT_LEN = MIN_SUBSTANTIVE_OUTPUT_LEN;
export function isSubstantivePublicationOutput(
  s: string | null | undefined,
): boolean {
  return isSubstantiveOutput(s);
}

/** Render the user-visible payload for an advisory release. */
export function renderAdvisoryPayload(synthesizedOutput: string): string {
  const c = PUBLICATION_TRUST_COPY.advisory;
  return `> ${c.header}\n\n${synthesizedOutput.trim()}\n\n---\n\n${c.footer}`;
}
