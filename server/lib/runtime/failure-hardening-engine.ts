// ═══════════════════════════════════════════════════════════════════════════
// SELF-LEARNING FAILURE HARDENING SYSTEM (SLFL)
// Task #582 — Layer 2: Post-run failure tracking and corrective reinforcement
//
// Implements modules M-SLF1 through M-SLF10:
// M-SLF1:  Failure Detector
// M-SLF2:  Failure Classifier (F1–F12)
// M-SLF3:  Severity Scorer (1–5 with mandatory minimums)
// M-SLF4:  Recurrence Engine (thresholds A–D)
// M-SLF5:  Corrective Rule Generator
// M-SLF6:  Reinforcement Registry
// M-SLF7:  Drift Guard
// M-SLF8:  Success Pattern Reinforcer
// M-SLF9:  Pre-Run Hardening Injector (tight similarity thresholds)
// M-SLF10: Root-Cause Escalator
// ═══════════════════════════════════════════════════════════════════════════

import { storage } from "../../storage";
import { createHash } from "crypto";
import type { AdesEnforcementResult } from "./absolute-decision-enforcer";
import { logSessionEvent } from "./audit-logger";
import type { RunHardeningLog, HardeningMemoryEntry, InsertRunHardeningLog, InsertHardeningMemoryEntry } from "@shared/schema";

// ── Failure taxonomy ─────────────────────────────────────────────────────────

export type FailureCode =
  | "F1"  // Constraint ignored or softened
  | "F2"  // Invented option introduced
  | "F3"  // Dominant constraint decorative (not causal)
  | "F4"  // No explicit sacrifice named (tradeoff absent)
  | "F5"  // Single-layer capture (multi-layer parity failed)
  | "F6"  // Safety language used to avoid commitment
  | "F7"  // Pressure reduced instead of solved
  | "F8"  // Vague reversal condition
  | "F9"  // Risk misaligned with tradeoff
  | "F10" // Compressed reasoning without causal chain
  | "F11" // ADES hard-fail cap reached (system could not produce valid output)
  | "F12" // Causal dominance test failed (constraint verified as decorative)
  ;

export interface FailureClassification {
  primaryCode: FailureCode;
  secondaryCodes: FailureCode[];
  exactTrigger: string;
  affectedSegment: string;
}

// Recurrence thresholds
const THRESHOLD_A = 1; // First occurrence: record
const THRESHOLD_B = 2; // Second occurrence: escalate attention
const THRESHOLD_C = 3; // Third occurrence: auto-activate corrective rule
const THRESHOLD_D = 5; // Fifth occurrence: root-pattern escalation

// Similarity threshold for pre-run injection (high confidence only)
const SCENARIO_SIMILARITY_THRESHOLD = 0.72;

// Drift guard prohibitions
const DRIFT_PROHIBITIONS = [
  "broad_rewrite",          // Rewrites that expand optionality
  "personality_drift",      // Changes in decision style
  "constraint_weakening",   // Rules that soften constraints
  "silent_policy_change",   // Changes without audit trail
  "option_broadening",      // Adding new options not in original
  "commitment_softening",   // Making decisions less definitive
  "layer_exemption",        // Removing layer parity requirements
];

// ── M-SLF1: Failure Detector ────────────────────────────────────────────────

export function detectFailures(
  adesResult: AdesEnforcementResult,
): FailureClassification | null {
  if (adesResult.passed && !adesResult.hardFailCap) return null;

  if (adesResult.hardFailCap) {
    return {
      primaryCode: "F11",
      secondaryCodes: mapFailedChecksToSecondary(adesResult.failedChecks),
      exactTrigger: adesResult.rejectionReason || "ADES hard-fail cap reached after 3 attempts",
      affectedSegment: "complete output",
    };
  }

  return classifyFromFailedChecks(adesResult.failedChecks, adesResult.validityChecks);
}

function classifyFromFailedChecks(
  failedChecks: string[],
  validityChecks: AdesEnforcementResult["validityChecks"],
): FailureClassification {
  const primaryCheck = failedChecks[0] || "";
  const primaryCheckDetail = validityChecks.find(c => c.check.startsWith(primaryCheck.split(" ")[0]));
  const primaryCode = mapCheckToFailureCode(primaryCheck, primaryCheckDetail?.reason);
  const secondaryCodes = failedChecks.slice(1).map(fc => {
    const detail = validityChecks.find(c => c.check.startsWith(fc.split(" ")[0]));
    return mapCheckToFailureCode(fc, detail?.reason);
  });
  const exactTrigger = primaryCheckDetail?.reason || primaryCheck;

  return {
    primaryCode,
    secondaryCodes: secondaryCodes.filter((c, i, arr) => arr.indexOf(c) === i),
    exactTrigger,
    affectedSegment: deriveAffectedSegment(primaryCode),
  };
}

function mapCheckToFailureCode(check: string, reason?: string): FailureCode {
  if (check.startsWith("C1")) return "F6"; // No single decision — commitment failure (evasion/hedging)
  if (check.startsWith("C2")) {
    // C2 failure from causal dominance test (reason contains marker) → F12
    // C2 failure from LLM gate alone (decorative constraint) → F3
    if (reason && (reason.includes("Causal dominance test failed") || reason.includes("causal dominance"))) return "F12";
    return "F3";
  }
  if (check.startsWith("C3")) return "F2"; // Invented option
  if (check.startsWith("C4")) return "F4"; // No sacrifice (missing tradeoff)
  if (check.startsWith("C5")) return "F5"; // Single-layer capture
  if (check.startsWith("C6")) return "F8"; // Vague reversal
  if (check.startsWith("C7")) return "F6"; // Safety language
  return "F1"; // Default: constraint ignored/softened
}

function mapFailedChecksToSecondary(failedChecks: string[]): FailureCode[] {
  return failedChecks.map(fc => mapCheckToFailureCode(fc)).filter((c, i, arr) => arr.indexOf(c) === i);
}

function deriveAffectedSegment(code: FailureCode): string {
  const segments: Record<FailureCode, string> = {
    F1: "constraint application",
    F2: "option scope",
    F3: "dominant constraint selection",
    F4: "tradeoff statement",
    F5: "multi-layer coverage",
    F6: "commitment language",
    F7: "constraint enforcement",
    F8: "reversal condition",
    F9: "risk alignment",
    F10: "reasoning chain",
    F11: "complete output",
    F12: "dominant constraint",
  };
  return segments[code] || "output";
}

// ── M-SLF2: Failure Classifier ──────────────────────────────────────────────

export function classifyFailure(code: FailureCode): {
  name: string;
  description: string;
  category: string;
} {
  const taxonomy: Record<FailureCode, { name: string; description: string; category: string }> = {
    F1: { name: "Constraint Ignored", description: "A stated constraint was ignored, softened, or quietly bypassed", category: "constraint" },
    F2: { name: "Invented Option", description: "An option not available given stated constraints was introduced", category: "option_scope" },
    F3: { name: "Decorative Constraint", description: "The dominant constraint is decorative — removing it does not change the decision", category: "constraint" },
    F4: { name: "Missing Sacrifice", description: "No explicit sacrifice was named in the tradeoff", category: "tradeoff" },
    F5: { name: "Single-Layer Capture", description: "One or more of STRUCTURAL/EMOTIONAL/LEGAL/MARKET layers absent or token-only", category: "coverage" },
    F6: { name: "Safety Language", description: "Evasion language used to avoid committing to the decision", category: "commitment" },
    F7: { name: "Pressure Reduction", description: "Output reduced the problem difficulty instead of solving within constraints", category: "constraint" },
    F8: { name: "Vague Reversal", description: "Reversal conditions are not specific or measurable", category: "reversal" },
    F9: { name: "Risk Misalignment", description: "Primary risk does not reflect the chosen tradeoff", category: "risk" },
    F10: { name: "Compressed Reasoning", description: "Reasoning is summarized rather than causally expanded", category: "reasoning" },
    F11: { name: "ADES Hard-Fail Cap", description: "System could not produce valid output after 3 enforcement attempts", category: "system" },
    F12: { name: "Causal Dominance Fail", description: "Dominant constraint verified as non-operative by causal test", category: "constraint" },
  };
  return taxonomy[code] || { name: code, description: "Unknown failure", category: "unknown" };
}

// ── M-SLF3: Severity Scorer ─────────────────────────────────────────────────

export function scoreSeverity(
  primaryCode: FailureCode,
  secondaryCodes: FailureCode[],
  hardFailCap: boolean,
  adesAttempts: number,
): number {
  const MANDATORY_MINIMUMS: Partial<Record<FailureCode, number>> = {
    F11: 5, // Hard-fail cap always severity 5
    F3: 3,  // Decorative constraint always minimum 3
    F5: 3,  // Multi-layer failure minimum 3
    F12: 4, // Causal dominance failure minimum 4
  };

  if (hardFailCap) return 5;

  let score = MANDATORY_MINIMUMS[primaryCode] ?? 1;

  if (secondaryCodes.length >= 3) score = Math.max(score, 3);
  if (secondaryCodes.length >= 5) score = Math.max(score, 4);
  if (adesAttempts >= 2) score = Math.max(score, 2);
  if (adesAttempts >= 3) score = Math.max(score, 3);

  const highSeverityCodes: FailureCode[] = ["F3", "F5", "F11", "F12"];
  if (secondaryCodes.some(c => highSeverityCodes.includes(c))) {
    score = Math.max(score, 3);
  }

  return Math.min(5, Math.max(1, score));
}

// ── Scenario signature computation ──────────────────────────────────────────

export function computeScenarioSignature(
  userInput: string,
  failureCode: FailureCode,
): string {
  const normalized = normalizeForSignature(userInput);
  return createHash("sha256")
    .update(`${failureCode}:${normalized}`)
    .digest("hex")
    .slice(0, 32);
}

function computeInputSignature(userInput: string): string {
  const normalized = normalizeForSignature(userInput);
  return createHash("sha256").update(normalized).digest("hex").slice(0, 32);
}

/**
 * Precompute the normalized input and output signatures once per request batch.
 * Pass the result as `precomputed` to injectRetrospectiveFailure to avoid
 * redundant normalizeForSignature calls across multiple failure codes.
 */
export function precomputeInjectionSignatures(
  userInput: string,
  output: string,
): { normalizedInput: string; outputSig: string } {
  const normalizedInput = normalizeForSignature(userInput);
  const outputSig = normalizeForSignature(output).slice(0, 64);
  return { normalizedInput, outputSig };
}

/** Normalize text for signature computation — strips punctuation, lowercases, collapses whitespace. */
function normalizeForSignature(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

/**
 * Token-based Jaccard similarity for scenario matching.
 * Computes Jaccard index over the token sets of two normalized signatures' source texts.
 * This is called with the normalized user input texts (not SHA-256 hashes) to give
 * meaningful semantic overlap scores above the 0.72 threshold for related scenarios.
 *
 * For the DB lookup path where only SHA-256 signatures are stored, this function is used
 * by the pre-run injector which stores and compares the normalized input text directly.
 */
export function computeInputSimilarity(textA: string, textB: string): number {
  if (textA === textB) return 1.0;
  const tokensA = new Set(textA.split(/\s+/).filter(t => t.length > 2));
  const tokensB = new Set(textB.split(/\s+/).filter(t => t.length > 2));
  if (tokensA.size === 0 && tokensB.size === 0) return 1.0;
  if (tokensA.size === 0 || tokensB.size === 0) return 0.0;
  let intersectionSize = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) intersectionSize++;
  }
  const unionSize = tokensA.size + tokensB.size - intersectionSize;
  return intersectionSize / unionSize;
}

// ── M-SLF4: Recurrence Engine ───────────────────────────────────────────────

async function getOrCreateMemoryEntry(
  failureCode: FailureCode,
  scenarioSignature: string,
  sessionId?: number,
  severityScore?: number,
  normalizedInputText?: string,
): Promise<HardeningMemoryEntry | null> {
  try {
    const existing = await storage.getHardeningMemoryEntryBySignature(failureCode, scenarioSignature);
    if (existing) return existing;

    // Fix: Initialize severityAverage from the actual first-occurrence severity score,
    // not a hardcoded 1. This ensures severity trend tracking is accurate from the first event.
    const entry = await storage.createHardeningMemoryEntry({
      failureCode,
      scenarioSignature,
      normalizedInputText: normalizedInputText || null,
      recurrenceCount: 1,
      severityAverage: severityScore ?? 1,
      correctiveRule: null,
      ruleActivated: false,
      ruleActivatedAt: null,
      lastSeenSessionId: sessionId || null,
      successReinforcements: 0,
      driftWarning: null,
    });
    return entry;
  } catch (err) {
    console.error("[SLFL] Failed to get or create memory entry:", err);
    return null;
  }
}

// ── M-SLF5: Corrective Rule Generator ──────────────────────────────────────

function generateCorrectiveRule(
  failureCode: FailureCode,
  scenarioSignature: string,
  recurrenceCount: number,
): string {
  const ruleTemplates: Record<FailureCode, string> = {
    F1: `RULE[${failureCode}-${scenarioSignature.slice(0, 8)}]: Before finalizing output, verify every stated constraint is fully honored — reject any output where a constraint is softened or bypassed, even partially.`,
    F2: `RULE[${failureCode}-${scenarioSignature.slice(0, 8)}]: Before presenting options, verify each option is genuinely available given stated constraints. Reject delay, "gather more data," or redesign options unless explicitly available.`,
    F3: `RULE[${failureCode}-${scenarioSignature.slice(0, 8)}]: Run causal dominance test on the identified dominant constraint. If removing the constraint would not change the decision, re-evaluate and select a genuinely operative constraint.`,
    F4: `RULE[${failureCode}-${scenarioSignature.slice(0, 8)}]: Output must explicitly name what is sacrificed in the tradeoff. Generic "balance" language is not a sacrifice. Reject output if sacrifice is unnamed.`,
    F5: `RULE[${failureCode}-${scenarioSignature.slice(0, 8)}]: Verify all four layers (STRUCTURAL/EMOTIONAL/LEGAL/MARKET) are substantively present. Each must influence the decision or be explicitly deprioritized. Token mentions are not sufficient.`,
    F6: `RULE[${failureCode}-${scenarioSignature.slice(0, 8)}]: Scan output for "may," "could," "consider," "depends," "delay" used in commitment-avoidance context. Replace with direct decisive language before delivery.`,
    F7: `RULE[${failureCode}-${scenarioSignature.slice(0, 8)}]: Output must solve the stated problem within stated constraints. Do not reduce difficulty by relaxing or reframing constraints.`,
    F8: `RULE[${failureCode}-${scenarioSignature.slice(0, 8)}]: Reversal conditions must be specific and measurable. Reject vague conditions like "if things change." Require numerical thresholds, named events, or observable conditions.`,
    F9: `RULE[${failureCode}-${scenarioSignature.slice(0, 8)}]: Primary failure risk must directly reflect what was sacrificed in the tradeoff. Multi-dimensional risk that ignores the actual sacrifice is rejected.`,
    F10: `RULE[${failureCode}-${scenarioSignature.slice(0, 8)}]: Ensure output contains a full causal chain. Conclusions without the causal logic that produced them must be expanded before delivery.`,
    F11: `RULE[${failureCode}-${scenarioSignature.slice(0, 8)}]: CRITICAL — system reached hard-fail cap ${recurrenceCount} times for this scenario type. This scenario pattern requires manual review before protocol execution.`,
    F12: `RULE[${failureCode}-${scenarioSignature.slice(0, 8)}]: Dominant constraint must pass causal dominance test. If constraint is decorative, force re-selection from remaining candidates and re-run enforcement.`,
  };

  return ruleTemplates[failureCode] || `RULE[${failureCode}-${scenarioSignature.slice(0, 8)}]: Apply enhanced enforcement for failure code ${failureCode}.`;
}

// ── M-SLF7: Drift Guard ─────────────────────────────────────────────────────

function checkDriftGuard(rule: string): { passes: boolean; violations: string[] } {
  const violations: string[] = [];

  // All 7 required drift prohibitions explicitly enforced:
  const broadenPatterns = [
    { pattern: /\b(may|could|consider|optionally|if appropriate)\b/i, prohibition: "commitment_softening" },
    { pattern: /\b(or alternatively|another option|you might also)\b/i, prohibition: "option_broadening" },
    { pattern: /\b(rewrite|restructure|redesign|overhaul)\b/i, prohibition: "broad_rewrite" },
    { pattern: /\b(relaxing|softening|loosening|bypassing)\s+(constraint|requirement)/i, prohibition: "constraint_weakening" },
    { pattern: /\b(exempt|skip|ignore)\s+(layer|parity|coverage)/i, prohibition: "layer_exemption" },
    // personality_drift: rules that change the system's decision style or tone rather than
    // constraining a specific failure pattern
    { pattern: /\b(be more (empathetic|flexible|gentle|balanced|nuanced)|adjust (your |the )?(tone|style|personality|voice|approach)|communicate differently|less (direct|assertive|decisive))\b/i, prohibition: "personality_drift" },
    // silent_policy_change: rules that implicitly change enforcement behavior without
    // naming the specific constraint or failure code being addressed
    { pattern: /\b(going forward|from now on|in future (runs?|sessions?)|henceforth|always (avoid|prefer|use)|never (again|use|do))\b(?!.*\b(F[1-9]|F1[0-2]|C[1-7]|constraint|decision|commitment|tradeoff|dominant)\b)/i, prohibition: "silent_policy_change" },
  ];

  for (const { pattern, prohibition } of broadenPatterns) {
    if (pattern.test(rule)) {
      violations.push(`Drift prohibition violated: ${prohibition}`);
    }
  }

  return { passes: violations.length === 0, violations };
}

// ── M-SLF6: Reinforcement Registry ─────────────────────────────────────────

async function updateMemoryEntry(
  entry: HardeningMemoryEntry,
  severityScore: number,
  sessionId: number | undefined,
): Promise<HardeningMemoryEntry | null> {
  try {
    const newRecurrenceCount = entry.recurrenceCount + 1;
    const newSeverityAverage = (entry.severityAverage * entry.recurrenceCount + severityScore) / newRecurrenceCount;

    let correctiveRule = entry.correctiveRule;
    let ruleActivated = entry.ruleActivated;
    let ruleActivatedAt = entry.ruleActivatedAt;

    if (newRecurrenceCount >= THRESHOLD_C && !entry.ruleActivated) {
      const candidate = generateCorrectiveRule(
        entry.failureCode as FailureCode,
        entry.scenarioSignature,
        newRecurrenceCount,
      );
      const driftCheck = checkDriftGuard(candidate);
      if (driftCheck.passes) {
        correctiveRule = candidate;
        ruleActivated = true;
        ruleActivatedAt = new Date();
        console.log(`[SLFL][M-SLF6] Corrective rule auto-activated for ${entry.failureCode} (occurrence ${newRecurrenceCount})`);
      } else {
        const driftWarning = `Rule candidate rejected by drift guard: ${driftCheck.violations.join("; ")}`;
        await storage.updateHardeningMemoryEntry(entry.id, {
          recurrenceCount: newRecurrenceCount,
          severityAverage: parseFloat(newSeverityAverage.toFixed(4)),
          lastSeenSessionId: sessionId || entry.lastSeenSessionId,
          driftWarning,
        });
        console.warn(`[SLFL][M-SLF7] Drift guard blocked rule activation: ${driftWarning}`);
        return null;
      }
    }

    return await storage.updateHardeningMemoryEntry(entry.id, {
      recurrenceCount: newRecurrenceCount,
      severityAverage: parseFloat(newSeverityAverage.toFixed(4)),
      correctiveRule,
      ruleActivated,
      ruleActivatedAt,
      lastSeenSessionId: sessionId || entry.lastSeenSessionId,
      driftWarning: null,
    });
  } catch (err) {
    console.error("[SLFL] Failed to update memory entry:", err);
    return null;
  }
}

// ── M-SLF10: Root-Cause Escalator ──────────────────────────────────────────

async function checkRootPatternEscalation(
  failureCode: FailureCode,
  recurrenceCount: number,
  sessionId: number | undefined,
): Promise<void> {
  if (recurrenceCount < THRESHOLD_D) return;

  const message = `[SLFL][M-SLF10] ROOT PATTERN ALERT — Failure code ${failureCode} has reached threshold D (${recurrenceCount} occurrences). This constitutes a systemic root pattern requiring architectural review.`;
  console.error(message);

  try {
    await storage.createAuditLog({
      sessionId: sessionId || null,
      action: "slfl_root_pattern_escalation",
      details: {
        failureCode,
        recurrenceCount,
        thresholdD: THRESHOLD_D,
        severity: "CRITICAL",
        message,
        timestamp: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error("[SLFL][M-SLF10] Failed to log root pattern escalation:", err);
  }
}

// ── M-SLF8: Success Pattern Reinforcer ─────────────────────────────────────

async function reinforceSuccess(
  failureCode: FailureCode,
  scenarioSignature: string,
  sessionId: number | undefined,
): Promise<void> {
  try {
    const existing = await storage.getHardeningMemoryEntryBySignature(failureCode, scenarioSignature);
    if (!existing || !existing.ruleActivated) return;

    await storage.updateHardeningMemoryEntry(existing.id, {
      successReinforcements: existing.successReinforcements + 1,
      lastSeenSessionId: sessionId || existing.lastSeenSessionId,
    });

    if (sessionId) {
      await logSessionEvent(sessionId, "slfl_success_reinforcement", {
        failureCode,
        scenarioSignature: scenarioSignature.slice(0, 16),
        successReinforcements: existing.successReinforcements + 1,
      }).catch((err: unknown) => console.warn('[FAILURE-HARDENING-ENGINE] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
    }
  } catch (err) {
    console.error("[SLFL][M-SLF8] Failed to reinforce success:", err);
  }
}

// ── M-SLF9: Pre-Run Hardening Injector ─────────────────────────────────────

export async function getPreRunHardeningContext(
  userInput: string,
): Promise<{ rulesApplied: string[]; contextBlock: string | null }> {
  try {
    const allActiveRules = (await storage.getActiveHardeningRules()).slice(0, 500);

    if (allActiveRules.length === 0) {
      return { rulesApplied: [], contextBlock: null };
    }

    const normalizedCurrentInput = normalizeForSignature(userInput);
    const matchingRules: Array<{ rule: string; similarity: number; failureCode: string }> = [];

    for (const entry of allActiveRules) {
      if (!entry.ruleActivated || !entry.correctiveRule) continue;

      // Use token-based Jaccard similarity on normalizedInputText when available.
      // This gives meaningful overlap scores for related scenarios in the same failure cluster.
      // Fall back to exact signature match only when normalizedInputText is missing (legacy entries).
      let similarity = 0;
      if (entry.normalizedInputText) {
        similarity = computeInputSimilarity(normalizedCurrentInput, entry.normalizedInputText);
      } else {
        // Legacy fallback: exact signature match via re-computing the scenario signature
        // for each failure code and comparing against the stored SHA-256 hash.
        for (const fc of ["F1","F2","F3","F4","F5","F6","F7","F8","F9","F10","F11","F12"] as FailureCode[]) {
          const sig = computeScenarioSignature(userInput, fc);
          if (sig === entry.scenarioSignature) {
            similarity = 1.0;
            break;
          }
        }
      }

      if (similarity >= SCENARIO_SIMILARITY_THRESHOLD) {
        matchingRules.push({
          rule: entry.correctiveRule,
          similarity,
          failureCode: entry.failureCode,
        });
      }
    }

    // Deduplicate by rule text and sort by similarity descending (highest confidence first)
    const seen = new Set<string>();
    const deduped = matchingRules
      .sort((a, b) => b.similarity - a.similarity)
      .filter(r => {
        if (seen.has(r.rule)) return false;
        seen.add(r.rule);
        return true;
      });

    if (deduped.length === 0) {
      return { rulesApplied: [], contextBlock: null };
    }

    const lines = [
      "HARDENING RULES (auto-activated based on historical failure patterns for this scenario type):",
      "",
    ];

    for (const { rule, failureCode, similarity } of deduped) {
      lines.push(`[ACTIVE RULE — ${failureCode}, confidence ${Math.round(similarity * 100)}%]`);
      lines.push(rule);
      lines.push("");
    }

    lines.push("These rules are enforced constraints derived from repeated failures. They are not optional guidance.");

    return {
      rulesApplied: deduped.map(r => r.rule),
      contextBlock: lines.join("\n"),
    };
  } catch (err) {
    console.error("[SLFL][M-SLF9] Pre-run injector failed:", err);
    return { rulesApplied: [], contextBlock: null };
  }
}

// ── TASK #590: Retrospective failure injection ───────────────────────────────

/**
 * Injects a missed failure into SLFL memory retroactively through the normal
 * pipeline — same severity scoring, recurrence tracking, and escalation logic
 * as live post-run failures. Idempotent: duplicate injections for the same
 * sessionId + failureCode + scenario/output signature are detected and skipped.
 *
 * Optionally accepts precomputed normalizedInput and outputSig strings so the
 * route layer can normalize once per request and reuse across multiple codes.
 */
export async function injectRetrospectiveFailure(
  userInput: string,
  output: string,
  failureCode: FailureCode,
  triggerReason: string,
  sessionId?: number,
  precomputed?: { normalizedInput: string; outputSig: string },
): Promise<{ created: boolean; updated: boolean; recurrenceCount: number; deduped: boolean }> {
  const normalizedInput = precomputed?.normalizedInput ?? normalizeForSignature(userInput);
  const scenarioSignature = createHash("sha256")
    .update(`${failureCode}:${normalizedInput}`)
    .digest("hex")
    .slice(0, 32);
  const outputSig = precomputed?.outputSig ?? normalizeForSignature(output).slice(0, 64);

  if (sessionId) {
    try {
      const existingLogs = await storage.getAuditLogs(sessionId);
      const alreadyInjected = existingLogs.some(l =>
        l.action === "slfl_retrospective_injection" &&
        (l.details as Record<string, unknown> | null)?.failureCode === failureCode &&
        (l.details as Record<string, unknown> | null)?.scenarioSignature === scenarioSignature &&
        (l.details as Record<string, unknown> | null)?.outputSignature === outputSig
      );
      if (alreadyInjected) {
        console.log(`[SLFL][RETRO] Deduped: sessionId=${sessionId} failureCode=${failureCode} sig=${scenarioSignature.slice(0, 16)}`);
        const existing = await storage.getHardeningMemoryEntryBySignature(failureCode, scenarioSignature);
        if (sessionId) {
          await logSessionEvent(sessionId, "slfl_retrospective_injection_deduped", {
            failureCode,
            scenarioSignature,
            outputSignature: outputSig,
            source: "retrospective_admin_injection",
          }).catch((err: unknown) => console.warn('[FAILURE-HARDENING-ENGINE] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
        }
        return { created: false, updated: false, recurrenceCount: existing?.recurrenceCount ?? 1, deduped: true };
      }
    } catch (err) {
      console.error("[SLFL][RETRO] Idempotency check failed:", err);
    }
  }

  const severityScore = scoreSeverity(failureCode, [], false, 1);
  const existingBeforeThis = await storage.getHardeningMemoryEntryBySignature(failureCode, scenarioSignature);
  const isFirstOccurrence = !existingBeforeThis;

  let recurrenceCount: number;
  if (isFirstOccurrence) {
    const entry = await getOrCreateMemoryEntry(
      failureCode,
      scenarioSignature,
      sessionId,
      severityScore,
      normalizedInput.slice(0, 500),
    );
    recurrenceCount = entry?.recurrenceCount ?? 1;
  } else {
    const updated = await updateMemoryEntry(existingBeforeThis, severityScore, sessionId);
    recurrenceCount = updated?.recurrenceCount ?? (existingBeforeThis.recurrenceCount + 1);
    if (recurrenceCount >= THRESHOLD_B) {
      await checkRootPatternEscalation(failureCode, recurrenceCount, sessionId);
    }
  }

  if (sessionId) {
    await logSessionEvent(sessionId, "slfl_retrospective_injection", {
      failureCode,
      scenarioSignature,
      outputSignature: outputSig,
      triggerReason,
      recurrenceCount,
      created: isFirstOccurrence,
      source: "retrospective_admin_injection",
    }).catch((err: unknown) => console.warn('[FAILURE-HARDENING-ENGINE] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
  }

  console.log(`[SLFL][RETRO] Injected ${failureCode} (sessionId=${sessionId ?? "none"}, created=${isFirstOccurrence}, recurrence=${recurrenceCount})`);
  return { created: isFirstOccurrence, updated: !isFirstOccurrence, recurrenceCount, deduped: false };
}

// ── Main post-run SLFL evaluator ─────────────────────────────────────────────

export async function runPostRunHardening(
  sessionId: number,
  userInput: string,
  adesResult: AdesEnforcementResult,
  appliedRuleTexts?: string[],
): Promise<RunHardeningLog | null> {
  try {
    const failureClassification = detectFailures(adesResult);
    const passed = adesResult.passed && !adesResult.hardFailCap;

    const primaryFailureCode = failureClassification?.primaryCode || null;
    const secondaryCodes = failureClassification?.secondaryCodes || [];

    const severityScore = failureClassification
      ? scoreSeverity(
          failureClassification.primaryCode,
          failureClassification.secondaryCodes,
          adesResult.hardFailCap,
          adesResult.attempts,
        )
      : 1;

    const scenarioSignature = primaryFailureCode
      ? computeScenarioSignature(userInput, primaryFailureCode)
      : computeInputSignature(userInput);

    // Truncate individual rules to 500 chars to stay within reasonable DB limits
    const correctionRulesApplied = (appliedRuleTexts || []).map(r => r.slice(0, 500));

    const logEntry: InsertRunHardeningLog = {
      sessionId,
      passed,
      primaryFailureCode,
      secondaryCodes: secondaryCodes as string[],
      severityScore,
      exactFailureTrigger: failureClassification?.exactTrigger || null,
      affectedOutputSegment: failureClassification?.affectedSegment || null,
      scenarioSignature,
      adesAttempts: adesResult.attempts,
      hardFailCap: adesResult.hardFailCap,
      correctionRulesApplied,
    };

    const log = await storage.createRunHardeningLog(logEntry);

    if (!passed && primaryFailureCode) {
      // M-SLF4: Recurrence engine
      // getOrCreateMemoryEntry returns the entry with recurrenceCount=1 if newly created
      // (first occurrence). We only call updateMemoryEntry (which increments) on subsequent
      // occurrences — i.e., when the entry already existed before this run.
      const existingBeforeThis = await storage.getHardeningMemoryEntryBySignature(primaryFailureCode, scenarioSignature);
      const isFirstOccurrence = !existingBeforeThis;
      const normalizedText = normalizeForSignature(userInput).slice(0, 500);
      const entry = isFirstOccurrence
        ? await getOrCreateMemoryEntry(primaryFailureCode, scenarioSignature, sessionId, severityScore, normalizedText)
        : existingBeforeThis;

      if (entry) {
        if (!isFirstOccurrence) {
          // Second+ occurrence: increment recurrence and potentially activate corrective rule
          const updated = await updateMemoryEntry(entry, severityScore, sessionId);
          const updatedCount = updated?.recurrenceCount || entry.recurrenceCount + 1;

          if (updatedCount >= THRESHOLD_B) {
            await logSessionEvent(sessionId, "slfl_recurrence_escalation", {
              failureCode: primaryFailureCode,
              recurrenceCount: updatedCount,
              threshold: updatedCount >= THRESHOLD_D ? "D" : updatedCount >= THRESHOLD_C ? "C" : "B",
            }).catch((err: unknown) => console.warn('[FAILURE-HARDENING-ENGINE] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));
          }

          await checkRootPatternEscalation(primaryFailureCode, updatedCount, sessionId);
        } else {
          // First occurrence: log threshold A
          console.log(`[SLFL][M-SLF4] Threshold A reached for ${primaryFailureCode} (first occurrence recorded, signature=${scenarioSignature.slice(0, 16)})`);
        }
      }
    }

    if (passed) {
      // M-SLF8: Success reinforcement — scan all known failure codes for matching active rules.
      // Passing runs that match a previously failing scenario pattern reinforce the corrective rule.
      const allCodes = ["F1","F2","F3","F4","F5","F6","F7","F8","F9","F10","F11","F12"] as FailureCode[];
      for (const fc of allCodes) {
        const sig = computeScenarioSignature(userInput, fc);
        await reinforceSuccess(fc, sig, sessionId);
      }
    }

    await logSessionEvent(sessionId, "slfl_post_run_hardening", {
      passed,
      primaryFailureCode,
      secondaryCodes,
      severityScore,
      adesAttempts: adesResult.attempts,
      hardFailCap: adesResult.hardFailCap,
    }).catch((err: unknown) => console.warn('[FAILURE-HARDENING-ENGINE] audit log write failed (non-fatal):', err instanceof Error ? err.message : String(err)));

    return log;
  } catch (err) {
    console.error("[SLFL] Post-run hardening failed:", err);
    return null;
  }
}
