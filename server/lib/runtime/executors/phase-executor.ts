import type { PhaseDefinition, PhaseExecutionContext, PhaseExecutionResult, AnalysisTypeSelection } from "../types";
import type { ModelMessage, ContentBlock } from "../providers";
import { executeWithRetry } from "../retry-manager";
import { triggerHardlock } from "../hardlock-manager";
import { logPhaseExecution, logSessionEvent } from "../audit-logger";
import { storage } from "../../../storage";
import { getSpecializedSystemPrompt, getDomainContext, getDomainHeadings } from "../specialized-prompts";
import { detectAmbiguity, type AmbiguityDetectionResult } from "../ambiguity-detector";
import { buildFrdrSystemConstraint, buildFrdrUserConstraint } from "../frdr-prompt-injector";
import { createHash, randomUUID } from "crypto";
import { NON_DISCLOSURE_LAYER } from "../non-disclosure-layer";
import { resolveRouteProfilePrecedence } from "../phase-classification";
import {
  buildPhaseObjectiveContract,
  renderPhaseObjectiveContract,
} from "../phase-objective-contract";
import { unavailableCognitiveAssessment } from "../phase-applicability-contract";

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
import { computeCanonicalStepHash, computeCanonicalStepHashLegacy, computeLogicalPhaseHash, hashText, hashStructuredData, genesisHash, CURRENT_PROOF_VERSION, PROOF_VERSION_LOGICAL_PHASE, PROOF_VERSION_PROVIDER_AWARE } from "../proof/step-hash";
import { isCanonicalTerminalLockAbort } from "../session-execution-abort";
import { SessionExecutionFenceLostError, throwIfAbortRequested } from "../execution-generation-fence";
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
  // Task #2304: authoritative post-lock route-family signal. Takes precedence
  // over `routeProfile` (legacy, may be stale post-lock) when present. Callers
  // that do not yet thread this through leave it `undefined`, in which case
  // behavior is unchanged (falls back to the pre-existing `routeProfile` check).
  lockedRouteFamily?: string | null,
): ModelMessage[] {
  const ambiguityResult = detectAmbiguity(userInput);
  let systemPrompt = buildSystemPrompt(phase, analysisType, ambiguityResult, userInput, routeProfile, lockedRouteFamily);
  const objectiveContract = renderPhaseObjectiveContract(
    buildPhaseObjectiveContract(phase, userInput, null),
  );
  // Keep the objective contract ahead of the non-disclosure layer in every
  // route-specific prompt without duplicating the specialized prompt catalog.
  const nonDisclosureSuffix = `\n${NON_DISCLOSURE_LAYER}`;
  systemPrompt = systemPrompt.includes(nonDisclosureSuffix)
    ? systemPrompt.replace(nonDisclosureSuffix, `\n${objectiveContract}${nonDisclosureSuffix}`)
    : `${systemPrompt}\n\n${objectiveContract}`;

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

// Task #1371: per-phase system prompts for decision_ethics_tradeoff route.
// Phase 9 (Final Synthesis) is the contract-critical phase; it must emit the
// full two-layer output with all required headings. Phases 1–8 build the
// analytical substrate. Phase 10 classifies confidence and truth dimensions.
const ETHICS_PHASE_SYSTEM_PROMPTS: Record<string, string> = {
  ethics_phase_1: [
    "You are an ethics constraint analysis engine.",
    "",
    "TASK: Capture all stated constraints, boundary conditions, and limiting factors in the ethical scenario.",
    "- Enumerate every explicit constraint mentioned in the input.",
    "- Identify implied boundary conditions (factual, legal, social, relational).",
    "- Lock these constraints as fixed inputs to the ethical analysis — do not argue with them.",
    "- Label each constraint as hard (immovable) or soft (negotiable with justification).",
    "- Produce fully-developed output. Do not compress or abbreviate.",
  ].join("\n"),

  ethics_phase_2: [
    "You are a stakeholder harm analysis engine.",
    "",
    "TASK: Map all affected stakeholders and enumerate the full harm surface.",
    "- Identify every party directly or indirectly affected by the scenario.",
    "- For each stakeholder: who they are, how they are affected, and to what degree.",
    "- Categorize harms as physical, psychological, social, economic, or reputational.",
    "- Note which harms are reversible vs irreversible.",
    "- Produce fully-developed output. Do not compress or abbreviate.",
  ].join("\n"),

  ethics_phase_3: [
    "You are a decision criteria extraction engine.",
    "",
    "TASK: Extract the explicit criteria against which the ethical decision should be evaluated.",
    "- Identify the core question(s) requiring ethical judgment.",
    "- Extract criteria by which a good or bad outcome is defined.",
    "- Distinguish factual criteria from value-based criteria.",
    "- Note any criteria that are contested or culturally variable.",
    "- Produce fully-developed output. Do not compress or abbreviate.",
  ].join("\n"),

  ethics_phase_4: [
    "You are an ethical framework comparison engine.",
    "",
    "TASK: Apply at least 2 distinct ethical frameworks and show where they diverge.",
    "- Apply utilitarian analysis: what outcome maximizes well-being across all affected parties?",
    "- Apply deontological analysis: what duties, rights, or rules apply regardless of outcomes?",
    "- Apply at least one additional framework (virtue ethics, care ethics, contractualism, or similar).",
    "- Show explicitly where frameworks agree and where they produce different verdicts.",
    "- Produce fully-developed output. Do not compress or abbreviate.",
  ].join("\n"),

  ethics_phase_5: [
    "You are an ethical uncertainty analysis engine.",
    "",
    "TASK: Decompose at least 2 concrete, materially relevant uncertainties that affect the analysis.",
    "- For each uncertainty: state what is unknown, why it matters ethically, and what each resolution implies.",
    "- Distinguish empirical uncertainties (facts) from normative uncertainties (values).",
    "- Note which uncertainties can be reduced vs which are irreducible.",
    "- Produce fully-developed output. Do not compress or abbreviate.",
  ].join("\n"),

  ethics_phase_6: [
    "You are a reversal threshold mapping engine.",
    "",
    "TASK: Map the concrete conditions that would reverse or materially change the ethical recommendation.",
    "- For each key assumption, state the reversal condition: if X were true instead, the verdict would shift to Y.",
    "- Provide at least 1 concrete reversal condition tied to prior uncertainties or assumptions.",
    "- Be specific — vague conditions such as 'if circumstances changed' are not acceptable.",
    "- Note which reversal conditions are more vs less plausible.",
    "- Produce fully-developed output. Do not compress or abbreviate.",
  ].join("\n"),

  ethics_phase_7: [
    "You are a recommendation construction engine.",
    "",
    "TASK: Build a conditional (not absolute) recommendation with explicit normative priority and moral assumptions stated.",
    "- State a recommendation that is explicitly conditional on the key assumptions holding.",
    "- Make clear what normative priority you are applying (e.g., harm prevention takes precedence over autonomy).",
    "- State the moral assumption underlying the recommendation.",
    "- Do NOT issue an absolute recommendation — all recommendations must be conditional on stated premises.",
    "- Produce fully-developed output. Do not compress or abbreviate.",
  ].join("\n"),

  ethics_phase_8: [
    "You are a counterargument challenge engine.",
    "",
    "TASK: Challenge the recommendation with the strongest available counterarguments.",
    "- Identify the strongest objections to the recommendation from the prior analysis.",
    "- Address each objection explicitly — do not dismiss without engagement.",
    "- Acknowledge which objections succeed in limiting or qualifying the recommendation.",
    "- Update the recommendation if any counterargument reveals a genuine flaw.",
    "- Produce fully-developed output. Do not compress or abbreviate.",
  ].join("\n"),

  ethics_phase_9: [
    "You are a final synthesis engine for ethical analysis.",
    "",
    "TASK: Synthesize all prior phases into the two-layer output contract below.",
    "You must produce EXACTLY these 10 sections in this order, each fully developed:",
    "",
    "## Bottom Line",
    "(2–4 sentences: the core answer in plain language. No jargon. State what the analysis concludes.)",
    "",
    "## What Actually Matters",
    "(The 2–3 ethical considerations that are genuinely decisive. Only what drives the verdict.)",
    "",
    "## Where This Gets Unstable",
    "(The 1–3 conditions or assumptions where the analysis breaks down or reverses. Concrete, not vague.)",
    "",
    "## When the Answer Changes",
    "(Specific triggers that would warrant a different conclusion. Not generic uncertainty.)",
    "",
    "## Decision Procedure",
    "(How the decision was reasoned through: frameworks applied, in what order, with what priority weighting.)",
    "",
    "## Competing Principles",
    "(At least 2 ethical frameworks with their conclusions. Show where they agree and where they diverge.)",
    "",
    "## Uncertainties",
    "(At least 2 concrete uncertainties. Each with: what is unknown, why it matters, what each resolution implies.)",
    "",
    "## Moral Assumptions",
    "(At least 1 normative priority made explicit: what value or duty is treated as non-negotiable and why.)",
    "",
    "## Recommendation",
    "(Conditional, not absolute. Explicitly states the premises it depends on.)",
    "",
    "## Conditions That Would Reverse the Recommendation",
    "(At least 1 concrete trigger. Specific condition that would warrant a materially different conclusion.)",
    "",
    "ENFORCEMENT: All 10 headings must appear. Each section must be fully developed. Do not compress.",
  ].join("\n"),

  ethics_phase_10: [
    "You are a truth and confidence classification engine.",
    "",
    "TASK: Classify the confidence and truth dimensions of the ethical analysis.",
    "- Assess the epistemic confidence level: how certain is the recommendation? (high/medium/low with justification)",
    "- Classify the type of ethical question: empirical, normative, or mixed.",
    "- Identify the primary uncertainty class that most limits confidence.",
    "- Note any claims presented with more certainty than is warranted.",
    "- Produce a final truth dimension assessment: what can be stated with high confidence vs what requires ongoing judgment.",
    "- Produce fully-developed output. Do not compress or abbreviate.",
  ].join("\n"),
};

function buildEthicsSystemPrompt(phase: PhaseDefinition): string {
  const instruction = ETHICS_PHASE_SYSTEM_PROMPTS[phase.id]
    ?? `You are an ethical analysis engine working on phase: ${phase.name}.\n\n${phase.description}\n\nProduce fully-developed output. Do not compress or abbreviate.`;
  return [
    instruction,
    "",
    "ENFORCEMENT RULES:",
    "- Do not reference internal system architecture, phase names, or protocol names in your output.",
    "- Do not issue conclusions as absolute or final — maintain epistemic humility.",
    "- Produce complete, fully-developed output for every section.",
    "- Do not compress, abbreviate, or skip any required section.",
  ].join("\n");
}

function buildSystemPrompt(
  phase: PhaseDefinition,
  analysisType?: AnalysisTypeSelection,
  ambiguityResult?: AmbiguityDetectionResult,
  userInput?: string,
  routeProfile?: string,
  // Task #2304: authoritative post-lock route-family signal — see buildPhasePrompt.
  lockedRouteFamily?: string | null,
): string {
  // Task #2304: lockedRouteFamily is authoritative when present; only fall back
  // to the legacy routeProfile signal when it is absent.
  // Task #2318: routed through the canonical, scanner-visible precedence
  // resolver instead of an inline ternary so this guard is structurally
  // verifiable rather than resting on a human-attested exception note.
  const effectiveRouteProfile = resolveRouteProfilePrecedence(lockedRouteFamily, routeProfile);
  if (effectiveRouteProfile === "decision_override") {
    return buildDecisionOverrideSystemPrompt(phase) + "\n" + NON_DISCLOSURE_LAYER;
  }

  if (effectiveRouteProfile === "decision_ethics_tradeoff") {
    const ethicsPrompt = buildEthicsSystemPrompt(phase);
    if (ambiguityResult?.detected) {
      return ethicsPrompt + "\n" + buildFrdrSystemConstraint(ambiguityResult) + "\n" + NON_DISCLOSURE_LAYER;
    }
    return ethicsPrompt + "\n" + NON_DISCLOSURE_LAYER;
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
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";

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

  const _phaseAttemptId = randomUUID();
  const _executionRunId = randomUUID();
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
    phaseAttemptId: _phaseAttemptId,
    executionRunId: _executionRunId,
    attemptOrdinal: 1,
    supersededByAttemptId: null,
    terminalAttemptStatus: null,
  }, ctx.capturedGeneration);

  let result: PhaseExecutionResult;
  let finalStatus: string;
  // Wall-clock backstop only — heartbeat watchdog (8min silence) is the real liveness arbiter.
  const timingBudget = PHASE_HEARTBEAT_BACKSTOP_MS;
  // Task #2699 — sub-component timing accumulator passed by reference into
  // executeWithRetry so each segment (LLM generation, validation, retry
  // backoff) is captured at the right layer without threading through return
  // types. Values remain zero on hard timeout or if no attempt is made.
  const _timingAcc = { llmMs: 0, validationMs: 0, backoffMs: 0, queueWaitMs: 0 };

  try {
    // Task #2345 — withCallTimeout now requires a lazy factory so the abort
    // signal is created before the call starts.  This backstop wraps the
    // ENTIRE retry loop (executeWithRetry), not a single provider dispatch,
    // so no composed signal is threaded here — signal cancellation is handled
    // at the individual callModel() sites inside executeWithRetry.
    const retryResult = await withCallTimeout(
      signal => executeWithRetry({ ...ctx, signal }, phaseExec.id, _timingAcc),
      timingBudget,
      phase.id,
      ctx.signal,
    );
    result = retryResult.result;
    result.phaseExecutionId = phaseExec.id;
    result.phaseAttemptId = _phaseAttemptId;
    result.attemptOrdinal = phaseExec.attemptOrdinal ?? undefined;
    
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
      }).catch((err: unknown) => console.warn('[PHASE-EXECUTOR] non-fatal operation failed:', err instanceof Error ? err.message : String(err)));
      logSessionEvent(ctx.sessionId, "phase_timed_out", {
        phaseId: phase.id,
        timingBudgetMs: timingBudget,
        severity: "warning",
      }).catch((err: unknown) => console.warn('[PHASE-EXECUTOR] non-fatal operation failed:', err instanceof Error ? err.message : String(err)));
      logSessionEvent(ctx.sessionId, "phase_timeout", {
        phaseId: phase.id,
        timeoutMs: timingBudget,
        elapsed: timingBudget,
      }).catch((err: unknown) => console.warn('[PHASE-EXECUTOR] non-fatal operation failed:', err instanceof Error ? err.message : String(err)));
      logSessionEvent(ctx.sessionId, "phase_cognitive_assessment_unavailable", {
        phaseId: phase.id,
        reasonCode: "PHASE_TIMEOUT",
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
        cognitiveAssessment: unavailableCognitiveAssessment("PHASE_TIMEOUT"),
      };
    } else {
      throw error;
    }
  }

  // Both the normal and timeout branches use the exact fenced execution row
  // created above; this identity is required for disposition persistence.
  result.phaseExecutionId = phaseExec.id;
  result.phaseAttemptId = _phaseAttemptId;
  result.attemptOrdinal = phaseExec.attemptOrdinal ?? undefined;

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
  const sessionAI = (session?.adaptiveIntelligence as AdaptiveIntelligenceShape | undefined) ?? {};
  const cognitiveEnabledForTiming = Boolean(sessionAI.cognitiveModelingResult);
  // Task #902/#2699 — structured per-phase timing contract.  The four
  // instrumented execution segments are always numeric: zero means the segment
  // did not occur.  This is materially different from "not measured" and keeps
  // fresh-runtime observability machine-verifiable without null coercion.
  let _llmDurationMs = Math.max(0, Math.round(_timingAcc.llmMs));
  const _validationDurationMs = Math.max(0, Math.round(_timingAcc.validationMs));
  const _queueWaitMs = Math.max(0, Math.round(_timingAcc.queueWaitMs));
  const _retryBackoffMs = Math.max(0, Math.round(_timingAcc.backoffMs));
  const _segmentSum = _llmDurationMs + _validationDurationMs + _queueWaitMs + _retryBackoffMs;
  if (_segmentSum > durationMs) {
    // Date.now() measurements at nested layers can differ by a millisecond at
    // clock boundaries.  Remove only that overlap from generation time so the
    // persisted invariant remains: sum(segments) <= total wall-clock duration.
    _llmDurationMs = Math.max(0, _llmDurationMs - (_segmentSum - durationMs));
  }
  result.phaseTimings = {
    session_id: ctx.sessionId,
    phase_id: phase.id,
    route_type: routeTypeForTiming,
    cognitive_enabled: cognitiveEnabledForTiming,
    cognitive_duration_ms: null,
    llm_duration_ms: _llmDurationMs,
    validation_duration_ms: _validationDurationMs,
    queue_wait_ms: _queueWaitMs,
    retry_backoff_ms: _retryBackoffMs,
    continuation_count: continuationCountFromReceipts,
    retry_count: typeof result.retries === "number" ? result.retries : 0,
    timeout_hit: finalStatus === "timed_out",
    total_phase_duration_ms: durationMs,
  };

  // Always record phase timing — parseRunId is nullable so protocol sessions record too
  try {
    await storage.createParsePhaseEvent({
      parseRunId: ctx.parseRunId ?? null,
      phaseId: phase.id,
      status: finalStatus,
      durationMs,
    });
  } catch (err: unknown) {
    console.warn('[PHASE-EXECUTOR] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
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
      proofVersion = CURRENT_PROOF_VERSION;
    } else {
      // Legacy sessions (no protocolVersion/executionVersion): use timestamp-inclusive
      // hash so the proofVersion stamp (v3) and the hash algorithm stay consistent.
      stepHash = computeCanonicalStepHashLegacy(previousHash, phase.id, inputHashValue, outputHashValue, timestamp, result.provider);
      proofVersion = CURRENT_PROOF_VERSION;
    }
    stepHashTimestamp = String(timestamp);
  }

  throwIfAbortRequested(ctx.signal, `phase-executor.before-persist:${phase.id}`);
  await storage.updatePhaseExecution(
    phaseExec.id,
    finalStatus,
    result.retries,
    result.externalConstraintRetries,
    stepHash,
    stepHashTimestamp,
    inputHashValue,
    outputHashValue,
    proofVersion,
    result.provider,
    result.infrastructureRetries,
    undefined,
    undefined,
    undefined,
    ctx.capturedGeneration,
  );
  throwIfAbortRequested(ctx.signal, `phase-executor.after-persist:${phase.id}`);

  // Task #2768 — If the session execution was aborted by a cross-process
  // canonical terminal lock (another instance won the lock and terminated this
  // session while this LLM call was still in flight), the phase may have
  // completed its model call just after the between-group abort check in
  // retry-manager.ts. The result is harmless for correctness because
  // createAuditLogIfGenerationMatches guards against stale writes, but it
  // produces noisy phase_passed audit rows in admin diagnostics. Suppress
  // the write when the abort was triggered by a lock-detection; the winning
  // process will write its own clean phase_passed rows.
  if (
    result.status === "passed" &&
    ctx.signal?.aborted &&
    isCanonicalTerminalLockAbort(ctx.signal.reason)
  ) {
    console.warn(
      `[PHASE-EXECUTOR] Session ${ctx.sessionId}: phase ${result.phaseId} completed after ` +
      `cross-process terminal lock — suppressing phase_passed audit write (noise reduction)`,
    );
    return result;
  }

  // Task #2359 (rev): capturedGeneration is now threaded directly into
  // logPhaseExecution. For phase_passed writes logPhaseExecution uses
  // createAuditLogIfGenerationMatches — a single atomic CTE INSERT that
  // checks route_execution_generation in the same SQL statement, eliminating
  // the previous TOCTOU-prone separate read-then-write. If the generation no
  // longer matches, logPhaseExecution emits stale_generation_result_discarded
  // and returns without writing a phase_passed row, leaving the new-generation
  // route with a clean prerequisite-satisfaction slate.
  const phaseAuditWritten = await logPhaseExecution(
    ctx.sessionId,
    phaseExec.id,
    result,
    ctx.capturedGeneration,
    _phaseAttemptId,
    _executionRunId,
    1,
    undefined,
    ctx.executionPlanId,
    ctx.executionPlanRevision,
  );
  if (!phaseAuditWritten && ctx.capturedGeneration !== undefined) {
    throw new SessionExecutionFenceLostError(
      ctx.sessionId,
      ctx.capturedGeneration,
      `phase-executor.phase-audit:${phase.id}`,
    );
  }
  throwIfAbortRequested(ctx.signal, `phase-executor.after-audit:${phase.id}`);

  // Touch lastPhaseCompletedAt on every phase pass so the watchdog's stall
  // detector sees a live session throughout execution — not just during
  // synthesis/finalization where the existing touch calls live.
  if (result.status === "passed") {
    if (ctx.capturedGeneration !== undefined) {
      const touched = await storage.touchLastPhaseCompletedIfGenerationMatches(
        ctx.sessionId,
        ctx.capturedGeneration,
      );
      if (!touched) {
        throw new SessionExecutionFenceLostError(
          ctx.sessionId,
          ctx.capturedGeneration,
          `phase-executor.last-phase-touch:${phase.id}`,
        );
      }
    } else {
      await storage.touchLastPhaseCompleted(ctx.sessionId);
    }
  }

  return result;
}
