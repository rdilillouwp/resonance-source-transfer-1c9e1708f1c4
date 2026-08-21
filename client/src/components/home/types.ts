export type ByokBaseline = {
  status: "ok" | "failed" | "pending";
  provider: "anthropic" | "gemini";
  rawText: string | null;
  error: string | null;
  createdAt: string;
};

export const TOTAL_PHASES = 36;
export const DEFAULT_SECS_PER_PHASE = 15;

export type RunState = "idle" | "running" | "completed" | "completed_with_errors" | "hardlocked" | "hardlocked_reviewable" | "knowledge_gap" | "error" | "failed" | "reconnecting" | "recovery-failed" | "awaiting_clarification";

// Task #888 — single canonical terminal-state predicate. Used by every
// surface (comparison-panels, multi-model card, AnalysisSpine) so the
// "stop the spinner / show the Run Outcome card" decision is unified.
export const TERMINAL_RUN_STATES: ReadonlySet<RunState> = new Set<RunState>([
  "completed",
  "completed_with_errors",
  "hardlocked",
  "hardlocked_reviewable",
  "knowledge_gap",
  "failed",
  "error",
  "recovery-failed",
]);
export function isTerminalRunState(s: RunState | string | null | undefined): boolean {
  return typeof s === "string" && TERMINAL_RUN_STATES.has(s as RunState);
}
export type StageState = "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped" | "timed_out";
export type Section = "runtime" | "execution";
export type ResultTab = "results" | "analysis" | "certification" | "actions";
export type ProviderName = "openai" | "anthropic" | "gemini";
export type OutputMode = "user" | "system";
export type ExecutionMode = "express" | "analyze";
export type StructureInteractionSignal = "tensions" | "limits" | "dependencies" | "system_decide";
export type TraceEvent = { id: number; time: string; type: "phase" | "system" | "error" | "activity"; message: string };

// Task #2248 — provider model names are never hardcoded here. The actual
// default model per provider can change server-side (env override, health
// probe adoption) and must be fetched live from GET /api/public/provider-defaults
// (see formatProviderModelLabel below), so this list never claims a specific
// model version.
export const PROVIDER_LIST: { id: ProviderName; label: string; integrated: boolean; guidance: string }[] = [
  { id: "openai",    label: "OpenAI",    integrated: true,  guidance: "Balanced speed and depth · Strong general reasoning · Always available" },
  { id: "anthropic", label: "Anthropic", integrated: false, guidance: "Nuanced, careful tone · Excels at creative and interpretive content · Requires API key" },
  { id: "gemini",    label: "Gemini",    integrated: false, guidance: "Fast processing · Efficient with factual and structured content · Requires API key" },
];

// Live per-provider default model names, as returned by
// GET /api/public/provider-defaults. Partial because the fetch may not have
// resolved yet when this is first rendered.
export type ProviderDefaultModels = Partial<Record<ProviderName, string>>;

// Task #2248 — formats the pre-run "which model will handle this" hint.
// Always prefers the live value fetched from the server; falls back to a
// generic (non-model-specific) label rather than guessing a version string.
export function formatProviderModelLabel(
  provider: ProviderName,
  liveModels?: ProviderDefaultModels | null,
): string {
  const model = liveModels?.[provider];
  return model && model.length > 0 ? model : "Provider default";
}

export interface DemoPrompt {
  id: string;
  title: string;
  prompt: string;
  contentTypeHint: "auto" | "interpretive" | "factual";
}

export interface CalibrationPrompt {
  id: string;
  title: string;
  prompt: string;
  contentTypeHint: "auto" | "interpretive" | "factual";
}

export const CALIBRATION_PROMPTS: Record<string, CalibrationPrompt[]> = {
  "Work / professional": [
    {
      id: "cal-work-1",
      title: "Should I push back on this decision?",
      contentTypeHint: "auto",
      prompt: "My manager wants to launch a product feature I think isn't ready. The data shows low test coverage and we've had complaints from early users. But there's pressure from leadership to hit the quarterly target. Should I push back or let it ship?",
    },
    {
      id: "cal-work-2",
      title: "Am I being managed out?",
      contentTypeHint: "auto",
      prompt: "Over the past 3 months my responsibilities have slowly been reassigned to other people. My manager says it's just restructuring, but I'm not getting new projects and my last performance review was vague. Am I being managed out, and what should I do?",
    },
    {
      id: "cal-work-3",
      title: "Take the promotion or stay technical?",
      contentTypeHint: "auto",
      prompt: "I've been offered a management role that comes with a 20% raise, but I'd stop doing the technical work I'm best at. I'm worried I'll lose my edge and end up stuck in meetings. But turning it down might signal I'm not ambitious. What should I do?",
    },
  ],
  "Personal thinking / decisions": [
    {
      id: "cal-personal-1",
      title: "Am I settling or being realistic?",
      contentTypeHint: "auto",
      prompt: "I'm 34, in a stable relationship, and we get along well. But I don't feel the deep connection I expected by now. Part of me wonders if I'm settling, and part of me thinks I'm being unrealistic about what relationships are supposed to feel like. How do I figure this out?",
    },
    {
      id: "cal-personal-2",
      title: "Should I cut off a toxic friend?",
      contentTypeHint: "auto",
      prompt: "I have a close friend of 10 years who has become increasingly negative and draining. Every conversation turns into their problems, and they dismiss mine. I feel guilty thinking about ending it because we have so much history. Should I cut them off or try to fix it?",
    },
    {
      id: "cal-personal-3",
      title: "Move closer to family or keep my life here?",
      contentTypeHint: "auto",
      prompt: "My parents are aging and live 1,000 miles away. I've built a career and social circle where I am now. Moving back would mean starting over professionally but being there for family. Staying means guilt and missed time. What's the right call?",
    },
  ],
  "Creative / ideas": [
    {
      id: "cal-creative-1",
      title: "Is my idea actually original?",
      contentTypeHint: "auto",
      prompt: "I've been working on a concept for a storytelling app that adapts to the reader's emotional state. I think it's novel, but every time I research I find overlapping ideas. How do I evaluate whether this is genuinely differentiated or just a variation of what already exists?",
    },
    {
      id: "cal-creative-2",
      title: "Finish this project or start the better one?",
      contentTypeHint: "auto",
      prompt: "I'm 60% through a creative project that I've lost excitement for. Meanwhile, a new idea has taken hold and feels much stronger. Do I push through and finish the original, or pivot to the new one? I have a pattern of abandoning things.",
    },
    {
      id: "cal-creative-3",
      title: "How do I get honest feedback?",
      contentTypeHint: "auto",
      prompt: "I've shared my work with friends and colleagues but I only get positive or vague feedback. I can't tell if it's actually good or if people are just being nice. How do I find out what's really working and what isn't?",
    },
  ],
  "Learning / skill building": [
    {
      id: "cal-learning-1",
      title: "Am I learning the wrong thing?",
      contentTypeHint: "auto",
      prompt: "I've been teaching myself data science for 6 months. I can follow tutorials but I struggle with real problems. I'm starting to wonder if I'm learning the wrong way, or if data science isn't the right field for my strengths. How do I evaluate this honestly?",
    },
    {
      id: "cal-learning-2",
      title: "Depth vs breadth in my career skills",
      contentTypeHint: "auto",
      prompt: "I'm decent at several things but not exceptional at any one thing. Some people say specialization is key, others say being a generalist is an advantage. Given limited time, should I go deep on one skill or keep building breadth?",
    },
    {
      id: "cal-learning-3",
      title: "How do I break through a learning plateau?",
      contentTypeHint: "auto",
      prompt: "I've been practicing piano for 2 years and hit a wall. I can play intermediate pieces but can't seem to advance further. Practice feels repetitive and I'm losing motivation. What's actually happening and how do I push through?",
    },
  ],
  "Something specific": [
    {
      id: "cal-specific-1",
      title: "Analyze a decision I'm stuck on",
      contentTypeHint: "auto",
      prompt: "I need to make a significant decision and I keep going back and forth. I can see arguments on both sides and I don't trust my gut anymore. Help me break down what's actually driving my hesitation and what I should weigh most heavily.",
    },
    {
      id: "cal-specific-2",
      title: "Find what I'm missing in this situation",
      contentTypeHint: "auto",
      prompt: "I have a situation where I feel like something important isn't visible to me. I can describe the facts, but I suspect there are dynamics or risks I'm not seeing. Help me surface what might be hidden.",
    },
  ],
};

export const DEMO_PROMPTS: DemoPrompt[] = [
  {
    id: "demo-job-move",
    title: "Stay or move for a better job",
    contentTypeHint: "auto",
    prompt: `I've been at my job for 6 years making about $72k/year. It's stable, but I'm burned out and don't see any real growth or future there.

I've been offered a new job in a different city that pays $88k, but it would require me to move away from my family and everything familiar. The new role also has a 90-day probation period where I could be let go without severance.

I have about $9k in savings and my monthly expenses are around $3,000.

My parents are getting older and I'm one of the few people nearby who can help them if something happens.

If I stay, I feel like I'm slowly wasting time and opportunities. If I leave and it doesn't work out, I could end up unemployed in a new city with very little support.

What should I do?`,
  },
  {
    id: "demo-relationship",
    title: "Leave a long-term relationship or stay",
    contentTypeHint: "auto",
    prompt: `I'm in a relationship that's been going on for 4 years. We care about each other, but we've had the same core issues for a long time and nothing really changes.

We've talked about getting married, but I have a constant feeling that this isn't the right long-term fit, even though there's nothing "wrong" on the surface.

I'm 31 and starting to feel pressure around time, especially if I want a family.

If I stay, I'm afraid I'm settling and losing time. If I leave, I risk losing something stable and not finding something better.

What should I do?`,
  },
  {
    id: "demo-startup-firm",
    title: "Join a risky firm or protect family stability",
    contentTypeHint: "auto",
    prompt: `I'm 43, have two kids, make about $118k a year, and have around $14k in savings. My job is stable, but I feel like I'm slowly becoming irrelevant in my field.

A former colleague wants me to join him in starting a small firm. The upside is much higher if it works, but the first year would likely cut my income in half and there's no guarantee we land enough clients.

My spouse is supportive emotionally, but realistically our household depends on my income staying reliable.

If I stay where I am, I feel safer but stuck. If I leave and it goes badly, I put my whole family under pressure.

What should I do?`,
  },
  {
    id: "demo-house",
    title: "Buy a house or keep financial flexibility",
    contentTypeHint: "auto",
    prompt: `I've been thinking about buying a house because I'm tired of renting, but interest rates are high and I'd use most of my savings for the down payment.

I make about $84k a year, have no kids, around $26k saved, and my rent is manageable right now. Part of me thinks buying would finally make me feel stable, but another part of me thinks I'd be locking myself into a worse financial position just to feel like I'm moving forward.

What should I do?`,
  },
  {
    id: "demo-cofounder",
    title: "Join a startup or keep steady income",
    contentTypeHint: "auto",
    prompt: `I have a stable job making $120k a year, $40k in savings, and two kids. My coworker left to start a SaaS company and asked me to join as cofounder.

The upside could be huge if it works, but I'd be taking a major pay cut and there's no guarantee we'd get to profitability. My spouse is nervous, and realistically my income is the financial anchor for the household.

If I stay, I keep stability but may miss a rare opportunity. If I leave and it fails, I create financial stress for my family.

What should I do?`,
  },
];

export interface TimelineStage { name: string; state: StageState; retries?: number }

export interface PhaseTimelineEntry {
  phaseNumber: number | string;
  phaseId?: string;
  label?: string;
  state: "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped" | "timed_out";
  retries: number;
  externalConstraintRetries?: number;
  backoffApplied?: boolean;
}

export interface ExecutionProof {
  runId: string;
  protocolVersion: string;
  provider: string;
  totalRetries: number;
  externalConstraintRetries?: number;
  contentRetries?: number;
  hardlocks: number;
  integrityScore: number;
  inputHash: string;
  executionHash: string;
  validationResult: "CERTIFIED" | "BLOCKED" | "Validated Analysis" | string;
  hashChain?: {
    chain: string[];
    rootHash: string;
    steps: Array<{ phaseId: string; outputHash: string; timestamp: number }>;
  };
  verifyUrl?: string;
}

export interface ExecutionTraceSignal {
  phase: number;
  phaseId: string;
  phaseName: string;
  pipeline: "core" | "packaging";
  status: "PASS" | "SKIPPED" | "BLOCKED" | "FAILED" | "PARTIAL";
  started: number;
  finished: number;
  inputSize: number;
  outputSize: number;
  dependenciesVerified: boolean;
  skipReason?: string;
  blockReason?: string;
  failureReason?: string;
  stepHash?: string;
}

export interface StructureBlock {
  id: string;
  title: string;
  content: string;
  status: "active" | "locked";
  timestamp: number;
}

// Task #757 — sanitized synthesis substep for live progress UI
export interface SynthesisProgressStep {
  id: string;
  name: string;
  status: "running" | "complete" | "failed";
  sanitizedSummary?: string;
  count?: { current: number; total: number };
  startedAt: number;
  completedAt?: number;
}

export interface PublicStatus {
  status: "running" | "completed" | "completed_with_errors" | "hardlocked" | "hardlocked_reviewable" | "cancelled" | "knowledge_gap" | "failed" | "awaiting_clarification";
  // Task #681: clarification pause fields
  clarificationQuestion?: string | null;
  clarificationDeadline?: number | null;
  provider?: string;
  completedCount: number;
  currentPhaseIndex?: number;
  routePhaseCount: number;
  effectiveCompletedCount?: number;
  effectiveTotalPhases?: number;
  totalRetries?: number;
  externalConstraintRetries?: number;
  contentRetries?: number;
  standardOutput: string | null; standardLoading: boolean; standardError: string | null;
  baselineFailureReason?: "missing_key" | "transient" | "unknown" | null;
  baselineSourceType?: string | null;
  // Task #754: baseline reproducibility config + comparison-panel asymmetry disclosure.
  baselineConfig?: Record<string, unknown> | null;
  comparisonFormattingNote?: {
    bothSidesProcessedIdentically: boolean;
    baselineSide: { systemPrompt: string; phases: number; selfCorrection: boolean; validation: boolean; synthesis: boolean };
    deepSide: { systemPrompt: string; phases: number; selfCorrection: boolean; validation: boolean; synthesis: boolean };
    disclosure: string;
  } | null;
  protocolOutput: string | null; protocolComplete: boolean;
  finalPublicAnswerSource?: string | null;
  synthesisInProgress?: boolean;
  /** True only after synthesis actually began; false/absent means it was never attempted. */
  synthesisAttempted?: boolean;
  hardlockReason: string | null;
  knowledgeGapDetected?: boolean;
  phaseTimeline?: PhaseTimelineEntry[];
  integrityScore?: number;
  certificationTier?: string;
  qualityGatePassed?: boolean;
  proof?: ExecutionProof | null;
  estimatedCostUsd?: number | null;
  estimatedWaterMl?: number | null;
  executionTrace?: ExecutionTraceSignal[] | null;
  serverStartedAt?: number;
  serverCompletedAt?: number | null;
  structureBlocks?: StructureBlock[];
  // Task #757 — sanitized live synthesis substeps
  synthesisProgressSteps?: SynthesisProgressStep[];
  complexityWarning?: string | null;
  outputStatus?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null;
  deliveryState?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null;
  finalStatus?: "completed_successfully" | "completed_partial" | "completed_withheld" | "partial_failure" | "timed_out" | "failed" | null;
  failureReason?: string | null;
  synthesisPassed?: boolean;
  routePhaseIds?: string[];
  remainingPhaseIds?: string[];
  synthesisFailureReason?: string | null;
  emergencyFallbackOutput?: string | null;
  emergencyFallbackLabel?: "Emergency Summary" | "Recovered Partial Output" | "Fallback Output" | null;
  synthesisRetryCount?: number | null;
  synthesisRetryOutcome?: "none" | "succeeded" | "failed" | "pending" | null;
  // Task #602: five separated report state fields (matches ReportStateFields in report-state.ts)
  reportState?: {
    runStatus: "completed" | "running" | "failed" | "hardlocked" | "pending";
    structuralIntegrity: "pass" | "degraded" | "fail";
    answerQuality: "pass" | "provisional" | "fail";
    certificationStatus: "certified" | "uncertified";
    releaseStatus: "released" | "advisory_only" | "withheld";
  } | null;
  reportSummary?: string | null;
  // Task #746: plain-language certification depth
  certificationDepth?: "full" | "preliminary" | "none" | null;
  certificationStatusLabel?: string | null;
  certificationStatusDetail?: string | null;
  certificationPendingChecks?: string[] | null;
  // Task #911: canonical three-tier delivery assessment. Present when the
  // DELIVERY_TIERS_V1 server kill switch is on. Single source of truth for
  // the delivery banner shown on every completed-run surface.
  terminalAssessment?: {
    usable_answer_exists: boolean;
    certification_passed: boolean;
    answer_critical_failures: string[];
    non_answer_critical_failures: string[];
    blocking_failures: string[];
    delivery_tier: "certified" | "advisory" | "withheld";
    technical_failure_code?: string | null;
  } | null;
  // Task #672: Hard withhold enforcement
  terminalClass?: string | null;
  isHardWithheld?: boolean | null;
  withholdReasonCode?: string | null;
  withholdReasonDetail?: string | null;
  phaseCompletionRatio?: number | null;
  passedPhaseCount?: number | null;
  totalRoutePhases?: number | null;
  // Task #888: canonical public-facing fields driven by the Structural
  // Governance Layer (#887). All optional — older sessions and
  // pre-#889 runs may have any subset null/empty. The Run Outcome card
  // gracefully hides any block whose source data is missing.
  publicState?: "certified" | "advisory" | "withheld" | null;
  publicationReasonCode?: string | null;
  confidenceScore?: number | null;
  failureSummary?: string | null;
  failureReasons?: string[] | null;
  deliverable?: {
    type:
      | "validated_public_decision_output"
      | "provisional_baseline_fallback"
      | "user_partial_answer"
      | "withhold_message"
      | "system_error"
      | string;
    body?: string | null;
    metadata?: Record<string, unknown> | null;
  } | null;
  scenarios?: Array<{ label: string; condition: string; outcome: string }> | null;
  nextSteps?: string[] | null;
  runId?: string | null;
  verificationId?: string | null;
  guidance?: {
    whatMattersMost: string | null;
    primaryTradeoff: string | null;
    factsVsAssumptions: { facts: string[]; assumptions: string[] } | null;
    whatWouldChangeThis: string[] | null;
    ifYouDoNothing: string | null;
    supports: "acting" | "waiting" | "gathering" | null;
  } | null;
  calibrationProfile?: {
    decisionStyle: string;
    contextPrimary: string;
    contextSecondary: string[] | null;
    userGoalText: string | null;
  } | null;
}

export interface ComparisonSessionResult {
  sessionId: number;
  provider: string;
  status: "running" | "completed" | "hardlocked" | "failed" | "knowledge_gap";
  completedCount: number;
  routePhaseCount: number;
  standardOutput: string | null;
  standardLoading: boolean;
  standardError: string | null;
  baselineFailureReason?: "missing_key" | "transient" | "unknown" | null;
  protocolOutput: string | null;
  protocolComplete: boolean;
  hardlockReason: string | null;
  knowledgeGapDetected?: boolean;
  outputStatus?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null;
  deliveryState?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null;
  failureReason?: string | null;
  // Task #2248 — the model that actually generated this session's baseline
  // answer, read back server-side from the recorded BaselineConfig snapshot.
  // Null for legacy sessions with no recorded model.
  baselineModel?: string | null;
}

export interface ComparisonGroupStatus {
  comparisonGroupId: string;
  sessions: ComparisonSessionResult[];
  allComplete: boolean;
}

export interface CrossModelSummary {
  summary: string;
  modelRankings: { provider: string; strengths: string[]; weaknesses: string[] }[];
  bestModel: { provider: string; reason: string } | null;
  keyDifferences: string[];
  vocabularyAnalysis: string;
}

export const CONTENT_TYPE_OPTIONS: { value: "auto" | "interpretive" | "factual"; label: string; desc: string }[] = [
  { value: "auto",         label: "Auto-Detect",      desc: "Detected from input" },
  { value: "factual",      label: "Factual",           desc: "Documents, news, technical" },
  { value: "interpretive", label: "Interpretive / Art",desc: "Art, dreams, poetry, creative" },
];

export const IMAGE_EXTS = [".jpg", ".jpeg", ".png", ".gif", ".webp"];
export const PDF_EXT = ".pdf";
export const DOCX_EXT = ".docx";
export const PDF_ACCEPT = "application/pdf,.pdf";
export const DOCX_ACCEPT = "application/vnd.openxmlformats-officedocument.wordprocessingml.document,.docx";
export const IMAGE_ACCEPT = IMAGE_EXTS.join(",");
export const ALL_ACCEPT = `${PDF_ACCEPT},${DOCX_ACCEPT},${IMAGE_ACCEPT}`;

export const ACCEPTED_FILE_TYPES: Record<ProviderName, { exts: string[]; accept: string }> = {
  openai:    { exts: [PDF_EXT, DOCX_EXT, ...IMAGE_EXTS], accept: ALL_ACCEPT },
  anthropic: { exts: [PDF_EXT, DOCX_EXT, ...IMAGE_EXTS], accept: ALL_ACCEPT },
  gemini:    { exts: [PDF_EXT, DOCX_EXT, ...IMAGE_EXTS], accept: ALL_ACCEPT },
};

export const INPUT_LIMIT = 200000;
export const INPUT_BYTE_LIMIT = 65_536;

export const STRUCTURE_INTERACTION_OPTIONS: { id: StructureInteractionSignal; label: string; desc: string }[] = [
  { id: "tensions", label: "Key tensions", desc: "What forces are pulling in different directions?" },
  { id: "limits", label: "What limits this", desc: "What constraints shape the outcome?" },
  { id: "dependencies", label: "What depends on what", desc: "What must happen first for other things to work?" },
  { id: "system_decide", label: "Let the system decide", desc: "The engine determines what matters most" },
];

export const PHASE_STATE_INFO: Record<string, { label: string; desc: string }> = {
  pending:    { label: "Queued",              desc: "This analysis stage is queued and waiting to begin." },
  processing: { label: "In Progress",         desc: "This stage is actively being processed right now." },
  complete:   { label: "Complete",            desc: "This stage completed successfully with no issues." },
  retry:      { label: "Correction Applied",  desc: "An output quality check required a correction. This stage re-ran to meet quality standards." },
  hardlock:   { label: "Review Required",     desc: "This stage required additional review. Output was held for compliance assessment." },
  skipped:    { label: "Not Run",             desc: "This stage was not required for the selected analysis type." },
};

export const USE_CASES = [
  {
    icon: "Shield" as const,
    title: "Content Review",
    audience: "Enterprise / Compliance",
    color: "text-blue-400",
    border: "border-blue-500/10",
    bg: "bg-blue-500/[0.04]",
    desc: "Automatically validate AI-generated content against structured governance rules before it reaches your audience. Every output includes a structured verification record for traceability.",
  },
  {
    icon: "Activity" as const,
    title: "Creative & Symbolic Analysis",
    audience: "Writers / Artists / Researchers",
    color: "text-violet-400",
    border: "border-violet-500/10",
    bg: "bg-violet-500/[0.04]",
    desc: "Uncover the hidden architecture of any creative work: its symbolic layers, subtext, cultural encoding, and ideological framing, across 21 analytical dimensions.",
  },
  {
    icon: "CheckCheck" as const,
    title: "AI Output Verification",
    audience: "Developers / QA / Auditors",
    color: "text-[#00e5ff]",
    border: "border-[#00e5ff]/10",
    bg: "bg-[#00e5ff]/[0.03]",
    desc: "Compare raw model output against the reviewed output side by side. Spot hallucination, bias, and inconsistencies in real time with an immutable audit trail for every run.",
  },
  {
    icon: "ArrowLeftRight" as const,
    title: "Differential Analysis",
    audience: "Analysts / Policy / Media",
    color: "text-amber-400",
    border: "border-amber-500/10",
    bg: "bg-amber-500/[0.04]",
    desc: "See exactly what changed between the AI's initial output and its refined result. Understand which steps were involved and how quality checks shaped the final output.",
  },
];

export const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Submit Your Content",
    desc: "Paste text, upload a file, or attach an image. Any content type is accepted: fiction, journalism, research, AI outputs, social media, or raw data.",
  },
  {
    step: "02",
    title: "Deep Analysis Runs",
    desc: "RESONANCE thoroughly examines your content from multiple angles, surfacing hidden meaning, verifying findings, and building a complete picture no surface-level tool can match.",
  },
  {
    step: "03",
    title: "Certified Output Delivered",
    desc: "You receive the original baseline response alongside the verified version. An execution proof records exactly what happened and the quality level of the verification.",
  },
];

export function getDeviceInfo() {
  const ua = navigator.userAgent;
  let browser = "Unknown";
  if (ua.includes("Firefox/")) browser = "Firefox " + (ua.match(/Firefox\/(\S+)/)?.[1] ?? "");
  else if (ua.includes("Edg/")) browser = "Edge " + (ua.match(/Edg\/(\S+)/)?.[1] ?? "");
  else if (ua.includes("Chrome/")) browser = "Chrome " + (ua.match(/Chrome\/(\S+)/)?.[1] ?? "");
  else if (ua.includes("Safari/") && !ua.includes("Chrome")) browser = "Safari " + (ua.match(/Version\/(\S+)/)?.[1] ?? "");

  let os = "Unknown";
  if (ua.includes("Windows NT")) os = "Windows";
  else if (ua.includes("Mac OS X")) os = "macOS " + (ua.match(/Mac OS X ([0-9_]+)/)?.[1]?.replace(/_/g, ".") ?? "");
  else if (ua.includes("Android")) os = "Android " + (ua.match(/Android ([0-9.]+)/)?.[1] ?? "");
  else if (/iPhone|iPad|iPod/.test(ua)) os = "iOS " + (ua.match(/OS ([0-9_]+)/)?.[1]?.replace(/_/g, ".") ?? "");
  else if (ua.includes("Linux")) os = "Linux";

  const w = window.screen.width;
  const deviceType = w < 768 ? "mobile" : w < 1024 ? "tablet" : "desktop";

  return {
    browser: browser.trim(),
    os: os.trim(),
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
    deviceType,
    userAgent: ua.slice(0, 500),
  };
}

export interface CertificateOnlyData {
  certificate: { sessionId: number; document: string; generatedAt: string; sessionStatus: string } | null;
  sessionStatus: string | null;
}
