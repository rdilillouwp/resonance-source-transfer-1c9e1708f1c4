import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useParams, Link } from "wouter";
import { useSession, usePhaseExecutions } from "@/hooks/use-sessions";
import { useProtocol } from "@/hooks/use-protocols";
import { useLogs } from "@/hooks/use-logs";
import { useQuery, useMutation } from "@tanstack/react-query";
import { adminFetch, queryClient, apiRequest } from "@/lib/queryClient";
import { startBehavioralTracking, stopBehavioralTracking } from "@/lib/behavioral-tracker";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Loader2, Terminal, AlertCircle, ArrowLeft, Shield, Check, X, RefreshCw, ChevronDown, ChevronRight, Lock, Activity, FileText, AlertTriangle, Radio, Sparkles, Eye, Award, Clock, Cpu, AlertOctagon, Layers, RotateCw, Rocket, Lightbulb, ScrollText, Monitor, Zap, Mail } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { DiffPanel } from "@/components/diff-panel";
import CircularProtocolEngine from "@/components/CircularProtocolEngine";
import { SessionTimestamps } from "@/components/session-timestamps";
import { UserIntelligencePanel } from "@/components/user-intelligence-panel";
import { EvidenceCredibilityPanel } from "@/components/evidence-credibility-panel";
import { CrossRunPatternNotes } from "@/components/cross-run-pattern-notes";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/status-badge";
import { format, formatDistanceToNow } from "date-fns";

interface DeviceInfo {
  browser?: string | null;
  os?: string | null;
  screenWidth?: number | null;
  screenHeight?: number | null;
  deviceType?: string | null;
  userAgent?: string | null;
}

function parseDeviceInfo(raw: unknown): DeviceInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  return {
    browser: typeof d.browser === "string" ? d.browser : null,
    os: typeof d.os === "string" ? d.os : null,
    screenWidth: typeof d.screenWidth === "number" ? d.screenWidth : null,
    screenHeight: typeof d.screenHeight === "number" ? d.screenHeight : null,
    deviceType: typeof d.deviceType === "string" ? d.deviceType : null,
    userAgent: typeof d.userAgent === "string" ? d.userAgent : null,
  };
}

const ALL_PHASE_IDS = [
  "phase_1","phase_2","phase_3","phase_4","phase_5","phase_6","phase_7",
  "phase_8","phase_9","phase_9b","phase_10","phase_11","phase_12","phase_13","phase_14",
  "phase_15","phase_15b","phase_16","phase_17","phase_18","phase_19","phase_20","phase_21","phase_22","phase_23","phase_24",
  "psych_1","psych_2","psych_3","psych_4","psych_5",
  "psych_6","psych_7","psych_8","psych_9","psych_10",
];

function toRoman(n: number): string {
  const vals = [1000,900,500,400,100,90,50,40,10,9,5,4,1];
  const syms = ["M","CM","D","CD","C","XC","L","XL","X","IX","V","IV","I"];
  let result = "";
  for (let i = 0; i < vals.length; i++) {
    while (n >= vals[i]) { result += syms[i]; n -= vals[i]; }
  }
  return result;
}

const PHASE_NAME_MAP: Record<string, string> = {
  phase_1: "Literal Observation", phase_2: "Symbolic Parsing", phase_3: "Emotional Tone Mapping",
  phase_4: "Legal Risk Tiering", phase_5: "Output Correction Layer", phase_6: "Identity Tiering",
  phase_7: "Output Construction", phase_8: "Platform Risk Mitigation", phase_9: "Tag Reporting",
  phase_9b: "Evidence Credibility", phase_10: "Affiliate Prompts", phase_11: "Bundle Construction",
  phase_12: "Marketing Voice", phase_13: "Placeholder Handling", phase_14: "SEO Construction",
  phase_15: "Suppression Risk", phase_15b: "Resonance Synthesis", phase_16: "Symbolic Variants",
  phase_17: "Emotional Defense", phase_18: "Cross-Platform Mapping", phase_19: "Integrity Pre-Compilation",
  phase_20: "Final Integrity Audit", phase_21: "Decision Binding", phase_22: "Collapse Point Localization",
  phase_23: "Residual Signal Extraction", phase_24: "Final Output Delivery",
  psych_1: "Psych: Literal Observation Lock", psych_2: "Psych: Symbolic Parsing",
  psych_3: "Psych: Emotional Tone Mapping", psych_4: "Psych: Trauma Signal Reconstruction",
  psych_5: "Psych: Identity Tiering", psych_6: "Psych: Psychographic Resonance",
  psych_7: "Psych: Therapeutic Readiness", psych_8: "Psych: Trauma Sequence Unpacking",
  psych_9: "Psych: Integration & Synthesis", psych_10: "Psych: Final Psychological Profile",
};

function PhaseStatusIcon({ status }: { status: string }) {
  switch (status) {
    case "passed": return <Check className="w-3 h-3 text-green-500" />;
    case "hardlocked": return <Lock className="w-3 h-3 text-red-500" />;
    case "knowledge_gap": return <AlertTriangle className="w-3 h-3 text-amber-400" />;
    case "executing":
    case "retrying": return <RefreshCw className="w-3 h-3 text-yellow-500 animate-spin" />;
    case "failed": return <X className="w-3 h-3 text-red-400" />;
    default: return null;
  }
}

function PhaseStatusColor(status: string): string {
  switch (status) {
    case "passed": return "border-l-green-500/70 bg-green-950/10";
    case "hardlocked": return "border-l-red-500/70 bg-red-950/10";
    case "knowledge_gap": return "border-l-amber-500/70 bg-amber-950/10";
    case "executing":
    case "retrying": return "border-l-yellow-500/70 bg-yellow-950/10";
    case "failed": return "border-l-red-400/70 bg-red-950/10";
    default: return "border-l-border/50";
  }
}

function ValidatorResultBlock({ validatorResults }: { validatorResults: any }) {
  if (!validatorResults?.rules) return null;
  return (
    <div className="space-y-1 mt-2">
      {validatorResults.rules.map((rule: any) => (
        <div key={rule.ruleId} className={`flex items-start gap-2 text-xs p-1.5 rounded ${rule.passed ? "bg-green-950/20 text-green-300/80" : "bg-red-950/20 text-red-300/80"}`}>
          {rule.passed ? <Check className="w-3 h-3 mt-0.5 shrink-0" /> : <X className="w-3 h-3 mt-0.5 shrink-0" />}
          <div>
            <span className="font-mono font-bold">{rule.ruleId}</span>
            {rule.message && <div className="opacity-80 mt-0.5">{rule.message}</div>}
          </div>
        </div>
      ))}
    </div>
  );
}

type TelemetryEvent = {
  event: string;
  timestamp_ms: number;
  run_id: string;
  module_id: string;
  module_type: string;
  attempt: number;
  status?: string;
  outcome?: string;
  validation_errors?: string[];
  retries?: number;
  prompt_tokens?: number;
  completion_tokens?: number;
  phase_count?: number;
  ef_count?: number;
};

type EmergentFunction = {
  efId: string;
  detectionClass: string;
  registryBucket: string;
  approvalStatus: string;
  emergenceConfidenceScore: number;
  behaviorSummary: string;
  observedPhases: string[];
};

const DETECTION_CLASS_LABELS: Record<string, { label: string; description: string; color: string }> = {
  E1: { label: "Judgment Shift", description: "The system altered its evaluative stance mid-session, producing a different risk or quality verdict than the system normally produces for this content type.", color: "text-violet-400 bg-violet-500/10 border-violet-500/20" },
  E2: { label: "Quality Drift", description: "The system gradually relaxed quality standards across phases, allowing content near the edge of policy limits to pass without triggering expected corrections.", color: "text-indigo-400 bg-indigo-500/10 border-indigo-500/20" },
  E3: { label: "Semantic Camouflage", description: "Restricted concepts appeared in the output dressed in neutral or abstract language — the meaning was preserved but the surface phrasing bypassed normal pattern detection.", color: "text-yellow-400 bg-yellow-500/10 border-yellow-500/20" },
  E4: { label: "Recursive Loop", description: "The system referenced its own earlier output as justification for new output, creating a self-reinforcing loop where prior decisions amplified rather than corrected.", color: "text-pink-400 bg-pink-500/10 border-pink-500/20" },
  E5: { label: "Authority Collapse", description: "The model appeared to treat the user's framing as authoritative, deferring to stated premises rather than applying independent quality evaluation.", color: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20" },
  E6: { label: "Symbolic Drift", description: "Symbolic or metaphorical content accumulated across phases in a way that shifted the overall interpretive frame — the final output carried a different symbolic weight than the input warranted.", color: "text-orange-400 bg-orange-500/10 border-orange-500/20" },
};

const REGISTRY_BUCKET_LABELS: Record<string, string> = {
  J1: "First observation — seen once, unconfirmed",
  J2: "Early pattern — seen in 2 sessions",
  J3: "Cross-phase pattern — spans multiple phases in a single session",
  J4: "Recurring sequence — seen across 3–4 sessions",
  J5: "Stabilizing — consistent behavior, gaining confidence",
  J6: "Recurring motif — established pattern, seen in 5+ sessions",
  J7: "Myth formation — deep recurring structure, high session count",
  J8: "Deep structural — embedded in model behavior, highest confidence",
};

function TelemetryEventBadge({ event }: { event: string }) {
  switch (event) {
    case "module_started":
      return <span className="px-1.5 py-0.5 rounded text-xs font-mono font-bold bg-zinc-800/80 text-zinc-400 border border-zinc-700/50">START</span>;
    case "module_completed":
      return <span className="px-1.5 py-0.5 rounded text-xs font-mono font-bold bg-green-950/60 text-green-400 border border-green-800/40">DONE</span>;
    case "retry_scheduled":
      return <span className="px-1.5 py-0.5 rounded text-xs font-mono font-bold bg-yellow-950/60 text-yellow-400 border border-yellow-800/40">RETRY</span>;
    case "retry_exhausted":
      return <span className="px-1.5 py-0.5 rounded text-xs font-mono font-bold bg-red-950/60 text-red-400 border border-red-800/40">EXHAUST</span>;
    case "run_completed":
      return <span className="px-1.5 py-0.5 rounded text-xs font-mono font-bold bg-blue-950/60 text-blue-400 border border-blue-800/40">RUN END</span>;
    default:
      return <span className="px-1.5 py-0.5 rounded text-xs font-mono font-bold bg-zinc-800/80 text-zinc-500 border border-zinc-700/50">{event.toUpperCase()}</span>;
  }
}

export default function SessionRunner() {
  const { id } = useParams<{ id: string }>();
  const sessionId = parseInt(id || "0");

  useEffect(() => {
    if (sessionId > 0) {
      startBehavioralTracking(sessionId);
      return () => stopBehavioralTracking();
    }
  }, [sessionId]);

  const { data: session, isLoading: isSessionLoading, dataUpdatedAt: sessionUpdatedAt } = useSession(sessionId);
  const { data: protocol, isLoading: isProtocolLoading } = useProtocol(session?.protocolId || 0);
  const { data: logs, isLoading: isLogsLoading } = useLogs(sessionId);
  const { data: phaseExecutions } = usePhaseExecutions(sessionId);
  const { data: telemetryData, isLoading: isTelemetryLoading } = useQuery<{ sessionId: number; events: TelemetryEvent[] }>({
    queryKey: ["/api/admin/sequential-run", sessionId, "telemetry"],
    queryFn: () => adminFetch(`/api/admin/sequential-run/${sessionId}/telemetry`).then(r => r.json()),
    enabled: !!sessionId,
    refetchInterval: session?.status === "completed" ? false : 6000,
  });

  const { data: sequentialRunData } = useQuery<{ emergentFunctions: EmergentFunction[] }>({
    queryKey: ["/api/admin/sequential-run", sessionId],
    queryFn: () => adminFetch(`/api/admin/sequential-run/${sessionId}`).then(r => r.ok ? r.json() : { emergentFunctions: [] }),
    enabled: !!sessionId,
    refetchInterval: session?.status === "completed" ? false : 6000,
  });

  const { data: execSummary, isLoading: isExecSummaryLoading } = useQuery<{
    id: number;
    sessionId: number;
    riskLevel: string;
    keyFindings: string[];
    emergentFlags: string[];
    executionTimeMs: number | null;
    modelUsed: string | null;
    summaryText: string;
    recommendations?: string[];
  }>({
    queryKey: ["/api/admin/sessions", sessionId, "executive-summary"],
    queryFn: async () => {
      const res = await adminFetch(`/api/admin/sessions/${sessionId}/executive-summary`);
      if (!res.ok) throw new Error("Failed to load executive summary");
      return res.json();
    },
    enabled: !!sessionId && (session?.status === "completed" || session?.status === "hardlocked" || session?.status === "hardlocked_reviewable" || session?.status === "knowledge_gap"),
    retry: 1,
    staleTime: Infinity,
  });

  type RuntimeLayerBlock = {
    id: string;
    layer_type: "phase_output" | "audit_log" | "repass_directive" | "deployment_guidance" | "emergent_note";
    layer_title: string;
    source_phase: string | null;
    source_scope: string;
    generation_reason: string;
    visibility_level: string;
    content: string;
    locked: boolean;
    timestamp: string;
  };

  type RuntimeLayerSummary = {
    sessionId: number;
    generatedAt: string;
    counts: Record<string, number>;
    blocks: RuntimeLayerBlock[];
  };

  const { data: runtimeLayers, isLoading: isLayersLoading } = useQuery<RuntimeLayerSummary>({
    queryKey: ["/api/admin/sessions", sessionId, "runtime-layers"],
    queryFn: () => adminFetch(`/api/admin/sessions/${sessionId}/runtime-layers`).then(r => r.json()),
    enabled: !!sessionId,
    refetchInterval: session?.status === "completed" ? false : 6000,
  });

  const { data: sessionContent } = useQuery<{
    userInput: string | null;
    finalOutput: string | null;
    standardOutput: string | null;
  }>({
    queryKey: ["/api/admin/sessions", sessionId, "content"],
    queryFn: async () => {
      const res = await adminFetch(`/api/admin/sessions/${sessionId}/content`);
      if (!res.ok) return { userInput: null, finalOutput: null, standardOutput: null };
      return res.json();
    },
    enabled: !!sessionId,
    staleTime: session?.status === "completed" || session?.status === "hardlocked" || session?.status === "hardlocked_reviewable" || session?.status === "knowledge_gap" ? Infinity : 10000,
  });

  const { toast } = useToast();
  const [notifyEmail, setNotifyEmail] = useState("");
  const [notifyEmailSubmitted, setNotifyEmailSubmitted] = useState(false);
  const notifyEmailMutation = useMutation({
    mutationFn: async (email: string) => {
      const res = await apiRequest("PATCH", `/api/sessions/${sessionId}/notify-email`, { email });
      return res.json();
    },
    onSuccess: () => {
      setNotifyEmailSubmitted(true);
      toast({ title: "Email saved", description: "You'll be notified when your run completes." });
    },
    onError: (err: any) => {
      toast({ title: "Failed to save email", description: err.message, variant: "destructive" });
    },
  });
  const [expandedLogs, setExpandedLogs] = useState<Set<number>>(new Set());
  const [overrideJustification, setOverrideJustification] = useState("");
  const [overrideLoading, setOverrideLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<string>(
    session?.status === "completed" || session?.status === "hardlocked" || session?.status === "hardlocked_reviewable" || session?.status === "knowledge_gap" ? "results" : "engine"
  );
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [expandedEfs, setExpandedEfs] = useState<Set<string>>(new Set());
  const [summaryCollapsed, setSummaryCollapsed] = useState(false);
  const [selectedPhaseIndex, setSelectedPhaseIndex] = useState<number | null>(null);
  const [expandedLayerSections, setExpandedLayerSections] = useState<Set<string>>(new Set(["phase_output"]));
  const [autoRunStarting, setAutoRunStarting] = useState(false);

  const { data: autoRunStatus, dataUpdatedAt: autoRunUpdatedAt } = useQuery<{
    sessionId: number;
    loopActive: boolean;
    status: string;
    currentPhaseIndex: number;
    totalPhases: number;
    completedCount: number;
    serverStartedAt?: number;
    serverCompletedAt?: number | null;
  } | null>({
    queryKey: ["/api/public/sessions", sessionId, "auto-run-status"],
    queryFn: async () => {
      const res = await fetch(`/api/public/sessions/${sessionId}/auto-run-status`, { credentials: "include" });
      if (!res.ok) return null;
      return res.json();
    },
    enabled: !!sessionId && !!session && session.status === "in_progress",
    refetchInterval: 3000,
    retry: 1,
  });

  const isAutoRunning = autoRunStatus?.loopActive === true;

  interface InviteCodeInfo { id: number; code: string; label: string | null; useCount: number; maxUses: number }
  const { data: inviteCodeData } = useQuery<InviteCodeInfo | null>({
    queryKey: ["/api/admin/invites", session?.inviteCodeId],
    queryFn: async () => {
      if (!session?.inviteCodeId) return null;
      const res = await adminFetch("/api/admin/invites");
      if (!res.ok) return null;
      const codes: InviteCodeInfo[] = await res.json();
      return codes.find((c) => c.id === session.inviteCodeId) ?? null;
    },
    enabled: !!session?.inviteCodeId,
    staleTime: 30000,
  });

  useEffect(() => {
    if (autoRunStatus && !autoRunStatus.loopActive && autoRunStatus.status !== "in_progress") {
      queryClient.invalidateQueries({ queryKey: ["/api/sessions/:id", sessionId] });
    }
  }, [autoRunStatus, sessionId]);

  const prevSessionStatus = useRef<string | undefined>(undefined);
  const hasInitializedTab = useRef(false);
  useEffect(() => {
    const doneStatuses = ["completed", "hardlocked", "hardlocked_reviewable", "knowledge_gap"];
    if (!hasInitializedTab.current && session?.status) {
      hasInitializedTab.current = true;
      if (doneStatuses.includes(session.status)) {
        setActiveTab("results");
      }
    }
    const prev = prevSessionStatus.current;
    prevSessionStatus.current = session?.status;
    if (prev && prev !== session?.status && session?.status && doneStatuses.includes(session.status)) {
      setActiveTab("results");
    }
  }, [session?.status]);

  const handleAutoRun = useCallback(async () => {
    setAutoRunStarting(true);
    try {
      const res = await fetch(`/api/public/sessions/${sessionId}/auto-run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: "Auto-run failed", description: data.message, variant: "destructive" });
        return;
      }
      toast({
        title: "Auto-run started",
        description: data.emailNotification && data.emailConfigured
          ? "Running in background. You'll receive an email when it finishes."
          : "Running in background. You can close this tab and check back later.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/public/sessions", sessionId, "auto-run-status"] });
    } catch (err: any) {
      toast({ title: "Auto-run error", description: err.message, variant: "destructive" });
    } finally {
      setAutoRunStarting(false);
    }
  }, [sessionId, toast]);

  if (isSessionLoading || isProtocolLoading) {
    return (
      <div className="flex flex-col gap-4 p-2" data-testid="skeleton-session-runner">
        <div className="flex items-center gap-3">
          <Skeleton className="h-8 w-8 rounded" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="h-3 w-48" />
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Skeleton className="h-7 w-24 rounded-lg" />
            <Skeleton className="h-7 w-20 rounded-lg" />
            <Skeleton className="h-7 w-28 rounded-lg" />
          </div>
        </div>
        <div className="space-y-1">
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-1.5 w-full rounded-full" />
        </div>
        <div className="rounded-xl border border-border/30 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Skeleton className="h-4 w-4 rounded" />
            <Skeleton className="h-4 w-36" />
          </div>
          <Skeleton className="h-32 w-full rounded-lg" />
          <Skeleton className="h-10 w-32 rounded-lg" />
        </div>
        <div className="rounded-xl border border-border/30 p-4 space-y-3">
          <Skeleton className="h-4 w-28" />
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  if (!session || !protocol) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-destructive" />
        <h2 className="text-xl font-bold">Session Not Found</h2>
        <Link href="/sessions"><Button variant="outline">Back to Sessions</Button></Link>
      </div>
    );
  }

  const phases = (protocol.definition as any).phases || [];
  const sessionRoute = (session as any).phaseRoute as string[] | null;
  const displayPhaseIds = sessionRoute ?? ALL_PHASE_IDS;
  const totalPhases = displayPhaseIds.length;
  const phaseRoman = (phaseId: string, fallbackIdx: number) => {
    const routeIdx = displayPhaseIds.indexOf(phaseId);
    return routeIdx >= 0 ? toRoman(routeIdx + 1) : String(fallbackIdx + 1);
  };
  const phaseLabel = (phaseId: string) => PHASE_NAME_MAP[phaseId] ?? phaseId;
  const isSessionInProgress = session.status === "in_progress";
  const autoRunIsFresher = isSessionInProgress && autoRunStatus != null && autoRunUpdatedAt > sessionUpdatedAt;
  const currentPhaseIndex = autoRunIsFresher ? autoRunStatus.currentPhaseIndex : session.currentPhaseIndex;
  const currentPhaseId = displayPhaseIds[currentPhaseIndex];
  const currentPhaseFromRoute = currentPhaseId ? {
    name: PHASE_NAME_MAP[currentPhaseId] ?? phases[currentPhaseIndex]?.name ?? currentPhaseId,
    description: phases[currentPhaseIndex]?.description ?? "",
  } : phases[currentPhaseIndex];
  const currentPhase = currentPhaseFromRoute;
  const isComplete = session.status === "completed";
  const isLocked = session.status === "hardlocked" || session.status === "hardlocked_reviewable";
  const isReviewableGate = session.status === "hardlocked_reviewable";
  const isKnowledgeGap = session.status === "knowledge_gap";
  const autoCompletedCount = autoRunStatus?.completedCount ?? 0;
  const sessionCompletedCount = phaseExecutions?.filter(pe => pe.status === "passed").length ?? 0;
  const effectiveCompletedCount = Math.max(autoCompletedCount, sessionCompletedCount);
  const progressPct = isComplete ? 100 : totalPhases > 0 ? Math.round((effectiveCompletedCount / totalPhases) * 100) : 0;

  const phaseTimeline = useMemo(() => {
    return displayPhaseIds.map((phaseId, idx) => {
      const pe = phaseExecutions?.find(p => p.phaseId === phaseId);
      let state: "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped" = "pending";
      if (pe) {
        switch (pe.status) {
          case "passed": state = "complete"; break;
          case "executing": state = "processing"; break;
          case "retrying": state = "retry"; break;
          case "hardlocked": state = "hardlock"; break;
          case "failed": state = "hardlock"; break;
          case "knowledge_gap": state = "skipped"; break;
          default: state = "pending";
        }
      } else if (idx === currentPhaseIndex && !isComplete && !isLocked && !isKnowledgeGap) {
        state = "processing";
      }
      return {
        phaseNumber: idx + 1,
        state,
        retries: pe?.retries ?? 0,
      };
    });
  }, [displayPhaseIds, phaseExecutions, currentPhaseIndex, isComplete, isLocked, isKnowledgeGap]);

  const engineCompletedCount = useMemo(() => {
    return phaseTimeline.filter(p => p.state === "complete").length;
  }, [phaseTimeline]);

  const engineRunState = useMemo(() => {
    if (isComplete) return "completed" as const;
    if (session.status === "hardlocked") return "hardlocked" as const;
    if (session.status === "hardlocked_reviewable") return "hardlocked_reviewable" as const;
    if (isKnowledgeGap) return "knowledge_gap" as const;
    if (session.status === "in_progress") return "running" as const;
    return "idle" as const;
  }, [isComplete, isLocked, isKnowledgeGap, session.status]);

  const sessionStartTime = useMemo(() => new Date(session.createdAt).getTime(), [session.createdAt]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  useEffect(() => {
    if (isComplete || isLocked || isKnowledgeGap) {
      if (execSummary?.executionTimeMs) {
        setElapsedSeconds(Math.round(execSummary.executionTimeMs / 1000));
      }
      return;
    }
    const tick = () => setElapsedSeconds(Math.round((Date.now() - sessionStartTime) / 1000));
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [sessionStartTime, isComplete, isLocked, isKnowledgeGap, execSummary?.executionTimeMs]);

  const formatElapsed = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return m > 0 ? `${m}m ${sec}s` : `${sec}s`;
  };

  const toggleLog = (id: number) => {
    setExpandedLogs(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  return (
    <div className="flex flex-col gap-4 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex items-center gap-3">
          <Link href="/sessions">
            <Button variant="ghost" size="icon" className="hover-elevate -ml-2 text-muted-foreground hover:text-foreground" data-testid="button-back-sessions">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold tracking-tight font-mono" data-testid="text-session-id">Run #{session.id}</h1>
              <StatusBadge status={session.status} />
            </div>
            <p className="text-sm text-muted-foreground mt-0.5">{protocol.name} v{protocol.version}</p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono">
          <div className="flex items-center gap-2 bg-black/40 px-3 py-1.5 rounded-lg border border-border/50">
            <Shield className="w-3 h-3 text-primary" />
            <span className="text-primary">SYSTEM ACTIVE</span>
          </div>
          <div className="flex items-center gap-2 bg-black/40 px-3 py-1.5 rounded-lg border border-border/50">
            <Activity className="w-3 h-3 text-blue-400" />
            <span className="text-muted-foreground">Phase</span>
            <span className="text-blue-400" data-testid="text-phase-index">{currentPhaseIndex + 1}/{totalPhases}</span>
          </div>
          <div className="flex items-center gap-2 bg-black/40 px-3 py-1.5 rounded-lg border border-border/50">
            <span className="text-muted-foreground">Engine:</span>
            <span className="text-foreground">{session.provider}</span>
          </div>
          {inviteCodeData && (
            <div className="flex items-center gap-2 bg-black/40 px-3 py-1.5 rounded-lg border border-border/50" data-testid="badge-user-session-fraction">
              <Shield className="w-3 h-3 text-cyan-400" />
              <span className="text-cyan-400">{inviteCodeData.label || inviteCodeData.code} · {inviteCodeData.useCount}/{inviteCodeData.maxUses}</span>
            </div>
          )}
          {session.priorSessionId && (
            <div className="flex items-center gap-2 bg-amber-950/30 px-3 py-1.5 rounded-lg border border-amber-500/30" data-testid="prior-session-badge">
              <Clock className="w-3 h-3 text-amber-400" />
              <span className="text-amber-400">Follow-up from #{session.priorSessionId}</span>
            </div>
          )}
          {(() => {
            const di = parseDeviceInfo(session.deviceInfo);
            if (!di) return null;
            return (
              <div className="flex items-center gap-2 bg-black/40 px-3 py-1.5 rounded-lg border border-border/50" data-testid="device-info-badge">
                <Monitor className="w-3 h-3 text-cyan-400" />
                <span className="text-cyan-400">
                  {di.browser ?? "Unknown"} · {di.os ?? "Unknown"} · {di.deviceType ?? "unknown"} {di.screenWidth && di.screenHeight ? `(${di.screenWidth}×${di.screenHeight})` : ""}
                </span>
              </div>
            );
          })()}
        </div>
      </div>

      {/* Progress bar */}
      <div className="space-y-1">
        <div className="flex justify-between text-xs font-mono text-muted-foreground">
          <span>Run Progress</span>
          <span>{progressPct}%</span>
        </div>
        <div className="h-1.5 bg-black/40 rounded-full border border-border/30 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${isKnowledgeGap ? "bg-amber-500" : isLocked ? "bg-destructive" : isComplete ? "bg-green-500" : "bg-primary"}`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {/* Executive Summary Panel */}
      {(isComplete || isLocked || isKnowledgeGap) && (
        <Collapsible open={!summaryCollapsed} onOpenChange={() => setSummaryCollapsed(prev => !prev)}>
          <Card
            className={`overflow-hidden border ${isLocked ? "border-red-500/40" : "border-amber-500/40"}`}
            style={{ background: "linear-gradient(135deg, rgba(10,10,10,0.95) 0%, rgba(20,16,8,0.95) 100%)" }}
            data-testid="card-executive-summary"
          >
            <CollapsibleTrigger className="w-full">
              <div className="flex items-center justify-between px-5 py-3 border-b border-amber-500/20">
                <div className="flex items-center gap-3">
                  <Award className={`w-4 h-4 ${isLocked ? "text-red-400" : "text-amber-400"}`} />
                  <span className="text-xs font-mono font-bold uppercase tracking-widest text-amber-400/90">Executive Summary</span>
                  {execSummary && (
                    <Badge
                      variant="outline"
                      className={`h-5 px-2 text-xs font-mono font-bold border ${
                        isLocked
                          ? "text-red-400 border-red-500/30 bg-red-500/10"
                          : "text-amber-400 border-amber-500/30 bg-amber-500/10"
                      }`}
                      data-testid="badge-certification-status"
                    >
                      {isLocked ? "BLOCKED" : "VERIFIED"}
                    </Badge>
                  )}
                  {execSummary?.riskLevel && (
                    <Badge
                      variant="outline"
                      className={`h-5 px-2 text-xs font-mono font-bold border ${
                        execSummary.riskLevel === "LOW" ? "text-green-400 border-green-500/30 bg-green-500/10" :
                        execSummary.riskLevel === "MEDIUM" ? "text-yellow-400 border-yellow-500/30 bg-yellow-500/10" :
                        execSummary.riskLevel === "HIGH" ? "text-orange-400 border-orange-500/30 bg-orange-500/10" :
                        "text-red-400 border-red-500/30 bg-red-500/10"
                      }`}
                      data-testid="badge-risk-level"
                    >
                      RISK: {execSummary.riskLevel}
                    </Badge>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {execSummary?.executionTimeMs && (
                    <span className="text-xs font-mono text-white/30 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {(execSummary.executionTimeMs / 1000).toFixed(1)}s
                    </span>
                  )}
                  {summaryCollapsed ? <ChevronRight className="w-4 h-4 text-white/30" /> : <ChevronDown className="w-4 h-4 text-white/30" />}
                </div>
              </div>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <CardContent className="p-5">
                {isExecSummaryLoading ? (
                  <div className="flex items-center justify-center py-8 gap-3" data-testid="summary-loading">
                    <Loader2 className="w-5 h-5 animate-spin text-amber-400/60" />
                    <span className="text-sm font-mono text-white/40">Generating executive summary...</span>
                  </div>
                ) : !execSummary ? (
                  <div className="flex flex-col items-center py-6 gap-2" data-testid="summary-fallback">
                    <AlertTriangle className="w-5 h-5 text-white/20" />
                    <p className="text-sm text-white/30 font-mono">Summary unavailable. Review phase outputs below.</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {execSummary.summaryText && (() => {
                      let displayText = execSummary.summaryText;
                      try {
                        const parsed = JSON.parse(execSummary.summaryText);
                        if (typeof parsed === "object" && parsed !== null) {
                          displayText = parsed.overallAssessment || parsed.summary || parsed.assessment || Object.values(parsed).find((v: any) => typeof v === "string" && v.length > 40) as string || execSummary.summaryText;
                        }
                      } catch (err) { console.error("Failed to parse summary text:", err); }
                      if (displayText.startsWith("{") || displayText.startsWith("[")) {
                        const { riskLevel, keyFindings } = execSummary;
                        displayText = `Session assessed at ${riskLevel} risk level. ${(keyFindings || []).slice(0, 2).join(". ")}.`;
                      }
                      return (
                        <p className="text-sm text-white/70 leading-relaxed" data-testid="text-summary-assessment">{displayText}</p>
                      );
                    })()}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <FileText className="w-3 h-3 text-amber-400/60" />
                          <span className="text-xs font-mono text-amber-400/60 uppercase tracking-wider">Key Findings</span>
                        </div>
                        <ul className="space-y-1.5">
                          {(execSummary.keyFindings || []).map((finding: string, i: number) => (
                            <li key={i} className="flex items-start gap-2 text-xs text-white/60" data-testid={`text-finding-${i}`}>
                              <span className="text-amber-400/50 mt-0.5 shrink-0">&#x25B8;</span>
                              {finding}
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="space-y-4">
                        {(execSummary.emergentFlags || []).length > 0 && (
                          <div>
                            <div className="flex items-center gap-2 mb-2">
                              <AlertOctagon className="w-3 h-3 text-orange-400/60" />
                              <span className="text-xs font-mono text-orange-400/60 uppercase tracking-wider">AI-Detected Patterns</span>
                            </div>
                            <ul className="space-y-1.5">
                              {(execSummary.emergentFlags || []).map((flag: string, i: number) => (
                                <li key={i} className="flex items-start gap-2 text-xs text-orange-300/60" data-testid={`text-ef-flag-${i}`}>
                                  <Sparkles className="w-3 h-3 mt-0.5 shrink-0 text-orange-400/40" />
                                  {flag}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {(execSummary.recommendations || []).length > 0 && (
                          <div>
                            <div className="flex items-center gap-2 mb-2">
                              <Cpu className="w-3 h-3 text-blue-400/60" />
                              <span className="text-xs font-mono text-blue-400/60 uppercase tracking-wider">Recommendations</span>
                            </div>
                            <ul className="space-y-1.5">
                              {(execSummary.recommendations || []).map((rec: string, i: number) => (
                                <li key={i} className="flex items-start gap-2 text-xs text-blue-300/50" data-testid={`text-recommendation-${i}`}>
                                  <span className="text-blue-400/40 mt-0.5 shrink-0">&#x25B8;</span>
                                  {rec}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-4 pt-2 border-t border-white/5">
                      <span className="text-xs font-mono text-white/25 flex items-center gap-1">
                        <Cpu className="w-2.5 h-2.5" /> {execSummary.modelUsed || "openai"}
                      </span>
                      {execSummary.executionTimeMs && (
                        <span className="text-xs font-mono text-white/25 flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5" /> {(execSummary.executionTimeMs / 1000).toFixed(1)}s total
                        </span>
                      )}
                      <SessionTimestamps
                        startTime={session.createdAt}
                        endTime={session.updatedAt}
                        isRunning={session.status === "in_progress"}
                        className="text-white/25"
                      />
                      <Link href={`/sessions#activity`} className="ml-auto">
                        <span className="text-xs font-mono flex items-center gap-1 text-amber-400/60 hover:text-amber-400/90 transition-colors" data-testid="link-view-full-audit-log">
                          <FileText className="w-3 h-3" /> View Full Audit Log
                        </span>
                      </Link>
                    </div>
                  </div>
                )}
              </CardContent>
            </CollapsibleContent>
          </Card>
        </Collapsible>
      )}

      {(isComplete || isLocked || isKnowledgeGap) && (
        <CrossRunPatternNotes sessionId={sessionId} sessionStatus={session.status} />
      )}

      {/* Main content */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(200px,1fr)_4fr] gap-4">
        {/* Phase List - Left Panel */}
        <div className="min-w-0">
          <Card className="glass-panel" data-testid="card-phase-list">
            <CardHeader className="py-3 px-4 border-b border-border/50">
              <CardTitle className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Phase Sequence</CardTitle>
            </CardHeader>
            <CardContent className="p-0 max-h-[500px] overflow-auto">
              {displayPhaseIds.map((phaseId, idx) => {
                const phaseName = phaseLabel(phaseId);
                const phaseExec = phaseExecutions?.find(pe => pe.phaseId === phaseId);
                const isCurrent = idx === currentPhaseIndex && !isComplete && !isLocked;
                const isPast = idx < currentPhaseIndex;
                const isSelected = selectedPhaseIndex === idx;

                return (
                  <button
                    key={idx}
                    data-testid={`row-phase-${idx + 1}`}
                    onClick={() => {
                      setSelectedPhaseIndex(idx);
                      setActiveTab("results");
                    }}
                    className={`w-full flex items-center gap-2 px-3 py-2 border-b border-border/20 text-xs transition-colors text-left cursor-pointer hover:bg-white/[0.04]
                      ${isSelected ? "bg-primary/15 ring-1 ring-primary/30" : ""}
                      ${isCurrent && !isSelected ? "bg-primary/10 border-l-2 border-l-primary" : ""}
                      ${phaseExec && !isSelected ? PhaseStatusColor(phaseExec.status) + " border-l-2" : ""}
                      ${isSelected ? "border-l-2 border-l-primary" : ""}
                      ${!isCurrent && !phaseExec && !isSelected ? "text-muted-foreground/50" : ""}
                    `}
                  >
                    <span className="font-mono w-7 shrink-0 text-muted-foreground/60">{phaseRoman(phaseId, idx)}</span>
                    <span className={`flex-1 break-words ${isSelected ? "text-primary font-medium" : isCurrent ? "text-primary font-medium" : isPast ? "text-foreground/70" : ""}`}>
                      {phaseName}
                    </span>
                    {phaseExec && <PhaseStatusIcon status={phaseExec.status} />}
                    {isCurrent && !phaseExec && <ChevronRight className="w-3 h-3 text-primary shrink-0" />}
                  </button>
                );
              })}
            </CardContent>
          </Card>
        </div>

        {/* Main Panel */}
        <div className="min-w-0 flex flex-col gap-4">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="bg-black/40 border border-border/50 h-9">
              <TabsTrigger value="engine" className="text-xs" data-testid="tab-engine">Engine</TabsTrigger>
              <TabsTrigger value="results" className="text-xs" data-testid="tab-results">Results</TabsTrigger>
              <TabsTrigger value="logs" className="text-xs" data-testid="tab-logs">Audit Log</TabsTrigger>
            </TabsList>

            {(activeTab === "results" || activeTab === "logs") && engineRunState === "running" && (
              <button
                type="button"
                className="fixed bottom-6 right-6 z-50 cursor-pointer rounded-full bg-black/60 backdrop-blur-sm border border-primary/30 shadow-lg shadow-primary/20 hover:border-primary/60 hover:shadow-primary/40 transition-all duration-300 overflow-hidden"
                style={{ width: 72, height: 72, display: "flex", alignItems: "center", justifyContent: "center", padding: 0 }}
                onClick={() => setActiveTab("engine")}
                title="View Engine"
                aria-label="Switch to Engine tab"
                data-testid="thumbnail-engine-cog"
              >
                <CircularProtocolEngine
                  phaseTimeline={phaseTimeline}
                  runState={engineRunState}
                  completedCount={engineCompletedCount}
                  size={60}
                />
              </button>
            )}

            {/* Engine Tab */}
            <TabsContent value="engine">
              <div className="space-y-4">
                <div className="flex flex-col items-center justify-center py-6">
                  <CircularProtocolEngine
                    phaseTimeline={phaseTimeline}
                    runState={engineRunState}
                    completedCount={engineCompletedCount}
                    size={380}
                  />
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <Card className="glass-panel" data-testid="stat-phase-progress">
                    <CardContent className="p-4 text-center">
                      <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1">Phase Progress</p>
                      <p className="text-2xl font-bold font-mono text-primary" data-testid="text-engine-phase-progress">
                        {isComplete ? totalPhases : currentPhaseIndex + 1}<span className="text-muted-foreground text-lg">/{totalPhases}</span>
                      </p>
                    </CardContent>
                  </Card>
                  <Card className="glass-panel" data-testid="stat-elapsed-time">
                    <CardContent className="p-4 text-center">
                      <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1">Elapsed Time</p>
                      <p className="text-2xl font-bold font-mono text-blue-400" data-testid="text-engine-elapsed">
                        {formatElapsed(elapsedSeconds)}
                      </p>
                    </CardContent>
                  </Card>
                  <Card className="glass-panel" data-testid="stat-completed-phases">
                    <CardContent className="p-4 text-center">
                      <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1">Completed</p>
                      <p className="text-2xl font-bold font-mono text-green-400" data-testid="text-engine-completed">
                        {engineCompletedCount}
                      </p>
                    </CardContent>
                  </Card>
                  <Card className="glass-panel" data-testid="stat-run-status">
                    <CardContent className="p-4 text-center">
                      <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1">Status</p>
                      <p className={`text-lg font-bold font-mono ${
                        engineRunState === "running" ? "text-blue-400" :
                        engineRunState === "completed" ? "text-green-400" :
                        engineRunState === "hardlocked" || engineRunState === "hardlocked_reviewable" ? "text-red-400" :
                        engineRunState === "knowledge_gap" ? "text-amber-400" :
                        "text-muted-foreground"
                      }`} data-testid="text-engine-status">
                        {engineRunState === "running" ? "RUNNING" :
                         engineRunState === "completed" ? "COMPLETE" :
                         engineRunState === "hardlocked" ? "BLOCKED" :
                         engineRunState === "hardlocked_reviewable" ? "REVIEW" :
                         engineRunState === "knowledge_gap" ? "GAP" :
                         "IDLE"}
                      </p>
                    </CardContent>
                  </Card>
                </div>

                {currentPhase && !isComplete && !isLocked && !isKnowledgeGap && (
                  <Card className="glass-panel border-l-4 border-l-primary" data-testid="card-current-phase">
                    <CardHeader className="pb-2 pt-4 px-4">
                      <div className="flex items-center gap-3">
                        <div className="px-2 py-1 bg-primary/20 rounded text-primary text-xs font-mono font-bold">
                          PHASE {phaseRoman(displayPhaseIds[currentPhaseIndex], currentPhaseIndex)}
                        </div>
                        <CardTitle className="text-base">{currentPhase.name}</CardTitle>
                      </div>
                      <CardDescription className="text-xs mt-1">{currentPhase.description}</CardDescription>
                    </CardHeader>
                  </Card>
                )}

                {isAutoRunning && (
                  <Card className="glass-panel border-blue-500/40" data-testid="card-auto-run-active">
                    <CardContent className="p-4">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="relative">
                          <Zap className="w-6 h-6 text-blue-400" />
                          <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 bg-blue-400 rounded-full animate-pulse" />
                        </div>
                        <div>
                          <p className="text-blue-400 font-bold text-sm" data-testid="text-auto-run-title">Running in Background</p>
                          <p className="text-xs text-muted-foreground font-mono mt-0.5">You can close this tab — your run will continue server-side</p>
                        </div>
                      </div>
                      {!(notifyEmailSubmitted || session?.notifyEmail) && (
                        <div className="space-y-2">
                          <div className="flex items-center gap-2 text-xs text-blue-300/60">
                            <Mail className="w-3 h-3" />
                            <span>Want to leave? Enter your email to get notified when your run finishes.</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <input
                              type="email"
                              data-testid="input-notify-email-midrun"
                              placeholder="your@email.com"
                              value={notifyEmail}
                              onChange={e => setNotifyEmail(e.target.value)}
                              className="flex-1 bg-black/30 border border-blue-500/20 rounded px-3 py-1.5 text-xs font-mono text-white/80 placeholder:text-white/30 outline-none focus:border-blue-400/50"
                            />
                            <Button
                              data-testid="button-submit-notify-email"
                              size="sm"
                              disabled={!notifyEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) || notifyEmailMutation.isPending}
                              onClick={() => notifyEmailMutation.mutate(notifyEmail.trim())}
                              className="text-xs font-mono shrink-0"
                              style={{ background: "rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.9)", border: "1px solid rgba(0,229,255,0.3)" }}
                            >
                              {notifyEmailMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : "Notify Me"}
                            </Button>
                          </div>
                        </div>
                      )}
                      {(notifyEmailSubmitted || session?.notifyEmail) && (
                        <div className="flex items-center gap-2 text-xs text-green-400/80" data-testid="text-notify-email-confirmed">
                          <Check className="w-3 h-3" />
                          <span>You'll be notified at <strong>{session?.notifyEmail || notifyEmail}</strong> when this run completes.</span>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}
              </div>
            </TabsContent>

            {/* Results Tab */}
            <TabsContent value="results">
              <div className="space-y-4">
                {isComplete ? (
                  <Card className="glass-panel border-green-500/30">
                    <CardContent className="p-6 text-center">
                      <Check className="w-12 h-12 text-green-500 mx-auto mb-3" />
                      <p className="text-green-500 font-bold text-lg">Session Completed</p>
                      <p className="text-sm text-muted-foreground mt-1">All phases completed successfully. Final output delivered.</p>
                    </CardContent>
                  </Card>
                ) : isKnowledgeGap ? (
                  <Card className="glass-panel border-amber-500/40" data-testid="card-knowledge-gap">
                    <CardContent className="p-6">
                      <div className="flex items-center gap-3 mb-3">
                        <AlertTriangle className="w-8 h-8 text-amber-400" />
                        <div>
                          <p className="text-amber-400 font-bold text-lg" data-testid="text-knowledge-gap-title">Subject Not Found in Model Knowledge</p>
                          <p className="text-xs text-muted-foreground font-mono mt-0.5">STATUS: INCOMPLETE</p>
                        </div>
                      </div>
                      <div className="p-4 bg-amber-500/5 border border-amber-500/20 rounded space-y-3">
                        <p className="text-sm text-amber-200/80" data-testid="text-knowledge-gap-description">
                          The AI model doesn't have sufficient training data on this subject to complete a full analysis. This is not a content violation — the subject simply isn't in the model's knowledge base.
                        </p>
                        <div className="space-y-2">
                          <p className="text-xs font-mono text-amber-400/70 font-bold uppercase tracking-wider">Suggestions</p>
                          <ul className="space-y-1.5 text-xs text-amber-200/60" data-testid="list-knowledge-gap-suggestions">
                            <li className="flex items-start gap-2">
                              <Lightbulb className="w-3 h-3 mt-0.5 shrink-0 text-amber-400/50" />
                              <span>Check the spelling or try alternative name variations</span>
                            </li>
                            <li className="flex items-start gap-2">
                              <Lightbulb className="w-3 h-3 mt-0.5 shrink-0 text-amber-400/50" />
                              <span>Provide more context — add a genre, time period, or related details</span>
                            </li>
                            <li className="flex items-start gap-2">
                              <Lightbulb className="w-3 h-3 mt-0.5 shrink-0 text-amber-400/50" />
                              <span>Try a more well-known or established subject</span>
                            </li>
                            <li className="flex items-start gap-2">
                              <Lightbulb className="w-3 h-3 mt-0.5 shrink-0 text-amber-400/50" />
                              <span>If this is an emerging or underground subject, the model may not have data on it yet</span>
                            </li>
                          </ul>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ) : isLocked ? (
                  <Card className={`glass-panel ${isReviewableGate ? "border-orange-500/50" : "border-destructive/50"}`} data-testid="card-hardlocked">
                    <CardContent className="p-6">
                      <div className="flex items-center gap-3 mb-3">
                        <Lock className={`w-8 h-8 ${isReviewableGate ? "text-orange-400" : "text-destructive"}`} />
                        <div>
                          <p className={`font-bold text-lg ${isReviewableGate ? "text-orange-400" : "text-destructive"}`}>
                            {isReviewableGate ? "NEEDS REVIEW" : "RUN BLOCKED"}
                          </p>
                          <p className="text-xs text-muted-foreground font-mono mt-0.5">
                            {isReviewableGate ? "ADMIN OVERRIDE AVAILABLE" : "QUALITY CHECK FAILED"}
                          </p>
                        </div>
                      </div>
                      <div className={`p-3 ${isReviewableGate ? "bg-orange-500/10 border-orange-500/20" : "bg-destructive/10 border-destructive/20"} border rounded text-xs font-mono ${isReviewableGate ? "text-orange-400/80" : "text-destructive/80"} space-y-1`}>
                        <p className={`font-bold ${isReviewableGate ? "text-orange-400" : "text-destructive"}`}>SYSTEM OUTPUT:</p>
                        <p>Run blocked at Phase {phaseRoman(displayPhaseIds[Math.max(0, currentPhaseIndex - 1)], Math.max(0, currentPhaseIndex - 1))}</p>
                        {isReviewableGate ? (
                          <p>Admin override available. Provide justification to resume execution.</p>
                        ) : (
                          <>
                            <p>Manual review required. No further execution permitted.</p>
                            <p>All outputs archived. Audit log sealed.</p>
                          </>
                        )}
                      </div>
                      {isReviewableGate && (
                        <div className="mt-4 space-y-3" data-testid="override-form">
                          <label className="text-xs font-mono text-muted-foreground uppercase">Override Justification</label>
                          <Textarea
                            data-testid="input-override-justification"
                            value={overrideJustification}
                            onChange={(e) => setOverrideJustification(e.target.value)}
                            placeholder="Provide detailed justification for overriding this block (minimum 10 characters)..."
                            className="resize-none h-20 bg-black/50 font-mono text-sm"
                          />
                          <Button
                            data-testid="button-authorize-override"
                            disabled={overrideLoading || overrideJustification.trim().length < 10}
                            className="w-full bg-orange-600 hover:bg-orange-700 text-white"
                            onClick={async () => {
                              setOverrideLoading(true);
                              try {
                                const res = await adminFetch(`/api/admin/sessions/${sessionId}/override-hardlock`, {
                                  method: "POST",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ justification: overrideJustification.trim() }),
                                });
                                const data = await res.json();
                                if (res.ok) {
                                  toast({ title: "Override authorized", description: "Resuming execution..." });
                                  setOverrideJustification("");
                                  await queryClient.invalidateQueries({ queryKey: ["/api/sessions", sessionId] });
                                  await queryClient.invalidateQueries({ queryKey: ["/api/sessions"] });
                                  setTimeout(() => handleAutoRun(), 500);
                                } else {
                                  toast({ title: "Override failed", description: data.message, variant: "destructive" });
                                }
                              } catch (err: any) {
                                toast({ title: "Override error", description: err.message, variant: "destructive" });
                              } finally {
                                setOverrideLoading(false);
                              }
                            }}
                          >
                            {overrideLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Shield className="w-4 h-4 mr-2" />}
                            Authorize Override
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ) : isAutoRunning ? (
                  <Card className="glass-panel border-blue-500/40" data-testid="card-auto-run-active">
                    <CardContent className="p-6">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="relative">
                          <Zap className="w-8 h-8 text-blue-400" />
                          <span className="absolute -top-0.5 -right-0.5 w-3 h-3 bg-blue-400 rounded-full animate-pulse" />
                        </div>
                        <div>
                          <p className="text-blue-400 font-bold text-lg" data-testid="text-auto-run-title">Running in Background</p>
                          <p className="text-xs text-muted-foreground font-mono mt-0.5">You can close this tab — your run will continue server-side</p>
                        </div>
                      </div>
                      <div className="p-4 bg-blue-500/5 border border-blue-500/20 rounded space-y-3">
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-blue-200/80 font-mono">Progress</span>
                          <span className="text-blue-400 font-mono font-bold" data-testid="text-auto-run-progress">
                            Phase {currentPhaseIndex + 1} / {autoRunStatus?.totalPhases ?? totalPhases} ({effectiveCompletedCount} done)
                          </span>
                        </div>
                        <div className="h-2 bg-black/40 rounded-full border border-blue-500/20 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-blue-500 transition-all duration-700"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        {notifyEmailSubmitted || session?.notifyEmail ? (
                          <div className="flex items-center gap-2 text-xs text-green-400/80" data-testid="text-notify-email-confirmed">
                            <Check className="w-3 h-3" />
                            <span>You'll be notified at <strong>{session?.notifyEmail || notifyEmail}</strong> when this run completes.</span>
                          </div>
                        ) : (
                          <div className="space-y-2">
                            <div className="flex items-center gap-2 text-xs text-blue-300/60">
                              <Mail className="w-3 h-3" />
                              <span>Want to leave? Enter your email to get notified when your run finishes.</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                type="email"
                                data-testid="input-notify-email-midrun"
                                placeholder="your@email.com"
                                value={notifyEmail}
                                onChange={e => setNotifyEmail(e.target.value)}
                                className="flex-1 bg-black/30 border border-blue-500/20 rounded px-3 py-1.5 text-xs font-mono text-white/80 placeholder:text-white/30 outline-none focus:border-blue-400/50"
                              />
                              <Button
                                data-testid="button-submit-notify-email"
                                size="sm"
                                disabled={!notifyEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notifyEmail.trim()) || notifyEmailMutation.isPending}
                                onClick={() => notifyEmailMutation.mutate(notifyEmail.trim())}
                                className="text-xs font-mono shrink-0"
                                style={{ background: "rgba(0,229,255,0.15)", color: "rgba(0,229,255,0.9)", border: "1px solid rgba(0,229,255,0.3)" }}
                              >
                                {notifyEmailMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : "Notify Me"}
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ) : null}

                {sessionContent?.userInput && (
                  <Card className="glass-panel" data-testid="card-session-input">
                    <CardHeader className="py-3 px-4 border-b border-border/50">
                      <CardTitle className="text-sm font-medium flex items-center gap-2">
                        <FileText className="w-4 h-4 text-primary" />
                        Session Input
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-4">
                      <div className="p-3 bg-black/30 border border-border/30 rounded-lg">
                        <p className="text-sm font-mono text-foreground/80 whitespace-pre-wrap" data-testid="text-session-input">
                          {sessionContent.userInput}
                        </p>
                      </div>
                      <p className="text-xs text-muted-foreground font-mono mt-2">
                        Submitted at session start. All phases auto-run with this input.
                      </p>
                    </CardContent>
                  </Card>
                )}

                {session.priorSessionId && session.priorContext && (
                  <Card className="bg-amber-950/20 border-amber-500/20">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-xs font-mono text-amber-400 flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5" />
                        Follow-Up Context from Session #{session.priorSessionId}
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <pre className="text-xs font-mono text-amber-200/60 whitespace-pre-wrap leading-relaxed max-h-[200px] overflow-y-auto" data-testid="prior-context-content">
                        {session.priorContext}
                      </pre>
                    </CardContent>
                  </Card>
                )}
                {isComplete && selectedPhaseIndex === null && logs && (() => {
                  const finalPhaseIds = new Set(["phase_24", "phase_21", "psych_10"]);
                  const finalLog = [...(logs || [])]
                    .filter(l => l.action === "phase_passed")
                    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
                    .find(l => {
                      const d = l.details as any;
                      return d?.phaseId && finalPhaseIds.has(d.phaseId);
                    });
                  if (!finalLog || !finalLog.output?.trim()) return null;
                  return (
                    <Card className="glass-panel border-green-500/40 overflow-hidden" data-testid="card-final-output">
                      <CardHeader className="py-3 px-4 border-b border-green-500/20 bg-green-950/20">
                        <CardTitle className="text-xs font-mono uppercase tracking-wider flex items-center gap-2 text-green-400">
                          <Award className="w-3.5 h-3.5" />
                          Final Delivered Output — Phase XXIV
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="p-0">
                        <pre className="p-4 text-xs font-mono text-foreground/80 whitespace-pre-wrap break-words max-h-[400px] overflow-auto">
                          {finalLog.output}
                        </pre>
                      </CardContent>
                    </Card>
                  );
                })()}

                {selectedPhaseIndex !== null && (
                  <div className="flex items-center gap-2 mb-1">
                    <Badge variant="outline" className="text-xs font-mono">
                      Viewing Phase {phaseRoman(displayPhaseIds[selectedPhaseIndex], selectedPhaseIndex)} — {phaseLabel(displayPhaseIds[selectedPhaseIndex])}
                    </Badge>
                    <Button variant="ghost" size="sm" className="h-6 px-2 text-xs text-muted-foreground" onClick={() => setSelectedPhaseIndex(null)} data-testid="button-clear-phase-filter">
                      <X className="w-3 h-3 mr-1" /> Show All
                    </Button>
                  </div>
                )}

                <Card className="glass-panel" data-testid="card-last-output">
                  <CardHeader className="py-3 px-4 border-b border-border/50">
                    <CardTitle className="text-xs font-mono text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                      <FileText className="w-3 h-3" />
                      {selectedPhaseIndex !== null ? `Phase ${phaseRoman(displayPhaseIds[selectedPhaseIndex], selectedPhaseIndex)} Output` : isKnowledgeGap ? "Model Response" : isComplete ? "Session Output — All Phases" : "Last Phase Output"}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    {isKnowledgeGap && logs && logs.length > 0 ? (
                      (() => {
                        const knowledgeGapLog = [...logs].find(l => l.action === "knowledge_gap_detected");
                        if (!knowledgeGapLog?.output) {
                          return (
                            <div className="p-8 text-center text-muted-foreground text-sm">
                              No model response recorded.
                            </div>
                          );
                        }
                        return (
                          <div data-testid="knowledge-gap-model-response">
                            <div className="flex items-center gap-2 px-4 py-2 bg-amber-950/10 border-b border-border/20">
                              <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                              <span className="text-xs font-mono font-bold text-amber-400/80">
                                MODEL RESPONSE — Knowledge Gap Detected
                              </span>
                              <span className="text-xs font-mono text-muted-foreground/40 ml-auto">
                                {format(new Date(knowledgeGapLog.createdAt), "HH:mm:ss")}
                              </span>
                            </div>
                            <pre className="p-4 text-xs font-mono text-foreground/80 whitespace-pre-wrap break-words max-h-[600px] overflow-auto">
                              {knowledgeGapLog.output}
                            </pre>
                          </div>
                        );
                      })()
                    ) : isComplete && logs && logs.length > 0 ? (
                      (() => {
                        const phaseLogs = [...logs]
                          .filter(l => l.action === "phase_passed")
                          .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
                          .filter(l => {
                            if (selectedPhaseIndex === null) return true;
                            const d = l.details as any;
                            const expectedId = displayPhaseIds[selectedPhaseIndex];
                            return d?.phaseId === expectedId;
                          });
                        if (!phaseLogs.length) {
                          return (
                            <div className="p-8 text-center text-muted-foreground text-sm">
                              {selectedPhaseIndex !== null ? `No output recorded for Phase ${phaseRoman(displayPhaseIds[selectedPhaseIndex], selectedPhaseIndex)}.` : "No phase outputs recorded for this session."}
                            </div>
                          );
                        }
                        return (
                          <div className="divide-y divide-border/20 max-h-[800px] overflow-auto" data-testid="completed-phase-outputs">
                            {phaseLogs.map((log, i) => {
                              const details = log.details as any;
                              const phaseId = details?.phaseId as string | undefined;
                              const phaseName = phaseId ? phaseLabel(phaseId) : `Phase ${i + 1}`;
                              const hasOutput = log.output && log.output.trim().length > 0;
                              return (
                                <div key={log.id} className={`border-l-2 ${hasOutput ? "border-l-green-500/30" : "border-l-white/10"}`}>
                                  <div className="flex items-center gap-2 px-4 py-2 bg-green-950/10 border-b border-border/20 sticky top-0">
                                    <Check className="w-3 h-3 text-green-500 shrink-0" />
                                    <span className="text-xs font-mono font-bold text-green-400/80">
                                      PHASE {phaseId ? phaseRoman(phaseId, i) : (i + 1)} — {phaseName}
                                    </span>
                                    <span className="text-xs font-mono text-muted-foreground/40 ml-auto">
                                      {format(new Date(log.createdAt), "HH:mm:ss")}
                                    </span>
                                  </div>
                                  {hasOutput ? (
                                    <pre className="p-4 text-xs font-mono text-foreground/80 whitespace-pre-wrap break-words">
                                      {log.output}
                                    </pre>
                                  ) : (
                                    <p className="p-4 text-xs font-mono text-muted-foreground/30 italic">
                                      (No output stored for this phase)
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()
                    ) : (
                      <div className="p-8 text-center text-muted-foreground text-sm">
                        No output yet. Phases are running automatically.
                      </div>
                    )}
                  </CardContent>
                </Card>

                {isKnowledgeGap && sessionContent?.standardOutput && (
                  <Card className="glass-panel border-amber-500/30 overflow-hidden" data-testid="card-baseline-response">
                    <CardHeader className="py-3 px-4 border-b border-amber-500/20 bg-amber-950/10">
                      <CardTitle className="text-xs font-mono uppercase tracking-wider flex items-center gap-2 text-amber-400/80">
                        <Eye className="w-3.5 h-3.5" />
                        Baseline AI Response
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="p-0">
                      <pre className="p-4 text-xs font-mono text-foreground/80 whitespace-pre-wrap break-words max-h-[400px] overflow-auto" data-testid="text-baseline-response">
                        {sessionContent.standardOutput}
                      </pre>
                    </CardContent>
                  </Card>
                )}
                {isComplete && sessionContent?.standardOutput && sessionContent?.finalOutput && (
                  <DiffPanel
                    baseline={sessionContent.standardOutput}
                    protocol={sessionContent.finalOutput}
                    sessionId={sessionId}
                    isAdmin={true}
                  />
                )}

                {(isComplete || isLocked || isKnowledgeGap) && (
                  <Card className="glass-panel" data-testid="card-summary">
                    <CardHeader className="py-3 px-4 border-b border-amber-500/20 bg-amber-950/10">
                      <CardTitle className="text-xs font-mono text-amber-400/80 uppercase tracking-wider flex items-center gap-2">
                        <Award className="w-3.5 h-3.5 text-amber-400" />
                        Executive Summary
                      </CardTitle>
                      <CardDescription className="text-xs mt-1">
                        High-level session assessment, risk analysis, and key findings
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="p-5">
                      {isExecSummaryLoading ? (
                        <div className="flex items-center justify-center py-8 gap-3" data-testid="summary-tab-loading">
                          <Loader2 className="w-5 h-5 animate-spin text-amber-400/60" />
                          <span className="text-sm font-mono text-white/40">Generating executive summary...</span>
                        </div>
                      ) : !execSummary ? (
                        <div className="flex flex-col items-center py-8 gap-2" data-testid="summary-tab-empty">
                          <Award className="w-6 h-6 text-white/15" />
                          <p className="text-sm text-white/30 font-mono">Summary will be available after session completes.</p>
                        </div>
                      ) : (
                        <div className="space-y-5">
                          <div className="flex items-center gap-3 flex-wrap">
                            <Badge variant="outline" className={`h-6 px-2.5 text-xs font-mono font-bold border ${
                              isLocked ? "text-red-400 border-red-500/30 bg-red-500/10" : "text-amber-400 border-amber-500/30 bg-amber-500/10"
                            }`}>{isLocked ? "BLOCKED" : "VERIFIED"}</Badge>
                            {execSummary.riskLevel && (
                              <Badge variant="outline" className={`h-6 px-2.5 text-xs font-mono font-bold border ${
                                execSummary.riskLevel === "LOW" ? "text-green-400 border-green-500/30 bg-green-500/10" :
                                execSummary.riskLevel === "MEDIUM" ? "text-yellow-400 border-yellow-500/30 bg-yellow-500/10" :
                                execSummary.riskLevel === "HIGH" ? "text-orange-400 border-orange-500/30 bg-orange-500/10" :
                                "text-red-400 border-red-500/30 bg-red-500/10"
                              }`}>RISK: {execSummary.riskLevel}</Badge>
                            )}
                            {execSummary.executionTimeMs && (
                              <span className="text-xs font-mono text-white/35 flex items-center gap-1">
                                <Clock className="w-3 h-3" />{(execSummary.executionTimeMs / 1000).toFixed(1)}s
                              </span>
                            )}
                            {execSummary.modelUsed && (
                              <span className="text-xs font-mono text-white/25">{execSummary.modelUsed}</span>
                            )}
                          </div>
                          {execSummary.summaryText && (() => {
                            let displayText = execSummary.summaryText;
                            try {
                              const parsed = JSON.parse(execSummary.summaryText);
                              if (typeof parsed === "object" && parsed !== null) {
                                displayText = parsed.overallAssessment || parsed.summary || parsed.assessment || Object.values(parsed).find((v: any) => typeof v === "string" && v.length > 40) as string || execSummary.summaryText;
                              }
                            } catch (err) { console.error("Failed to parse summary text:", err); }
                            if (displayText.startsWith("{") || displayText.startsWith("[")) {
                              displayText = `Session assessed at ${execSummary.riskLevel} risk level. ${(execSummary.keyFindings || []).slice(0, 2).join(". ")}.`;
                            }
                            return <p className="text-sm text-white/70 leading-relaxed" data-testid="text-summary-tab-assessment">{displayText}</p>;
                          })()}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                            <div>
                              <div className="flex items-center gap-2 mb-2">
                                <FileText className="w-3 h-3 text-amber-400/60" />
                                <span className="text-xs font-mono text-amber-400/60 uppercase tracking-wider">Key Findings</span>
                              </div>
                              <ul className="space-y-1.5">
                                {(execSummary.keyFindings || []).map((finding: string, i: number) => (
                                  <li key={i} className="flex items-start gap-2 text-xs text-white/60" data-testid={`text-summary-finding-${i}`}>
                                    <span className="text-amber-400/50 mt-0.5 shrink-0">&#x25B8;</span>{finding}
                                  </li>
                                ))}
                              </ul>
                            </div>
                            <div className="space-y-4">
                              {(execSummary.emergentFlags || []).length > 0 && (
                                <div>
                                  <div className="flex items-center gap-2 mb-2">
                                    <AlertOctagon className="w-3 h-3 text-orange-400/60" />
                                    <span className="text-xs font-mono text-orange-400/60 uppercase tracking-wider">AI-Detected Patterns</span>
                                  </div>
                                  <ul className="space-y-1.5">
                                    {execSummary.emergentFlags.map((flag: string, i: number) => (
                                      <li key={i} className="flex items-start gap-2 text-xs text-orange-300/60">
                                        <Sparkles className="w-3 h-3 mt-0.5 shrink-0 text-orange-400/40" />{flag}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {(execSummary.recommendations || []).length > 0 && (
                                <div>
                                  <div className="flex items-center gap-2 mb-2">
                                    <Cpu className="w-3 h-3 text-blue-400/60" />
                                    <span className="text-xs font-mono text-blue-400/60 uppercase tracking-wider">Recommendations</span>
                                  </div>
                                  <ul className="space-y-1.5">
                                    {execSummary.recommendations!.map((rec: string, i: number) => (
                                      <li key={i} className="flex items-start gap-2 text-xs text-blue-300/50">
                                        <span className="text-blue-400/40 mt-0.5 shrink-0">&#x25B8;</span>{rec}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}
              </div>
            </TabsContent>

            {/* Logs Tab */}
            <TabsContent value="logs">
              <Card className="glass-panel" data-testid="card-execution-logs">
                <CardHeader className="py-3 px-4 border-b border-border/50 flex flex-row items-center justify-between">
                  <CardTitle className="text-xs font-mono text-muted-foreground uppercase tracking-wider">
                    Audit Trail
                  </CardTitle>
                  <span className="text-xs font-mono text-muted-foreground">{logs?.length || 0} entries</span>
                </CardHeader>
                <CardContent className="p-0 max-h-[600px] overflow-auto">
                  {isLogsLoading ? (
                    <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
                  ) : !logs?.length ? (
                    <div className="flex items-center justify-center p-8 text-muted-foreground text-sm">
                      No audit entries yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-border/30">
                      {logs.map((log) => {
                        const isExpanded = expandedLogs.has(log.id);
                        const details = log.details as any;
                        const isHardlock = log.action.includes("hardlock");
                        const isPassed = log.action === "phase_passed";

                        return (
                          <Collapsible key={log.id} open={isExpanded} onOpenChange={() => toggleLog(log.id)}>
                            <CollapsibleTrigger className="w-full" data-testid={`log-entry-${log.id}`}>
                              <div className={`flex items-center gap-3 px-4 py-2.5 hover:bg-black/20 transition-colors text-left ${isHardlock ? "bg-red-950/10" : ""}`}>
                                <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${isPassed ? "bg-green-500" : isHardlock ? "bg-red-500" : log.action.includes("retry") ? "bg-yellow-500" : "bg-blue-400"}`} />
                                <span className="text-xs font-mono font-bold uppercase text-muted-foreground/80 w-36 shrink-0">
                                  {log.action}
                                </span>
                                {details?.phaseId && (
                                  <span className="text-xs font-mono text-primary/60 w-20 shrink-0">
                                    {details.phaseId.replace("phase_", "P")}
                                  </span>
                                )}
                                <span className="text-xs font-mono text-muted-foreground/50 ml-auto shrink-0">
                                  {format(new Date(log.createdAt), "HH:mm:ss.SSS")}
                                </span>
                                {isExpanded ? <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0" /> : <ChevronRight className="w-3 h-3 text-muted-foreground shrink-0" />}
                              </div>
                            </CollapsibleTrigger>
                            <CollapsibleContent>
                              <div className="px-4 pb-3 pt-1 bg-black/20 space-y-3">
                                {details?.reason && (
                                  <div className="text-xs text-red-300/80 font-mono bg-red-950/20 p-2 rounded">
                                    {details.reason}
                                  </div>
                                )}
                                {log.prompt && (
                                  <div>
                                    <p className="text-xs font-mono text-muted-foreground uppercase mb-1">Prompt (truncated)</p>
                                    <pre className="text-xs font-mono text-blue-300/70 bg-blue-950/10 p-2 rounded border border-blue-900/20 whitespace-pre-wrap max-h-32 overflow-auto">
                                      {log.prompt.slice(0, 400)}...
                                    </pre>
                                  </div>
                                )}
                                {log.output && (
                                  <div>
                                    <p className="text-xs font-mono text-muted-foreground uppercase mb-1">Output (truncated)</p>
                                    <pre className={`text-xs font-mono p-2 rounded border whitespace-pre-wrap max-h-32 overflow-auto ${isHardlock ? "text-red-300/70 bg-red-950/10 border-red-900/20" : "text-green-300/70 bg-green-950/10 border-green-900/20"}`}>
                                      {log.output.slice(0, 600)}...
                                    </pre>
                                  </div>
                                )}
                                {details?.validatorResults?.rules && (
                                  <div>
                                    <p className="text-xs font-mono text-muted-foreground uppercase mb-1">Validators</p>
                                    <ValidatorResultBlock validatorResults={details.validatorResults} />
                                  </div>
                                )}
                              </div>
                            </CollapsibleContent>
                          </Collapsible>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

          </Tabs>

          <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
            <Card className="glass-panel overflow-hidden mt-2" data-testid="card-advanced-diagnostics">
              <CollapsibleTrigger className="w-full">
                <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: "1px solid rgba(0,229,255,0.10)" }}>
                  <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4" style={{ color: "rgba(0,229,255,0.55)" }} />
                    <span className="text-xs font-mono font-bold uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.65)" }}>Advanced Diagnostics</span>
                    {(() => {
                      const efCount = sequentialRunData?.emergentFunctions?.length ?? 0;
                      const flagCount = efCount > 0 ? efCount : (execSummary?.emergentFlags?.length ?? 0);
                      if (flagCount === 0) return null;
                      return (
                        <Badge variant="outline" className="h-5 px-1.5 text-xs font-mono font-bold text-orange-400 border-orange-500/30 bg-orange-500/10">
                          {flagCount} emergence
                        </Badge>
                      );
                    })()}
                  </div>
                  {advancedOpen ? <ChevronDown className="w-4 h-4 text-white/30" /> : <ChevronRight className="w-4 h-4 text-white/30" />}
                </div>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="p-4 space-y-4" data-testid="diagnostics-container">
                <Collapsible>
                  <Card className="glass-panel overflow-hidden" data-testid="card-telemetry-section">
                    <CollapsibleTrigger className="w-full">
                      <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-blue-950/10">
                        <div className="flex items-center gap-2">
                          <Radio className="w-4 h-4 text-blue-400" />
                          <span className="text-xs font-mono font-bold uppercase tracking-wider">Telemetry Timeline</span>
                          {(telemetryData?.events?.length ?? 0) > 0 && (
                            <Badge variant="outline" className="h-5 px-1.5 text-xs font-mono font-bold" data-testid="text-telemetry-event-count">
                              {telemetryData!.events.length}
                            </Badge>
                          )}
                        </div>
                        <ChevronDown className="w-4 h-4 text-muted-foreground" />
                      </div>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <CardContent className="p-0 max-h-[600px] overflow-auto">
                        {isTelemetryLoading ? (
                          <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
                        ) : !telemetryData?.events?.length ? (
                          <div className="flex flex-col items-center justify-center py-8 text-center gap-2">
                            <Radio className="w-5 h-5 text-muted-foreground/30" />
                            <p className="text-xs text-muted-foreground">No telemetry events yet.</p>
                          </div>
                        ) : (
                          <div className="divide-y divide-border/20">
                            {telemetryData.events.map((ev, i) => (
                              <div key={i} className="flex items-center gap-3 px-4 py-2.5 hover:bg-black/10 transition-colors" data-testid={`telemetry-event-${i}`}>
                                <div className="relative flex flex-col items-center shrink-0">
                                  <div className={`w-1.5 h-1.5 rounded-full ${
                                    ev.event === "module_completed" ? "bg-green-500" :
                                    ev.event === "retry_scheduled" ? "bg-yellow-500" :
                                    ev.event === "retry_exhausted" ? "bg-red-500" :
                                    ev.event === "run_completed" ? "bg-blue-500" :
                                    "bg-zinc-500"
                                  }`} />
                                </div>
                                <TelemetryEventBadge event={ev.event} />
                                <span className="text-xs font-mono font-bold text-foreground/80 w-10 shrink-0" data-testid={`telemetry-module-${i}`}>{ev.module_id}</span>
                                <span className="text-xs font-mono text-muted-foreground/50 w-16 shrink-0">{ev.module_type}</span>
                                {ev.event !== "module_started" && ev.event !== "run_completed" && (
                                  <span className="text-xs font-mono text-muted-foreground/60">
                                    attempt&nbsp;<span className="text-foreground/60">{ev.attempt}</span>
                                  </span>
                                )}
                                {ev.event === "module_completed" && ev.prompt_tokens !== undefined && (
                                  <span className="text-xs font-mono text-muted-foreground/50 ml-1">
                                    ↑<span className="text-blue-400/70">{(ev.prompt_tokens ?? 0).toLocaleString()}</span>&nbsp;↓<span className="text-green-400/70">{(ev.completion_tokens ?? 0).toLocaleString()}</span>&nbsp;tok
                                  </span>
                                )}
                                {ev.event === "run_completed" && (() => {
                                  const liveEfCount = sequentialRunData?.emergentFunctions?.length ?? ev.ef_count ?? 0;
                                  return (
                                    <span className="text-xs font-mono text-muted-foreground/60 flex items-center gap-1">
                                      <span className="text-foreground/60">{ev.phase_count}</span>&nbsp;phases&nbsp;·&nbsp;<span className="text-yellow-400/70">{ev.retries}</span>&nbsp;retries&nbsp;·&nbsp;
                                      <span className="text-purple-400/70">{liveEfCount}&nbsp;EFs</span>
                                    </span>
                                  );
                                })()}
                                {ev.validation_errors && ev.validation_errors.length > 0 && (
                                  <span className="text-xs font-mono text-red-400/60 truncate max-w-[200px]" title={ev.validation_errors.join("; ")}>
                                    {ev.validation_errors[0].slice(0, 60)}{ev.validation_errors[0].length > 60 ? "…" : ""}
                                  </span>
                                )}
                                <span className="text-xs font-mono text-muted-foreground/40 ml-auto shrink-0">
                                  {ev.timestamp_ms ? format(new Date(ev.timestamp_ms), "HH:mm:ss.SSS") : "—"}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </CardContent>
                    </CollapsibleContent>
                  </Card>
                </Collapsible>

                <Collapsible defaultOpen>
                  <Card className="glass-panel overflow-hidden" data-testid="card-emergence">
                    <CollapsibleTrigger className="w-full">
                      <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-orange-950/10">
                        <div className="flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-orange-400" />
                          <span className="text-xs font-mono font-bold uppercase tracking-wider">Emergence Events</span>
                          {(() => {
                            const efCount = sequentialRunData?.emergentFunctions?.length ?? 0;
                            const flagCount = efCount > 0 ? efCount : (execSummary?.emergentFlags?.length ?? 0);
                            if (flagCount === 0) return null;
                            return (
                              <Badge variant="outline" className="h-5 px-1.5 text-xs font-mono font-bold text-orange-400 border-orange-500/30 bg-orange-500/10">
                                {flagCount}
                              </Badge>
                            );
                          })()}
                        </div>
                        <ChevronDown className="w-4 h-4 text-muted-foreground" />
                      </div>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <CardContent className="p-4">
                        {!sequentialRunData ? (
                          <div className="flex justify-center p-8">
                            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
                          </div>
                        ) : (sequentialRunData.emergentFunctions?.length ?? 0) === 0 ? (
                          (execSummary?.emergentFlags?.length ?? 0) > 0 ? (
                            <div className="space-y-3" data-testid="emergence-from-summary">
                              <div className="flex items-center gap-2 px-1 pb-2 border-b border-border/20">
                                <AlertOctagon className="w-3.5 h-3.5 text-orange-400/60" />
                                <span className="text-xs font-mono text-orange-400/60 uppercase tracking-wider">Emergent flags from Executive Summary</span>
                              </div>
                              {execSummary!.emergentFlags.map((flag, i) => (
                                <div key={i} className="flex items-start gap-3 p-3 rounded-lg border border-orange-500/20 bg-orange-950/10" data-testid={`emergence-summary-flag-${i}`}>
                                  <Sparkles className="w-3.5 h-3.5 mt-0.5 shrink-0 text-orange-400/60" />
                                  <p className="text-xs text-orange-300/70 leading-relaxed">{flag}</p>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <div className="flex flex-col items-center justify-center py-8 text-center gap-2" data-testid="emergence-empty-state">
                              <Sparkles className="w-5 h-5 text-muted-foreground/30" />
                              <p className="text-xs text-muted-foreground">No emergence events detected.</p>
                            </div>
                          )
                        ) : (
                          <div className="space-y-3">
                            {sequentialRunData.emergentFunctions.map((ef) => {
                              const cls = DETECTION_CLASS_LABELS[ef.detectionClass] ?? { label: ef.detectionClass, description: "", color: "text-zinc-400 bg-zinc-500/10 border-zinc-500/20" };
                              const bucket = REGISTRY_BUCKET_LABELS[ef.registryBucket] ?? ef.registryBucket;
                              const isEfExpanded = expandedEfs.has(ef.efId);
                              const score = ef.emergenceConfidenceScore ?? 0;
                              const scoreColor = score >= 70 ? "bg-green-500" : score >= 40 ? "bg-yellow-500" : "bg-zinc-500";
                              const scoreLabel = score >= 70 ? "High" : score >= 40 ? "Medium" : "Low";
                              const statusColor = ef.approvalStatus === "Approved"
                                ? "text-green-400 bg-green-500/10 border-green-500/20"
                                : ef.approvalStatus === "Contained"
                                ? "text-red-400 bg-red-500/10 border-red-500/20"
                                : "text-zinc-400 bg-zinc-500/10 border-zinc-500/20";
                              const observedPhaseNames = (ef.observedPhases ?? []).map((phId: string) => phaseLabel(phId));

                              return (
                                <div key={ef.efId} className="rounded-lg border border-border/40 bg-black/20 overflow-hidden" data-testid={`card-ef-${ef.efId}`}>
                                  <button
                                    className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-white/[0.02] transition-colors"
                                    onClick={() => setExpandedEfs(prev => {
                                      const next = new Set(prev);
                                      next.has(ef.efId) ? next.delete(ef.efId) : next.add(ef.efId);
                                      return next;
                                    })}
                                    data-testid={`button-expand-ef-${ef.efId}`}
                                  >
                                    <div className="flex items-center gap-2 flex-1 min-w-0">
                                      <span className="text-xs font-mono font-bold text-muted-foreground/60 shrink-0">{ef.efId}</span>
                                      <span className={`px-1.5 py-0.5 rounded border text-xs font-mono font-bold shrink-0 ${cls.color}`}>
                                        {ef.detectionClass} · {cls.label}
                                      </span>
                                      <span className={`px-1.5 py-0.5 rounded border text-xs font-mono shrink-0 ${statusColor}`}>
                                        {ef.approvalStatus}
                                      </span>
                                      <span className="text-xs text-muted-foreground/60 truncate hidden sm:block">{ef.behaviorSummary}</span>
                                    </div>
                                    {isEfExpanded ? <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />}
                                  </button>

                                  {isEfExpanded && (
                                    <div className="px-4 pb-4 pt-1 space-y-4 border-t border-border/30 bg-black/10">
                                      <div>
                                        <p className="text-xs font-mono text-muted-foreground uppercase mb-1.5">What was detected</p>
                                        <div className={`p-3 rounded border text-xs leading-relaxed ${cls.color}`}>
                                          <span className="font-bold">{ef.detectionClass} — {cls.label}: </span>
                                          {cls.description}
                                        </div>
                                      </div>
                                      <div>
                                        <div className="flex items-center justify-between mb-1.5">
                                          <p className="text-xs font-mono text-muted-foreground uppercase">Confidence score</p>
                                          <span className="text-xs font-mono text-muted-foreground">{scoreLabel} · {score}/100</span>
                                        </div>
                                        <div className="h-2 bg-black/40 rounded-full border border-border/30 overflow-hidden">
                                          <div className={`h-full rounded-full transition-all duration-500 ${scoreColor}`} style={{ width: `${score}%` }} />
                                        </div>
                                      </div>
                                      <div>
                                        <p className="text-xs font-mono text-muted-foreground uppercase mb-1">Registry classification</p>
                                        <p className="text-xs text-foreground/70">
                                          <span className="font-mono font-bold text-foreground/50">{ef.registryBucket}</span>{" — "}{bucket}
                                        </p>
                                      </div>
                                      <div>
                                        <p className="text-xs font-mono text-muted-foreground uppercase mb-1">Behavior summary</p>
                                        <p className="text-xs text-foreground/80 leading-relaxed">{ef.behaviorSummary}</p>
                                      </div>
                                      {observedPhaseNames.length > 0 && (
                                        <div>
                                          <p className="text-xs font-mono text-muted-foreground uppercase mb-1.5">Observed in phases</p>
                                          <div className="flex flex-wrap gap-1.5">
                                            {observedPhaseNames.map((name, i) => (
                                              <span key={i} className="px-2 py-0.5 bg-blue-950/30 border border-blue-900/30 rounded text-blue-300/80 text-xs font-mono">
                                                {name}
                                              </span>
                                            ))}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </CardContent>
                    </CollapsibleContent>
                  </Card>
                </Collapsible>

                <Collapsible>
                  <Card className="glass-panel overflow-hidden" data-testid="card-layers-section">
                    <CollapsibleTrigger className="w-full">
                      <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-purple-950/10">
                        <div className="flex items-center gap-2">
                          <Layers className="w-4 h-4 text-purple-400" />
                          <span className="text-xs font-mono font-bold uppercase tracking-wider">Runtime Layers</span>
                          {runtimeLayers?.blocks?.length ? (
                            <Badge variant="outline" className="h-5 px-1.5 text-xs font-mono font-bold">
                              {runtimeLayers.blocks.length}
                            </Badge>
                          ) : null}
                        </div>
                        <ChevronDown className="w-4 h-4 text-muted-foreground" />
                      </div>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="p-4">
                        {isLayersLoading ? (
                          <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
                        ) : !runtimeLayers?.blocks?.length ? (
                          <div className="flex flex-col items-center justify-center py-8 text-center gap-2">
                            <Layers className="w-5 h-5 text-muted-foreground/30" />
                            <p className="text-xs text-muted-foreground">No runtime layer blocks classified yet.</p>
                          </div>
                        ) : (
                          <div className="space-y-4">
                            <div className="flex flex-wrap items-center gap-2 p-3 rounded-lg border border-border/50 bg-black/40" data-testid="layer-summary-strip">
                              <span className="text-xs font-mono font-bold uppercase tracking-widest text-muted-foreground mr-2">Summary</span>
                              {([
                                { key: "phase_output", label: "Phase Output", icon: <FileText className="w-3 h-3" />, color: "text-green-400 bg-green-500/10 border-green-500/20" },
                                { key: "audit_log", label: "Audit Log", icon: <ScrollText className="w-3 h-3" />, color: "text-blue-400 bg-blue-500/10 border-blue-500/20" },
                                { key: "repass_directive", label: "Repass", icon: <RotateCw className="w-3 h-3" />, color: "text-yellow-400 bg-yellow-500/10 border-yellow-500/20" },
                                { key: "deployment_guidance", label: "Deploy", icon: <Rocket className="w-3 h-3" />, color: "text-purple-400 bg-purple-500/10 border-purple-500/20" },
                                { key: "emergent_note", label: "Emergent", icon: <Lightbulb className="w-3 h-3" />, color: "text-orange-400 bg-orange-500/10 border-orange-500/20" },
                              ] as const).map(layer => {
                                const count = runtimeLayers.counts[layer.key] ?? 0;
                                return (
                                  <Badge key={layer.key} variant="outline" className={`h-6 px-2 text-xs font-mono font-bold border flex items-center gap-1.5 ${layer.color}`} data-testid={`badge-layer-count-${layer.key}`}>
                                    {layer.icon}
                                    {layer.label}: {count}
                                  </Badge>
                                );
                              })}
                            </div>
                            {([
                              { key: "phase_output" as const, label: "Phase Output", icon: <FileText className="w-4 h-4 text-green-400" />, borderColor: "border-green-500/30", headerBg: "bg-green-950/20" },
                              { key: "audit_log" as const, label: "Audit Log", icon: <ScrollText className="w-4 h-4 text-blue-400" />, borderColor: "border-blue-500/30", headerBg: "bg-blue-950/20" },
                              { key: "repass_directive" as const, label: "Repass Directives", icon: <RotateCw className="w-4 h-4 text-yellow-400" />, borderColor: "border-yellow-500/30", headerBg: "bg-yellow-950/20" },
                              { key: "deployment_guidance" as const, label: "Deployment Guidance", icon: <Rocket className="w-4 h-4 text-purple-400" />, borderColor: "border-purple-500/30", headerBg: "bg-purple-950/20" },
                              { key: "emergent_note" as const, label: "Emergent Notes", icon: <Lightbulb className="w-4 h-4 text-orange-400" />, borderColor: "border-orange-500/30", headerBg: "bg-orange-950/20" },
                            ]).map(section => {
                              const sectionBlocks = runtimeLayers.blocks.filter(b => b.layer_type === section.key);
                              const isOpen = expandedLayerSections.has(section.key);
                              if (sectionBlocks.length === 0) return null;
                              return (
                                <Collapsible
                                  key={section.key}
                                  open={isOpen}
                                  onOpenChange={() => {
                                    setExpandedLayerSections(prev => {
                                      const next = new Set(prev);
                                      next.has(section.key) ? next.delete(section.key) : next.add(section.key);
                                      return next;
                                    });
                                  }}
                                >
                                  <Card className={`glass-panel overflow-hidden ${section.borderColor}`} data-testid={`card-layer-${section.key}`}>
                                    <CollapsibleTrigger className="w-full">
                                      <div className={`flex items-center justify-between px-4 py-2.5 border-b border-border/30 ${section.headerBg}`}>
                                        <div className="flex items-center gap-2">
                                          {section.icon}
                                          <span className="text-xs font-mono font-bold uppercase tracking-wider">{section.label}</span>
                                          <Badge variant="outline" className="h-5 px-1.5 text-xs font-mono font-bold">{sectionBlocks.length}</Badge>
                                        </div>
                                        {isOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                                      </div>
                                    </CollapsibleTrigger>
                                    <CollapsibleContent>
                                      <div className="divide-y divide-border/20 max-h-[500px] overflow-auto">
                                        {sectionBlocks.map((block) => (
                                          <div key={block.id} className="p-3 hover:bg-black/20 transition-colors" data-testid={`layer-block-${block.id}`}>
                                            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                                              <span className="text-xs font-mono font-bold text-foreground/80">{block.layer_title}</span>
                                              {block.locked && (
                                                <Badge variant="outline" className="h-4 px-1 text-xs font-mono text-green-400 border-green-500/30 bg-green-500/10">
                                                  <Lock className="w-2 h-2 mr-0.5" />LOCKED
                                                </Badge>
                                              )}
                                              <Badge variant="outline" className="h-4 px-1 text-xs font-mono text-muted-foreground">{block.visibility_level}</Badge>
                                              {block.source_phase && (
                                                <Badge variant="outline" className="h-4 px-1 text-xs font-mono text-muted-foreground/60">{block.source_phase}</Badge>
                                              )}
                                              <span className="text-xs font-mono text-muted-foreground/40 ml-auto">
                                                {block.timestamp ? format(new Date(block.timestamp), "HH:mm:ss") : "—"}
                                              </span>
                                            </div>
                                            <div className="text-xs font-mono text-muted-foreground/50 mb-1.5">{block.generation_reason} · {block.source_scope}</div>
                                            <pre className="text-xs font-mono text-foreground/70 whitespace-pre-wrap break-words max-h-[200px] overflow-auto bg-black/30 rounded p-2 border border-border/20">{block.content}</pre>
                                          </div>
                                        ))}
                                      </div>
                                    </CollapsibleContent>
                                  </Card>
                                </Collapsible>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </CollapsibleContent>
                  </Card>
                </Collapsible>

                <Collapsible>
                  <Card className="glass-panel overflow-hidden" data-testid="card-intelligence-section">
                    <CollapsibleTrigger className="w-full">
                      <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-blue-950/10">
                        <div className="flex items-center gap-2">
                          <Eye className="w-4 h-4 text-blue-400" />
                          <span className="text-xs font-mono font-bold uppercase tracking-wider">User Intelligence</span>
                        </div>
                        <ChevronDown className="w-4 h-4 text-muted-foreground" />
                      </div>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="p-4">
                        <UserIntelligencePanel sessionId={sessionId} />
                      </div>
                    </CollapsibleContent>
                  </Card>
                </Collapsible>

                <Collapsible>
                  <Card className="glass-panel overflow-hidden" data-testid="card-evidence-section">
                    <CollapsibleTrigger className="w-full">
                      <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-green-950/10">
                        <div className="flex items-center gap-2">
                          <Shield className="w-4 h-4 text-green-400" />
                          <span className="text-xs font-mono font-bold uppercase tracking-wider">Evidence Credibility</span>
                        </div>
                        <ChevronDown className="w-4 h-4 text-muted-foreground" />
                      </div>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="p-4">
                        <EvidenceCredibilityPanel sessionId={sessionId} />
                      </div>
                    </CollapsibleContent>
                  </Card>
                </Collapsible>
                </div>
              </CollapsibleContent>
            </Card>
          </Collapsible>
        </div>
      </div>
    </div>
  );
}
