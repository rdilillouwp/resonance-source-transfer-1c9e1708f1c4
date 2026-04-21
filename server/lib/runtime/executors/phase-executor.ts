import type { PhaseDefinition, PhaseExecutionContext, PhaseExecutionResult, AnalysisTypeSelection } from "../types";
import type { ModelMessage, ContentBlock } from "../providers";
import { executeWithRetry } from "../retry-manager";
import { triggerHardlock } from "../hardlock-manager";
import { logPhaseExecution, logSessionEvent } from "../audit-logger";
import { storage } from "../../../storage";
import { getSpecializedSystemPrompt, getDomainContext, getDomainHeadings } from "../specialized-prompts";
import { detectAmbiguity, type AmbiguityDetectionResult } from "../ambiguity-detector";
import { buildFrdrSystemConstraint, buildFrdrUserConstraint } from "../frdr-prompt-injector";
import { createHash } from "crypto";
import { NON_DISCLOSURE_LAYER } from "../non-disclosure-layer";

const EXPLICIT_MUSIC_SIGNALS: RegExp[] = [
  /\b(song|songs|lyrics?|album|albums?|artist|artists?|track|tracks?|verse|verses?|chorus|choruses?|beat|beats?|melody|melodies|instrumentation|singer|singers?|band|bands?|playlist|playlists?|music\s*video|discography)\b/i,
];

const MUSIC_SCAFFOLD_VOCABULARY: RegExp[] = [
  /\bsong\b/i,
  /\blyric/i,
  /\bbeat\b/i,
  /\bmelod/i,
  /\binstrumentation\b/i,
  /\bsonic\b/i,
  /\bchorus\b/i,
  /\bverse\b/i,
  /\bartist\b/i,
  /\bdiscography\b/i,
];

function hasExplicitMusicSignals(input: string): boolean {
  return EXPLICIT_MUSIC_SIGNALS.some(rx => rx.test(input));
}

function containsMusicVocabulary(text: string): boolean {
  return MUSIC_SCAFFOLD_VOCABULARY.some(rx => rx.test(text));
}

function stripMusicVocabularyFromPrompt(prompt: string): string {
  let result = prompt;
  result = result.replace(/\b(song|lyrics?|beat|melody|melodies|instrumentation|sonic|chorus|verse|artist|discography)\b/gi, "[content element]");
  result = result.replace(/\b(album art|music video|vocal approach|singing style|beat structure|tempo)\b/gi, "[content attribute]");
  result = result.replace(/\bFor EACH song\/artist\/piece provided,.*$/gm, "For EACH content element provided, observe and catalogue:");
  return result;
}
import { computeCanonicalStepHash, computeLogicalPhaseHash, hashText, hashStructuredData, genesisHash, CURRENT_PROOF_VERSION, PROOF_VERSION_LOGICAL_PHASE, PROOF_VERSION_PROVIDER_AWARE } from "../proof/step-hash";
import { CURRENT_EXECUTION_VERSION, CURRENT_PROTOCOL_VERSION, isLegacySession } from "../types";

export function computeStepHash(previousStepHash: string, phaseId: string, phaseInput: string, phaseOutput: string, timestamp: number): string {
  const phaseInputHash = hashText(phaseInput);
  const phaseOutputHash = hashText(phaseOutput);
  return computeCanonicalStepHash(previousStepHash, phaseId, phaseInputHash, phaseOutputHash, timestamp);
}

export async function getPreviousStepHash(sessionId: number): Promise<string> {
  const executions = await storage.getPhaseExecutions(sessionId);
  const sorted = executions
    .filter(e => e.stepHash && e.status === "passed")
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  if (sorted.length > 0) {
    return sorted[sorted.length - 1].stepHash!;
  }
  return genesisHash(sessionId);
}

// Task #836: packaging-family hint snippets injected into the system prompt
// for packaging phases (phase_17–phase_24) when the tone classifier produced
// a hint at session ingress. The phase-id set and snippet map live in the
// tone-classifier module so all consumers share a single source of truth.
import {
  PACKAGING_PHASE_IDS,
  TONE_PACKAGING_HINT_SNIPPETS,
} from "../tone-classifier";

export function buildPhasePrompt(
  phase: PhaseDefinition,
  userInput: string,
  priorOutputs: Record<string, string>,
  imageData?: string,
  analysisType?: AnalysisTypeSelection,
  routeProfile?: string,
  hardeningContextBlock?: string,
  tonePackagingFamilyHint?: string | null,
): ModelMessage[] {
  const ambiguityResult = detectAmbiguity(userInput);
  let systemPrompt = buildSystemPrompt(phase, analysisType, ambiguityResult, userInput, routeProfile);

  // TASK #582: Inject SLFL hardening context block into system prompt when active rules exist.
  // This is a live enforcement injection — not telemetry — and must appear before the main prompt body.
  if (hardeningContextBlock && hardeningContextBlock.length > 0) {
    systemPrompt = hardeningContextBlock + "\n\n---\n\n" + systemPrompt;
  }

  // Task #836: tone-packaging hint applies only to packaging phases.
  // The authoritative runtime path for tone snippet injection is the
  // retry-manager (it is what the live phase loop drives through). This
  // branch remains for the few alternative call sites (DeepShield evidence
  // builders) that bypass the retry manager but want consistent packaging.
  if (
    tonePackagingFamilyHint &&
    PACKAGING_PHASE_IDS.has(phase.id) &&
    TONE_PACKAGING_HINT_SNIPPETS[tonePackagingFamilyHint]
  ) {
    systemPrompt = systemPrompt + "\n\n" + TONE_PACKAGING_HINT_SNIPPETS[tonePackagingFamilyHint];
  }

  const userText = buildUserPrompt(phase, userInput, priorOutputs, analysisType, ambiguityResult);

  const userContent: string | ContentBlock[] = imageData
    ? [
        { type: "image_url", image_url: { url: imageData } },
        { type: "text", text: userText },
      ]
    : userText;

  return [
    { role: "system", content: systemPrompt },
    { role: "user", content: userContent },
  ];
}

export function getAmbiguityDetectionForInput(userInput: string): AmbiguityDetectionResult {
  return detectAmbiguity(userInput);
}

function buildDecisionOverrideSystemPrompt(phase: PhaseDefinition): string {
  const lines = [
    "You are a decision evaluation engine. Your task is to process a user's decision scenario efficiently.",
    "",
    "TASK REQUIREMENTS:",
    "- Focus on the decision constraints, tradeoffs, and risks.",
    "- Identify the dominant constraint and assess whether it determines the outcome.",
    "- Do not produce analytical scaffolding, report-generation content, or content-analysis output.",
    "- Be direct and concise.",
    "",
    `TASK SCOPE: ${phase.description}`,
  ];
  return lines.join("\n");
}

function buildSystemPrompt(
  phase: PhaseDefinition,
  analysisType?: AnalysisTypeSelection,
  ambiguityResult?: AmbiguityDetectionResult,
  userInput?: string,
  routeProfile?: string,
): string {
  if (routeProfile === "decision_override") {
    return buildDecisionOverrideSystemPrompt(phase) + "\n" + NON_DISCLOSURE_LAYER;
  }

  const specializedPrompt = getSpecializedSystemPrompt(analysisType, phase.id);
  if (specializedPrompt) {
    if (userInput && !hasExplicitMusicSignals(userInput) && containsMusicVocabulary(specializedPrompt)) {
      console.log(`[DOMAIN-GUARD] Phase ${phase.id}: Music vocabulary detected in prompt for non-music input — stripping`);
      const cleaned = stripMusicVocabularyFromPrompt(specializedPrompt);
      if (ambiguityResult?.detected) {
        return cleaned + buildFrdrSystemConstraint(ambiguityResult) + "\n" + NON_DISCLOSURE_LAYER;
      }
      return cleaned + "\n" + NON_DISCLOSURE_LAYER;
    }
    if (ambiguityResult?.detected) {
      return specializedPrompt + buildFrdrSystemConstraint(ambiguityResult) + "\n" + NON_DISCLOSURE_LAYER;
    }
    return specializedPrompt + "\n" + NON_DISCLOSURE_LAYER;
  }

  const domainContext = getDomainContext(analysisType);

  const lines = [
    "You are a structured content analysis engine.",
    "",
  ];

  if (domainContext) {
    lines.push(`DOMAIN CONTEXT: ${domainContext}`, "");
  }

  lines.push(
    "TASK REQUIREMENTS:",
    "- Produce complete, well-organized output for the analytical task provided.",
    "- Do not abbreviate, compress, or summarize any section.",
    "- All required output sections must be fully developed.",
    "- Each required heading must appear exactly as specified in the task.",
    "- Do not skip or omit any section.",
    "- Do not use closing or transitional summary phrases such as: 'in conclusion', 'to summarize', 'to conclude', 'in brief', 'briefly', 'in short', 'in summary', 'to wrap up', or 'overall'.",
    "- Do not end your response with a summary paragraph.",
    "",
    `TASK SCOPE: ${phase.description}`,
  );

  if (ambiguityResult?.detected) {
    lines.push(buildFrdrSystemConstraint(ambiguityResult));
  }

  lines.push("\n" + NON_DISCLOSURE_LAYER);

  return lines.join("\n");
}

// Strip conversational gating instructions from user input so the protocol
// always delivers all requested content in one complete output. Users who ask
// the AI to "wait for Next" or "stop after each section" will still receive
// everything — the protocol runs end-to-end and cannot pause mid-session.
const USER_INPUT_GATING_PATTERNS: Array<RegExp> = [
  /,?\s*and\s+wait\s+for\s+me\s+to\s+say\s+['"]?next['"]?\s+before\s+moving\s+on(\s+to\s+the\s+next\s+section)?/gi,
  /,?\s*wait\s+for\s+me\s+to\s+say\s+['"]?next['"]?\s+before\s+(moving|proceeding|continuing|going)\s+\S+/gi,
  /,?\s*do\s+not\s+(move|proceed|continue|go)\s+\S+\s+until\s+I\s+say\s+['"]?next['"]?/gi,
  /,?\s*stop\s+(after|between)\s+each\s+(section|part|step)\s+and\s+wait(\s+for\s+(my\s+)?confirmation)?/gi,
  /,?\s*pause\s+(after|between)\s+each\s+(section|part|step)\s+and\s+wait(\s+for\s+(my\s+)?confirmation)?/gi,
  /,?\s*wait\s+for\s+my\s+(confirmation|response|reply|signal)\s+before\s+(moving|proceeding|continuing)/gi,
  /,?\s*only\s+continue\s+(when|after|once)\s+I\s+(say|type|respond\s+with)\s+['"]?next['"]?/gi,
];

function sanitizeUserInput(input: string): string {
  let result = input;
  for (const pattern of USER_INPUT_GATING_PATTERNS) {
    result = result.replace(pattern, "");
  }
  return result.trim();
}

// Redact any terms that would trigger the prompt inspector when prior outputs are
// embedded into the next phase's user message. These are replaced with neutral
// stand-in phrases so the analytical content is preserved without leaking internals.
const PRIOR_OUTPUT_REDACTIONS: Array<[RegExp, string]> = [
  [/urban wolf/gi, "[content system]"],
  [/resonance protocol/gi, "[analysis protocol]"],
  [/resonance runtime/gi, "[analysis engine]"],
  [/enforcement engine/gi, "[analysis engine]"],
  [/enforcement active/gi, "[analysis active]"],
  [/section\s*0\b/gi, "[content policy]"],
  [/\bhardlock\b/gi, "[block condition]"],
  [/\bphase_\d+\b/gi, "[prior stage]"],
];

export function sanitizePriorOutput(text: string): string {
  let result = text;
  for (const [pattern, replacement] of PRIOR_OUTPUT_REDACTIONS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

// Detect whether input is multi-source / multi-cultural (STRESS-class complexity).
// Used to decide whether to inject a pre-segmentation scope notice for Phase 2.
function isComplexMultiSourceInput(input: string): boolean {
  let signals = 0;

  // Signal 1: long input
  if (input.length > 800) signals++;

  // Signal 2: multiple numbered list items (e.g. "1. ...", "2. ...", "3. ...")
  const numberedItems = input.match(/\b[1-9]\d*\.\s/g);
  if (numberedItems && numberedItems.length >= 3) signals++;

  // Signal 3: multiple content-type keywords present
  const contentTypeKeywords = ["image", "photo", "audio", "video", "film", "text", "track", "playlist", "collage", "composition"];
  const contentTypeHits = contentTypeKeywords.filter(k => input.toLowerCase().includes(k));
  if (contentTypeHits.length >= 2) signals++;

  // Signal 4: multiple language references
  const languageKeywords = ["spanish", "french", "mandarin", "arabic", "hindi", "yoruba", "swahili", "portuguese", "japanese", "russian", "german", "english"];
  const languageHits = languageKeywords.filter(l => input.toLowerCase().includes(l));
  if (languageHits.length >= 2) signals++;

  return signals >= 2;
}

function buildUserPrompt(
  phase: PhaseDefinition,
  userInput: string,
  priorOutputs: Record<string, string>,
  analysisType?: AnalysisTypeSelection,
  ambiguityResult?: AmbiguityDetectionResult
): string {
  const cleanInput = sanitizeUserInput(userInput);

  const hasSpecializedPrompt = !!getSpecializedSystemPrompt(analysisType, phase.id);

  if (hasSpecializedPrompt) {
    const lines = [
      "CONTENT FOR ANALYSIS:",
      cleanInput,
      "",
    ];
    const priorKeys = Object.keys(priorOutputs).filter(k => !k.startsWith("__"));
    if (priorKeys.length > 0) {
      lines.push("PRIOR ANALYSIS OUTPUTS (use as context  -  do not repeat, build upon):");
      for (let idx = 0; idx < priorKeys.length; idx++) {
        const sanitized = sanitizePriorOutput(priorOutputs[priorKeys[idx]]);
        if (sanitized.trim()) {
          lines.push(`--- Stage ${idx + 1} ---`);
          lines.push(sanitized);
          lines.push("");
        }
      }
    }
    if (ambiguityResult?.detected) {
      lines.push(buildFrdrUserConstraint(ambiguityResult));
    }
    return lines.join("\n");
  }

  // Phase 2 pre-segmentation scope hint: when input is multi-source/multi-cultural,
  // tell the AI upfront to cover ALL content sources in every symbolic lens —
  // rather than discovering this requirement through correction cycles.
  const phase2ScopeNotice =
    phase.id === "phase_2" && isComplexMultiSourceInput(cleanInput)
      ? [
          "SCOPE NOTICE: The content submitted contains multiple distinct sources, formats, and/or cultural contexts.",
          "For EACH required section below, your analysis must explicitly address ALL distinct content elements individually.",
          "Do not generalise, collapse, or omit any source. Every symbolic lens must be applied across the complete range",
          "of submitted content before moving to the next section.",
          "",
        ]
      : [];

  // NOTE: Prior outputs are labeled as numbered reference blocks, not by phase ID.
  const lines = [
    ...phase2ScopeNotice,
    "CONTENT FOR ANALYSIS:",
    cleanInput,
    "",
    "REQUIRED OUTPUT STRUCTURE:",
    "(Your response must include ALL of the following sections, fully developed:)",
    ...(analysisType && analysisType.categoryId !== "full-protocol"
      ? getDomainHeadings(analysisType.categoryId, phase.id, phase.requiredHeadings)
      : phase.requiredHeadings
    ).map(h => `- ${h}`),
    "",
  ];

  if (phase.requiredOutputs.length > 0) {
    lines.push("ADDITIONAL CONTENT REQUIREMENTS:");
    lines.push(...phase.requiredOutputs.map(o => `- ${o}`));
    lines.push("");
  }

  // Include prior context — either formatted spine routing data (normal path)
  // or full canonical outputs (rehydration path). Content is pre-formatted by
  // the caller; no slicing occurs here — the protocol requires full fidelity.
  const priorEntries = Object.entries(priorOutputs);
  if (priorEntries.length > 0) {
    lines.push("PRIOR ANALYSIS CONTEXT:");
    priorEntries.forEach(([, output]) => {
      lines.push(sanitizePriorOutput(output));
      lines.push("");
    });
  }

  lines.push(
    "PROHIBITED OUTPUT PHRASES:",
    "Do not use any of the following phrases or any synonym that serves the same function:",
    "'in conclusion', 'to summarize', 'in brief', 'in short', 'to wrap up', 'tldr',",
    "'overall', 'ultimately', 'to sum up', 'in closing', 'all in all', 'to put it simply', 'in other words'.",
    "Do not use any phrase that signals the analysis is ending or draws a final synthesis. Write through every section as continued analysis.",
    "",
    "Produce complete, structured output now.",
    "Include all listed sections in full.",
    "Do not compress or abbreviate."
  );

  if (ambiguityResult?.detected) {
    lines.push(buildFrdrUserConstraint(ambiguityResult));
  }

  return lines.join("\n");
}

import { withCallTimeout, PhaseTimeoutError } from "../retry-manager";

// HEARTBEAT-FIRST POLICY:
// Liveness is owned by the controller-level phase_heartbeat (60s cadence) and the
// routes.ts watchdog (8-min silence threshold for phase_execution). The wall-clock
// budget below is ONLY a backstop for the case where the heartbeat interval itself
// dies (event loop wedged, etc). It must NEVER be tighter than the watchdog window
// or it will preempt legitimately-alive long phases. Sole arbiter of "stuck" =
// heartbeat silence, not p90/p99 percentile math.
const PHASE_HEARTBEAT_BACKSTOP_MS = 10 * 60 * 1000;

export async function executePhase(
  ctx: PhaseExecutionContext
): Promise<PhaseExecutionResult> {
  const phase = ctx.phaseDefinition;
  const startTime = Date.now();

  await logSessionEvent(ctx.sessionId, "phase_started", {
    phaseId: phase.id,
    phaseName: phase.name,
    phaseOrder: phase.order,
    provider: ctx.provider,
  });

  const session = await storage.getSession(ctx.sessionId);
  const sessionIsLegacy = !session || isLegacySession(session);
  const sessionExecutionVersion = session?.executionVersion || "legacy";
  const sessionProtocolVersion = session?.protocolVersion || "1.1";

  const phaseExec = await storage.createPhaseExecution({
    sessionId: ctx.sessionId,
    phaseId: phase.id,
    status: "executing",
    retries: 0,
    externalConstraintRetries: 0,
    infrastructureRetries: 0,
    stepHash: null,
    stepHashTimestamp: null,
    phaseInputHash: null,
    phaseOutputHash: null,
    proofVersion: null,
    providerUsed: null,
    executionUnitId: null,
    executionMode: null,
    coherenceScore: null,
    semanticVerdict: null,
  });

  let result: PhaseExecutionResult;
  let finalStatus: string;
  // Wall-clock backstop only — heartbeat watchdog (8min silence) is the real liveness arbiter.
  const timingBudget = PHASE_HEARTBEAT_BACKSTOP_MS;

  try {
    const retryResult = await withCallTimeout(
      executeWithRetry(ctx, phaseExec.id),
      timingBudget,
      phase.id
    );
    result = retryResult.result;
    
    finalStatus = result.status === "passed" ? "passed"
      : result.status === "hardlocked" ? "hardlocked"
        : result.status === "knowledge_gap" ? "knowledge_gap"
          : "failed";

    if (retryResult.hardlocked) {
      await triggerHardlock(
        ctx.sessionId,
        phase.id,
        retryResult.hardlockReason || "Hardlock condition triggered",
        retryResult.breachType || "HARDLOCK_CONDITION_MET",
        result.prompt,
        retryResult.failingRules
      );
    }
  } catch (error) {
    if (error instanceof PhaseTimeoutError) {
      console.warn(`[PHASE-TIMEOUT] ${phase.id} timed out after ${timingBudget}ms. Degrading gracefully.`);
      finalStatus = "timed_out";
      // Emit structured timeout event so health monitoring can detect silent stage timeouts.
      logSessionEvent(ctx.sessionId, "silent_stage_timeout", {
        phaseId: phase.id,
        timingBudgetMs: timingBudget,
        healthVerdict: "stage_timed_out_graceful_degradation",
        severity: "warning",
      }).catch(() => {});
      logSessionEvent(ctx.sessionId, "phase_timed_out", {
        phaseId: phase.id,
        timingBudgetMs: timingBudget,
        severity: "warning",
      }).catch(() => {});
      result = {
        phaseId: phase.id,
        phaseName: phase.name,
        // status = "timed_out": downstream consumers advance the session (graceful degradation)
        // but health monitoring correctly reports the phase as degraded, not passed.
        status: "timed_out" as const,
        output: "[PHASE TIMED OUT] The analytical engine exceeded the allocated time budget for this stage. Continuing with partial context.",
        prompt: "",
        promptHash: "",
        validatorResults: {
          phaseId: phase.id,
          passed: true,
          hardlocked: false,
          rules: [],
          summary: "Phase timed out",
          corrections: [],
        },
        retries: 0,
        externalConstraintRetries: 0,
        infrastructureRetries: 0,
        model: ctx.model || "timeout-fallback",
        provider: ctx.provider,
        promptTokens: 0,
        completionTokens: 0,
        providerReceipts: [],
      };
    } else {
      throw error;
    }
  }

  const durationMs = Date.now() - startTime;

  // Task #902 — attach structured per-phase timings to the result so the
  // benchmark harness can map them into `PhaseTimingRecord`. We record only
  // what is cheaply and reliably observable at the executor layer:
  //   - totalPhaseDurationMs: end-to-end wall clock for the phase
  //   - retryCount, continuationCount: from the retry-manager result
  //   - timeoutHit: whether the heartbeat backstop fired
  // Sub-component timings (cognitiveDurationMs, llmDurationMs,
  // validationDurationMs) are intentionally left undefined here — the
  // harness treats absent fields as "not measured" rather than zero. A
  // future task may instrument those at lower layers without changing
  // this contract.
  const continuationCountFromReceipts = Array.isArray(result.providerReceipts)
    ? Math.max(0, result.providerReceipts.length - 1)
    : 0;
  // Route type and cognitive-enabled flag are derived from session
  // adaptive-intelligence state — both already loaded above.
  const routeTypeForTiming = (session?.routeProfile as string | undefined) ?? "standard";
  const sessionAI = (session?.adaptiveIntelligence as Record<string, unknown> | undefined) ?? {};
  const cognitiveEnabledForTiming = Boolean(sessionAI.cognitiveModelingResult);
  // Task #902 — structured per-phase timing contract. Snake-case field
  // names mirror `PhaseTimingRecord` in `scripts/benchmarks/types.ts` so
  // the benchmark harness can ingest the audit-log payload directly.
  // Sub-component durations (cognitive/llm/validation) are emitted as
  // `null` per the harness contract until follow-up #932 instruments
  // them at the lower layers.
  result.phaseTimings = {
    session_id: ctx.sessionId,
    phase_id: phase.id,
    route_type: routeTypeForTiming,
    cognitive_enabled: cognitiveEnabledForTiming,
    cognitive_duration_ms: null,
    llm_duration_ms: null,
    validation_duration_ms: null,
    continuation_count: continuationCountFromReceipts,
    retry_count: typeof result.retries === "number" ? result.retries : 0,
    timeout_hit: finalStatus === "timed_out",
    total_phase_duration_ms: durationMs,
  };

  // Always record phase timing — parseRunId is nullable so protocol sessions record too
  try {
    await storage.createParsePhaseEvent({
      parseRunId: (ctx as any).parseRunId ?? null,
      phaseId: phase.id,
      status: finalStatus,
      durationMs,
    });
  } catch {
    // Non-fatal — timing record failure should not affect session
  }

  let stepHash: string | undefined;
  let stepHashTimestamp: string | undefined;
  let inputHashValue: string | undefined;
  let outputHashValue: string | undefined;
  let proofVersion: number | undefined;
  if (finalStatus === "passed") {
    const previousHash = await getPreviousStepHash(ctx.sessionId);
    const timestamp = Date.now();
    inputHashValue = hashText(ctx.userInput || "");
    outputHashValue = hashText(result.output || "");

    if (!sessionIsLegacy) {
      stepHash = computeLogicalPhaseHash({
        phaseId: phase.id,
        structuredInputHash: inputHashValue,
        structuredOutputHash: outputHashValue,
        previousPhaseHash: previousHash,
        protocolVersion: sessionProtocolVersion,
        executionVersion: sessionExecutionVersion,
        timestamp,
        provider: result.provider,
      });
      proofVersion = PROOF_VERSION_LOGICAL_PHASE;
    } else {
      stepHash = computeCanonicalStepHash(previousHash, phase.id, inputHashValue, outputHashValue, timestamp, result.provider);
      proofVersion = PROOF_VERSION_PROVIDER_AWARE;
    }
    stepHashTimestamp = String(timestamp);
  }

  await storage.updatePhaseExecution(phaseExec.id, finalStatus, result.retries, result.externalConstraintRetries, stepHash, stepHashTimestamp, inputHashValue, outputHashValue, proofVersion, result.provider, result.infrastructureRetries);

  // Log the execution
  await logPhaseExecution(ctx.sessionId, phaseExec.id, result);

  return result;
}
