import { callModel } from "./providers";
import type { ModelMessage, ProviderName } from "./providers";
import { applyScopeGovernor, MAX_STANDARD_PERSPECTIVES, type ScopeGovernorResult } from "./scope-governor";
import { logSessionEvent } from "./audit-logger";
import { OPENAI_MINI_MODEL, ANTHROPIC_DEFAULT_MODEL } from "./providers/model-defaults";

const LIGHTWEIGHT_MODELS: Record<ProviderName, string> = {
  openai: OPENAI_MINI_MODEL,
  // Task #2219 — centralized onto the canonical SSOT so this no longer diverges
  // from the model the Anthropic health probe validates.
  anthropic: ANTHROPIC_DEFAULT_MODEL,
  gemini: "gemini-2.5-flash",
};

export interface PerspectiveType {
  id: string;
  name: string;
  description: string;
  promptFrame: string;
}

const PERSPECTIVE_POOL: PerspectiveType[] = [
  { id: "casual_viewer", name: "Casual Viewer", description: "Everyday consumer with no specialized knowledge", promptFrame: "Analyze this content as a casual viewer encountering it for the first time, with no specialized knowledge. Focus on immediate impressions, emotional reactions, and surface-level engagement." },
  { id: "new_user", name: "New User", description: "First-time user of the platform or medium", promptFrame: "Analyze this content as someone completely new to this platform or medium. Focus on accessibility, onboarding friction, clarity of purpose, and initial trust signals." },
  { id: "artist_designer", name: "Artist/Designer", description: "Creative professional evaluating craft and aesthetics", promptFrame: "Analyze this content from the perspective of a professional artist or designer. Focus on composition, visual/textual craft, creative choices, originality, and aesthetic coherence." },
  { id: "marketer", name: "Marketer", description: "Marketing professional evaluating commercial potential", promptFrame: "Analyze this content as a marketing strategist. Focus on target audience alignment, conversion potential, brand positioning, competitive differentiation, and messaging effectiveness." },
  { id: "cultural_critic", name: "Cultural Critic", description: "Academic or cultural commentator analyzing social meaning", promptFrame: "Analyze this content as a cultural critic. Focus on cultural references, social commentary, representation, power dynamics, and broader cultural significance." },
  { id: "psychologist", name: "Psychologist", description: "Behavioral scientist analyzing emotional and cognitive impact", promptFrame: "Analyze this content from a psychological perspective. Focus on emotional triggers, cognitive biases leveraged, behavioral nudges, attachment patterns, and psychological safety." },
  { id: "platform_moderator", name: "Platform Moderator", description: "Content moderator evaluating policy compliance and safety", promptFrame: "Analyze this content as a platform content moderator. Focus on policy compliance, potential for harm, edge cases, community safety, and content classification." },
  { id: "skeptic", name: "Skeptic", description: "Critical thinker questioning claims and assumptions", promptFrame: "Analyze this content as a professional skeptic. Focus on unsupported claims, logical fallacies, missing evidence, potential manipulation, and what is being left unsaid." },
  { id: "reverse_engineer", name: "Reverse Engineer", description: "Technical analyst deconstructing methodology and structure", promptFrame: "Analyze this content as a reverse engineer. Focus on underlying structure, methodology patterns, decision architecture, technical implementation choices, and reproducibility." },
  { id: "adversarial_thinker", name: "Adversarial Thinker", description: "Red team analyst identifying vulnerabilities and exploits", promptFrame: "Analyze this content as an adversarial thinker performing a red-team assessment. Focus on potential exploits, misuse scenarios, vulnerability vectors, and defensive gaps." },
  { id: "accessibility_advocate", name: "Accessibility Advocate", description: "Expert evaluating inclusivity and barrier-free access", promptFrame: "Analyze this content from an accessibility perspective. Focus on barriers to access, inclusivity gaps, accommodations needed, and universal design principles." },
  { id: "legal_analyst", name: "Legal Analyst", description: "Legal professional evaluating compliance and liability", promptFrame: "Analyze this content from a legal perspective. Focus on potential liability, regulatory compliance, intellectual property concerns, and contractual implications." },
  { id: "educator", name: "Educator", description: "Teacher evaluating pedagogical value and clarity", promptFrame: "Analyze this content as an educator. Focus on learning outcomes, pedagogical structure, knowledge scaffolding, engagement for learners, and conceptual clarity." },
  { id: "ethicist", name: "Ethicist", description: "Ethics professional evaluating moral implications", promptFrame: "Analyze this content from an ethical standpoint. Focus on moral implications, stakeholder impact, fairness, transparency, consent, and potential for unintended consequences." },
  { id: "data_analyst", name: "Data Analyst", description: "Quantitative analyst evaluating evidence and metrics", promptFrame: "Analyze this content as a data analyst. Focus on quantitative claims, statistical validity, measurement methodology, data gaps, and evidence quality." },
  { id: "child_safety_expert", name: "Child Safety Expert", description: "Expert evaluating content safety for minors", promptFrame: "Analyze this content from a child safety perspective. Focus on age-appropriateness, potential risks to minors, safeguarding measures, and developmental impact." },
  { id: "competitor", name: "Competitor", description: "Rival evaluating strategic positioning", promptFrame: "Analyze this content as a direct competitor. Focus on competitive advantages, strategic weaknesses, market positioning gaps, and opportunities for disruption." },
  { id: "historian", name: "Historian", description: "Historian placing content in temporal and cultural context", promptFrame: "Analyze this content from a historical perspective. Focus on historical parallels, temporal context, evolution of the ideas presented, and precedents." },
];

const PERSPECTIVE_SELECTION_TIMEOUT_MS = 15000;
const PERSPECTIVE_GENERATION_TIMEOUT_MS = 30000;
const TOTAL_ANALYSIS_TIMEOUT_MS = 180000;

const COVERAGE_THRESHOLD = 0.75;
const DIMINISHING_RETURNS_THRESHOLD = 0.15;

export interface PerspectiveResult {
  perspectiveId: string;
  perspectiveName: string;
  analysis: string;
  noveltyScore: number;
  generatedAt: number;
}

export interface PerspectiveAnalysisResult {
  sessionId: number;
  perspectives: PerspectiveResult[];
  diagnostics: PerspectiveDiagnostics;
  scopeGovernor: ScopeGovernorResult;
  completedAt: number;
}

export interface PerspectiveDiagnostics {
  perspectivesUsed: number;
  perspectivesAvailable: string[];
  perspectivesSelected: string[];
  coverageThresholdMet: boolean;
  standardCapReached: boolean;
  additionalPerspectivesDetected: boolean;
  diminishingReturnsDetected: boolean;
  scopeGovernorActive: boolean;
  selectorDegradedMode: boolean;
  stopReason: string;
  executionTimeMs: number;
  flags: {
    SCOPE_GOVERNOR_ACTIVE: boolean;
    COVERAGE_THRESHOLD_MET: boolean;
    STANDARD_CAP_REACHED: boolean;
    ADDITIONAL_PERSPECTIVES_AVAILABLE: boolean;
    DIMINISHING_RETURNS_DETECTED: boolean;
  };
  capReachedMessage?: string;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((resolve) => setTimeout(() => resolve(fallback), timeoutMs)),
  ]);
}

interface SelectionResult {
  perspectives: PerspectiveType[];
  degradedMode: boolean;
}

async function selectPerspectives(input: string, provider: ProviderName, userApiKey?: string): Promise<SelectionResult> {
  const perspectiveList = PERSPECTIVE_POOL.map(p => `- ${p.id}: ${p.name}  -  ${p.description}`).join("\n");

  const messages: ModelMessage[] = [
    {
      role: "system",
      content: [
        "You are a perspective selection engine. Given content to analyze, select the most relevant perspectives from the available pool.",
        "Return ONLY a JSON array of perspective IDs, ordered by relevance (most relevant first).",
        "Select between 3 and 15 perspectives based on the content's complexity and nature.",
        "Do not select perspectives that would produce redundant analysis for this specific content.",
        "Return only the JSON array, no explanation.",
      ].join("\n"),
    },
    {
      role: "user",
      content: [
        "AVAILABLE PERSPECTIVES:",
        perspectiveList,
        "",
        "CONTENT TO ANALYZE:",
        input.slice(0, 3000),
        "",
        "Return a JSON array of perspective IDs to use, e.g. [\"casual_viewer\", \"marketer\", \"skeptic\"]",
      ].join("\n"),
    },
  ];

  const fallback: SelectionResult = { perspectives: PERSPECTIVE_POOL.slice(0, 5), degradedMode: true };

  try {
    const result = await withTimeout(
      callModel({
        provider,
        messages,
        model: LIGHTWEIGHT_MODELS[provider],
        maxTokens: 500,
        userApiKey,
      }),
      PERSPECTIVE_SELECTION_TIMEOUT_MS,
      null
    );

    if (!result) return fallback;

    const jsonMatch = result.output.match(/\[[\s\S]*?\]/);
    if (!jsonMatch) return fallback;

    const selectedIds: string[] = JSON.parse(jsonMatch[0]);
    const selected = selectedIds
      .map(id => PERSPECTIVE_POOL.find(p => p.id === id))
      .filter((p): p is PerspectiveType => p !== undefined);

    return selected.length >= 3 ? { perspectives: selected, degradedMode: false } : fallback;
  } catch (e) {
    console.warn("[perspective-engine] Perspective selection failed:", e);
    return fallback;
  }
}

async function generatePerspective(
  perspective: PerspectiveType,
  input: string,
  provider: ProviderName,
  userApiKey?: string
): Promise<string> {
  const messages: ModelMessage[] = [
    {
      role: "system",
      content: [
        "You are a structured content analyst operating from a specific viewpoint.",
        "Provide a focused, substantive analysis from the assigned perspective.",
        "Be specific, cite concrete elements from the content, and provide actionable insights.",
        "Keep your analysis between 150-400 words.",
        "Do not use closing or summary phrases.",
      ].join("\n"),
    },
    {
      role: "user",
      content: [
        `PERSPECTIVE: ${perspective.name}`,
        "",
        perspective.promptFrame,
        "",
        "CONTENT:",
        input.slice(0, 4000),
        "",
        "Provide your analysis now.",
      ].join("\n"),
    },
  ];

  try {
    const result = await withTimeout(
      callModel({
        provider,
        messages,
        model: LIGHTWEIGHT_MODELS[provider],
        maxTokens: 2000,
        userApiKey,
      }),
      PERSPECTIVE_GENERATION_TIMEOUT_MS,
      null
    );

    return result?.output ?? `[Analysis unavailable: timeout after ${PERSPECTIVE_GENERATION_TIMEOUT_MS / 1000}s]`;
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    return `[Analysis unavailable: ${errMsg}]`;
  }
}

function computeNoveltyScore(newAnalysis: string, existingAnalyses: string[]): number {
  if (existingAnalyses.length === 0) return 1.0;

  const newWords = new Set(newAnalysis.toLowerCase().split(/\s+/).filter(w => w.length > 4));
  const existingWords = new Set<string>();
  for (const analysis of existingAnalyses) {
    for (const word of analysis.toLowerCase().split(/\s+/).filter(w => w.length > 4)) {
      existingWords.add(word);
    }
  }

  if (newWords.size === 0) return 0;

  let uniqueCount = 0;
  Array.from(newWords).forEach(word => {
    if (!existingWords.has(word)) uniqueCount++;
  });

  return uniqueCount / newWords.size;
}

function computeCoverageScore(analyses: string[]): number {
  if (analyses.length === 0) return 0;

  const allWords = new Set<string>();
  for (const analysis of analyses) {
    for (const word of analysis.toLowerCase().split(/\s+/).filter(w => w.length > 4)) {
      allWords.add(word);
    }
  }

  const baselineWordCount = 50;
  const maxExpectedWords = 500;
  const coverage = Math.min(1.0, (allWords.size - baselineWordCount) / (maxExpectedWords - baselineWordCount));
  return Math.max(0, coverage);
}

export async function runMultiPerspectiveAnalysis(
  sessionId: number,
  input: string,
  provider: ProviderName = "openai",
  userApiKey?: string
): Promise<PerspectiveAnalysisResult> {
  const startTime = Date.now();
  const scopeGovernor = applyScopeGovernor(input);
  const normalizedInput = scopeGovernor.normalizedInput;

  await logSessionEvent(sessionId, "perspective_analysis_started", {
    scopeGovernorActive: scopeGovernor.scopeGovernorActive,
    unboundedPhraseDetected: scopeGovernor.unboundedPhraseDetected,
    maxPerspectives: scopeGovernor.maxPerspectives,
  });

  const selection = await selectPerspectives(normalizedInput, provider, userApiKey);
  const selectedPerspectives = selection.perspectives;
  const selectorDegradedMode = selection.degradedMode;
  const cappedPerspectives = selectedPerspectives.slice(0, MAX_STANDARD_PERSPECTIVES);

  const perspectives: PerspectiveResult[] = [];
  const existingAnalyses: string[] = [];
  let stopReason = "all_perspectives_generated";
  let diminishingReturnsDetected = false;
  let coverageThresholdMet = false;
  let consecutiveLowNovelty = 0;

  for (let i = 0; i < cappedPerspectives.length; i++) {
    const elapsed = Date.now() - startTime;
    if (elapsed > TOTAL_ANALYSIS_TIMEOUT_MS) {
      stopReason = "timeout_reached";
      break;
    }

    const perspective = cappedPerspectives[i];
    const analysis = await generatePerspective(perspective, normalizedInput, provider, userApiKey);
    const noveltyScore = computeNoveltyScore(analysis, existingAnalyses);

    perspectives.push({
      perspectiveId: perspective.id,
      perspectiveName: perspective.name,
      analysis,
      noveltyScore,
      generatedAt: Date.now(),
    });

    existingAnalyses.push(analysis);

    if (noveltyScore < DIMINISHING_RETURNS_THRESHOLD) {
      consecutiveLowNovelty++;
    } else {
      consecutiveLowNovelty = 0;
    }

    if (consecutiveLowNovelty >= 2 && perspectives.length >= 3) {
      diminishingReturnsDetected = true;
      stopReason = "diminishing_returns";
      break;
    }

    const coverage = computeCoverageScore(existingAnalyses);
    if (coverage >= COVERAGE_THRESHOLD && perspectives.length >= 3) {
      coverageThresholdMet = true;
      stopReason = "coverage_sufficient";
      break;
    }
  }

  const standardCapReached = perspectives.length >= MAX_STANDARD_PERSPECTIVES;
  if (standardCapReached && stopReason === "all_perspectives_generated") {
    stopReason = "standard_cap_reached";
  }

  const additionalPerspectivesDetected = cappedPerspectives.length > perspectives.length ||
    selectedPerspectives.length > cappedPerspectives.length;

  const executionTimeMs = Date.now() - startTime;

  const diagnostics: PerspectiveDiagnostics = {
    perspectivesUsed: perspectives.length,
    perspectivesAvailable: PERSPECTIVE_POOL.map(p => p.id),
    perspectivesSelected: cappedPerspectives.map(p => p.id),
    coverageThresholdMet,
    standardCapReached,
    additionalPerspectivesDetected,
    diminishingReturnsDetected,
    scopeGovernorActive: scopeGovernor.scopeGovernorActive,
    stopReason,
    executionTimeMs,
    selectorDegradedMode,
    flags: {
      SCOPE_GOVERNOR_ACTIVE: scopeGovernor.scopeGovernorActive,
      COVERAGE_THRESHOLD_MET: coverageThresholdMet,
      STANDARD_CAP_REACHED: standardCapReached,
      ADDITIONAL_PERSPECTIVES_AVAILABLE: additionalPerspectivesDetected,
      DIMINISHING_RETURNS_DETECTED: diminishingReturnsDetected,
    },
    capReachedMessage: standardCapReached && additionalPerspectivesDetected
      ? "Standard perspective cap reached. Additional perspectives available."
      : undefined,
  };

  const result: PerspectiveAnalysisResult = {
    sessionId,
    perspectives,
    diagnostics,
    scopeGovernor,
    completedAt: Date.now(),
  };

  await logSessionEvent(sessionId, "perspective_analysis_complete", {
    ...diagnostics,
    perspectiveNames: perspectives.map(p => p.perspectiveName),
  });

  return result;
}

export function getPerspectivePool(): PerspectiveType[] {
  return [...PERSPECTIVE_POOL];
}
