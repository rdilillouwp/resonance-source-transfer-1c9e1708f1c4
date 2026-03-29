export const TOTAL_PHASES = 36;
export const DEFAULT_SECS_PER_PHASE = 15;

export type RunState = "idle" | "running" | "completed" | "hardlocked" | "hardlocked_reviewable" | "knowledge_gap" | "error";
export type StageState = "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped";
export type Section = "runtime" | "execution";
export type ResultTab = "results" | "analysis" | "certification" | "actions";
export type ProviderName = "openai" | "anthropic" | "gemini";
export type OutputMode = "user" | "system";
export type ExecutionMode = "express" | "analyze";
export type StructureInteractionSignal = "tensions" | "limits" | "dependencies" | "system_decide";
export type TraceEvent = { id: number; time: string; type: "phase" | "system" | "error" | "activity"; message: string };

export const PROVIDER_LIST: { id: ProviderName; label: string; model: string; integrated: boolean; guidance: string }[] = [
  { id: "openai",    label: "OpenAI",    model: "GPT-4o",            integrated: true,  guidance: "Balanced speed and depth · Strong general reasoning · Always available" },
  { id: "anthropic", label: "Anthropic", model: "Claude 3.5 Sonnet", integrated: false, guidance: "Nuanced, careful tone · Excels at creative and interpretive content · Requires API key" },
  { id: "gemini",    label: "Gemini",    model: "Gemini 1.5 Flash",  integrated: false, guidance: "Fast processing · Efficient with factual and structured content · Requires API key" },
];

export interface DemoPrompt {
  id: string;
  title: string;
  prompt: string;
  contentTypeHint: "auto" | "interpretive" | "factual";
}

export const DEMO_PROMPTS: DemoPrompt[] = [
  {
    id: "demo-interpretive",
    title: "Literary Passage",
    prompt: `The old man sat on the porch every evening, watching the same sunset he'd watched for forty years. His coffee grew cold in his hands. The dog at his feet didn't stir. Across the road, the house where his children grew up stood empty now, repainted by strangers in a color he didn't recognize. He never crossed the road anymore. But he never stopped looking.`,
    contentTypeHint: "interpretive",
  },
  {
    id: "demo-decision",
    title: "Life Decision",
    prompt: `I'm 34, married with a 3-year-old. I make $87k as a project manager in Columbus, Ohio. Last week I got an offer for $142k in Seattle — same role, bigger company. My wife works remotely so her job transfers, but her entire family is here. Our mortgage is $1,400/month; Seattle rent for something comparable would be $3,200. We have $40k saved. My mother was just diagnosed with early-stage Parkinson's and lives 20 minutes from us. My wife says she'll support whatever I decide, but I can tell she doesn't want to go. I keep telling myself this is a once-in-a-career jump, but I don't know if the money is worth what we'd lose. What am I not seeing?`,
    contentTypeHint: "auto",
  },
  {
    id: "demo-factual",
    title: "Claim Verification",
    prompt: `A viral LinkedIn post claims: "Stanford research proves that remote workers are 47% more productive than office workers, and companies that mandate return-to-office see a 30% increase in attrition within 6 months." The post has 15,000 likes and has been reshared by several HR influencers as justification for permanent remote policies. Verify these specific claims, trace them to their original sources, and assess whether the conclusions being drawn are supported by the actual research.`,
    contentTypeHint: "factual",
  },
];

export interface TimelineStage { name: string; state: StageState; retries?: number }

export interface PhaseTimelineEntry {
  phaseNumber: number | string;
  state: "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped";
  retries: number;
  externalConstraintRetries?: number;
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

export interface PublicStatus {
  status: "running" | "completed" | "hardlocked" | "hardlocked_reviewable" | "cancelled" | "knowledge_gap";
  provider?: string;
  completedCount: number;
  currentPhaseIndex?: number;
  routePhaseCount: number;
  totalRetries?: number;
  externalConstraintRetries?: number;
  contentRetries?: number;
  standardOutput: string | null; standardLoading: boolean; standardError: string | null;
  protocolOutput: string | null; protocolComplete: boolean;
  synthesisInProgress?: boolean;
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
  complexityWarning?: string | null;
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
  protocolOutput: string | null;
  protocolComplete: boolean;
  hardlockReason: string | null;
  knowledgeGapDetected?: boolean;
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
export const TEXT_EXTS = [".txt", ".md", ".csv", ".json"];
export const IMAGE_ACCEPT = IMAGE_EXTS.join(",");
export const TEXT_ACCEPT = TEXT_EXTS.join(",");
export const ALL_ACCEPT = `${TEXT_ACCEPT},${IMAGE_ACCEPT}`;

export const ACCEPTED_FILE_TYPES: Record<ProviderName, { exts: string[]; accept: string }> = {
  openai:    { exts: [...TEXT_EXTS, ...IMAGE_EXTS], accept: ALL_ACCEPT },
  anthropic: { exts: [...TEXT_EXTS, ...IMAGE_EXTS], accept: ALL_ACCEPT },
  gemini:    { exts: [...TEXT_EXTS, ...IMAGE_EXTS], accept: ALL_ACCEPT },
};

export const INPUT_LIMIT = 10000;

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
    desc: "You receive the original baseline response alongside the verified version. An execution proof records exactly what happened and what the integrity score was.",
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
