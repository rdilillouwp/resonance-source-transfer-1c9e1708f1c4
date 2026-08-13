/**
 * Validation Platform — Phase C: Engineering Prioritization
 *
 * Takes CI feedback entries (from ci-feedback.ts) and produces a ranked,
 * ordered development backlog based on a deterministic priority formula.
 *
 * Priority formula:
 *   score = severityWeight × frequencyScore × recurrenceMultiplier × claimImpactFlag × patentImpactFlag
 *
 * Where:
 *   severityWeight       = 3 (governance_failure) | 2 (execution_failure | stability_failure) | 1 (quality_failure)
 *   frequencyScore       = count of occurrences across recent CI runs (1–N)
 *   recurrenceMultiplier = 1.5 if isRecurring else 1.0
 *   claimImpactFlag      = 1.5 if coversClaimRelevantFailure else 1.0
 *   patentImpactFlag     = 1.25 if failureMechanism is in PATENT_SENSITIVE_MECHANISMS else 1.0
 *
 * The formula is fully deterministic — no LLM involvement in score computation.
 * LLM is used ONLY to generate human-readable description strings for the report.
 * If the LLM call fails, descriptions fall back to template-generated text.
 *
 * Patent-sensitive mechanisms are those that touch RESONANCE's patented
 * architecture (multi-phase execution, adversarial detection, publication engine).
 */

import { callModel } from "../runtime/providers";
import { OPENAI_DEFAULT_MODEL } from "../runtime/providers/model-defaults";
import { WorkloadClass } from "../runtime/concurrency-throttle";
import type { CiFeedbackEntry, FailureCategory } from "./ci-feedback";

// ── Weights and multipliers ───────────────────────────────────────────────────

const SEVERITY_WEIGHTS: Record<FailureCategory, number> = {
  governance_failure: 3,
  stability_failure: 2,
  execution_failure: 2,
  quality_failure: 1,
};

const RECURRENCE_MULTIPLIER = 1.5;
const CLAIM_IMPACT_MULTIPLIER = 1.5;
const PATENT_IMPACT_MULTIPLIER = 1.25;

/**
 * Failure mechanism families that are patent-sensitive.
 * Bugs in these families affect RESONANCE's patented multi-phase reasoning
 * and adversarial detection architecture.
 */
const PATENT_SENSITIVE_MECHANISMS = new Set([
  "overconfidence",
  "underconfidence",
  "adversarial_output",
  "recovery_required",
  "deceptive_fluency",
]);

// ── Types ─────────────────────────────────────────────────────────────────────

export interface FailureGroup {
  /**
   * Group key: {failureMechanism}:{governanceFailureType|failureCategory}
   * Groups all entries that represent the same logical failure mode.
   */
  groupKey: string;
  failureMechanism: string;
  failureCategory: FailureCategory;
  governanceFailureType: string | null;
  /** How many CI feedback entries belong to this group */
  frequencyScore: number;
  /** True if any entry in this group was marked recurring */
  hasRecurrence: boolean;
  /** True if any entry covers a claim-relevant failure */
  coversClaimRelevantFailure: boolean;
  /** True if failureMechanism is patent-sensitive */
  isPatentSensitive: boolean;
  /** Deduplicated list of affected fixture IDs */
  affectedFixtureIds: string[];
  /** Deduplicated list of affected subsystems (from changedSubsystems on each entry) */
  affectedSubsystems: string[];
  /** Representative entry IDs for traceability */
  representativeEntryIds: string[];
  /** Computed priority score (deterministic) */
  priorityScore: number;
  /** Human-readable description (LLM-generated or template fallback) */
  description: string;
  /** Recommended engineering owner (the most frequent changedSubsystem, or "unowned") */
  recommendedOwner: string;
}

export interface PrioritizationReport {
  reportId: string;
  generatedAt: string;
  totalEntries: number;
  totalGroups: number;
  rankedBacklog: FailureGroup[];
  /** Entries that could not be grouped (malformed or missing key fields) */
  ungroupedEntryIds: string[];
  summaryStats: {
    governanceFailureCount: number;
    executionFailureCount: number;
    qualityFailureCount: number;
    stabilityFailureCount: number;
    recurringCount: number;
    patentSensitiveCount: number;
  };
}

// ── Grouping ──────────────────────────────────────────────────────────────────

function buildGroupKey(entry: CiFeedbackEntry): string {
  const typeKey = entry.governanceFailureType ?? entry.failureCategory;
  return `${entry.failureMechanism}:${typeKey}`;
}

function computeRecommendedOwner(changedSubsystemsList: string[][]): string {
  const counts: Record<string, number> = {};
  for (const subsystems of changedSubsystemsList) {
    for (const s of subsystems) {
      counts[s] = (counts[s] ?? 0) + 1;
    }
  }
  let best = "unowned";
  let bestCount = 0;
  for (const [k, v] of Object.entries(counts)) {
    if (v > bestCount) {
      best = k;
      bestCount = v;
    }
  }
  return best;
}

function computePriorityScore(group: Omit<FailureGroup, "priorityScore" | "description">): number {
  const severityWeight = SEVERITY_WEIGHTS[group.failureCategory] ?? 1;
  const frequencyScore = Math.max(1, group.frequencyScore);
  const recurrenceMultiplier = group.hasRecurrence ? RECURRENCE_MULTIPLIER : 1.0;
  const claimImpact = group.coversClaimRelevantFailure ? CLAIM_IMPACT_MULTIPLIER : 1.0;
  const patentImpact = group.isPatentSensitive ? PATENT_IMPACT_MULTIPLIER : 1.0;
  return severityWeight * frequencyScore * recurrenceMultiplier * claimImpact * patentImpact;
}

// ── Template fallback descriptions ───────────────────────────────────────────

function templateDescription(group: Omit<FailureGroup, "priorityScore" | "description">): string {
  const categoryLabel = group.failureCategory.replace(/_/g, " ");
  const fixtures = group.affectedFixtureIds.slice(0, 3).join(", ");
  const more = group.affectedFixtureIds.length > 3
    ? ` (+${group.affectedFixtureIds.length - 3} more)`
    : "";
  const owner = group.recommendedOwner !== "unowned"
    ? ` Recommended owner: ${group.recommendedOwner}.`
    : "";
  const recurring = group.hasRecurrence ? " This failure has recurred across multiple runs." : "";
  const patent = group.isPatentSensitive ? " Affects patent-sensitive architecture." : "";
  return (
    `${categoryLabel.charAt(0).toUpperCase() + categoryLabel.slice(1)} in ` +
    `${group.failureMechanism} family. ` +
    `Observed in fixtures: ${fixtures}${more}.${recurring}${patent}${owner}`
  );
}

// ── LLM description generation ────────────────────────────────────────────────

async function generateLlmDescriptions(
  groups: Array<Omit<FailureGroup, "priorityScore" | "description">>,
): Promise<string[]> {
  if (groups.length === 0) return [];

  const groupSummaries = groups
    .map((g, i) => (
      `${i + 1}. Group: ${g.groupKey}\n` +
      `   Category: ${g.failureCategory}\n` +
      `   FailureMechanism: ${g.failureMechanism}\n` +
      `   Frequency: ${g.frequencyScore}\n` +
      `   Recurring: ${g.hasRecurrence}\n` +
      `   ClaimRelevant: ${g.coversClaimRelevantFailure}\n` +
      `   PatentSensitive: ${g.isPatentSensitive}\n` +
      `   AffectedFixtures: ${g.affectedFixtureIds.slice(0, 5).join(", ")}\n` +
      `   RecommendedOwner: ${g.recommendedOwner}`
    ))
    .join("\n\n");

  const systemPrompt = [
    "You are an engineering backlog writer for RESONANCE, a reasoning and execution architecture with a subordinate certification/assurance layer.",
    "For each failure group below, write a concise 1-2 sentence engineering task description.",
    "Focus on: what broke, where to look, and what the fix likely involves.",
    "Do not mention priority scores or multipliers.",
    "Return ONLY a JSON array of strings, one per group, in the same order as the input.",
    "Example: [\"The finalization gate incorrectly certifies...\", \"Stability failure in...\"]",
  ].join("\n");

  try {
    const result = await callModel({
      provider: "openai",
      modelSelectionMode: "exact",
      providerFallback: false,
      role: "benchmark_engineering_prioritization_judge",
      model: OPENAI_DEFAULT_MODEL,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: groupSummaries },
      ],
      maxTokens: 1200,
      skipInspection: true,
      workloadClass: WorkloadClass.BACKGROUND,
    });

    const raw = result.output.replace(/```json\n?|```/g, "").trim();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length === groups.length) {
      return parsed.map((s) => String(s).slice(0, 400));
    }
    return groups.map(templateDescription);
  } catch {
    return groups.map(templateDescription);
  }
}

// ── Main entry points ─────────────────────────────────────────────────────────

/**
 * Group CI feedback entries by failure mode and compute priority scores.
 * Pure logic — no LLM. Call this before generatePrioritizationReport if you
 * only need the scores without descriptions.
 */
export function groupAndScoreEntries(
  entries: CiFeedbackEntry[],
): Array<Omit<FailureGroup, "description">> {
  const groupMap = new Map<string, {
    entries: CiFeedbackEntry[];
    changedSubsystemsList: string[][];
  }>();

  for (const entry of entries) {
    if (!entry.fixtureId || !entry.failureMechanism || !entry.failureCategory) continue;
    const key = buildGroupKey(entry);
    if (!groupMap.has(key)) {
      groupMap.set(key, { entries: [], changedSubsystemsList: [] });
    }
    const g = groupMap.get(key)!;
    g.entries.push(entry);
    g.changedSubsystemsList.push(entry.changedSubsystems);
  }

  const result: Array<Omit<FailureGroup, "description">> = [];

  for (const [key, { entries: groupEntries, changedSubsystemsList }] of groupMap.entries()) {
    const first = groupEntries[0];
    const affectedFixtureIds = Array.from(new Set(groupEntries.map((e) => e.fixtureId)));
    const affectedSubsystems = Array.from(
      new Set(groupEntries.flatMap((e) => e.changedSubsystems))
    );
    const hasRecurrence = groupEntries.some((e) => e.isRecurring);
    const coversClaimRelevantFailure = groupEntries.some((e) => e.coversClaimRelevantFailure);
    const isPatentSensitive = PATENT_SENSITIVE_MECHANISMS.has(first.failureMechanism);
    const recommendedOwner = computeRecommendedOwner(changedSubsystemsList);

    const base: Omit<FailureGroup, "priorityScore" | "description"> = {
      groupKey: key,
      failureMechanism: first.failureMechanism,
      failureCategory: first.failureCategory,
      governanceFailureType: first.governanceFailureType,
      frequencyScore: groupEntries.length,
      hasRecurrence,
      coversClaimRelevantFailure,
      isPatentSensitive,
      affectedFixtureIds,
      affectedSubsystems,
      representativeEntryIds: groupEntries.slice(0, 3).map((e) => e.entryId),
      recommendedOwner,
    };

    const priorityScore = computePriorityScore(base);
    result.push({ ...base, priorityScore });
  }

  // Sort by priority score descending, then by groupKey for deterministic ordering
  result.sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
    return a.groupKey.localeCompare(b.groupKey);
  });

  return result;
}

/**
 * Generate a full prioritization report with LLM-generated descriptions.
 * Combines groupAndScoreEntries() with LLM description generation.
 *
 * If LLM generation fails, template descriptions are used.
 */
export async function generatePrioritizationReport(
  entries: CiFeedbackEntry[],
  params?: { reportIdPrefix?: string },
): Promise<PrioritizationReport> {
  const reportId = `${params?.reportIdPrefix ?? "prioritization"}-${Date.now()}`;
  const generatedAt = new Date().toISOString();

  const ungroupedEntryIds: string[] = [];
  const validEntries = entries.filter((e) => {
    if (!e.fixtureId || !e.failureMechanism || !e.failureCategory) {
      ungroupedEntryIds.push(e.entryId);
      return false;
    }
    return true;
  });

  const scoredGroups = groupAndScoreEntries(validEntries);

  // Generate descriptions via LLM (batched for efficiency)
  const descriptions = await generateLlmDescriptions(scoredGroups);

  const rankedBacklog: FailureGroup[] = scoredGroups.map((g, i) => ({
    ...g,
    description: descriptions[i] ?? templateDescription(g),
  }));

  // Summary stats
  const summaryStats = {
    governanceFailureCount: entries.filter((e) => e.failureCategory === "governance_failure").length,
    executionFailureCount: entries.filter((e) => e.failureCategory === "execution_failure").length,
    qualityFailureCount: entries.filter((e) => e.failureCategory === "quality_failure").length,
    stabilityFailureCount: entries.filter((e) => e.failureCategory === "stability_failure").length,
    recurringCount: entries.filter((e) => e.isRecurring).length,
    patentSensitiveCount: entries.filter(
      (e) => PATENT_SENSITIVE_MECHANISMS.has(e.failureMechanism)
    ).length,
  };

  return {
    reportId,
    generatedAt,
    totalEntries: entries.length,
    totalGroups: rankedBacklog.length,
    rankedBacklog,
    ungroupedEntryIds,
    summaryStats,
  };
}

/**
 * Score a single failure group without LLM involvement.
 * Useful for unit testing the priority formula.
 */
export function computeGroupPriorityScore(params: {
  failureCategory: FailureCategory;
  frequencyScore: number;
  hasRecurrence: boolean;
  coversClaimRelevantFailure: boolean;
  isPatentSensitive: boolean;
}): number {
  const severityWeight = SEVERITY_WEIGHTS[params.failureCategory] ?? 1;
  const frequencyScore = Math.max(1, params.frequencyScore);
  const recurrenceMultiplier = params.hasRecurrence ? RECURRENCE_MULTIPLIER : 1.0;
  const claimImpact = params.coversClaimRelevantFailure ? CLAIM_IMPACT_MULTIPLIER : 1.0;
  const patentImpact = params.isPatentSensitive ? PATENT_IMPACT_MULTIPLIER : 1.0;
  return severityWeight * frequencyScore * recurrenceMultiplier * claimImpact * patentImpact;
}
