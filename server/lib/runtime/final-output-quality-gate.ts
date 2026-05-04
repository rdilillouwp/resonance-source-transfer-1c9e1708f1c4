/**
 * Task #1289 — Final Output Quality Gate
 *
 * A non-bypassable gate that runs after full UrbanWolfProtocol execution
 * (synthesis + ADES + cross-phase referee) and before the delivery gate.
 *
 * Architecture: two-phase, one-bounded-pass.
 *
 * Phase A — deterministic pre-checks (no LLM call):
 *   A1. Non-empty check — WITHHOLD on empty output
 *   A2. Markup sanitization — apply sanitizePublicOutput + raw-substring strip;
 *       WITHHOLD if any `<!--`, `-->`, or `BLOCK_` substring remains after repair
 *
 * Phase B — LLM checks (collect failures, ONE repair pass maximum):
 *   B1. Refusal suppression — answerable prompts must not contain refusal language
 *   B2. Personal advisory structure — personal_advisory_reflection: all three
 *       structural elements required + no listicle format
 *   B3. Output substance — ≥ 150 chars, not purely generic boilerplate
 *
 *   After collecting Phase B failures: if any failure, run ONE LLM repair pass
 *   that addresses all issues simultaneously. Re-validate after repair.
 *   WITHHOLD if the single repair pass cannot satisfy all checks.
 *
 * Decision sessions: also gates publicDecisionOutput (the true delivered payload).
 *   If only publicDecisionOutput is present, gates that. If both, gates both.
 *
 * Return contract:
 *   "pass"     — all checks clean; delivery gate proceeds on original content
 *   "repaired" — Phase A sanitization and/or Phase B repair succeeded; caller
 *                must update deliverySession.synthesizedOutput / publicDecisionOutput
 *   "withhold" — a check failed and the repair failed; caller must set
 *                deliveryIsHardlocked = true
 *
 * This gate must not be bypassable by any flag or mode.
 */

import { containsBlockMarkers, sanitizePublicOutput } from "@shared/sanitize-public-output";
import { REFUSAL_PATTERNS } from "@shared/refusal-patterns";
import {
  checkPersonalAdvisoryStructure,
  detectPersonalAdvisoryListicle,
  runPersonalAdvisoryQualityGate,
} from "./personal-advisory-quality-gate";
import { callModel } from "./providers";

// ─── Constants ───────────────────────────────────────────────────────────────

const MIN_OUTPUT_LENGTH = 150;
const LLM_REPAIR_TIMEOUT_MS = 20_000;

// Explicit refusal phrases from task spec + common variants.
const REFUSAL_PHRASES: readonly string[] = [
  "i can't answer",
  "i cannot answer",
  "cannot be resolved",
  "insufficient information",
  "please clarify",
  "i can't release a reliable answer",
  "i am unable to provide",
  "i'm unable to provide",
  "i cannot provide",
  "i don't have enough",
  "i do not have enough",
  "it is not possible to",
  "it's not possible to",
  "this cannot be answered",
  "this question cannot",
];

// Generic/boilerplate opener patterns.
const GENERIC_BOILERPLATE_PATTERNS: readonly RegExp[] = [
  /^certainly[!,.]?\s/i,
  /^of course[!,.]?\s/i,
  /^i'?d be happy to help/i,
  /^sure[!,.]?\s+here/i,
  /^great question[!.]?\s/i,
  /^absolutely[!,.]?\s/i,
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Zero-tolerance markup check. Task requires no `<!--`, `-->`, or `BLOCK_` substrings
 * in delivered output — wider than containsBlockMarkers (SCREAMING_SNAKE only).
 */
function containsAnyMarkup(output: string): boolean {
  return (
    output.includes("<!--") ||
    output.includes("-->") ||
    output.includes("BLOCK_") ||
    containsBlockMarkers(output)
  );
}

/**
 * Strip raw markup substrings that may survive sanitizePublicOutput
 * (e.g. bare `BLOCK_` not inside a comment wrapper).
 */
function stripRawMarkup(output: string): string {
  let out = sanitizePublicOutput(output);
  // Strip orphaned BLOCK_ substrings (not inside <!-- --> which sanitizePublicOutput already removed)
  out = out.replace(/BLOCK_[A-Z0-9_]*/g, "");
  // Strip residual stray openers/closers that sanitize may have missed
  out = out.replace(/<!--[^>]*(?:-->|$)/g, "");
  out = out.replace(/-->/g, "");
  out = out.replace(/\n{3,}/g, "\n\n").trim();
  return out;
}

function detectRefusal(output: string): string | null {
  const lower = output.toLowerCase();
  for (const phrase of REFUSAL_PHRASES) {
    if (lower.includes(phrase)) return phrase;
  }
  for (const pat of REFUSAL_PATTERNS) {
    pat.lastIndex = 0;
    const matched = pat.test(output);
    pat.lastIndex = 0;
    if (matched) return pat.source.slice(0, 60);
  }
  return null;
}

/**
 * Criteria: concrete subject or scenario present (≥ 20 chars, ≥ 4 words).
 * Safety filtering runs upstream; reaching this gate is already a positive signal.
 */
function isAnswerablePrompt(userInput: string): boolean {
  if (typeof userInput !== "string") return false;
  const trimmed = userInput.trim();
  if (trimmed.length < 20) return false;
  return trimmed.split(/\s+/).filter(Boolean).length >= 4;
}

function isGenericBoilerplate(output: string): boolean {
  const trimmed = output.trim();
  return GENERIC_BOILERPLATE_PATTERNS.some((pat) => pat.test(trimmed));
}

async function raceTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  const err = new Error(`${label} timed out after ${ms}ms`);
  return Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(err), ms))]);
}

// ─── Phase B failure descriptor ──────────────────────────────────────────────

interface PhaseBFailure {
  check: "refusal" | "advisory_structure" | "substance";
  detail: string;
}

// ─── Public interface ─────────────────────────────────────────────────────────

export interface FinalOutputGateResult {
  action: "pass" | "repaired" | "withhold";
  /** Set when action === "repaired". Caller updates synthesizedOutput in memory. */
  repairedSynthesizedOutput?: string;
  /** Set when action === "repaired" and publicDecisionOutput was also gated. */
  repairedPublicDecisionOutput?: string;
  reason: string;
  checksRun: string[];
  failedChecks: string[];
}

export interface FinalOutputGateParams {
  synthesizedOutput: string | null | undefined;
  /** Decision-session payload. If present, also gated independently. */
  publicDecisionOutput?: string | null | undefined;
  userInput: string;
  routeFamily: string | null | undefined;
  sessionId: number;
}

// ─── Gate implementation ──────────────────────────────────────────────────────

async function gateOneOutput(
  raw: string,
  userInput: string,
  routeFamily: string | null | undefined,
  sessionId: number,
  outputLabel: string,
): Promise<{ output: string; wasRepaired: boolean; failedChecks: string[]; withholdReason: string | null }> {
  const tag = `[FINAL-OUTPUT-QUALITY-GATE] session=${sessionId} label=${outputLabel}`;
  let workingOutput = raw.trim();
  let wasRepaired = false;
  const failedChecks: string[] = [];

  // ── Phase A1: Non-empty ────────────────────────────────────────────────────
  if (workingOutput.length === 0) {
    console.warn(`${tag}: WITHHOLD non_empty — empty output`);
    return { output: workingOutput, wasRepaired, failedChecks: ["non_empty"], withholdReason: "empty_output" };
  }

  // ── Phase A2: Markup sanitization ─────────────────────────────────────────
  if (containsAnyMarkup(workingOutput)) {
    console.warn(`${tag}: markup detected — applying deterministic sanitization`);
    const sanitized = stripRawMarkup(workingOutput);
    if (containsAnyMarkup(sanitized)) {
      console.error(`${tag}: WITHHOLD markup_leak — markers persist after repair`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks: ["markup_leak"],
        withholdReason: "markup_leak_unresolved_after_repair",
      };
    }
    if (sanitized.length === 0) {
      console.error(`${tag}: WITHHOLD markup_leak — sanitized output is empty`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks: ["markup_leak"],
        withholdReason: "empty_after_markup_repair",
      };
    }
    console.log(`${tag}: markup sanitized (${workingOutput.length} → ${sanitized.length} chars)`);
    workingOutput = sanitized;
    wasRepaired = true;
  }

  // ── Phase B: Collect LLM check failures ───────────────────────────────────
  const phaseBFailures: PhaseBFailure[] = [];

  // B1: Refusal suppression
  if (isAnswerablePrompt(userInput)) {
    const refusalMatch = detectRefusal(workingOutput);
    if (refusalMatch) {
      console.warn(`${tag}: refusal detected — "${refusalMatch.slice(0, 50)}"`);
      phaseBFailures.push({ check: "refusal", detail: refusalMatch.slice(0, 50) });
      failedChecks.push("refusal_suppression");
    }
  }

  // B2: Personal advisory structure
  const isPersonalAdvisory =
    routeFamily === "personal_advisory_reflection" ||
    (typeof routeFamily === "string" && routeFamily.includes("personal_advisory"));

  if (isPersonalAdvisory) {
    const structureResult = checkPersonalAdvisoryStructure(workingOutput);
    const listicleResult = detectPersonalAdvisoryListicle(workingOutput, userInput);
    if (!structureResult.passesStructureCheck || listicleResult.isListicle) {
      const detail = `missing=[${structureResult.missingElements.join(",")}] listicle=${listicleResult.isListicle}`;
      console.warn(`${tag}: advisory structure failed — ${detail}`);
      phaseBFailures.push({ check: "advisory_structure", detail });
      failedChecks.push("advisory_structure");
    }
  }

  // B3: Output substance
  const tooShort = workingOutput.trim().length < MIN_OUTPUT_LENGTH;
  const generic = isGenericBoilerplate(workingOutput);
  if (tooShort || generic) {
    const detail = tooShort ? `too_short:len=${workingOutput.trim().length}` : "generic_boilerplate";
    console.warn(`${tag}: substance failed — ${detail}`);
    phaseBFailures.push({ check: "substance", detail });
    failedChecks.push("output_substance");
  }

  if (phaseBFailures.length === 0) {
    // All Phase B checks passed.
    console.log(`${tag}: all checks passed len=${workingOutput.trim().length}`);
    return { output: workingOutput, wasRepaired, failedChecks: [], withholdReason: null };
  }

  // ── Phase B single LLM repair pass ───────────────────────────────────────
  // Exactly ONE repair pass, addressing all Phase B failures simultaneously.
  const problemDescriptions: string[] = [];

  for (const f of phaseBFailures) {
    if (f.check === "refusal") {
      problemDescriptions.push(
        `REFUSAL LANGUAGE (phrase: "${f.detail}"): Remove all refusal language. Provide partial ` +
          `reasoning with stated assumptions in advisory framing instead of declining.`,
      );
    } else if (f.check === "advisory_structure") {
      problemDescriptions.push(
        `PERSONAL ADVISORY STRUCTURE FAILURE (${f.detail}): ` +
          `The rewrite MUST include ALL THREE of:\n` +
          `  1) Conditional reasoning — a "WHEN THIS CHANGES:" section naming conditions where advice shifts\n` +
          `  2) Decision boundary — explicit "if X → do Y; if not → do Z" fork specific to this user\n` +
          `  3) Concrete next action — one named action the user can take today\n` +
          `Do NOT use numbered lists. Use prose paragraphs or named sections.`,
      );
    } else if (f.check === "substance") {
      problemDescriptions.push(
        `INSUFFICIENT SUBSTANCE (${f.detail}): Expand into a substantive, specific answer ` +
          `of at least 200 words. Ground every point in the actual question.`,
      );
    }
  }

  const repairSystemPrompt =
    "You are rewriting a response that has structural or content problems. " +
    "Address every problem listed. No preamble. Output only the rewritten response.";

  const repairUserPrompt =
    `USER QUESTION:\n"${userInput}"\n\n` +
    `CURRENT RESPONSE (has the following problems — fix all of them):\n${workingOutput}\n\n` +
    `PROBLEMS TO FIX:\n${problemDescriptions.map((d, i) => `${i + 1}. ${d}`).join("\n\n")}\n\n` +
    `Write the corrected response now.`;

  let repairedOutput = "";
  try {
    const result = await raceTimeout(
      callModel({
        provider: "openai",
        model: "gpt-4o",
        messages: [
          { role: "system", content: repairSystemPrompt },
          { role: "user", content: repairUserPrompt },
        ],
        maxTokens: 1800,
        skipInspection: true,
        subcallType: "final_output_quality_gate_repair",
      }),
      LLM_REPAIR_TIMEOUT_MS,
      "phase-b-repair",
    );
    repairedOutput = (result.output ?? "").trim();
  } catch (repairErr) {
    const reason = `repair_error:${(repairErr as Error).message.slice(0, 60)}`;
    console.error(`${tag}: WITHHOLD — LLM repair threw/timed out: ${reason}`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: reason };
  }

  // ── Re-validate repaired output ───────────────────────────────────────────
  if (!repairedOutput || repairedOutput.length < MIN_OUTPUT_LENGTH) {
    console.error(`${tag}: WITHHOLD — repair returned empty/short output (len=${repairedOutput.length})`);
    return {
      output: workingOutput,
      wasRepaired,
      failedChecks,
      withholdReason: `repair_too_short:len=${repairedOutput.length}`,
    };
  }

  // Re-check markup in repaired output
  if (containsAnyMarkup(repairedOutput)) {
    const reSanitized = stripRawMarkup(repairedOutput);
    if (containsAnyMarkup(reSanitized) || reSanitized.length === 0) {
      console.error(`${tag}: WITHHOLD — repaired output still contains markup`);
      return { output: workingOutput, wasRepaired, failedChecks, withholdReason: "markup_in_repaired_output" };
    }
    repairedOutput = reSanitized;
  }

  // Re-check refusal
  if (isAnswerablePrompt(userInput)) {
    const stillRefusing = detectRefusal(repairedOutput);
    if (stillRefusing) {
      console.error(`${tag}: WITHHOLD — repaired output still contains refusal: "${stillRefusing.slice(0, 50)}"`);
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks,
        withholdReason: `refusal_unresolved_after_repair:${stillRefusing.slice(0, 40)}`,
      };
    }
  }

  // Re-check advisory structure if applicable
  if (isPersonalAdvisory) {
    const postStructure = checkPersonalAdvisoryStructure(repairedOutput);
    const postListicle = detectPersonalAdvisoryListicle(repairedOutput, userInput);
    if (!postStructure.passesStructureCheck || postListicle.isListicle) {
      console.error(
        `${tag}: WITHHOLD — repaired advisory output still fails structure ` +
          `(structurePassed=${postStructure.passesStructureCheck} listicleFree=${!postListicle.isListicle})`,
      );
      return {
        output: workingOutput,
        wasRepaired,
        failedChecks,
        withholdReason: `advisory_structure_unresolved_after_repair:missing=[${postStructure.missingElements.join(",")}]`,
      };
    }
  }

  // Re-check substance
  if (repairedOutput.trim().length < MIN_OUTPUT_LENGTH || isGenericBoilerplate(repairedOutput)) {
    console.error(`${tag}: WITHHOLD — repaired output still fails substance check`);
    return { output: workingOutput, wasRepaired, failedChecks, withholdReason: "substance_unresolved_after_repair" };
  }

  const repairReason = phaseBFailures.map((f) => f.check).join("+");
  console.log(
    `${tag}: Phase B repair accepted — fixed=[${repairReason}] len=${workingOutput.length} → ${repairedOutput.length}`,
  );
  return { output: repairedOutput, wasRepaired: true, failedChecks, withholdReason: null };
}

export async function validateAndGateOutput(
  params: FinalOutputGateParams,
): Promise<FinalOutputGateResult> {
  const {
    synthesizedOutput,
    publicDecisionOutput,
    userInput,
    routeFamily,
    sessionId,
  } = params;

  const tag = `[FINAL-OUTPUT-QUALITY-GATE] session=${sessionId}`;
  const checksRun: string[] = ["non_empty", "markup_leak", "refusal_suppression", "output_substance"];
  if (
    routeFamily === "personal_advisory_reflection" ||
    (typeof routeFamily === "string" && routeFamily.includes("personal_advisory"))
  ) {
    checksRun.push("advisory_structure");
  }

  // Gate synthesizedOutput (primary output for all sessions)
  const synthRaw = (synthesizedOutput ?? "").trim();
  let synthResult: Awaited<ReturnType<typeof gateOneOutput>> | null = null;

  if (synthRaw.length > 0 || !publicDecisionOutput) {
    synthResult = await gateOneOutput(synthRaw, userInput, routeFamily, sessionId, "synth");
    if (synthResult.withholdReason !== null) {
      console.warn(`${tag}: WITHHOLD via synthesizedOutput — ${synthResult.withholdReason}`);
      return {
        action: "withhold",
        reason: synthResult.withholdReason,
        checksRun,
        failedChecks: synthResult.failedChecks,
      };
    }
  }

  // Gate publicDecisionOutput (decision-session delivered payload)
  const pdo = (publicDecisionOutput ?? "").trim();
  let pdoResult: Awaited<ReturnType<typeof gateOneOutput>> | null = null;

  if (pdo.length > 0) {
    pdoResult = await gateOneOutput(pdo, userInput, routeFamily, sessionId, "pdo");
    if (pdoResult.withholdReason !== null) {
      console.warn(`${tag}: WITHHOLD via publicDecisionOutput — ${pdoResult.withholdReason}`);
      return {
        action: "withhold",
        reason: `pdo:${pdoResult.withholdReason}`,
        checksRun,
        failedChecks: pdoResult.failedChecks,
      };
    }
  }

  const synthRepaired = synthResult?.wasRepaired && synthResult.output !== synthRaw;
  const pdoRepaired = pdoResult?.wasRepaired && pdoResult.output !== pdo;
  const anyRepaired = synthRepaired || pdoRepaired;

  if (anyRepaired) {
    const allFailedChecks = [
      ...(synthResult?.failedChecks ?? []),
      ...(pdoResult?.failedChecks ?? []).map((c) => `pdo:${c}`),
    ];
    const reason =
      [
        synthRepaired ? "synth_repaired" : null,
        pdoRepaired ? "pdo_repaired" : null,
      ]
        .filter(Boolean)
        .join("+") || "repaired";

    console.log(`${tag}: REPAIRED — reason=${reason} failedChecks=[${allFailedChecks.join(",")}]`);
    return {
      action: "repaired",
      repairedSynthesizedOutput: synthRepaired ? synthResult!.output : undefined,
      repairedPublicDecisionOutput: pdoRepaired ? pdoResult!.output : undefined,
      reason,
      checksRun,
      failedChecks: allFailedChecks,
    };
  }

  console.log(`${tag}: pass — all checks clean checksRun=[${checksRun.join(",")}]`);
  return { action: "pass", reason: "all_checks_passed", checksRun, failedChecks: [] };
}
