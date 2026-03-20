export const TOTAL_PHASES = 36;
export const DEFAULT_SECS_PER_PHASE = 15;

export type RunState = "idle" | "running" | "completed" | "hardlocked" | "hardlocked_reviewable" | "knowledge_gap" | "error";
export type StageState = "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped";
export type Section = "runtime" | "execution";
export type ResultTab = "results" | "analysis" | "certification" | "actions";
export type ProviderName = "openai" | "anthropic" | "gemini";
export type OutputMode = "user" | "system";
export type TraceEvent = { id: number; time: string; type: "phase" | "system" | "error" | "activity"; message: string };

export const PROVIDER_LIST: { id: ProviderName; label: string; model: string; integrated: boolean }[] = [
  { id: "openai",    label: "OpenAI",    model: "GPT-4o",            integrated: true  },
  { id: "anthropic", label: "Anthropic", model: "Claude 3.5 Sonnet", integrated: false },
  { id: "gemini",    label: "Gemini",    model: "Gemini 1.5 Flash",  integrated: false },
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
  validationResult: "CERTIFIED" | "BLOCKED";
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
  hardlockReason: string | null;
  knowledgeGapDetected?: boolean;
  phaseTimeline?: PhaseTimelineEntry[];
  integrityScore?: number;
  proof?: ExecutionProof | null;
  estimatedCostUsd?: number | null;
  estimatedWaterMl?: number | null;
  executionTrace?: ExecutionTraceSignal[] | null;
  serverStartedAt?: number;
  serverCompletedAt?: number | null;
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
    desc: "Automatically validate AI-generated content against structured governance rules before it reaches your audience. Every output is signed with a cryptographic proof of compliance.",
  },
  {
    icon: "Activity" as const,
    title: "Creative & Symbolic Analysis",
    audience: "Writers / Artists / Researchers",
    color: "text-violet-400",
    border: "border-violet-500/10",
    bg: "bg-violet-500/[0.04]",
    desc: "Uncover the hidden architecture of any creative work — its symbolic layers, subtext, cultural encoding, and ideological framing — across 21 analytical dimensions.",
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
    desc: "Paste text, upload a file, or attach an image. Any content type is accepted — fiction, journalism, research, AI outputs, social media, or raw data.",
  },
  {
    step: "02",
    title: "Deep Analysis Runs",
    desc: "RESONANCE thoroughly examines your content from multiple angles — surfacing hidden meaning, verifying findings, and building a complete picture no surface-level tool can match.",
  },
  {
    step: "03",
    title: "Certified Output Delivered",
    desc: "You receive the original baseline response alongside the verified version. An execution proof records exactly what happened and what the integrity score was.",
  },
];

export const NAV_ITEMS = [
  { key: "runtime"   as Section, icon: "Activity" as const, label: "Overview",  tip: "See how the analysis engine works" },
  { key: "execution" as Section, icon: "Play" as const,     label: "Analyze",   tip: "Submit content to be analyzed" },
] as const;

export const REVIEWS_NAV = { icon: "Star" as const, label: "Reviews", tip: "What others are saying", path: "/reviews" } as const;

export const USE_CASE_OPTIONS = [
  "Creative writing / fiction",
  "Research or journalism",
  "Personal exploration",
  "Professional / enterprise content",
  "AI output testing",
  "Other",
];

export const COMPARISON_OPTIONS = [
  "Much better",
  "Somewhat better",
  "About the same",
  "Somewhat worse",
  "Much worse",
  "Not sure",
];

export const RECOMMEND_OPTIONS = ["Absolutely", "Yes", "Maybe", "Probably not", "No"] as const;

export const RATING_CATEGORIES = [
  { key: "accuracy", label: "Accuracy", question: "How accurate or truthful did the analysis feel?", low: "Mostly wrong", high: "Highly accurate" },
  { key: "depth", label: "Depth", question: "How deep or thorough was the analysis?", low: "Surface-level", high: "Exceptionally deep" },
  { key: "usefulness", label: "Usefulness", question: "How useful were the results to you?", low: "Not useful", high: "Extremely useful" },
  { key: "clarity", label: "Clarity", question: "How clear and understandable was the output?", low: "Confusing", high: "Crystal clear" },
  { key: "overall", label: "Overall Experience", question: "How would you rate the overall experience?", low: "Poor", high: "Excellent" },
] as const;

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
