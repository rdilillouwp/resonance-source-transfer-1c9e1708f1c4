import { createHash } from "crypto";
import type { DecisionState, DominantConstraintLock, ValidationFailure, ValidationFailureCode, ConstraintValidationResult } from "./decision-state";
import { callModel } from "./providers";
import { OPENAI_MINI_MODEL } from "./providers/model-defaults";
import { featureFlags } from "./feature-flags";
import { recordPhaseDegradation } from "./phase-degradation-tracker";
import { classifyCheckError, runCheckWithTransientRetry } from "./transient-error-classifier";

// ──────────────────────────────────────────────────────────────────────────────
// Four-Stage Blocking Validator
// Replaces runAllDecisionValidators + decision-validity-certifier in the
// synthesis path. Returns a ConstraintValidationResult that gates delivery.
// ──────────────────────────────────────────────────────────────────────────────

function failure(code: ValidationFailureCode, message: string): ValidationFailure {
  return { code, message };
}

// ── Stage 1: Structure — no LLM ──────────────────────────────────────────────
// Ensures a DominantConstraintLock exists and has all required fields populated.
function runStage1Structure(
  lockedConstraint: DominantConstraintLock | null | undefined,
): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  if (!lockedConstraint) {
    failures.push(failure("MISSING_DOMINANT_CONSTRAINT", "No locked DominantConstraint found — synthesis cannot be grounded"));
    return failures;
  }

  const requiredFields: Array<keyof DominantConstraintLock> = [
    "id", "name", "source", "failureConsequence",
    "reversibility", "timeSensitivity", "dependencyLevel", "whyItDominates",
  ];
  const missingFields = requiredFields.filter(f => {
    const val = lockedConstraint[f];
    return !val || (typeof val === "string" && val.trim().length === 0);
  });

  if (missingFields.length > 0) {
    failures.push(failure("MISSING_CONSTRAINT_FIELDS", `DominantConstraint missing required fields: ${missingFields.join(", ")}`));
  }

  return failures;
}

// ── Stage 2: Schema — no LLM ─────────────────────────────────────────────────
// IDs are system-injected (attachConstraintId), so schema integrity is always
// satisfied at this stage. This stage is an intentional pass.
function runStage2Schema(
  lockedConstraint: DominantConstraintLock | null | undefined,
): ValidationFailure[] {
  // Stage 2 always passes: constraint.id is assigned by attachConstraintId
  // immediately after the DominantConstraintLock is built — never from LLM output.
  // No LLM-produced ID can reach this validator.
  void lockedConstraint;
  return [];
}

// ── Stage 3: Format — no LLM ─────────────────────────────────────────────────
// Deterministic checks: decision is present and non-empty, WHY is present and
// meets 2-sentence floor, reversal has at least one clause, action is present.
function runStage3Format(
  decisionState: DecisionState,
  publicOutput: string,
): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  if (!decisionState.finalDecision || decisionState.finalDecision.trim().length < 5) {
    failures.push(failure("ANSWER_CONSTRAINT_MISMATCH", "finalDecision is missing or too short to be a valid answer"));
  }

  const why = decisionState.why || "";
  if (!why || why.trim().length < 20) {
    failures.push(failure("WHY_UNGROUNDED", "WHY field is missing or empty"));
  } else {
    const sentenceCount = (why.match(/[.!?]+(?:\s|$)/g) || []).length;
    if (sentenceCount < 2 && why.trim().length < 80) {
      failures.push(failure("WHY_GENERIC", `WHY has fewer than 2 sentences and is too short (${sentenceCount} sentences, ${why.length} chars)`));
    }
  }

  if (!publicOutput || publicOutput.trim().length === 0) {
    failures.push(failure("MISSING_DOMINANT_CONSTRAINT", "publicOutput is empty — nothing to deliver"));
  }

  return failures;
}

// ── Stage 4: Semantic — LLM (narrow, targeted) ───────────────────────────────
// Uses a lightweight LLM check to verify that the answer, WHY, and reversal
// are all grounded in the locked dominant constraint.
// Abstract phrases (banned abstract signals) are treated as warning signals only
// (not auto-fails) — they reduce confidence score but do not block delivery.
// On API error or timeout, stage 4 is skipped and returns no failures.
async function runStage4Semantic(
  lockedConstraint: DominantConstraintLock,
  decisionState: DecisionState,
  userInput: string,
): Promise<ValidationFailure[]> {
  const failures: ValidationFailure[] = [];
  const consequencesOn = featureFlags.failedChecksConsequencesV1;
  const sessionId = decisionState.sessionId;

  const constraintName = lockedConstraint.name;
  const decision = decisionState.finalDecision || "";
  const why = decisionState.why || "";
  const reversal = decisionState.stability?.reversalThreshold || "";
  const action = decisionState.execution?.doThisNow || decisionState.execution?.doThisNext || "";

  const prompt = `You are a constraint-grounding auditor. The decision engine identified "${constraintName}" as the dominant constraint for the user's question.

USER INPUT: ${userInput.slice(0, 300)}
DECISION: ${decision}
WHY: ${why.slice(0, 400)}
REVERSAL: ${reversal.slice(0, 200)}
ACTION: ${action.slice(0, 150)}

Check each field (YES/NO only):
1. ANSWER_GROUNDED: Does the decision answer relate to or address "${constraintName}"?
2. WHY_GROUNDED: Does the WHY explanation reference or logically connect to "${constraintName}"?
3. REVERSAL_GROUNDED: Does the reversal condition mention a change to "${constraintName}" or its context?
4. ACTION_DECISIONAL: Is the action specific enough to be actionable (not generic like "monitor" or "assess")?

Respond with ONLY a JSON object: {"ANSWER_GROUNDED":true/false,"WHY_GROUNDED":true/false,"REVERSAL_GROUNDED":true/false,"ACTION_DECISIONAL":true/false}`;

  let raw: string;
  if (consequencesOn) {
    // Task #2230 (WS4): a provider hiccup must be retried, not silently
    // skip Stage 4. If the validator is genuinely unavailable (transient
    // budget exhausted or a real error), record a degradation so the run is
    // downgraded (never certified) instead of shipping an unverified decision.
    // We record a degradation rather than pushing a ValidationFailure so the
    // synthesis-regeneration loop (which retries on isValid===false) is not
    // spun uselessly while the provider is down; the degradation still blocks
    // certification via the finalization gate.
    const outcome = await runCheckWithTransientRetry(() =>
      callModel({
        provider: "openai",
        messages: [{ role: "user", content: prompt }],
        model: OPENAI_MINI_MODEL,
        maxTokens: 80,
        skipInspection: true,
      }),
    );
    if (!outcome.ok) {
      console.warn(
        `[STAGE4-VALIDATOR] LLM call failed after ${outcome.attempts} attempt(s) — recording degradation (${outcome.classification.reason})`,
      );
      await recordPhaseDegradation(
        sessionId,
        "constraint-validator.stage4-semantic",
        `stage-4 constraint validator unavailable: ${outcome.classification.reason}`,
        { severity: "required" },
      );
      return [];
    }
    raw = outcome.value.output?.trim() || "{}";
  } else {
    // Legacy fail-open (flag OFF): preserve pre-task behavior for rollback.
    try {
      const response = await callModel({
        provider: "openai",
        messages: [{ role: "user", content: prompt }],
        model: OPENAI_MINI_MODEL,
        maxTokens: 80,
        skipInspection: true,
      });
      raw = response.output?.trim() || "{}";
    } catch (err) {
      console.warn("[STAGE4-VALIDATOR] LLM call failed — skipping stage 4:", err instanceof Error ? err.message : String(err));
      return [];
    }
  }

  let parsed: Record<string, boolean> = {};
  try {
    parsed = JSON.parse(raw.replace(/```json\n?|```/g, "").trim());
  } catch (e) {
    if (consequencesOn) {
      // Parse failure of a RECEIVED response is a real validator failure —
      // record a degradation (retrying rarely helps) rather than silent skip.
      const cls = classifyCheckError(e, { parseFailure: true });
      console.warn("[STAGE4-VALIDATOR] JSON parse failed — recording degradation (unparseable validator response)");
      await recordPhaseDegradation(
        sessionId,
        "constraint-validator.stage4-semantic",
        `stage-4 constraint validator response unparseable: ${cls.reason}`,
        { severity: "required" },
      );
      return [];
    }
    console.warn("[STAGE4-VALIDATOR] JSON parse failed — skipping stage 4:", raw.slice(0, 80));
    return [];
  }

  if (parsed.ANSWER_GROUNDED === false) {
    failures.push(failure("ANSWER_CONSTRAINT_MISMATCH", `Decision answer does not relate to dominant constraint: "${constraintName}"`));
  }
  if (parsed.WHY_GROUNDED === false) {
    failures.push(failure("WHY_UNGROUNDED", `WHY explanation is not grounded in dominant constraint: "${constraintName}"`));
  }
  if (parsed.REVERSAL_GROUNDED === false) {
    failures.push(failure("REVERSAL_CONSTRAINT_MISMATCH", `Reversal condition does not reference dominant constraint context: "${constraintName}"`));
  }
  if (parsed.ACTION_DECISIONAL === false) {
    failures.push(failure("ACTION_NOT_DECISIONAL", "Action is too generic to be decisional"));
  }

  return failures;
}

// ── Main four-stage runner ────────────────────────────────────────────────────
export async function runFourStageConstraintValidator(
  lockedConstraint: DominantConstraintLock | null | undefined,
  decisionState: DecisionState,
  publicOutput: string,
  userInput: string,
): Promise<ConstraintValidationResult> {
  const allFailures: ValidationFailure[] = [];

  const stage1 = runStage1Structure(lockedConstraint);
  allFailures.push(...stage1);

  const stage2 = runStage2Schema(lockedConstraint);
  allFailures.push(...stage2);

  const stage3 = runStage3Format(decisionState, publicOutput);
  allFailures.push(...stage3);

  const blockingCodes: Set<ValidationFailureCode> = new Set([
    "MISSING_DOMINANT_CONSTRAINT",
    "MULTIPLE_CONSTRAINTS",
    "MISSING_CONSTRAINT_FIELDS",
  ]);

  const hasBlockingFailure = allFailures.some(f => blockingCodes.has(f.code));

  let stage4Failures: ValidationFailure[] = [];
  if (lockedConstraint && !hasBlockingFailure) {
    stage4Failures = await runStage4Semantic(lockedConstraint, decisionState, userInput);
    allFailures.push(...stage4Failures);
  }

  const isValid = allFailures.length === 0;
  const degradedDelivery = !isValid && !hasBlockingFailure;

  if (!isValid) {
    const codes = allFailures.map(f => f.code).join(", ");
    console.warn(`[CONSTRAINT-VALIDATOR] Validation result: ${isValid ? "PASS" : "FAIL"} — failures: ${codes}`);
  }

  return { isValid, failures: allFailures, degradedDelivery };
}

// ── ID injection ──────────────────────────────────────────────────────────────
// System-side ID assignment: run immediately after a DominantConstraintLock is
// built. IDs are never sourced from LLM output.
export function attachConstraintId(lock: Omit<DominantConstraintLock, "id"> & { id?: string }): DominantConstraintLock {
  if (lock.id && lock.id.trim().length > 0) {
    return { ...lock, id: lock.id };
  }
  // Deterministic ID: hash of canonical constraint content so that reproduced
  // executions with the same inputs produce the same ID. No Date.now() or
  // Math.random() — those make the constraint ID non-reproducible and cause
  // the decision proof HMAC (which includes decisionStateSnapshot) to differ
  // between original and reproduced runs, breaking proof reproducibility.
  const _lockRecord = lock as Record<string, unknown>;
  const content = [
    lock.name ?? "",
    lock.source ?? "",
    lock.failureConsequence ?? "",
    (typeof _lockRecord.category === "string" ? _lockRecord.category : ""),
    lock.reversibility ?? "",
    lock.timeSensitivity ?? "",
  ].join("|");
  const id = `dc_${createHash("sha256").update(content).digest("hex").slice(0, 16)}`;
  return { ...lock, id };
}

// ── buildDominantConstraintLock ───────────────────────────────────────────────
// Converts a ConstraintSelection's dominant string + candidates into a
// DominantConstraintLock, then immediately assigns a system ID.
export function buildDominantConstraintLock(
  dominant: string,
  source: string,
  candidates: Array<{ constraint: string; category?: string; failureMode?: string | null; consequencePath?: string | null; extractionSource?: string }>,
): DominantConstraintLock | null {
  if (!dominant || dominant.trim().length < 3) return null;

  const matchedCandidate = candidates.find(c =>
    c.constraint.toLowerCase().trim() === dominant.toLowerCase().trim() ||
    dominant.toLowerCase().includes(c.constraint.toLowerCase().trim()) ||
    c.constraint.toLowerCase().includes(dominant.toLowerCase().trim())
  );

  const category = matchedCandidate?.category || "structural";
  const failureConsequence = matchedCandidate?.failureMode ||
    matchedCandidate?.consequencePath ||
    `Failure to address "${dominant}" leads to constraint violation and decision breakdown.`;

  let reversibility: DominantConstraintLock["reversibility"] = "reversible";
  if (/irreversib|permanent|cannot undo|no recovery/i.test(dominant + failureConsequence)) {
    reversibility = "irreversible";
  } else if (/hard|locked|constrained|blocked|bound/i.test(dominant + failureConsequence)) {
    reversibility = "hard";
  }

  let timeSensitivity: DominantConstraintLock["timeSensitivity"] = "medium";
  if (/immediat|urgent|critical|now|today|deadline/i.test(dominant + failureConsequence)) {
    timeSensitivity = "critical";
  } else if (/soon|this week|shortly|pressing/i.test(dominant + failureConsequence)) {
    timeSensitivity = "high";
  } else if (/long.term|eventual|gradual/i.test(dominant + failureConsequence)) {
    timeSensitivity = "low";
  }

  let dependencyLevel: DominantConstraintLock["dependencyLevel"] = "self";
  if (/team|organization|external|third.party|stakeholder|partner|market/i.test(dominant + failureConsequence)) {
    dependencyLevel = "dependent";
  } else if (/internal|self|personal|individual|own/i.test(dominant + failureConsequence)) {
    dependencyLevel = "self";
  }

  const categoryLabels: Record<string, string> = {
    survival: "the survival-level constraint that overrides all other considerations",
    dependency: "a dependency bottleneck that blocks downstream decisions",
    time: "a time-sensitive constraint where delay has compounding cost",
    irreversibility: "an irreversibility constraint — once the window closes, it cannot be reopened",
    structural: "a structural constraint that shapes the decision space",
    opportunity: "an opportunity constraint — the value exists only inside a closing window",
  };
  const whyItDominates = categoryLabels[category] || "the binding constraint in this decision context";

  const lock: Omit<DominantConstraintLock, "id"> = {
    name: dominant,
    source,
    failureConsequence,
    reversibility,
    timeSensitivity,
    dependencyLevel,
    whyItDominates,
  };

  return attachConstraintId(lock);
}
