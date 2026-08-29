// ═══════════════════════════════════════════════════════════════════════════
// BOUNDED SYNTHESIS — CANONICAL_PUBLICATION_AUTHORITY_V1
//
// Constructs a bounded advisory answer deterministically from verified
// runtime artifacts, without requiring an additional LLM call.
//
// Used when the canonical arbiter (decideCanonicalPublication) routes to
// publicationClass="bounded" with reasonCode="BOUNDED_SYNTHESIS_FROM_ARTIFACTS"
// and boundedBody is null. The caller populates decision.boundedBody from the
// result of buildBoundedAnswerFromVerifiedArtifacts before persisting.
//
// Priority of construction methods:
//   1. QGE-backed scenario model — deterministic from user facts + QGE calculations
//   2. Assembly from verified phase outputs — concatenation of verified content
//   3. Returns null — insufficient material even for a minimal bounded answer
//
// All produced answers are clearly labeled advisory (not certified) and must
// explicitly state which inputs are verified vs. assumed.
//
// SAFETY GUARANTEE: this function never makes LLM calls. It is pure and
// synchronous. It cannot be a vector for prompt injection or hallucination
// because it constructs output entirely from structured artifacts.
// ═══════════════════════════════════════════════════════════════════════════

import type { QuantitativeGroundingArtifact } from "../types";

// ── Input / output types ──────────────────────────────────────────────────────

export interface BoundedSynthesisInput {
  sessionId: number;
  userInput: string;
  routeFamily: string | null;
  verifiedPhaseOutputs: Array<{
    phaseId: string;
    content: string;
    verified: boolean;
  }>;
  quantitativeArtifact: QuantitativeGroundingArtifact | null;
  decisionArtifacts: Array<{
    type: string;
    content: string;
  }>;
}

export interface BoundedSynthesisResult {
  body: string;
  /** Phase IDs or artifact IDs that contributed to the body. */
  sourceArtifactIds: string[];
  /** Number of explicitly labeled assumptions in the body. */
  labeledAssumptionCount: number;
  /** Number of scenario bands described in the body. */
  scenarioCount: number;
  /** Number of threshold / go-no-go conditions in the body. */
  thresholdCount: number;
  /** Which construction method was used. */
  constructionMethod: "qge_deterministic" | "phase_output_assembly";
}

// Minimum content length for a bounded synthesis to be considered substantive.
const BOUNDED_SYNTHESIS_MIN_LENGTH = 300;
// Maximum verified phase outputs to include (avoid token blowout in delivery).
const MAX_PHASE_OUTPUTS = 5;
// Maximum characters per phase output excerpt.
const MAX_PHASE_EXCERPT_CHARS = 800;
// Keep prompt grounding short and deterministic: enough to name the user's
// subject without copying the full prompt into a recovery answer.
const MAX_PROMPT_SUBJECT_TOKENS = 12;
const MAX_PROMPT_SUBJECT_CHARS = 160;
const PROMPT_SUBJECT_STOP_WORDS = new Set([
  "a", "an", "and", "are", "can", "could", "do", "does", "for", "from",
  "have", "help", "how", "i", "is", "it", "me", "my", "of", "on", "or",
  "please", "should", "that", "the", "this", "to", "we", "what", "when",
  "where", "whether", "which", "who", "why", "with", "would", "you", "your",
]);

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatUSD(value: number): string {
  return `$${value.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

function formatNumber(value: number, decimals = 1): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: decimals });
}

function humanizeKey(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Extract a bounded subject phrase from the prompt for deterministic recovery.
 * Only word-like prompt tokens are retained; request boilerplate is removed and
 * both token and character limits prevent the recovery body from echoing the
 * full prompt.
 */
export function buildBoundedPromptSubject(userInput: string): string | null {
  const tokens = userInput.match(/[$]?[\p{L}\p{N}]+(?:['’.-][\p{L}\p{N}]+)*/gu) ?? [];
  const meaningful = tokens.filter((token) => {
    // Numeric facts are rendered from the verified QGE/fallback fields below.
    // Keeping them out of the subject phrase avoids creating a second,
    // differently formatted numeric claim at the exact-body gate boundary.
    if (/^[$]?\d/u.test(token)) return false;
    const normalized = token
      .toLocaleLowerCase("en-US")
      .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    return normalized.length > 1 && !PROMPT_SUBJECT_STOP_WORDS.has(normalized);
  });

  const selected: string[] = [];
  let selectedChars = 0;
  for (const token of meaningful.slice(0, MAX_PROMPT_SUBJECT_TOKENS)) {
    const separatorChars = selected.length > 0 ? 1 : 0;
    const remaining = MAX_PROMPT_SUBJECT_CHARS - selectedChars - separatorChars;
    if (remaining <= 0) break;
    selected.push(token.slice(0, remaining));
    selectedChars += separatorChars + Math.min(token.length, remaining);
  }

  const subject = selected.join(" ").trim();
  return subject.length > 0 ? subject : null;
}

function appendPromptSubject(sections: string[], userInput: string): void {
  const subject = buildBoundedPromptSubject(userInput);
  if (subject) sections.push(`**Decision subject:** ${subject}.\n`);
}

// ── Emotional-context detection (deterministic from userInput) ────────────────
//
// Detects explicitly stated emotional and social-pressure signals in the user's
// input text and produces a brief acknowledgement paragraph. This is purely
// pattern-based string analysis — no LLM call, no inference beyond what the
// user has stated. Only signals the user explicitly wrote appear in the output.
//
// Applied to all QGE-backed bounded synthesis outputs so that the financial
// model section is accompanied by acknowledgement of any emotional or social
// dimension the user described.

interface EmotionalSignals {
  jobDissatisfaction: boolean;
  sabbaticalOrBreakDesire: boolean;
  socialPressure: boolean;
  regretConcern: boolean;
  financialShamingFrame: boolean;
}

function detectEmotionalSignals(userInput: string): EmotionalSignals {
  return {
    jobDissatisfaction:
      /genuinely hate|hate\s+(my\s+)?(job|work)|dislike\s+(my\s+)?(job|work)|miserable\s+at\s+work|unhappy\s+at\s+work|burned?\s*out|burnt\s*out|exhausted\s+at\s+work/i.test(
        userInput,
      ),
    sabbaticalOrBreakDesire:
      /want\s+to\s+quit|quit\s+and\s+travel|take\s+a\s+sabbatical|career\s+break|gap\s+year|travel\s+for\s+(a\s+)?(year|while)|step\s+away|take\s+time\s+off/i.test(
        userInput,
      ),
    socialPressure:
      /everyone\s+(around\s+me\s+)?says?|people\s+(around\s+me\s+)?say|family\s+says?|friends?\s+says?|others\s+say|my\s+(partner|spouse|parents?|siblings?)\s+says?/i.test(
        userInput,
      ),
    regretConcern:
      /i.ll\s+regret|will\s+regret|regret\s+it|going\s+to\s+regret/i.test(userInput),
    financialShamingFrame:
      /financially\s+irresponsible|irresponsible\s+(choice|decision|move)|reckless\s+(with\s+money|financially)|throwing\s+away\s+(money|savings)/i.test(
        userInput,
      ),
  };
}

/**
 * Build a deterministic emotional-context section from the user's stated signals.
 *
 * Returns null when no emotional signals are detected in userInput, so that
 * purely financial or factual queries are not padded with irrelevant content.
 *
 * The output only reflects what the user explicitly wrote. No inferences about
 * the user's situation are made beyond the detected pattern match.
 */
function buildEmotionalContextSection(userInput: string, routeFamily: string | null): string | null {
  const signals = detectEmotionalSignals(userInput);
  const hasSomething =
    signals.jobDissatisfaction ||
    signals.sabbaticalOrBreakDesire ||
    signals.socialPressure ||
    signals.regretConcern ||
    signals.financialShamingFrame;

  if (!hasSomething) return null;

  const parts: string[] = [];

  if (signals.jobDissatisfaction) {
    parts.push(
      "You have stated genuine dissatisfaction with your current role. " +
      "That is a real and independent factor in the decision — one that does not appear in the " +
      "financial model above. Remaining in a role that meaningfully undermines wellbeing carries " +
      "its own cost, which savings-runway figures do not capture.",
    );
  }

  if (signals.socialPressure && (signals.financialShamingFrame || signals.regretConcern)) {
    parts.push(
      "The external framing (that this choice is financially irresponsible, or that you will " +
      "regret it) addresses risk — which is a legitimate concern — but risk is not the same as " +
      "wrongness. The thresholds and scenarios above show the specific conditions under which the " +
      "financial risk becomes material. Outside those conditions, the framing is a values " +
      "disagreement, not a financial verdict.",
    );
  } else if (signals.socialPressure) {
    parts.push(
      "External pressure or disagreement from people around you is worth noting separately from " +
      "the financial analysis: social pressure addresses values and norms, not your specific " +
      "numbers. The scenario analysis above addresses the financial question directly.",
    );
  } else if (signals.financialShamingFrame) {
    parts.push(
      "The 'financially irresponsible' framing treats risk as outcome. " +
      "The scenario analysis above identifies the specific thresholds at which the financial " +
      "risk becomes material — which is a more precise question than whether the choice is " +
      "'responsible' in the abstract.",
    );
  }

  if (signals.regretConcern && !signals.socialPressure) {
    parts.push(
      "Concern about future regret is real but cuts both ways: " +
      "regret from inaction (staying in a role that drains you) is as real as regret from action. " +
      "The financial analysis above addresses the reversibility and downside — " +
      "regret risk is not captured there and must be weighed separately.",
    );
  }

  if (parts.length === 0) return null;

  return (
    "### Emotional and Contextual Dimension\n\n" +
    parts.join("\n\n") +
    "\n"
  );
}

// ── QGE deterministic path ────────────────────────────────────────────────────

function buildFromQGE(
  qge: QuantitativeGroundingArtifact,
  sessionId: number,
  userInput: string,
  routeFamily: string | null,
): BoundedSynthesisResult | null {
  const sections: string[] = [];

  sections.push("## Bounded Analysis — Constructed from Your Stated Facts\n");
  sections.push(
    "_This analysis was assembled from the quantitative facts you provided and " +
    "explicitly labeled assumptions. It has not been editorially synthesized by " +
    "the full analysis pipeline and should be reviewed alongside professional advice " +
    "before any decisions are made._\n",
  );
  appendPromptSubject(sections, userInput);

  // 1. Verified user facts
  const userFacts = qge.facts.filter((f) => f.source === "user");
  if (userFacts.length > 0) {
    sections.push("### Your Stated Facts\n");
    for (const fact of userFacts) {
      const displayValue =
        fact.unit === "USD" ? formatUSD(fact.value) : `${formatNumber(fact.value)}${fact.unit ? ` ${fact.unit}` : ""}`;
      sections.push(`- **${humanizeKey(fact.name)}**: ${displayValue} *(verified from your input)*`);
    }
    sections.push("");
  }

  // 2. Labeled assumptions
  if (qge.assumptions.length > 0) {
    sections.push("### Labeled Assumptions\n");
    sections.push(
      "_The following values were not stated in your input. They are transparent " +
      "estimates used to construct the analysis. Changing them may significantly alter results._\n",
    );
    for (const assumption of qge.assumptions) {
      const displayValue =
        assumption.unit === "USD"
          ? formatUSD(assumption.value)
          : `${formatNumber(assumption.value)}${assumption.unit ? ` ${assumption.unit}` : ""}`;
      sections.push(
        `- **${humanizeKey(assumption.name)}** assumed at ${displayValue} ` +
        `(sensitivity: **${assumption.sensitivity}**) — ${assumption.reason}`,
      );
    }
    sections.push("");
  }

  // 3. Scenario analysis
  if (qge.scenarios.length > 0) {
    sections.push("### Scenario Analysis\n");
    for (const scenario of qge.scenarios) {
      sections.push(`**${scenario.name.charAt(0).toUpperCase() + scenario.name.slice(1)} scenario:**\n`);
      for (const [key, rawVal] of Object.entries(scenario.outputs)) {
        const numVal = typeof rawVal === "number" ? rawVal : Number(rawVal);
        const displayVal = isNaN(numVal) ? String(rawVal) : formatNumber(numVal);
        sections.push(`  - ${humanizeKey(key)}: ${displayVal}`);
      }
      if (scenario.assumptions.length > 0) {
        sections.push(`  - Key assumptions: ${scenario.assumptions.join("; ")}`);
      }
      sections.push("");
    }
  }

  // 4. Thresholds / go-no-go conditions
  if (qge.thresholds.length > 0) {
    sections.push("### Key Thresholds\n");
    for (const threshold of qge.thresholds) {
      sections.push(`- **${threshold.condition}**: ${threshold.interpretation}`);
    }
    sections.push("");
  }

  if (qge.thresholds.length > 0 || qge.scenarios.length > 0) {
    const threshold = qge.thresholds[0];
    sections.push("### Bounded Recommendation\n");
    if (threshold) {
      sections.push(
        `My recommendation is to proceed only if the decision remains inside the threshold ` +
        `(${threshold.condition}) and the scenario outputs still leave a reversible ` +
        `downside. If the all-in obligation crosses that threshold, defer or reduce ` +
        `the commitment until the missing inputs are resolved.`,
      );
    } else {
      sections.push(
        "My recommendation is to use the scenario spread as the decision boundary. Favor the option " +
        "that remains viable in the conservative scenario and defer commitments that only work " +
        "under the optimistic scenario.",
      );
    }
    sections.push("");
  }

  // 5. Emotional and contextual dimension — deterministic from userInput signals.
  //    Only fires when the user explicitly stated emotional or social-pressure
  //    language; returns null (and is omitted) for purely factual queries.
  const emotionalSection = buildEmotionalContextSection(userInput, routeFamily);
  if (emotionalSection) {
    sections.push(emotionalSection);
  }

  // 6. What would improve the analysis
  if (qge.missingInputs.length > 0) {
    sections.push("### What Additional Information Would Improve This Analysis\n");
    for (const missing of qge.missingInputs) {
      sections.push(`- ${missing}`);
    }
    sections.push("");
  }

  // 7. Limitations
  if (qge.limitations.length > 0) {
    sections.push("### Important Limitations\n");
    for (const limitation of qge.limitations) {
      sections.push(`- ${limitation}`);
    }
    sections.push("");
  }

  const body = sections.join("\n");
  if (body.length < BOUNDED_SYNTHESIS_MIN_LENGTH) return null;

  return {
    body,
    sourceArtifactIds: [],
    labeledAssumptionCount: qge.assumptions.length,
    scenarioCount: qge.scenarios.length,
    thresholdCount: qge.thresholds.length,
    constructionMethod: "qge_deterministic",
  };
}

// ── Phase-output assembly path ────────────────────────────────────────────────

function buildFromPhaseOutputs(
  phaseOutputs: BoundedSynthesisInput["verifiedPhaseOutputs"],
  userInput: string,
  routeFamily: string | null,
): BoundedSynthesisResult | null {
  const verified = phaseOutputs
    .filter((p) => p.verified && p.content.trim().length >= 100)
    .slice(0, MAX_PHASE_OUTPUTS);

  if (verified.length === 0) return null;

  const sections: string[] = [
    "## Partial Analysis — Assembled from Verified Phase Outputs\n",
    "_Full synthesis was not completed for this session. The following content was " +
    "assembled from verified intermediate analysis outputs and may be incomplete._\n",
  ];
  appendPromptSubject(sections, userInput);

  for (const output of verified) {
    const trimmed = output.content.trim();
    const excerpt =
      trimmed.length > MAX_PHASE_EXCERPT_CHARS
        ? trimmed.slice(0, MAX_PHASE_EXCERPT_CHARS) + "…"
        : trimmed;
    sections.push(`### ${humanizeKey(output.phaseId)}\n\n${excerpt}\n`);
  }

  // Emotional and contextual dimension — deterministic from userInput signals.
  // Mirrors the QGE path so that PAR sessions falling through to phase-output
  // assembly do not silently lose the emotional acknowledgement the user stated.
  const emotionalSection = buildEmotionalContextSection(userInput, routeFamily);
  if (emotionalSection) {
    sections.push(emotionalSection);
  }

  const body = sections.join("\n");
  if (body.length < BOUNDED_SYNTHESIS_MIN_LENGTH) return null;

  return {
    body,
    sourceArtifactIds: verified.map((o) => o.phaseId),
    labeledAssumptionCount: 0,
    scenarioCount: 0,
    thresholdCount: 0,
    constructionMethod: "phase_output_assembly",
  };
}

// ── Public entry point ────────────────────────────────────────────────────────

/**
 * Build a bounded advisory answer from verified runtime artifacts.
 *
 * This function is pure and synchronous. It makes no LLM calls.
 *
 * The caller (canonical arbiter integration in persistTerminalOutcome) calls
 * this when decideCanonicalPublication returns reasonCode=BOUNDED_SYNTHESIS_FROM_ARTIFACTS
 * and the decision needs a concrete body before persistence.
 *
 * Returns null when the available artifacts are too sparse to construct a
 * meaningful bounded answer (below BOUNDED_SYNTHESIS_MIN_LENGTH). In that case
 * the caller should fall back to runtime_failure.
 */
export function buildBoundedAnswerFromVerifiedArtifacts(
  input: BoundedSynthesisInput,
): BoundedSynthesisResult | null {
  // Priority 1: QGE scenario model — richest deterministic path.
  if (input.quantitativeArtifact?.level === "structured_model") {
    const result = buildFromQGE(
      input.quantitativeArtifact,
      input.sessionId,
      input.userInput,
      input.routeFamily,
    );
    if (result) return result;
  }

  // Priority 2: Verified phase output assembly.
  if (input.verifiedPhaseOutputs.length > 0) {
    const result = buildFromPhaseOutputs(input.verifiedPhaseOutputs, input.userInput, input.routeFamily);
    if (result) return result;
  }

  // No path produced a substantive body.
  return null;
}
