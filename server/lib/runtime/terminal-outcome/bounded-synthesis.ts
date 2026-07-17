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

// ── QGE deterministic path ────────────────────────────────────────────────────

function buildFromQGE(
  qge: QuantitativeGroundingArtifact,
  sessionId: number,
): BoundedSynthesisResult | null {
  const sections: string[] = [];

  sections.push("## Bounded Analysis — Constructed from Your Stated Facts\n");
  sections.push(
    "_This analysis was assembled from the quantitative facts you provided and " +
    "explicitly labeled assumptions. It has not been editorially synthesized by " +
    "the full analysis pipeline and should be reviewed alongside professional advice " +
    "before any decisions are made._\n",
  );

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
        `Recommendation: proceed only if the decision remains inside the threshold ` +
        `(${threshold.condition}) and the scenario outputs still leave a reversible ` +
        `downside. If the all-in obligation crosses that threshold, defer or reduce ` +
        `the commitment until the missing inputs are resolved.`,
      );
    } else {
      sections.push(
        "Recommendation: use the scenario spread as the decision boundary. Favor the option " +
        "that remains viable in the conservative scenario and defer commitments that only work " +
        "under the optimistic scenario.",
      );
    }
    sections.push("");
  }

  // 5. What would improve the analysis
  if (qge.missingInputs.length > 0) {
    sections.push("### What Additional Information Would Improve This Analysis\n");
    for (const missing of qge.missingInputs) {
      sections.push(`- ${missing}`);
    }
    sections.push("");
  }

  // 6. Limitations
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

  for (const output of verified) {
    const trimmed = output.content.trim();
    const excerpt =
      trimmed.length > MAX_PHASE_EXCERPT_CHARS
        ? trimmed.slice(0, MAX_PHASE_EXCERPT_CHARS) + "…"
        : trimmed;
    sections.push(`### ${humanizeKey(output.phaseId)}\n\n${excerpt}\n`);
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
    const result = buildFromQGE(input.quantitativeArtifact, input.sessionId);
    if (result) return result;
  }

  // Priority 2: Verified phase output assembly.
  if (input.verifiedPhaseOutputs.length > 0) {
    const result = buildFromPhaseOutputs(input.verifiedPhaseOutputs);
    if (result) return result;
  }

  // No path produced a substantive body.
  return null;
}
