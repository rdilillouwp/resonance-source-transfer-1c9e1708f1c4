import { callModel } from "./providers";
import { COGNITIVE_PROVIDER_PROGRESS_TIMEOUTS } from "./cognitive-timeout-resolver";
import type { ProblemModel } from "./cognitive-model-builder";
import type { HypothesisGenerationResult, Hypothesis } from "./hypothesis-generator";

export type Reversibility = "fully_reversible" | "partially_reversible" | "irreversible";
export type TimeHorizon = "immediate" | "short_term" | "medium_term" | "long_term";
export type FailureSeverity = "catastrophic" | "severe" | "moderate" | "minor";

export interface ConsequenceSimulation {
  target_id: string;
  target_type: "hypothesis" | "meta_conclusion";
  target_summary: string;
  primary_outcome: string;
  secondary_effects: string[];
  worst_case: string;
  reversibility: Reversibility;
  time_horizon: TimeHorizon;
  failure_simulation: FailureSimulation;
  trust_warning: TrustWarning | null;
  simulatedAt: number;
  // Task #856: cryptographic provider receipt for the upstream model call that
  // produced this simulation. Empty when the simulation took the deterministic
  // degraded fallback path.
  _providerReceipt?: string | null;
}

export interface FailureSimulation {
  how_failure_manifests: string;
  revealing_signal: string;
  cost_of_failure: string;
  failure_severity: FailureSeverity;
  time_to_detection: TimeHorizon;
}

export interface TrustWarning {
  should_warn: boolean;
  should_degrade: boolean;
  reasons: string[];
}

export interface ConsequenceSimulationResult {
  simulations: ConsequenceSimulation[];
  status: "complete" | "degraded" | "failed";
  blockers: string[];
  simulatedAt: number;
  // Task #856: aggregated provider receipts across all per-simulation upstream
  // calls. Empty when no upstream calls succeeded.
  providerReceipts?: string[];
}

interface RawConsequenceResponse {
  primary_outcome?: unknown;
  secondary_effects?: unknown;
  worst_case?: unknown;
  reversibility?: unknown;
  time_horizon?: unknown;
  failure_simulation?: {
    how_failure_manifests?: unknown;
    revealing_signal?: unknown;
    cost_of_failure?: unknown;
    failure_severity?: unknown;
    time_to_detection?: unknown;
  };
}

const VALID_REVERSIBILITY = new Set(["fully_reversible", "partially_reversible", "irreversible"]);
const VALID_TIME_HORIZON = new Set(["immediate", "short_term", "medium_term", "long_term"]);
const VALID_FAILURE_SEVERITY = new Set(["catastrophic", "severe", "moderate", "minor"]);

const CONSEQUENCE_SIMULATION_PROMPT = `You are a consequence simulation engine. Given a selected hypothesis or conclusion, generate a comprehensive forward simulation of what happens if this course of action is followed.

You MUST produce:
1. primary_outcome: The most likely direct result of following this hypothesis (1-2 sentences)
2. secondary_effects: 2-4 indirect consequences that follow from the primary outcome
3. worst_case: The worst realistic scenario if everything goes wrong (not absurd, but genuinely bad)
4. reversibility: How reversible is this decision? (fully_reversible, partially_reversible, irreversible)
5. time_horizon: When do consequences materialize? (immediate, short_term, medium_term, long_term)
6. failure_simulation: A mandatory failure path analysis:
   - how_failure_manifests: Specifically how failure would appear in practice
   - revealing_signal: What observable signal would indicate failure is occurring
   - cost_of_failure: What is lost if this fails (specific, not vague)
   - failure_severity: How bad is the failure? (catastrophic, severe, moderate, minor)
   - time_to_detection: How long before failure becomes visible? (immediate, short_term, medium_term, long_term)

Return ONLY valid JSON:
{
  "primary_outcome": "...",
  "secondary_effects": ["effect1", "effect2"],
  "worst_case": "...",
  "reversibility": "fully_reversible|partially_reversible|irreversible",
  "time_horizon": "immediate|short_term|medium_term|long_term",
  "failure_simulation": {
    "how_failure_manifests": "...",
    "revealing_signal": "...",
    "cost_of_failure": "...",
    "failure_severity": "catastrophic|severe|moderate|minor",
    "time_to_detection": "immediate|short_term|medium_term|long_term"
  }
}`;

function throwIfConsequenceAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  if (signal.reason instanceof Error) throw signal.reason;
  const error = new Error("Consequence simulation aborted");
  error.name = "AbortError";
  throw error;
}

export async function generateConsequenceSimulation(
  userInput: string,
  problemModel: ProblemModel | null,
  hypothesisResult: HypothesisGenerationResult | null,
  metaConclusion?: string | null,
  signal?: AbortSignal,
): Promise<ConsequenceSimulationResult> {
  throwIfConsequenceAborted(signal);
  if (!hypothesisResult || hypothesisResult.hypotheses.length === 0) {
    if (metaConclusion) {
      const simulations: ConsequenceSimulation[] = [];
      const blockers: string[] = [];
      // Task #856: aggregate the meta-only simulation receipt so this branch
      // also surfaces upstream calls in the validation attestation.
      const metaOnlyReceipts: string[] = [];
      try {
        const sim = await simulateForMetaConclusion(userInput, problemModel, metaConclusion, signal);
        simulations.push(sim);
        if (sim._providerReceipt) metaOnlyReceipts.push(sim._providerReceipt);
      } catch (err: unknown) {
        throwIfConsequenceAborted(signal);
        const errMsg = err instanceof Error ? err.message : String(err);
        blockers.push(`Meta-conclusion simulation failed: ${errMsg.slice(0, 200)}`);
      }
      return {
        simulations,
        status: simulations.length > 0 ? "complete" : "failed",
        blockers,
        simulatedAt: Date.now(),
        providerReceipts: metaOnlyReceipts,
      };
    }
    return {
      simulations: [],
      status: "failed",
      blockers: ["No hypotheses or meta-conclusion available for consequence simulation"],
      simulatedAt: Date.now(),
      providerReceipts: [],
    };
  }

  const simulations: ConsequenceSimulation[] = [];
  const blockers: string[] = [];
  const aggregatedReceipts: string[] = [];

  const leadingHyp = hypothesisResult.hypotheses.find(h => h.id === hypothesisResult.selectedLeading)
    || hypothesisResult.hypotheses[0];

  if (leadingHyp) {
    try {
      const sim = await simulateForHypothesis(userInput, problemModel, leadingHyp, signal);
      simulations.push(sim);
      if (sim._providerReceipt) aggregatedReceipts.push(sim._providerReceipt);
    } catch (err: unknown) {
      throwIfConsequenceAborted(signal);
      const errMsg = err instanceof Error ? err.message : String(err);
      blockers.push(`Simulation failed for ${leadingHyp.id}: ${errMsg.slice(0, 200)}`);
    }
  }

  const multipleStrong = hypothesisResult.hypotheses.filter(h => h.relativeStrengthInitial === "strong").length > 1;
  if (multipleStrong) {
    const otherStrong = hypothesisResult.hypotheses.filter(
      h => h.relativeStrengthInitial === "strong" && h.id !== leadingHyp?.id
    );
    for (const hyp of otherStrong.slice(0, 2)) {
      try {
        const sim = await simulateForHypothesis(userInput, problemModel, hyp, signal);
        simulations.push(sim);
        if (sim._providerReceipt) aggregatedReceipts.push(sim._providerReceipt);
      } catch (err: unknown) {
        throwIfConsequenceAborted(signal);
        const errMsg = err instanceof Error ? err.message : String(err);
        blockers.push(`Simulation failed for ${hyp.id}: ${errMsg.slice(0, 200)}`);
      }
    }
  }

  if (metaConclusion) {
    try {
      const metaSim = await simulateForMetaConclusion(userInput, problemModel, metaConclusion, signal);
      simulations.push(metaSim);
      if (metaSim._providerReceipt) aggregatedReceipts.push(metaSim._providerReceipt);
    } catch (err: unknown) {
      throwIfConsequenceAborted(signal);
      const errMsg = err instanceof Error ? err.message : String(err);
      blockers.push(`Meta-conclusion simulation failed: ${errMsg.slice(0, 200)}`);
    }
  }

  const status = simulations.length === 0 ? "failed"
    : blockers.length > 0 ? "degraded"
    : "complete";

  return {
    simulations,
    status,
    blockers,
    simulatedAt: Date.now(),
    providerReceipts: aggregatedReceipts,
  };
}

async function simulateForHypothesis(
  userInput: string,
  problemModel: ProblemModel | null,
  hypothesis: Hypothesis,
  signal?: AbortSignal,
): Promise<ConsequenceSimulation> {
  throwIfConsequenceAborted(signal);
  const constraints = problemModel?.constraints.join("; ") || "none stated";
  const failureModes = problemModel?.failureModes.join("; ") || "none stated";

  const userContent = [
    `USER INPUT:\n${userInput.slice(0, 2000)}`,
    "",
    `HYPOTHESIS: ${hypothesis.label} — ${hypothesis.summary}`,
    `Assumptions: ${hypothesis.keyAssumptions.join("; ")}`,
    `Main Risk: ${hypothesis.mainRisk}`,
    `Disconfirmation: ${hypothesis.whatWouldDisconfirmIt}`,
    "",
    `CONSTRAINTS: ${constraints}`,
    `KNOWN FAILURE MODES: ${failureModes}`,
  ].join("\n");

  const result = await callModel({
    provider: "openai",
    role: "consequence_simulation_hypothesis",
    messages: [
      { role: "system", content: CONSEQUENCE_SIMULATION_PROMPT },
      { role: "user", content: userContent },
    ],
    maxTokens: 1500,
    skipInspection: true,
    signal,
    progressWatchdog: COGNITIVE_PROVIDER_PROGRESS_TIMEOUTS,
  });

  let parsed: RawConsequenceResponse;
  try {
    const cleaned = result.output.replace(/```json\n?|```/g, "").trim();
    parsed = JSON.parse(cleaned) as RawConsequenceResponse;
  } catch (err: unknown) {
    console.warn('[CONSEQUENCE-SIMULATION] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    // Task #856: a real upstream call already executed — preserve its
    // receipt on the degraded fallback so attestation is not lost.
    return createDegradedSimulation(hypothesis, result.providerRequestId ?? null);
  }

  const reversibility: Reversibility = typeof parsed.reversibility === "string" && VALID_REVERSIBILITY.has(parsed.reversibility)
    ? parsed.reversibility as Reversibility
    : "partially_reversible";

  const time_horizon: TimeHorizon = typeof parsed.time_horizon === "string" && VALID_TIME_HORIZON.has(parsed.time_horizon)
    ? parsed.time_horizon as TimeHorizon
    : "medium_term";

  const failSim = parsed.failure_simulation;
  const failure_severity: FailureSeverity = typeof failSim?.failure_severity === "string" && VALID_FAILURE_SEVERITY.has(failSim.failure_severity)
    ? failSim.failure_severity as FailureSeverity
    : "moderate";

  const time_to_detection: TimeHorizon = typeof failSim?.time_to_detection === "string" && VALID_TIME_HORIZON.has(failSim.time_to_detection)
    ? failSim.time_to_detection as TimeHorizon
    : "medium_term";

  const simulation: ConsequenceSimulation = {
    target_id: hypothesis.id,
    target_type: "hypothesis",
    target_summary: hypothesis.summary,
    primary_outcome: typeof parsed.primary_outcome === "string" ? parsed.primary_outcome : "Outcome could not be determined",
    secondary_effects: Array.isArray(parsed.secondary_effects)
      ? parsed.secondary_effects.filter((e): e is string => typeof e === "string").slice(0, 5)
      : [],
    worst_case: typeof parsed.worst_case === "string" ? parsed.worst_case : "Worst case could not be determined",
    reversibility,
    time_horizon,
    failure_simulation: {
      how_failure_manifests: typeof failSim?.how_failure_manifests === "string" ? failSim.how_failure_manifests : "Failure manifestation could not be determined",
      revealing_signal: typeof failSim?.revealing_signal === "string" ? failSim.revealing_signal : "No revealing signal identified",
      cost_of_failure: typeof failSim?.cost_of_failure === "string" ? failSim.cost_of_failure : "Cost could not be determined",
      failure_severity,
      time_to_detection,
    },
    trust_warning: computeTrustWarning(reversibility, failure_severity, time_horizon),
    simulatedAt: Date.now(),
    _providerReceipt: result.providerRequestId ?? null,
  };

  return simulation;
}

async function simulateForMetaConclusion(
  userInput: string,
  problemModel: ProblemModel | null,
  metaConclusion: string,
  signal?: AbortSignal,
): Promise<ConsequenceSimulation> {
  throwIfConsequenceAborted(signal);
  const constraints = problemModel?.constraints.join("; ") || "none stated";
  const failureModes = problemModel?.failureModes.join("; ") || "none stated";

  const userContent = [
    `USER INPUT:\n${userInput.slice(0, 2000)}`,
    "",
    `META-CONCLUSION (no single hypothesis was selected): ${metaConclusion}`,
    "",
    `CONSTRAINTS: ${constraints}`,
    `KNOWN FAILURE MODES: ${failureModes}`,
  ].join("\n");

  const result = await callModel({
    provider: "openai",
    role: "consequence_simulation_meta",
    messages: [
      { role: "system", content: CONSEQUENCE_SIMULATION_PROMPT },
      { role: "user", content: userContent },
    ],
    maxTokens: 1500,
    skipInspection: true,
    signal,
    progressWatchdog: COGNITIVE_PROVIDER_PROGRESS_TIMEOUTS,
  });

  let parsed: RawConsequenceResponse;
  try {
    const cleaned = result.output.replace(/```json\n?|```/g, "").trim();
    parsed = JSON.parse(cleaned) as RawConsequenceResponse;
  } catch (err: unknown) {
    console.warn('[CONSEQUENCE-SIMULATION] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    /* non-fatal: JSON parse failed on meta-conclusion consequence call — returns inline degraded fallback */
    return {
      target_id: "meta_conclusion",
      target_type: "meta_conclusion",
      target_summary: metaConclusion.slice(0, 200),
      primary_outcome: "Could not simulate consequences for meta-conclusion",
      secondary_effects: [],
      worst_case: "Unknown",
      reversibility: "partially_reversible",
      time_horizon: "medium_term",
      failure_simulation: {
        how_failure_manifests: "Unable to determine",
        revealing_signal: "Unable to determine",
        cost_of_failure: "Unable to determine",
        failure_severity: "moderate",
        time_to_detection: "medium_term",
      },
      trust_warning: null,
      simulatedAt: Date.now(),
      _providerReceipt: result.providerRequestId ?? null,
    };
  }

  const reversibility: Reversibility = typeof parsed.reversibility === "string" && VALID_REVERSIBILITY.has(parsed.reversibility)
    ? parsed.reversibility as Reversibility
    : "partially_reversible";
  const time_horizon: TimeHorizon = typeof parsed.time_horizon === "string" && VALID_TIME_HORIZON.has(parsed.time_horizon)
    ? parsed.time_horizon as TimeHorizon
    : "medium_term";
  const failSim = parsed.failure_simulation;
  const failure_severity: FailureSeverity = typeof failSim?.failure_severity === "string" && VALID_FAILURE_SEVERITY.has(failSim.failure_severity)
    ? failSim.failure_severity as FailureSeverity
    : "moderate";
  const time_to_detection: TimeHorizon = typeof failSim?.time_to_detection === "string" && VALID_TIME_HORIZON.has(failSim.time_to_detection)
    ? failSim.time_to_detection as TimeHorizon
    : "medium_term";

  return {
    target_id: "meta_conclusion",
    target_type: "meta_conclusion",
    target_summary: metaConclusion.slice(0, 200),
    primary_outcome: typeof parsed.primary_outcome === "string" ? parsed.primary_outcome : "Outcome could not be determined",
    secondary_effects: Array.isArray(parsed.secondary_effects)
      ? parsed.secondary_effects.filter((e): e is string => typeof e === "string").slice(0, 5)
      : [],
    worst_case: typeof parsed.worst_case === "string" ? parsed.worst_case : "Worst case could not be determined",
    reversibility,
    time_horizon,
    failure_simulation: {
      how_failure_manifests: typeof failSim?.how_failure_manifests === "string" ? failSim.how_failure_manifests : "Failure manifestation could not be determined",
      revealing_signal: typeof failSim?.revealing_signal === "string" ? failSim.revealing_signal : "No revealing signal identified",
      cost_of_failure: typeof failSim?.cost_of_failure === "string" ? failSim.cost_of_failure : "Cost could not be determined",
      failure_severity,
      time_to_detection,
    },
    trust_warning: computeTrustWarning(reversibility, failure_severity, time_horizon),
    simulatedAt: Date.now(),
    _providerReceipt: result.providerRequestId ?? null,
  };
}

function computeTrustWarning(
  reversibility: Reversibility,
  failureSeverity: FailureSeverity,
  _timeHorizon: TimeHorizon,
): TrustWarning | null {
  const reasons: string[] = [];
  let should_degrade = false;

  if (failureSeverity === "catastrophic" && reversibility === "irreversible") {
    reasons.push("Catastrophic failure with irreversible consequences — requires explicit user awareness");
    should_degrade = true;
  } else if (failureSeverity === "severe" && reversibility === "irreversible") {
    reasons.push("Severe failure with irreversible consequences");
    should_degrade = true;
  } else if (failureSeverity === "catastrophic") {
    reasons.push("Catastrophic potential failure identified");
  } else if (reversibility === "irreversible" && failureSeverity !== "minor") {
    reasons.push("Decision is irreversible with non-trivial failure potential");
  }

  if (reasons.length === 0) return null;

  return {
    should_warn: true,
    should_degrade,
    reasons,
  };
}

function createDegradedSimulation(hypothesis: Hypothesis, providerReceipt: string | null = null): ConsequenceSimulation {
  return {
    target_id: hypothesis.id,
    target_type: "hypothesis",
    target_summary: hypothesis.summary,
    primary_outcome: "Consequence simulation could not be completed — treating as uncertain",
    secondary_effects: [],
    worst_case: "Unknown — simulation degraded",
    reversibility: "partially_reversible",
    time_horizon: "medium_term",
    failure_simulation: {
      how_failure_manifests: "Unable to simulate failure path — hypothesis validity is uncertain",
      revealing_signal: "Unknown",
      cost_of_failure: "Unknown — requires manual assessment",
      failure_severity: "moderate",
      time_to_detection: "medium_term",
    },
    trust_warning: {
      should_warn: true,
      should_degrade: false,
      reasons: ["Consequence simulation degraded — forward analysis incomplete"],
    },
    simulatedAt: Date.now(),
    _providerReceipt: providerReceipt,
  };
}

export function formatConsequenceSimulationForOutput(result: ConsequenceSimulationResult): string {
  if (result.simulations.length === 0) {
    return "CONSEQUENCE SIMULATION:\n[DEGRADED — no simulations produced]\n";
  }

  const lines: string[] = ["CONSEQUENCE SIMULATION:", ""];

  for (const sim of result.simulations) {
    lines.push(`[${sim.target_id}] ${sim.target_summary.slice(0, 100)}`);
    lines.push(`  Primary Outcome: ${sim.primary_outcome}`);
    if (sim.secondary_effects.length > 0) {
      lines.push("  Secondary Effects:");
      for (const effect of sim.secondary_effects) {
        lines.push(`    - ${effect}`);
      }
    }
    lines.push(`  Worst Case: ${sim.worst_case}`);
    lines.push(`  Reversibility: ${sim.reversibility.toUpperCase().replace(/_/g, " ")}`);
    lines.push(`  Time Horizon: ${sim.time_horizon.toUpperCase().replace(/_/g, " ")}`);
    lines.push("");
    lines.push("  FAILURE SIMULATION:");
    lines.push(`    How Failure Manifests: ${sim.failure_simulation.how_failure_manifests}`);
    lines.push(`    Revealing Signal: ${sim.failure_simulation.revealing_signal}`);
    lines.push(`    Cost of Failure: ${sim.failure_simulation.cost_of_failure}`);
    lines.push(`    Failure Severity: ${sim.failure_simulation.failure_severity.toUpperCase()}`);
    lines.push(`    Time to Detection: ${sim.failure_simulation.time_to_detection.toUpperCase().replace(/_/g, " ")}`);

    if (sim.trust_warning) {
      lines.push("");
      lines.push("  ⚠ TRUST WARNING:");
      for (const reason of sim.trust_warning.reasons) {
        lines.push(`    - ${reason}`);
      }
    }
    lines.push("");
  }

  if (result.blockers.length > 0) {
    lines.push("SIMULATION BLOCKERS:");
    for (const b of result.blockers) {
      lines.push(`  - ${b}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}
