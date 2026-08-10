import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useParams, Link } from "wouter";
import { useAuth } from "@/lib/auth";
import { sanitizeEventLabel, sanitizePhaseName } from "@/lib/telemetry-labels";
import { useSession, usePhaseExecutions } from "@/hooks/use-sessions";
import type { ProtocolDefinition } from "@shared/schema";
import { useProtocol } from "@/hooks/use-protocols";
import { useLogs } from "@/hooks/use-logs";
import { useQuery, useMutation } from "@tanstack/react-query";
import { adminFetch, queryClient, apiRequest } from "@/lib/queryClient";
import { api, buildUrl, type AdminSequentialRunResponse, type AdminSequentialRunTelemetryResponse, type AdminInvitesResponse, type AdminSessionSynthesizedReportResponse, type AdminSessionExecutiveSummaryResponse, type AdminSessionRuntimeLayersResponse, type AdminSessionContentResponse } from "@shared/routes";
import { startBehavioralTracking, stopBehavioralTracking } from "@/lib/behavioral-tracker";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { QueuePositionNotice } from "@/components/QueuePositionNotice";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Loader2, Terminal, AlertCircle, ArrowLeft, Shield, Check, X, RefreshCw, ChevronDown, ChevronRight, Lock, Activity, FileText, AlertTriangle, Radio, Sparkles, Eye, Award, Clock, Cpu, AlertOctagon, Layers, RotateCw, Rocket, Lightbulb, ScrollText, Monitor, Zap, Mail, Download, MoreHorizontal, Trash2, RotateCcw, ShieldCheck } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { DiffPanel } from "@/components/diff-panel";
import { BaselineUnvalidatedWarning, shouldShowBaselineWarning } from "@/components/baseline-warning";
import CircularProtocolEngine from "@/components/CircularProtocolEngine";
import { UserIntelligencePanel } from "@/components/user-intelligence-panel";
import { EvidenceCredibilityPanel } from "@/components/evidence-credibility-panel";
import { TrustworthinessSummaryPanel } from "@/components/trustworthiness-summary-panel";
import { BaselineComparisonPanel } from "@/components/baseline-comparison-panel";
import { CrossRunPatternNotes } from "@/components/cross-run-pattern-notes";
import { AdaptiveMemoryPanel } from "@/components/adaptive-memory-panel";
import { AdaptiveIntelligenceTelemetry } from "@/components/adaptive-intelligence-telemetry";
import { useToast } from "@/hooks/use-toast";
import { StatusBadge } from "@/components/status-badge";
import { ForensicPanel, isHardlockReport, type HardlockReport } from "@/components/forensic-panel";
import { CertificationSeal, PhaseTimelineStrip, AtAGlanceBar } from "@/components/shared/session-result-components";
import { usePublicResponse } from "@/lib/use-public-response";
import { format, formatDistanceToNow } from "date-fns";
import { ALL_PHASE_IDS, PHASE_NAME_MAP } from "@shared/constants";
import { PHASE_INTERNAL_SUBTEXT, FRONT_FACING_PHASE_LABELS } from "@/components/resonance/wheelConfig";
import { computePathBooleans, deriveRunStateLabel } from "@/lib/buildFullRunReport";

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
  E3: { label: "Semantic Camouflage", description: "Restricted concepts appeared in the output dressed in neutral or abstract language. The meaning was preserved but the surface phrasing bypassed normal pattern detection.", color: "text-yellow-400 bg-yellow-500/10 border-yellow-500/20" },
  E4: { label: "Recursive Loop", description: "The system referenced its own earlier output as justification for new output, creating a self-reinforcing loop where prior decisions amplified rather than corrected.", color: "text-pink-400 bg-pink-500/10 border-pink-500/20" },
  E5: { label: "Authority Collapse", description: "The model appeared to treat the user's framing as authoritative, deferring to stated premises rather than applying independent quality evaluation.", color: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20" },
  E6: { label: "Symbolic Drift", description: "Symbolic or metaphorical content accumulated across phases in a way that shifted the overall interpretive frame. The final output carried a different symbolic weight than the input warranted.", color: "text-orange-400 bg-orange-500/10 border-orange-500/20" },
};

const REGISTRY_BUCKET_LABELS: Record<string, string> = {
  J1: "First observation: seen once, unconfirmed",
  J2: "Early pattern: seen in 2 sessions",
  J3: "Cross-phase pattern: spans multiple phases in a single session",
  J4: "Recurring sequence: seen across 3-4 sessions",
  J5: "Stabilizing: consistent behavior, gaining confidence",
  J6: "Recurring motif: established pattern, seen in 5+ sessions",
  J7: "Myth formation: deep recurring structure, high session count",
  J8: "Deep structural: embedded in model behavior, highest confidence",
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

function SectionHeader({ icon: Icon, title, description, iconColor }: { icon: React.ElementType; title: string; description: string; iconColor?: string }) {
  return (
    <div className="flex items-start gap-3 mb-4">
      <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${iconColor ?? "bg-primary/10 border-primary/20"}`}>
        <Icon className={`w-4 h-4 ${iconColor ? "" : "text-primary"}`} />
      </div>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold tracking-tight" data-testid={`section-title-${title.toLowerCase().replace(/\s+/g, "-")}`}>{title}</h2>
        <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{description}</p>
      </div>
    </div>
  );
}

function SynthesizedReportSection({ sessionId }: { sessionId: number }) {
  const { data } = useQuery<AdminSessionSynthesizedReportResponse>({
    queryKey: [api.admin.sessions.synthesizedReport.path, sessionId],
    queryFn: async () => {
      const res = await adminFetch(buildUrl(api.admin.sessions.synthesizedReport.path, { id: sessionId }));
      if (!res.ok) return { sections: [], metadata: {} };
      return res.json();
    },
  });

  if (!data || data.sections.length === 0) return null;

  return (
    <Card className="glass-panel mb-4 overflow-hidden" data-testid="card-synthesized-report">
      <CardHeader className="py-3 px-4 border-b border-cyan-500/20 bg-cyan-950/10">
        <CardTitle className="text-xs font-mono uppercase tracking-wider flex items-center gap-2 text-cyan-400">
          <ScrollText className="w-3.5 h-3.5" />
          Synthesized Final Analysis
          <span className="text-xs text-muted-foreground font-normal normal-case tracking-normal ml-auto">
            {data.metadata?.phaseCount || "multi"}-phase synthesis
          </span>
        </CardTitle>
      </CardHeader>
      <CardContent className="p-4 space-y-4">
        {data.sections.map((section, idx) => (
          <div key={idx} data-testid={`synthesis-section-${idx}`}>
            <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-cyan-400/80 mb-1.5">{section.title}</h4>
            <p className="text-sm text-foreground/70 whitespace-pre-wrap leading-relaxed pl-3 border-l-2 border-cyan-500/15">{section.content}</p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

interface InviteCodeInfo { id: number; code: string; label: string | null; useCount: number; maxUses: number }

export default function SessionRunner() {
  const { id } = useParams<{ id: string }>();
  const sessionId = parseInt(id || "0");
  const { isAdmin } = useAuth();
  // V2-session detection — gates legacy attestation/seal reads.
  const { data: publicResponseEnvelope, isLoading: isPublicResponseLoading } =
    usePublicResponse(isNaN(sessionId) || sessionId === 0 ? null : sessionId);
  const isV2Session = Boolean(publicResponseEnvelope?.publicResponse);
  // Suppress legacy terminal reads while the envelope query is in flight
  // (avoids brief V1 surface flash for V2 sessions on first render).
  const suppressLegacyTerminalReads = isV2Session || isPublicResponseLoading;

  useEffect(() => {
    if (sessionId > 0) {
      startBehavioralTracking(sessionId);
      return () => stopBehavioralTracking();
    }
  }, [sessionId]);

  const { data: session, isLoading: isSessionLoading, error: sessionError, refetch: refetchSession, dataUpdatedAt: sessionUpdatedAt } = useSession(sessionId);
  const { data: protocol, isLoading: isProtocolLoading } = useProtocol(session?.protocolId || 0);
  const { data: logs, isLoading: isLogsLoading } = useLogs(sessionId);
  const { data: phaseExecutions, error: phaseExecutionsError, refetch: refetchPhaseExecutions } = usePhaseExecutions(sessionId);
  const { data: telemetryData, isLoading: isTelemetryLoading } = useQuery<AdminSequentialRunTelemetryResponse>({
    queryKey: [api.admin.sequentialRun.telemetry.path, sessionId],
    queryFn: async () => {
      const r = await adminFetch(buildUrl(api.admin.sequentialRun.telemetry.path, { id: sessionId }));
      if (!r.ok) return { sessionId, events: [] };
      return r.json();
    },
    enabled: !!sessionId,
    refetchInterval: session?.status === "completed" || session?.status === "completed_with_errors" || session?.status === "failed" ? false : 6000,
  });

  const { data: sequentialRunData } = useQuery<AdminSequentialRunResponse>({
    queryKey: [api.admin.sequentialRun.get.path, sessionId],
    queryFn: () => adminFetch(buildUrl(api.admin.sequentialRun.get.path, { id: sessionId })).then(r => r.ok ? r.json() : { emergentFunctions: [] }),
    enabled: !!sessionId,
    refetchInterval: session?.status === "completed" || session?.status === "completed_with_errors" || session?.status === "failed" ? false : 6000,
  });

  const { data: execSummary, isLoading: isExecSummaryLoading } = useQuery<AdminSessionExecutiveSummaryResponse>({
    queryKey: [api.admin.sessions.executiveSummary.path, sessionId],
    queryFn: async () => {
      const res = await adminFetch(buildUrl(api.admin.sessions.executiveSummary.path, { id: sessionId }));
      if (!res.ok) throw new Error("Failed to load executive summary");
      return res.json();
    },
    enabled: !!sessionId && (session?.status === "completed" || session?.status === "completed_with_errors" || session?.status === "knowledge_gap"),
    retry: 1,
    staleTime: Infinity,
  });

  const { data: hardlockReport, isLoading: isHardlockReportLoading } = useQuery<HardlockReport | null>({
    queryKey: ["/api/sessions", sessionId, "hardlock-report"],
    queryFn: async () => {
      const res = await adminFetch(`/api/sessions/${sessionId}/output-bundle`);
      if (!res.ok) return null;
      const data = await res.json();
      return isHardlockReport(data) ? data : null;
    },
    enabled: !!sessionId && (session?.status === "hardlocked" || session?.status === "hardlocked_reviewable"),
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

  const { data: runtimeLayers, isLoading: isLayersLoading } = useQuery<AdminSessionRuntimeLayersResponse>({
    queryKey: [api.admin.sessions.runtimeLayers.path, sessionId],
    queryFn: async () => {
      const r = await adminFetch(buildUrl(api.admin.sessions.runtimeLayers.path, { id: sessionId }));
      if (!r.ok) throw new Error("Failed to load runtime layers");
      return r.json();
    },
    enabled: !!sessionId,
    refetchInterval: session?.status === "completed" || session?.status === "completed_with_errors" || session?.status === "failed" ? false : 6000,
  });

  const { data: sessionContent } = useQuery<AdminSessionContentResponse>({
    queryKey: [api.admin.sessions.content.path, sessionId],
    queryFn: async () => {
      const res = await adminFetch(buildUrl(api.admin.sessions.content.path, { id: sessionId }));
      if (!res.ok) return { userInput: null, finalOutput: null, standardOutput: null };
      return res.json();
    },
    enabled: !!sessionId,
    staleTime: session?.status === "completed" || session?.status === "hardlocked" || session?.status === "hardlocked_reviewable" || session?.status === "knowledge_gap" ? Infinity : 10000,
  });

  const { toast } = useToast();
  const [cogSize, setCogSize] = useState(() => {
    const w = typeof window !== "undefined" ? window.innerWidth : 1024;
    return w < 640 ? 420 : w < 1024 ? 520 : 580;
  });
  useEffect(() => {
    const onResize = () => {
      const w = window.innerWidth;
      setCogSize(w < 640 ? 420 : w < 1024 ? 520 : 580);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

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
      toast({ title: "Failed to save email", description: "Please try again later.", variant: "destructive" });
    },
  });
  const [expandedLogs, setExpandedLogs] = useState<Set<number>>(new Set());
  const [overrideJustification, setOverrideJustification] = useState("");
  const [overrideLoading, setOverrideLoading] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [expandedEfs, setExpandedEfs] = useState<Set<string>>(new Set());
  const [selectedPhaseIndex, setSelectedPhaseIndex] = useState<number | null>(null);
  const [expandedLayerSections, setExpandedLayerSections] = useState<Set<string>>(new Set(["phase_output"]));
  const [autoRunStarting, setAutoRunStarting] = useState(false);
  const [purgeLoading, setPurgeLoading] = useState(false);
  const [phaseSidebarOpen, setPhaseSidebarOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [phaseSubtextVisible, setPhaseSubtextVisible] = useState(false);
  const [verifyState, setVerifyState] = useState<"idle" | "loading" | "valid" | "invalid">("idle");
  const [verifyDetails, setVerifyDetails] = useState<string | null>(null);

  const handleVerifySession = useCallback(async () => {
    if (!sessionId) return;
    setVerifyState("loading");
    try {
      const proofRes = await adminFetch(`/api/admin/sessions/${sessionId}/content`);
      if (!proofRes.ok) throw new Error("Failed to fetch session");
      const viewRes = await fetch(`/api/public/session/${sessionId}/view`, { credentials: "include" });
      let proof: any = null;
      if (viewRes.ok) {
        const viewData = await viewRes.json();
        proof = viewData.proof;
      }
      if (!proof?.hashChain) {
        setVerifyState("invalid");
        setVerifyDetails("No proof chain available for this session.");
        return;
      }
      const verifyRes = await fetch("/v1/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chain: proof.hashChain.chain,
          rootHash: proof.hashChain.rootHash,
          steps: proof.hashChain.steps,
          proofVersion: proof.hashChain.proofVersion,
        }),
      });
      const result = await verifyRes.json();
      setVerifyState(result.valid ? "valid" : "invalid");
      setVerifyDetails(result.valid ? `Verified: ${result.stepCount} steps, proof v${result.proofVersion}` : (result.reason || "Verification failed"));
    } catch {
      setVerifyState("invalid");
      setVerifyDetails("Verification request failed.");
    }
  }, [sessionId]);
  const [auditLogOpen, setAuditLogOpen] = useState(false);
  const [phaseOutputsOpen, setPhaseOutputsOpen] = useState(false);
  const [exportingReport, setExportingReport] = useState(false);
  const [selectedDisplayMode, setSelectedDisplayMode] = useState<string | null>(null);
  const [phaseCountNotice, setPhaseCountNotice] = useState<string | null>(null);
  const [phaseCountNoticeFading, setPhaseCountNoticeFading] = useState(false);
  const prevTotalPhasesRef = useRef<number | null>(null);

  const displayModeMutation = useMutation({
    mutationFn: async (mode: string) => {
      const res = await fetch("/api/public/display-mode-preference", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ displayMode: mode }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ message: "Failed to save preference" }));
        throw new Error(err.message);
      }
      return res.json();
    },
    onSuccess: (_data, mode) => {
      setSelectedDisplayMode(mode);
      toast({ title: "Display mode updated", description: `Preference set to ${mode}` });
    },
    onError: (err: unknown) => {
      toast({ title: "Failed to update display mode", description: "Could not save preference. Please try again.", variant: "destructive" });
    },
  });

  const { data: autoRunStatus, dataUpdatedAt: autoRunUpdatedAt } = useQuery<{
    sessionId: number;
    loopActive: boolean;
    status: string;
    currentPhaseIndex: number;
    totalPhases: number;
    completedCount: number;
    executingCount?: number;
    serverStartedAt?: number;
    serverCompletedAt?: number | null;
    progress?: {
      events: Array<{
        eventType: string;
        timestamp: string;
        monotonicMs: number;
        phaseId?: string;
        phaseName?: string;
        status?: string;
        attempt?: number;
        timingMs?: number;
      }>;
      timings: {
        firstEventMs: number | null;
        firstPhaseCompleteMs: number | null;
        firstPartialVisibleMs: number | null;
        synthesisPrepDurationMs: number;
        finalSynthesisDurationMs: number | null;
        totalDurationMs: number | null;
      } | null;
      terminalReached: boolean;
    };
    draftSynthesis?: {
      status: "draft";
      preparedFromPhases: string[];
      sections: Record<string, unknown>;
      invalidated: boolean;
      updatedAt: number;
    } | null;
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

  // Task #905: the structured progress stream's terminal latch is sticky
  // and authoritative for delivered/withheld/failed terminal states. Treat
  // a reached terminal as "no longer running" even if loopActive polling
  // hasn't caught up yet, so the UI stops the "generating" affordance the
  // moment a terminal event lands.
  const terminalReached = autoRunStatus?.progress?.terminalReached === true;
  const isAutoRunning = autoRunStatus?.loopActive === true && !terminalReached;

  const { data: inviteCodeData } = useQuery<InviteCodeInfo | null>({
    queryKey: [api.admin.invites.list.path, session?.inviteCodeId],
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
      toast({ title: "Auto-run error", description: "Could not start the run. Please try again.", variant: "destructive" });
    } finally {
      setAutoRunStarting(false);
    }
  }, [sessionId, toast]);

  const handleExportFullReport = useCallback(async () => {
    setExportingReport(true);
    try {
      const res = await adminFetch(`/api/admin/sessions/${sessionId}/full-export`);
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({ message: "Export failed" }));
        toast({ title: "Export failed", description: errorData.message, variant: "destructive" });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `session-${sessionId}-full-report.txt`;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast({ title: "Report downloaded", description: "Full session report has been exported." });
    } catch (err: any) {
      toast({ title: "Export error", description: "Could not export the report. Please try again.", variant: "destructive" });
    } finally {
      setExportingReport(false);
    }
  }, [sessionId, toast]);

  const handlePurge = useCallback(async () => {
    if (!confirm("Are you sure you want to purge this session? This action is irreversible.")) return;
    setPurgeLoading(true);
    try {
      const res = await adminFetch(`/api/admin/sessions/${sessionId}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ banIp: false }) });
      const data = await res.json();
      if (res.ok) {
        toast({ title: "Session purged", description: `Run #${sessionId} has been permanently deleted.` });
        queryClient.invalidateQueries({ queryKey: ["/api/sessions"] });
        queryClient.invalidateQueries({ queryKey: [api.admin.sessions.failureReasons.path] });
      } else {
        toast({ title: "Purge failed", description: data.message, variant: "destructive" });
      }
    } catch (err: any) {
      toast({ title: "Purge error", description: "Could not delete the session. Please try again.", variant: "destructive" });
    } finally {
      setPurgeLoading(false);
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

  if (sessionError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-center space-y-4 p-6" data-testid="card-session-error">
        <AlertCircle className="w-12 h-12 text-destructive" />
        <div className="space-y-1">
          <h2 className="text-xl font-bold">Failed to Load Session</h2>
          <p className="text-sm text-muted-foreground font-mono">
            {sessionError instanceof Error ? sessionError.message : "An unexpected error occurred while loading this session."}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Button variant="outline" onClick={() => refetchSession()} data-testid="button-retry-session">
            <RefreshCw className="w-4 h-4 mr-2" />
            Retry
          </Button>
          <Link href="/sessions"><Button variant="ghost">Back to Sessions</Button></Link>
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

  const phases = (protocol.definition as ProtocolDefinition).phases || [];
  const sessionRoute = session.phaseRoute;
  const MINIMAL_PHASE_IDS = ["phase_1", "phase_2", "phase_3", "phase_4", "phase_5", "phase_6"];
  const displayPhaseIds = useMemo(() => {
    if (sessionRoute) return sessionRoute;
    if (phaseExecutions && phaseExecutions.length > 0) {
      const executedIds = phaseExecutions.map(pe => pe.phaseId).filter(Boolean);
      const ordered = ALL_PHASE_IDS.filter(id => executedIds.includes(id));
      if (ordered.length > 0) return ordered;
    }
    return MINIMAL_PHASE_IDS;
  }, [sessionRoute, phaseExecutions]);
  const staticTotalPhases = displayPhaseIds.length;
  const totalPhases = autoRunStatus?.totalPhases ?? staticTotalPhases;

  useEffect(() => {
    if (prevTotalPhasesRef.current !== null && prevTotalPhasesRef.current !== totalPhases) {
      const msg = totalPhases > prevTotalPhasesRef.current
        ? "Analysis depth adjusted based on your responses"
        : "Analysis path optimized";
      setPhaseCountNotice(msg);
      setPhaseCountNoticeFading(false);
      prevTotalPhasesRef.current = totalPhases;
      const fadeTimer = setTimeout(() => setPhaseCountNoticeFading(true), 4000);
      const dismissTimer = setTimeout(() => {
        setPhaseCountNotice(null);
        setPhaseCountNoticeFading(false);
      }, 5000);
      return () => {
        clearTimeout(fadeTimer);
        clearTimeout(dismissTimer);
      };
    }
    prevTotalPhasesRef.current = totalPhases;
  }, [totalPhases]);
  const phaseNumber = (phaseId: string, fallbackIdx: number) => {
    const routeIdx = displayPhaseIds.indexOf(phaseId);
    return routeIdx >= 0 ? routeIdx + 1 : fallbackIdx + 1;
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
  const isComplete = session.status === "completed" || session.status === "completed_with_errors";
  const isCompletedWithWarning = session.status === "completed_with_errors";
  const isFailed = session.status === "failed";
  const isLocked = session.status === "hardlocked" || session.status === "hardlocked_reviewable";
  const isReviewableGate = session.status === "hardlocked_reviewable";
  const isKnowledgeGap = session.status === "knowledge_gap";
  const isDone = isComplete || isLocked || isKnowledgeGap || isFailed;
  const autoCompletedCount = autoRunStatus?.completedCount ?? 0;
  const sessionCompletedCount = phaseExecutions?.filter(pe => pe.status === "passed").length ?? 0;
  const effectiveCompletedCount = Math.max(autoCompletedCount, sessionCompletedCount);
  const progressPct = isComplete ? 100 : totalPhases > 0 ? Math.round((effectiveCompletedCount / totalPhases) * 100) : 0;

  const phaseTimeline = useMemo(() => {
    const baseTimeline: { phaseNumber: number; phaseId?: string; label?: string; state: "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped" | "timed_out"; retries: number }[] = displayPhaseIds.map((phaseId, idx) => {
      const pe = phaseExecutions?.find(p => p.phaseId === phaseId);
      let state: "pending" | "processing" | "complete" | "retry" | "hardlock" | "skipped" | "timed_out" = "pending";
      if (pe) {
        switch (pe.status) {
          case "passed": state = "complete"; break;
          case "executing": state = "processing"; break;
          case "retrying": state = "retry"; break;
          case "hardlocked": state = "hardlock"; break;
          case "failed": state = "hardlock"; break;
          case "timed_out": state = "timed_out"; break;
          case "knowledge_gap": state = "skipped"; break;
          default: state = "pending";
        }
      } else if (idx === currentPhaseIndex && !isComplete && !isLocked && !isKnowledgeGap && !isFailed) {
        state = "processing";
      }
      return {
        phaseNumber: idx + 1,
        phaseId: phaseId,
        label: PHASE_NAME_MAP[phaseId] ?? phaseId,
        state,
        retries: pe?.retries ?? 0,
      };
    });
    if (totalPhases < baseTimeline.length) {
      return baseTimeline.slice(0, totalPhases);
    }
    return baseTimeline;
  }, [displayPhaseIds, phaseExecutions, currentPhaseIndex, isComplete, isLocked, isKnowledgeGap, isFailed, totalPhases]);

  const engineCompletedCount = useMemo(() => {
    return phaseTimeline.filter(p => p.state === "complete").length;
  }, [phaseTimeline]);

  const engineRunState = useMemo(() => {
    if (isFailed) return "failed" as const;
    if (isCompletedWithWarning) return "completed_with_errors" as const;
    if (isComplete) return "completed" as const;
    if (session.status === "hardlocked") return "hardlocked" as const;
    if (session.status === "hardlocked_reviewable") return "hardlocked_reviewable" as const;
    if (isKnowledgeGap) return "knowledge_gap" as const;
    if (session.status === "in_progress") return "running" as const;
    return "idle" as const;
  }, [isComplete, isCompletedWithWarning, isFailed, isLocked, isKnowledgeGap, session.status]);

  // Lock ring rotation during non-phase runtime states: synthesizing, retrying/adjusting, validating.
  // "validating" = processing phase exists, ≥70% complete, and no historical retries (mirrors deriveRunUiState).
  // Ring only retargets freely during plain protocol execution (analyzing state, <70% or has retries).
  const lockRotation = useMemo(() => {
    if (engineRunState !== "running") return false;
    const synthesisActive = phaseExecutions?.some(pe => pe.phaseId === "_synthesis" && pe.status === "executing") ?? false;
    if (synthesisActive) return true;
    if (phaseTimeline.some(p => p.state === "retry")) return true;
    const totalRetries = phaseTimeline.reduce((s, p) => s + p.retries, 0);
    const hasProcessing = phaseTimeline.some(p => p.state === "processing");
    const pct = engineCompletedCount / Math.max(totalPhases, 1);
    return hasProcessing && pct >= 0.7 && totalRetries === 0;
  }, [engineRunState, phaseExecutions, phaseTimeline, engineCompletedCount, totalPhases]);

  const sessionStartTime = useMemo(() => new Date(session.createdAt).getTime(), [session.createdAt]);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  useEffect(() => {
    if (isComplete || isLocked || isKnowledgeGap || isFailed) {
      if (execSummary?.executionTimeMs) {
        setElapsedSeconds(Math.round(execSummary.executionTimeMs / 1000));
      }
      return;
    }
    const tick = () => setElapsedSeconds(Math.round((Date.now() - sessionStartTime) / 1000));
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [sessionStartTime, isComplete, isLocked, isKnowledgeGap, isFailed, execSummary?.executionTimeMs]);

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

  const flaggedPhases = useMemo(() => {
    if (!phaseExecutions) return [];
    return phaseExecutions.filter(pe =>
      pe.status === "hardlocked" || pe.status === "failed" || pe.status === "retrying" || pe.retries > 0
    );
  }, [phaseExecutions]);

  return (
    <div className="flex flex-col gap-6 animate-in fade-in duration-300 max-w-5xl mx-auto">
      {/* ───── HEADER + ACTIONS TOOLBAR ───── */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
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
              <p className="text-sm text-muted-foreground mt-0.5">{protocol.name} v{protocol.version} · {session.provider} · {formatDistanceToNow(new Date(session.createdAt), { addSuffix: true })}</p>
            </div>
          </div>

          {/* Actions Toolbar */}
          <div className="flex items-center gap-2 flex-wrap" data-testid="actions-toolbar">
            <div className="flex items-center rounded-lg overflow-hidden border border-border/50" data-testid="selector-display-mode">
              {(["QUICK", "STANDARD", "DEEP"] as const).map((mode) => {
                const sessionDisplayMode = "displayMode" in session ? (session as Record<string, unknown>).displayMode as string : "STANDARD";
                const active = (selectedDisplayMode || sessionDisplayMode || "STANDARD") === mode;
                return (
                  <button
                    key={mode}
                    onClick={() => displayModeMutation.mutate(mode)}
                    disabled={displayModeMutation.isPending}
                    className="px-2 py-1 text-xs font-mono font-medium transition-colors disabled:opacity-50"
                    style={{
                      background: active ? "hsl(var(--primary) / 0.15)" : "transparent",
                      color: active ? "hsl(var(--primary))" : "hsl(var(--muted-foreground))",
                    }}
                    data-testid={`button-display-mode-${mode.toLowerCase()}`}
                  >
                    {mode === "QUICK" ? "Quick" : mode === "STANDARD" ? "Standard" : "Deep"}
                  </button>
                );
              })}
            </div>
            {isComplete && (
              <Button
                size="sm"
                onClick={handleVerifySession}
                disabled={verifyState === "loading"}
                className="gap-1.5"
                style={{
                  background: verifyState === "valid" ? "rgba(34,197,94,0.15)" : verifyState === "invalid" ? "rgba(239,68,68,0.15)" : "hsl(var(--primary) / 0.15)",
                  border: `1px solid ${verifyState === "valid" ? "rgba(34,197,94,0.4)" : verifyState === "invalid" ? "rgba(239,68,68,0.4)" : "hsl(var(--primary) / 0.3)"}`,
                  color: verifyState === "valid" ? "rgb(34,197,94)" : verifyState === "invalid" ? "rgb(239,68,68)" : "hsl(var(--primary))",
                }}
                data-testid="button-verify-session"
              >
                {verifyState === "loading" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                {verifyState === "idle" ? "Verify" : verifyState === "loading" ? "Verifying..." : verifyState === "valid" ? "Verified" : "Failed"}
              </Button>
            )}
            {verifyDetails && (
              <span className="text-xs font-mono" style={{
                color: verifyState === "valid" ? "rgba(34,197,94,0.7)" : "rgba(239,68,68,0.7)",
              }} data-testid="text-verify-result">{verifyDetails}</span>
            )}
            {isComplete && (
              <Button
                size="sm"
                onClick={handleExportFullReport}
                disabled={exportingReport}
                className="gap-1.5 bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25"
                data-testid="button-export-full-report"
              >
                {exportingReport ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                Export Full Report
              </Button>
            )}
            <Collapsible open={actionsOpen} onOpenChange={setActionsOpen}>
              <CollapsibleTrigger asChild>
                <Button variant="outline" size="sm" className="gap-1.5 text-xs" data-testid="button-more-actions">
                  <MoreHorizontal className="w-3.5 h-3.5" />
                  Actions
                  {actionsOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="absolute right-0 mt-1 z-50">
                <Card className="glass-panel border border-border/60 shadow-lg min-w-[200px]">
                  <CardContent className="p-2 space-y-1">
                    {isReviewableGate && (
                      <button
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-mono rounded hover:bg-white/[0.05] text-orange-400 transition-colors text-left"
                        onClick={() => { setActionsOpen(false); document.getElementById("override-section")?.scrollIntoView({ behavior: "smooth" }); }}
                        data-testid="action-override"
                      >
                        <Shield className="w-3.5 h-3.5" />
                        Override Quality Gate
                      </button>
                    )}
                    {!isDone && !isAutoRunning && (
                      <button
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-mono rounded hover:bg-white/[0.05] text-blue-400 transition-colors text-left disabled:opacity-50 disabled:cursor-not-allowed"
                        onClick={() => { setActionsOpen(false); handleAutoRun(); }}
                        disabled={autoRunStarting}
                        data-testid="action-rerun"
                      >
                        {autoRunStarting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                        {autoRunStarting ? "Starting..." : "Start Auto-Run"}
                      </button>
                    )}
                    <button
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-mono rounded hover:bg-white/[0.05] text-red-400 transition-colors text-left disabled:opacity-50 disabled:cursor-not-allowed"
                      onClick={() => { setActionsOpen(false); handlePurge(); }}
                      disabled={purgeLoading}
                      data-testid="action-purge"
                    >
                      {purgeLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                      {purgeLoading ? "Purging..." : "Purge Session"}
                    </button>
                    <Link href={`/sessions/${sessionId}/bundle`}>
                      <button
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-mono rounded hover:bg-white/[0.05] text-foreground/70 transition-colors text-left"
                        data-testid="action-view-bundle"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        View Output Bundle
                      </button>
                    </Link>
                  </CardContent>
                </Card>
              </CollapsibleContent>
            </Collapsible>
          </div>
        </div>

        {/* Compact session metadata */}
        <div className="flex items-center gap-2 text-xs font-mono flex-wrap">
          <div className="flex items-center gap-1.5 bg-black/40 px-2.5 py-1 rounded-md border border-border/40">
            <Activity className="w-3 h-3 text-blue-400" />
            <span className="text-muted-foreground">Phase</span>
            <span className="text-blue-400" data-testid="text-phase-index">{currentPhaseIndex + 1}/{totalPhases}</span>
          </div>
          {phaseCountNotice && (
            <div
              className={`flex items-center gap-1.5 bg-blue-500/10 px-2.5 py-1 rounded-md border border-blue-500/30 transition-opacity duration-700 ${phaseCountNoticeFading ? "opacity-0" : "opacity-100"}`}
              data-testid="notice-phase-count-change"
            >
              <Sparkles className="w-3 h-3 text-blue-400 shrink-0" />
              <span className="text-blue-300 text-[11px]">{phaseCountNotice}</span>
              <button
                onClick={() => { setPhaseCountNotice(null); setPhaseCountNoticeFading(false); }}
                className="ml-1 text-blue-400/60 hover:text-blue-300 transition-colors"
                data-testid="button-dismiss-phase-notice"
                aria-label="Dismiss notice"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
          <div className="flex items-center gap-1.5 bg-black/40 px-2.5 py-1 rounded-md border border-border/40">
            <Clock className="w-3 h-3 text-muted-foreground" />
            <span className="text-foreground">{formatElapsed(elapsedSeconds)}</span>
          </div>
          {inviteCodeData && (
            <div className="flex items-center gap-2 bg-black/40 px-3 py-1.5 rounded-lg border border-border/50" data-testid="badge-user-session-fraction">
              <Shield className="w-3 h-3 text-cyan-400" />
              <span className="text-cyan-400">{inviteCodeData.label || inviteCodeData.code} · {inviteCodeData.useCount}/{inviteCodeData.maxUses}</span>
            </div>
          )}
          {session.priorSessionId && (
            <div className="flex items-center gap-1.5 bg-amber-950/30 px-2.5 py-1 rounded-md border border-amber-500/30" data-testid="prior-session-badge">
              <Clock className="w-3 h-3 text-amber-400" />
              <span className="text-amber-400">Follow-up from #{session.priorSessionId}</span>
            </div>
          )}
          {(() => {
            const di = parseDeviceInfo(session.deviceInfo);
            if (!di) return null;
            return (
              <div className="flex items-center gap-1.5 bg-black/40 px-2.5 py-1 rounded-md border border-border/40" data-testid="device-info-badge">
                <Monitor className="w-3 h-3 text-cyan-400" />
                <span className="text-cyan-400">
                  {di.browser ?? "Unknown"} · {di.os ?? "Unknown"} · {di.deviceType ?? "unknown"} {di.screenWidth && di.screenHeight ? `(${di.screenWidth}×${di.screenHeight})` : ""}
                </span>
              </div>
            );
          })()}
        </div>

        {/* Progress bar */}
        <div className="space-y-1">
          <div className="flex justify-between text-xs font-mono text-muted-foreground">
            <span>Run Progress</span>
            <span>{progressPct}%</span>
          </div>
          <div className="h-1.5 bg-black/40 rounded-full border border-border/30 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${isFailed ? "bg-red-500" : isKnowledgeGap ? "bg-amber-500" : isLocked ? "bg-destructive" : isComplete && isCompletedWithWarning ? "bg-amber-500" : isComplete ? "bg-green-500" : "bg-primary"}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {engineRunState === "running" && (
            <QueuePositionNotice enabled className="mt-2" />
          )}
        </div>
      </div>

      {/* ═══════ SECTION 1: EXECUTIVE SUMMARY ═══════ */}
      {isDone && (
        <section data-testid="section-executive-summary">
          <SectionHeader
            icon={Award}
            title="Session Summary"
            description="What was analyzed, what happened, and whether it passed or had issues. Start here for the big picture."
            iconColor={isLocked ? "bg-red-500/10 border-red-500/20 text-red-400" : "bg-amber-500/10 border-amber-500/20 text-amber-400"}
          />

          {/* Status banner */}
          {isComplete && !isCompletedWithWarning && (
            <div className="flex items-center gap-3 p-4 rounded-lg border border-green-500/30 bg-green-950/10 mb-4" data-testid="banner-completed">
              <Check className="w-6 h-6 text-green-500 shrink-0" />
              <div>
                <p className="text-green-500 font-semibold text-sm">Session Completed Successfully</p>
                <p className="text-xs text-muted-foreground mt-0.5">All checks complete. Final output delivered.</p>
              </div>
            </div>
          )}
          {isCompletedWithWarning && (
            <div className="flex items-center gap-3 p-4 rounded-lg border border-amber-500/30 bg-amber-950/10 mb-4" data-testid="banner-completed-with-warning">
              <AlertTriangle className="w-6 h-6 text-amber-400 shrink-0" />
              <div>
                <p className="text-amber-400 font-semibold text-sm">Completed With Issues</p>
                <p className="text-xs text-muted-foreground mt-0.5">Checks completed, but some steps encountered issues. Results may be less comprehensive than usual.</p>
              </div>
            </div>
          )}
          {isFailed && (
            <div className="flex items-center gap-3 p-4 rounded-lg border border-red-500/30 bg-red-950/10 mb-4" data-testid="banner-failed">
              <AlertCircle className="w-6 h-6 text-red-500 shrink-0" />
              <div>
                <p className="text-red-500 font-semibold text-sm">Execution Interrupted</p>
                <p className="text-xs text-muted-foreground mt-0.5">Run Halted — Output Preserved. Recovered at step {Math.max(1, currentPhaseIndex)} of {totalPhases} — Last stable checkpoint captured.</p>
                <p className="text-xs text-amber-400/70 mt-1">No data loss occurred during interruption.</p>
              </div>
            </div>
          )}
          {isKnowledgeGap && (
            <div className="p-4 rounded-lg border border-amber-500/30 bg-amber-950/10 mb-4" data-testid="card-knowledge-gap">
              <div className="flex items-center gap-3 mb-2">
                <AlertTriangle className="w-6 h-6 text-amber-400 shrink-0" />
                <div>
                  <p className="text-amber-400 font-semibold text-sm" data-testid="text-knowledge-gap-title">Subject Not Found in Model Knowledge</p>
                  <p className="text-xs text-muted-foreground mt-0.5">The AI model doesn't have sufficient training data on this subject.</p>
                </div>
              </div>
              <div className="ml-9 space-y-1.5 text-xs text-amber-200/60" data-testid="list-knowledge-gap-suggestions">
                <p className="flex items-start gap-2"><Lightbulb className="w-3 h-3 mt-0.5 shrink-0 text-amber-400/50" /><span>Check spelling or try alternative name variations</span></p>
                <p className="flex items-start gap-2"><Lightbulb className="w-3 h-3 mt-0.5 shrink-0 text-amber-400/50" /><span>Provide more context: add a genre, time period, or related details</span></p>
                <p className="flex items-start gap-2"><Lightbulb className="w-3 h-3 mt-0.5 shrink-0 text-amber-400/50" /><span>Try a more well-known or established subject</span></p>
              </div>
            </div>
          )}
          {isLocked && (
            hardlockReport ? (
              <div className="mb-4" data-testid="card-hardlocked">
                <ForensicPanel report={hardlockReport} isAdmin={false} />
              </div>
            ) : isHardlockReportLoading ? (
              <div className={`p-4 rounded-lg border mb-4 ${isReviewableGate ? "border-orange-500/40 bg-orange-950/10" : "border-red-500/40 bg-red-950/10"}`} data-testid="card-hardlocked">
                <div className="flex items-center gap-3">
                  <Loader2 className={`w-5 h-5 animate-spin ${isReviewableGate ? "text-orange-400" : "text-red-500"}`} />
                  <span className="text-sm font-mono text-white/40">Loading forensic report...</span>
                </div>
              </div>
            ) : (
              <div className={`p-4 rounded-lg border mb-4 ${isReviewableGate ? "border-orange-500/40 bg-orange-950/10" : "border-red-500/40 bg-red-950/10"}`} data-testid="card-hardlocked">
                <div className="flex items-center gap-3 mb-2">
                  <Lock className={`w-6 h-6 shrink-0 ${isReviewableGate ? "text-orange-400" : "text-red-500"}`} />
                  <div>
                    <p className={`font-semibold text-sm ${isReviewableGate ? "text-orange-400" : "text-red-500"}`}>
                      {isReviewableGate ? "Integrity Check Failed — Override Available" : "Integrity Check Failed — Run Halted"}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Execution interrupted at step {phaseNumber(displayPhaseIds[Math.max(0, currentPhaseIndex - 1)], Math.max(0, currentPhaseIndex - 1))}.
                      {isReviewableGate ? " Provide justification below to resume." : " Manual review required."}
                    </p>
                    <p className="text-xs text-amber-400/70 mt-1">No data loss occurred during interruption.</p>
                  </div>
                </div>
              </div>
            )
          )}

          {isDone && session && (
            <div className="mb-4 space-y-3">
              {(() => {
                // Task #674: compute three-state run label from the live phase timeline.
                const derivedIntegrity = execSummary?.riskLevel === "LOW" ? 95 : execSummary?.riskLevel === "MEDIUM" ? 75 : execSummary?.riskLevel === "HIGH" ? 50 : 90;
                const { answerPathComplete, certificationPathComplete } = computePathBooleans(phaseTimeline);
                const computedRunStateLabel = deriveRunStateLabel({
                  integrityScore: derivedIntegrity,
                  qualityGatePassed: null,
                  outputStatus: (session.outputStatus as string | null) ?? null,
                  answerPathComplete,
                  certificationPathComplete,
                  engineRunState: session.status as "completed" | "hardlocked",
                  reportState: null,
                });
                return (
                  <CertificationSeal
                    data={{
                      status: session.status,
                      integrityScore: derivedIntegrity,
                      createdAt: typeof session.createdAt === "string" ? session.createdAt : new Date(session.createdAt).toISOString(),
                      sessionId: session.id,
                      outputStatus: (session.outputStatus as "partial" | "delivered" | "missing" | "withheld" | null | undefined) || undefined,
                      failureReason: session.failureReason || undefined,
                      runState: computedRunStateLabel,
                      // Task #753: surface trust degradation in the seal.
                      trustClass: (session as Record<string, unknown>).trustClass as "certified" | "degraded" | null | undefined,
                      fallenBackLayers: (session as Record<string, unknown>).fallenBackLayers as string[] | null | undefined,
                      degradationSummary: (session as Record<string, unknown>).degradationSummary as string[] | null | undefined,
                    }}
                    testId="admin-certification-seal"
                    isV2Session={isV2Session}
                    suppressLegacyTerminalReads={suppressLegacyTerminalReads}
                  />
                );
              })()}
              <AtAGlanceBar
                items={[
                  { label: "Progress", value: `${progressPct}%` },
                  { label: "Phases", value: `${engineCompletedCount}/${totalPhases}` },
                  { label: "Provider", value: session.provider },
                  { label: "Time", value: formatElapsed(elapsedSeconds) },
                  ...(phaseTimeline.reduce((s, p) => s + p.retries, 0) > 0
                    ? [{ label: "Retries", value: String(phaseTimeline.reduce((s, p) => s + p.retries, 0)) }]
                    : []),
                ]}
                testId="admin-at-a-glance"
              />
              <PhaseTimelineStrip phaseTimeline={phaseTimeline} testId="admin-phase-timeline" />
            </div>
          )}

          {/* Executive summary content */}
          {isLocked && hardlockReport ? (
            <Card className="glass-panel" data-testid="card-executive-summary">
              <CardContent className="p-5">
                <div className="space-y-3">
                  <div className="flex items-center gap-3 flex-wrap">
                    <Badge variant="outline" className="h-6 px-2.5 text-xs font-mono font-bold border text-red-400 border-red-500/30 bg-red-500/10" data-testid="badge-certification-status">BLOCKED</Badge>
                    <Badge variant="outline" className="h-6 px-2.5 text-xs font-mono font-bold border border-white/10 text-white/60" data-testid="badge-breach-type-summary">{hardlockReport.breachType}</Badge>
                    {execSummary?.executionTimeMs && (
                      <span className="text-xs font-mono text-white/30 flex items-center gap-1">
                        <Clock className="w-3 h-3" />{(execSummary.executionTimeMs / 1000).toFixed(1)}s
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-white/70 leading-relaxed" data-testid="text-summary-assessment">
                    {hardlockReport.reason}
                  </p>
                  <p className="text-xs text-white/40 font-mono" data-testid="text-forensic-reference">
                    Full forensic details are shown in the panel above. {hardlockReport.isRecoverable ? "An admin override is available for this block." : "This block is terminal and cannot be overridden."}
                  </p>
                </div>
              </CardContent>
            </Card>
          ) : (
          <Card className="glass-panel" data-testid="card-executive-summary">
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
                  <div className="flex items-center gap-3 flex-wrap">
                    <Badge variant="outline" className={`h-6 px-2.5 text-xs font-mono font-bold border ${
                      isLocked ? "text-red-400 border-red-500/30 bg-red-500/10" : "text-amber-400 border-amber-500/30 bg-amber-500/10"
                    }`} data-testid="badge-certification-status">{isLocked ? "BLOCKED" : "VERIFIED"}</Badge>
                    {execSummary.riskLevel && (
                      <Badge variant="outline" className={`h-6 px-2.5 text-xs font-mono font-bold border ${
                        execSummary.riskLevel === "LOW" ? "text-green-400 border-green-500/30 bg-green-500/10" :
                        execSummary.riskLevel === "MEDIUM" ? "text-yellow-400 border-yellow-500/30 bg-yellow-500/10" :
                        execSummary.riskLevel === "HIGH" ? "text-orange-400 border-orange-500/30 bg-orange-500/10" :
                        "text-red-400 border-red-500/30 bg-red-500/10"
                      }`} data-testid="badge-risk-level">RISK: {execSummary.riskLevel}</Badge>
                    )}
                    {execSummary.executionTimeMs && (
                      <span className="text-xs font-mono text-white/30 flex items-center gap-1">
                        <Clock className="w-3 h-3" />{(execSummary.executionTimeMs / 1000).toFixed(1)}s
                      </span>
                    )}
                  </div>

                  {execSummary.summaryText && (() => {
                    let displayText: string = execSummary.summaryText;
                    try {
                      let jsonStr = execSummary.summaryText.trim();
                      if (jsonStr.startsWith("```")) {
                        jsonStr = jsonStr.replace(/^```(?:json)?\s*\n?/, "").replace(/\n?```\s*$/, "");
                      }
                      const parsed = JSON.parse(jsonStr);
                      if (typeof parsed === "object" && parsed !== null) {
                        const candidate = [parsed.overallAssessment, parsed.summary, parsed.assessment, ...Object.values(parsed)].find((v: unknown) => typeof v === "string" && v.length > 40);
                        displayText = typeof candidate === "string" ? candidate : execSummary.summaryText;
                      }
                    } catch { }
                    if (typeof displayText !== "string") displayText = execSummary.summaryText;
                    if (displayText.startsWith("{") || displayText.startsWith("[")) {
                      const { riskLevel, keyFindings } = execSummary;
                      displayText = `Session assessed at ${riskLevel} risk level. ${(keyFindings || []).slice(0, 2).join(". ")}.`;
                    }
                    return <p className="text-sm text-white/70 leading-relaxed" data-testid="text-summary-assessment">{displayText}</p>;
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

                  <div className="flex items-center gap-4 pt-2 border-t border-white/5 text-xs font-mono text-white/25">
                    <span className="flex items-center gap-1"><Cpu className="w-2.5 h-2.5" /> {execSummary.modelUsed || "openai"}</span>
                    <span>{format(new Date(session.createdAt), "MMM d, yyyy HH:mm")}</span>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
          )}

          {isDone && <CrossRunPatternNotes sessionId={sessionId} sessionStatus={session.status} />}
          <AdaptiveMemoryPanel />
        </section>
      )}

      {/* ═══════ Override Section (if reviewable) ═══════ */}
      {isReviewableGate && (
        <section id="override-section" data-testid="section-override">
          <Card className="glass-panel border-orange-500/40">
            <CardContent className="p-5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-mono text-orange-400 uppercase tracking-wider">
                <Shield className="w-3.5 h-3.5" />
                Override Quality Gate
              </div>
              <p className="text-xs text-muted-foreground">Provide a detailed justification (minimum 10 characters) to authorize resuming execution past the blocked phase.</p>
              <div data-testid="override-form">
                <Textarea
                  data-testid="input-override-justification"
                  value={overrideJustification}
                  onChange={(e) => setOverrideJustification(e.target.value)}
                  placeholder="Provide detailed justification for overriding this block..."
                  className="resize-none h-20 bg-black/50 font-mono text-sm"
                />
                <Button
                  data-testid="button-authorize-override"
                  disabled={overrideLoading || overrideJustification.trim().length < 10}
                  className="w-full mt-3 bg-orange-600 hover:bg-orange-700 text-white"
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
                      toast({ title: "Override error", description: "Could not process override. Please try again.", variant: "destructive" });
                    } finally {
                      setOverrideLoading(false);
                    }
                  }}
                >
                  {overrideLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Shield className="w-4 h-4 mr-2" />}
                  Authorize Override
                </Button>
              </div>
            </CardContent>
          </Card>
        </section>
      )}

      {/* ═══════ SECTION 2: WHAT WENT IN ═══════ */}
      <section data-testid="section-input">
        <SectionHeader
          icon={FileText}
          title="What Went In"
          description="The original content submitted for analysis. This is what the engine processed."
          iconColor="bg-blue-500/10 border-blue-500/20 text-blue-400"
        />
        {sessionContent?.userInput ? (
          <Card className="glass-panel" data-testid="card-session-input">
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
        ) : (
          <Card className="glass-panel">
            <CardContent className="p-6 text-center">
              <p className="text-sm text-muted-foreground">No input recorded yet. The session may still be initializing.</p>
            </CardContent>
          </Card>
        )}

        {session.priorSessionId && session.priorContext && (
          <Card className="bg-amber-950/20 border-amber-500/20 mt-3">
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
      </section>

      {/* ═══════ SECTION 3: WHAT THE ENGINE DID ═══════ */}
      <section data-testid="section-engine-activity">
        <SectionHeader
          icon={Cpu}
          title="What the Engine Did"
          description="Live view of the engine working through your question. See progress, status, and timing."
          iconColor="bg-primary/10 border-primary/20 text-primary"
        />

        {/* Auto-run status banner */}
        {isAutoRunning && (
          <Card className="glass-panel border-blue-500/40 mb-4" data-testid="card-auto-run-active">
            <CardContent className="p-4">
              <div className="flex items-center gap-3 mb-3">
                <div className="relative">
                  <Zap className="w-6 h-6 text-blue-400" />
                  <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 bg-blue-400 rounded-full animate-pulse" />
                </div>
                <div>
                  <p className="text-blue-400 font-bold text-sm" data-testid="text-auto-run-title">Running in Background</p>
                  <p className="text-xs text-muted-foreground font-mono mt-0.5">You can close this tab. Your run will continue server-side.</p>
                </div>
              </div>
              <div className="p-3 bg-blue-500/5 border border-blue-500/20 rounded space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-blue-200/80 font-mono">Progress</span>
                  <span className="text-blue-400 font-mono font-bold" data-testid="text-auto-run-progress">
                    Step {currentPhaseIndex + 1} / {totalPhases} ({effectiveCompletedCount} done)
                  </span>
                </div>
                <div className="h-2 bg-black/40 rounded-full border border-blue-500/20 overflow-hidden">
                  <div className="h-full rounded-full bg-blue-500 transition-all duration-700" style={{ width: `${progressPct}%` }} />
                </div>
                {!(notifyEmailSubmitted || session?.notifyEmail) && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center gap-2 text-xs text-blue-300/60">
                      <Mail className="w-3 h-3" />
                      <span>Want to leave? Enter your email to get notified when your run finishes.</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="email"
                        autoComplete="email"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        data-testid="input-notify-email-midrun"
                        placeholder="your@email.com"
                        value={notifyEmail}
                        onChange={e => setNotifyEmail(e.target.value)}
                        className="flex-1 bg-black/30 border border-blue-500/20 rounded px-3 py-1.5 text-xs font-mono text-white/80 placeholder:text-white/30 outline-none focus:border-blue-400/50"
                      />
                      <Button
                        data-testid="button-submit-notify-email"
                        size="sm"
                        disabled={!notifyEmail.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(notifyEmail.trim()) || notifyEmailMutation.isPending}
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
              </div>
            </CardContent>
          </Card>
        )}

        {/* Task #905: live progress event feed (real backend events only).
            Renders the most recent backend events surfaced by the structured
            progress stream. The draft synthesis card below is hard-labelled
            "preview only" and never replaces the canonical final answer. */}
        {isAutoRunning && autoRunStatus?.progress?.events && autoRunStatus.progress.events.length > 0 && (
          <Card className="glass-panel border-cyan-500/20 mb-4" data-testid="card-progress-stream">
            <CardContent className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-cyan-300/90 font-mono text-xs uppercase tracking-widest" data-testid="text-progress-stream-title">
                  Live Activity
                </p>
                {autoRunStatus.progress.timings?.firstPhaseCompleteMs != null && (
                  <p className="text-[10px] text-cyan-300/50 font-mono" data-testid="text-progress-first-phase">
                    First step in {(autoRunStatus.progress.timings.firstPhaseCompleteMs / 1000).toFixed(1)}s
                  </p>
                )}
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                {autoRunStatus.progress.events.slice(-12).reverse().map((evt, idx) => {
                  const displayLabel = sanitizeEventLabel(evt.eventType, isAdmin);
                  const displayPhaseName = sanitizePhaseName(evt.phaseName, isAdmin);
                  return (
                    <div
                      key={`${evt.monotonicMs}-${idx}`}
                      className="flex items-center gap-2 text-[11px] font-mono text-cyan-100/70"
                      data-testid={`row-progress-event-${idx}`}
                    >
                      <span className="text-cyan-400/60 w-12 shrink-0">
                        {(evt.monotonicMs / 1000).toFixed(1)}s
                      </span>
                      <span className="text-cyan-200/80 shrink-0" data-testid={`text-event-type-${idx}`}>
                        {displayLabel}
                      </span>
                      {displayPhaseName && (
                        <span className="text-cyan-100/50 truncate">· {displayPhaseName}</span>
                      )}
                      {isAdmin && typeof evt.attempt === "number" && evt.attempt > 1 && (
                        <span className="text-amber-400/70 shrink-0">attempt {evt.attempt}</span>
                      )}
                      {typeof evt.timingMs === "number" && (
                        <span className="text-cyan-300/40 shrink-0 ml-auto">
                          {(evt.timingMs / 1000).toFixed(1)}s
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
              {autoRunStatus.draftSynthesis && autoRunStatus.draftSynthesis.preparedFromPhases.length > 0 && (
                <div
                  className="mt-2 p-2 rounded border border-amber-500/30 bg-amber-500/5"
                  data-testid="card-draft-synthesis-preview"
                >
                  <p className="text-amber-300 text-[10px] font-mono uppercase tracking-widest" data-testid="text-draft-preview-label">
                    Draft synthesis · preview only · not the final answer
                  </p>
                  <p className="text-amber-100/70 text-[11px] font-mono mt-1" data-testid="text-draft-preview-count">
                    Prepared from {autoRunStatus.draftSynthesis.preparedFromPhases.length} stable phase output{autoRunStatus.draftSynthesis.preparedFromPhases.length === 1 ? "" : "s"}
                    {autoRunStatus.draftSynthesis.invalidated ? " · recomputing after retry" : ""}
                  </p>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Engine visualization + stats */}
        <div className={`flex flex-col items-center gap-4${engineRunState === "running" ? " pt-[60px]" : ""}`}>
          <div className="flex flex-col items-center gap-2">
            <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground/50">
              <span className="uppercase tracking-widest" data-testid="label-execution-map">Execution Map</span>
              <span className="text-border/50">·</span>
              <span data-testid="text-phase-of-total">
                {isComplete
                  ? `All ${totalPhases} checks complete`
                  : isFailed
                  ? `Recovered at step ${Math.max(1, currentPhaseIndex)} of ${totalPhases}`
                  : isLocked
                  ? `Recovered at step ${Math.max(1, currentPhaseIndex)} of ${totalPhases}`
                  : `Step ${currentPhaseIndex + 1} of ${totalPhases}`}
              </span>
            </div>
            <CircularProtocolEngine
              phaseTimeline={phaseTimeline}
              runState={engineRunState}
              completedCount={engineCompletedCount}
              size={cogSize}
              lockRotation={lockRotation}
            />
            {engineRunState !== "idle" && currentPhase && (
              <div
                className="text-center space-y-0.5 cursor-pointer select-none"
                data-testid="active-phase-display"
                onMouseEnter={() => setPhaseSubtextVisible(true)}
                onMouseLeave={() => setPhaseSubtextVisible(false)}
                onClick={() => setPhaseSubtextVisible(v => !v)}
              >
                <p className="text-xs font-mono text-muted-foreground">
                  <span className="text-primary/80">Current Step:</span>{" "}
                  <span data-testid="text-current-phase-name">
                    {FRONT_FACING_PHASE_LABELS[phaseNumber(displayPhaseIds[currentPhaseIndex], currentPhaseIndex)] ?? currentPhase.name}
                  </span>
                </p>
                {phaseSubtextVisible && PHASE_INTERNAL_SUBTEXT[phaseNumber(displayPhaseIds[currentPhaseIndex], currentPhaseIndex)] && (
                  <p className="text-[10px] font-mono text-primary/50 italic" data-testid="text-phase-internal-subtext">
                    {currentPhase.name} · {PHASE_INTERNAL_SUBTEXT[phaseNumber(displayPhaseIds[currentPhaseIndex], currentPhaseIndex)]}
                  </p>
                )}
                {currentPhaseIndex > 0 && displayPhaseIds[currentPhaseIndex - 1] && (
                  <p className="text-[10px] font-mono text-muted-foreground/50">
                    Previous: {FRONT_FACING_PHASE_LABELS[phaseNumber(displayPhaseIds[currentPhaseIndex - 1], currentPhaseIndex - 1)] ?? PHASE_NAME_MAP[displayPhaseIds[currentPhaseIndex - 1]] ?? displayPhaseIds[currentPhaseIndex - 1]}
                    {displayPhaseIds[currentPhaseIndex + 1] && (
                      <> · Next: {FRONT_FACING_PHASE_LABELS[phaseNumber(displayPhaseIds[currentPhaseIndex + 1], currentPhaseIndex + 1)] ?? PHASE_NAME_MAP[displayPhaseIds[currentPhaseIndex + 1]] ?? displayPhaseIds[currentPhaseIndex + 1]}</>
                    )}
                  </p>
                )}
              </div>
            )}
          </div>
          <div className="w-full space-y-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Card className="glass-panel" data-testid="stat-phase-progress">
                <CardContent className="p-3 text-center">
                  <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1">Progress</p>
                  <p className="text-xl font-bold font-mono text-primary" data-testid="text-engine-phase-progress">
                    {isComplete ? totalPhases : currentPhaseIndex + 1}<span className="text-muted-foreground text-base">/{totalPhases}</span>
                  </p>
                </CardContent>
              </Card>
              <Card className="glass-panel" data-testid="stat-elapsed-time">
                <CardContent className="p-3 text-center">
                  <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1">Elapsed Time</p>
                  <p className="text-xl font-bold font-mono text-blue-400" data-testid="text-engine-elapsed">{formatElapsed(elapsedSeconds)}</p>
                </CardContent>
              </Card>
              <Card className="glass-panel" data-testid="stat-completed-phases">
                <CardContent className="p-3 text-center">
                  <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1">Completed</p>
                  <p className="text-xl font-bold font-mono text-green-400" data-testid="text-engine-completed">{engineCompletedCount}</p>
                </CardContent>
              </Card>
              <Card className="glass-panel" data-testid="stat-run-status">
                <CardContent className="p-3 text-center">
                  <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1">Status</p>
                  <p className={`text-base font-bold font-mono ${
                    engineRunState === "running" ? "text-blue-400" :
                    engineRunState === "completed" || engineRunState === "completed_with_errors" ? "text-green-400" :
                    engineRunState === "failed" ? "text-red-400" :
                    engineRunState === "hardlocked" || engineRunState === "hardlocked_reviewable" ? "text-red-400" :
                    engineRunState === "knowledge_gap" ? "text-amber-400" :
                    "text-muted-foreground"
                  }`} data-testid="text-engine-status">
                    {engineRunState === "running" ? "RUNNING" :
                     engineRunState === "completed_with_errors" ? "COMPLETE" :
                     engineRunState === "completed" ? "COMPLETE" :
                     engineRunState === "failed" ? "INTERRUPTED" :
                     engineRunState === "hardlocked" ? "BREACH" :
                     engineRunState === "hardlocked_reviewable" ? "REVIEW" :
                     engineRunState === "knowledge_gap" ? "GAP" :
                     "IDLE"}
                  </p>
                </CardContent>
              </Card>
            </div>

            {currentPhase && !isComplete && !isLocked && !isKnowledgeGap && !isFailed && (
              <Card className="glass-panel border-l-4 border-l-primary" data-testid="card-current-phase">
                <CardContent className="p-3">
                  <div className="flex items-center gap-2">
                    <div className="px-1.5 py-0.5 bg-primary/20 rounded text-primary text-xs font-mono font-bold">
                      PHASE {phaseNumber(displayPhaseIds[currentPhaseIndex], currentPhaseIndex)}
                    </div>
                    <span className="text-sm font-medium">{currentPhase.name}</span>
                  </div>
                  {typeof currentPhase.description === "string" && currentPhase.description && <p className="text-xs text-muted-foreground mt-1">{currentPhase.description}</p>}
                </CardContent>
              </Card>
            )}

            {/* System anchor line */}
            <p className="text-xs font-mono text-muted-foreground/35 text-center tracking-wide" data-testid="text-system-anchor">
              Checkpoint recovery active
            </p>
          </div>
        </div>

        {/* Phase sidebar - collapsed by default, shows flagged phases prominently */}
        <Collapsible open={phaseSidebarOpen} onOpenChange={setPhaseSidebarOpen}>
          <Card className="glass-panel mt-4" data-testid="card-phase-list">
            <CollapsibleTrigger className="w-full">
              <div className="flex items-center justify-between px-4 py-3">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-primary/60" />
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-muted-foreground">Phase Sequence</span>
                  <span className="text-xs text-muted-foreground">All {totalPhases} phases, showing status at a glance</span>
                  {flaggedPhases.length > 0 && (
                    <Badge variant="outline" className="h-5 px-1.5 text-xs font-mono font-bold text-red-400 border-red-500/30 bg-red-500/10">
                      {flaggedPhases.length} flagged
                    </Badge>
                  )}
                </div>
                {phaseSidebarOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
              </div>
            </CollapsibleTrigger>

            {/* Always show flagged phases */}
            {!phaseSidebarOpen && flaggedPhases.length > 0 && (
              <div className="px-4 pb-3 space-y-1">
                <p className="text-xs font-mono text-red-400/60 uppercase tracking-wider mb-1.5">Flagged Phases</p>
                {flaggedPhases.map((pe) => {
                  const idx = displayPhaseIds.indexOf(pe.phaseId);
                  return (
                    <button
                      key={pe.phaseId}
                      className={`w-full flex items-center gap-2 px-3 py-1.5 rounded text-xs transition-colors text-left hover:bg-white/[0.04] ${PhaseStatusColor(pe.status)} border-l-2`}
                      onClick={() => {
                        setSelectedPhaseIndex(idx);
                        setPhaseOutputsOpen(true);
                      }}
                      data-testid={`row-flagged-phase-${pe.phaseId}`}
                    >
                      <span className="font-mono w-7 shrink-0 text-muted-foreground/60">{idx >= 0 ? String(idx + 1) : pe.phaseId}</span>
                      <span className="flex-1">{phaseLabel(pe.phaseId)}</span>
                      <PhaseStatusIcon status={pe.status} />
                      {pe.retries > 0 && <span className="text-xs font-mono text-yellow-400/60">{pe.retries} retries</span>}
                    </button>
                  );
                })}
              </div>
            )}

            <CollapsibleContent>
              <div className="px-0 pb-0 max-h-[500px] overflow-auto border-t border-border/30">
                {displayPhaseIds.map((phaseId, idx) => {
                  const phaseName = phaseLabel(phaseId);
                  const phaseExec = phaseExecutions?.find(pe => pe.phaseId === phaseId);
                  const isCurrent = idx === currentPhaseIndex && !isComplete && !isLocked && !isFailed;
                  const isPast = idx < currentPhaseIndex;
                  const isSelected = selectedPhaseIndex === idx;

                  return (
                    <button
                      key={idx}
                      data-testid={`row-phase-${idx + 1}`}
                      onClick={() => {
                        setSelectedPhaseIndex(idx);
                        setPhaseOutputsOpen(true);
                      }}
                      className={`w-full flex items-center gap-2 px-3 py-2 border-b border-border/20 text-xs transition-colors text-left cursor-pointer hover:bg-white/[0.04]
                        ${isSelected ? "bg-primary/15 ring-1 ring-primary/30" : ""}
                        ${isCurrent && !isSelected ? "bg-primary/10 border-l-2 border-l-primary" : ""}
                        ${phaseExec && !isSelected ? PhaseStatusColor(phaseExec.status) + " border-l-2" : ""}
                        ${isSelected ? "border-l-2 border-l-primary" : ""}
                        ${!isCurrent && !phaseExec && !isSelected ? "text-muted-foreground/50" : ""}
                      `}
                    >
                      <span className="font-mono w-7 shrink-0 text-muted-foreground/60">{phaseNumber(phaseId, idx)}</span>
                      <span className={`flex-1 break-words ${isSelected ? "text-primary font-medium" : isCurrent ? "text-primary font-medium" : isPast ? "text-foreground/70" : ""}`}>
                        {phaseName}
                      </span>
                      {phaseExec && <PhaseStatusIcon status={phaseExec.status} />}
                      {isCurrent && !phaseExec && <ChevronRight className="w-3 h-3 text-primary shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </CollapsibleContent>
          </Card>
        </Collapsible>
      </section>

      {/* ═══════ SECTION 4: WHAT CAME OUT ═══════ */}
      <section data-testid="section-output">
        <SectionHeader
          icon={Award}
          title="What Came Out"
          description="The final output. Delivered after all checks completed."
          iconColor="bg-green-500/10 border-green-500/20 text-green-400"
        />

        {/* Final delivered output */}
        {isComplete && (() => {
          const finalPhaseIds = new Set(["phase_24", "phase_21", "psych_10"]);
          const finalLog = [...(logs || [])]
            .filter(l => l.action === "phase_passed")
            .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
            .find(l => {
              const d = l.details;
              return d?.phaseId && finalPhaseIds.has(d.phaseId);
            });
          if (!finalLog || !finalLog.output?.trim()) return null;
          return (
            <Card className="glass-panel border-green-500/40 overflow-hidden mb-4" data-testid="card-final-output">
              <CardHeader className="py-3 px-4 border-b border-green-500/20 bg-green-950/20">
                <CardTitle className="text-xs font-mono uppercase tracking-wider flex items-center gap-2 text-green-400">
                  <Award className="w-3.5 h-3.5" />
                  Final Delivered Output
                </CardTitle>
                <CardDescription className="text-xs mt-1">The complete output from the last phase of the engine. This is the final deliverable.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <pre className="p-4 text-xs font-mono text-foreground/80 whitespace-pre-wrap break-words max-h-[400px] overflow-auto">
                  {finalLog.output}
                </pre>
              </CardContent>
            </Card>
          );
        })()}

        {/* H10 — No viable phase candidates: root cause reason code */}
        {isKnowledgeGap && (() => {
          // noUsableAnswerReason lives inside the adaptiveIntelligence JSONB blob on
          // the raw session row (GET /api/sessions/:id returns the DB row directly).
          const aiBlob = (session as { adaptiveIntelligence?: { noUsableAnswerReason?: { code?: string; source?: string; recordedAt?: string } | null } | null }).adaptiveIntelligence;
          const noUsableAnswerReason = aiBlob?.noUsableAnswerReason;
          if (!noUsableAnswerReason?.code) return null;
          return (
            <Card className="glass-panel border-amber-500/30 overflow-hidden mb-4" data-testid="card-no-viable-candidates-reason">
              <CardHeader className="py-3 px-4 border-b border-amber-500/20 bg-amber-950/10">
                <CardTitle className="text-xs font-mono uppercase tracking-wider flex items-center gap-2 text-amber-400">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Withhold Root Cause
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 flex flex-col gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <code className="text-xs font-mono text-amber-300 bg-amber-950/30 px-2 py-1 rounded" data-testid="text-no-viable-candidates-code">
                    {noUsableAnswerReason.code}
                  </code>
                  {noUsableAnswerReason.source && (
                    <span className="text-xs text-muted-foreground">source: {noUsableAnswerReason.source}</span>
                  )}
                </div>
                {noUsableAnswerReason.recordedAt && (
                  <p className="text-xs text-muted-foreground">
                    Recorded: {format(new Date(noUsableAnswerReason.recordedAt), "HH:mm:ss")}
                  </p>
                )}
              </CardContent>
            </Card>
          );
        })()}

        {/* Knowledge gap model response */}
        {isKnowledgeGap && logs && (() => {
          const knowledgeGapLog = [...logs].find(l => l.action === "knowledge_gap_detected");
          if (!knowledgeGapLog?.output) return null;
          return (
            <Card className="glass-panel border-amber-500/30 overflow-hidden mb-4" data-testid="card-knowledge-gap-response">
              <CardHeader className="py-3 px-4 border-b border-amber-500/20 bg-amber-950/10">
                <CardTitle className="text-xs font-mono uppercase tracking-wider flex items-center gap-2 text-amber-400">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Model Response: Knowledge Gap Detected
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0" data-testid="knowledge-gap-model-response">
                <pre className="p-4 text-xs font-mono text-foreground/80 whitespace-pre-wrap break-words max-h-[400px] overflow-auto">
                  {knowledgeGapLog.output}
                </pre>
              </CardContent>
            </Card>
          );
        })()}

        {/* Baseline response (for knowledge gap) */}
        {isKnowledgeGap && sessionContent?.standardOutput && (() => {
          const baselineSourceType =
            (session as { baselineSourceType?: string | null }).baselineSourceType ?? null;
          const showWarning = shouldShowBaselineWarning(baselineSourceType);
          return (
            <Card
              className="glass-panel border-amber-500/30 overflow-hidden mb-4"
              data-testid="card-baseline-response"
              role="region"
              aria-label="Unvalidated model output — comparison only."
            >
              <CardHeader className="py-3 px-4 border-b border-amber-500/20 bg-amber-950/10">
                <CardTitle className="text-xs font-mono uppercase tracking-wider flex items-center gap-2 text-amber-400/80">
                  <Eye className="w-3.5 h-3.5" />
                  Standard AI Response
                </CardTitle>
                <CardDescription className="text-xs mt-1">Reference output from a standard AI. Shown for comparison against the full RESONANCE result.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {showWarning && (
                  <div className="px-4 pt-4">
                    <BaselineUnvalidatedWarning sourceType={baselineSourceType} />
                  </div>
                )}
                <pre className="p-4 text-xs font-mono text-foreground/80 whitespace-pre-wrap break-words max-h-[400px] overflow-auto" data-testid="text-baseline-response">
                  {sessionContent.standardOutput}
                </pre>
              </CardContent>
            </Card>
          );
        })()}

        {/* Synthesized Report */}
        {isComplete && sessionId && (
          <SynthesizedReportSection sessionId={sessionId} />
        )}

        {/* Comparative analysis diff */}
        {isComplete && sessionContent?.standardOutput && sessionContent?.finalOutput && (
          <div className="mb-4">
            <DiffPanel
              baseline={sessionContent.standardOutput}
              protocol={sessionContent.finalOutput}
              sessionId={sessionId}
              isAdmin={true}
              provider={session.provider}
              baselineSourceType={(session as { baselineSourceType?: string | null }).baselineSourceType ?? null}
            />
          </div>
        )}

        {/* Phase executions fetch error */}
        {phaseExecutionsError && (
          <Card className="glass-panel border-amber-500/30 bg-amber-950/10" data-testid="card-phase-executions-error">
            <CardContent className="p-4 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                <p className="text-xs font-mono text-amber-300/80">
                  Phase data failed to load.{" "}
                  {phaseExecutionsError instanceof Error ? phaseExecutionsError.message : "An error occurred."}
                </p>
              </div>
              <Button variant="outline" size="sm" className="shrink-0 text-xs border-amber-500/30 text-amber-300/80 hover:bg-amber-950/20" onClick={() => refetchPhaseExecutions()} data-testid="button-retry-phase-executions">
                <RefreshCw className="w-3 h-3 mr-1.5" />
                Retry
              </Button>
            </CardContent>
          </Card>
        )}

        {/* All phase outputs - collapsible */}
        <Collapsible open={phaseOutputsOpen} onOpenChange={setPhaseOutputsOpen}>
          <Card className="glass-panel" data-testid="card-last-output">
            <CollapsibleTrigger className="w-full">
              <div className="flex items-center justify-between px-4 py-3 border-b border-border/30">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-muted-foreground" />
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-muted-foreground">
                    {selectedPhaseIndex !== null ? `Phase ${phaseNumber(displayPhaseIds[selectedPhaseIndex], selectedPhaseIndex)} Output` : "All Phase Outputs"}
                  </span>
                  <span className="text-xs text-muted-foreground hidden sm:inline">Detailed output from each engine phase</span>
                </div>
                <div className="flex items-center gap-2">
                  {selectedPhaseIndex !== null && (
                    <Button variant="ghost" size="sm" className="h-6 px-2 text-xs text-muted-foreground" onClick={(e) => { e.stopPropagation(); setSelectedPhaseIndex(null); }} data-testid="button-clear-phase-filter">
                      <X className="w-3 h-3 mr-1" /> Show All
                    </Button>
                  )}
                  {phaseOutputsOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                </div>
              </div>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <CardContent className="p-0">
                {isKnowledgeGap && logs && logs.length > 0 ? (
                  (() => {
                    const knowledgeGapLog = [...logs].find(l => l.action === "knowledge_gap_detected");
                    if (!knowledgeGapLog?.output) {
                      return <div className="p-8 text-center text-muted-foreground text-sm">No model response recorded.</div>;
                    }
                    return (
                      <div data-testid="knowledge-gap-model-response">
                        <div className="flex items-center gap-2 px-4 py-2 bg-amber-950/10 border-b border-border/20">
                          <AlertTriangle className="w-3 h-3 text-amber-400 shrink-0" />
                          <span className="text-xs font-mono font-bold text-amber-400/80">MODEL RESPONSE: Knowledge Gap Detected</span>
                          <span className="text-xs font-mono text-muted-foreground/40 ml-auto">{format(new Date(knowledgeGapLog.createdAt), "HH:mm:ss")}</span>
                        </div>
                        <pre className="p-4 text-xs font-mono text-foreground/80 whitespace-pre-wrap break-words max-h-[600px] overflow-auto">{knowledgeGapLog.output}</pre>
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
                        const d = l.details;
                        return d?.phaseId === displayPhaseIds[selectedPhaseIndex];
                      });
                    if (!phaseLogs.length) {
                      return (
                        <div className="p-8 text-center text-muted-foreground text-sm">
                          {selectedPhaseIndex !== null ? `No output recorded for Phase ${phaseNumber(displayPhaseIds[selectedPhaseIndex], selectedPhaseIndex)}.` : "No phase outputs recorded."}
                        </div>
                      );
                    }
                    return (
                      <div className="divide-y divide-border/20 max-h-[800px] overflow-auto" data-testid="completed-phase-outputs">
                        {phaseLogs.map((log, i) => {
                          const details = log.details;
                          const phaseId = details?.phaseId as string | undefined;
                          const phaseName = phaseId ? phaseLabel(phaseId) : `Phase ${i + 1}`;
                          const hasOutput = log.output && log.output.trim().length > 0;
                          return (
                            <div key={log.id} className={`border-l-2 ${hasOutput ? "border-l-green-500/30" : "border-l-white/10"}`}>
                              <div className="flex items-center gap-2 px-4 py-2 bg-green-950/10 border-b border-border/20 sticky top-0">
                                <Check className="w-3 h-3 text-green-500 shrink-0" />
                                <span className="text-xs font-mono font-bold text-green-400/80">
                                  PHASE {phaseId ? phaseNumber(phaseId, i) : (i + 1)}: {phaseName}
                                </span>
                                <span className="text-xs font-mono text-muted-foreground/40 ml-auto">{format(new Date(log.createdAt), "HH:mm:ss")}</span>
                              </div>
                              {hasOutput ? (
                                <pre className="p-4 text-xs font-mono text-foreground/80 whitespace-pre-wrap break-words max-h-[600px] overflow-auto">{log.output}</pre>
                              ) : (
                                <p className="p-4 text-xs font-mono text-muted-foreground/30 italic">(No output stored for this phase)</p>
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
            </CollapsibleContent>
          </Card>
        </Collapsible>
      </section>

      {/* ═══════ SECTION 5: AUDIT TRAIL ═══════ */}
      <section data-testid="section-audit-trail">
        <Collapsible open={auditLogOpen} onOpenChange={setAuditLogOpen}>
          <CollapsibleTrigger className="w-full">
            <SectionHeader
              icon={ScrollText}
              title="Audit Trail"
              description="Every step the engine took, with timestamps and outcomes. A complete record of the session."
              iconColor="bg-blue-500/10 border-blue-500/20 text-blue-400"
            />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <Card className="glass-panel" data-testid="card-audit-log">
              <CardContent className="p-0 max-h-[500px] overflow-auto">
                {isLogsLoading ? (
                  <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
                ) : !logs?.length ? (
                  <div className="flex flex-col items-center justify-center py-8 text-center gap-2">
                    <ScrollText className="w-5 h-5 text-muted-foreground/30" />
                    <p className="text-xs text-muted-foreground">No audit entries yet.</p>
                  </div>
                ) : (
                  <div className="divide-y divide-border/20">
                    {[...logs]
                      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
                      .map((log, i) => {
                        const details = log.details;
                        const phaseId = details?.phaseId;
                        const isHardlock = log.action === "hardlock_triggered";
                        const isPhasePass = log.action === "phase_passed";
                        const isExpanded = expandedLogs.has(log.id);

                        return (
                          <Collapsible key={log.id} open={isExpanded} onOpenChange={() => toggleLog(log.id)}>
                            <CollapsibleTrigger className="w-full">
                              <div className={`flex items-center gap-2 px-4 py-2.5 text-left hover:bg-white/[0.02] transition-colors ${isHardlock ? "bg-red-950/5" : ""}`} data-testid={`audit-log-${i}`}>
                                <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${isPhasePass ? "bg-green-500" : isHardlock ? "bg-red-500" : "bg-zinc-500"}`} />
                                <span className="text-xs font-mono text-muted-foreground/50 w-16 shrink-0">
                                  {format(new Date(log.createdAt), "HH:mm:ss")}
                                </span>
                                <Badge variant="outline" className={`h-5 px-1.5 text-xs font-mono shrink-0 ${isHardlock ? "text-red-400 border-red-500/30" : isPhasePass ? "text-green-400 border-green-500/30" : "text-muted-foreground border-border/50"}`}>
                                  {log.action.replace(/_/g, " ")}
                                </Badge>
                                {phaseId && <span className="text-xs font-mono text-foreground/60">{phaseLabel(phaseId)}</span>}
                                {details?.promptTokens && (
                                  <span className="text-xs font-mono text-muted-foreground/40 ml-auto hidden sm:inline">
                                    {((details.promptTokens ?? 0) + (details.completionTokens ?? 0)).toLocaleString()} tok
                                  </span>
                                )}
                                {isExpanded ? <ChevronDown className="w-3 h-3 text-muted-foreground shrink-0" /> : <ChevronRight className="w-3 h-3 text-muted-foreground shrink-0" />}
                              </div>
                            </CollapsibleTrigger>
                            <CollapsibleContent>
                              <div className="px-4 pb-3 pt-1 space-y-2 border-t border-border/10 bg-black/10">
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
          </CollapsibleContent>
        </Collapsible>
      </section>

      {/* ═══════ SECTION 6: DEEP DIVE ═══════ */}
      <section data-testid="section-deep-dive">
        <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
          <CollapsibleTrigger className="w-full">
            <div className="flex items-start gap-3 mb-4">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border bg-cyan-500/10 border-cyan-500/20">
                <Cpu className="w-4 h-4 text-cyan-400" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold tracking-tight">Deep Dive: Advanced Diagnostics</h2>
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
                  {advancedOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                </div>
                <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">Telemetry events, emergent behavior patterns, runtime layers, and signal analysis. For deep technical investigation.</p>
              </div>
            </div>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="space-y-4" data-testid="diagnostics-container">

              {/* Telemetry */}
              <Collapsible>
                <Card className="glass-panel overflow-hidden" data-testid="card-telemetry-section">
                  <CollapsibleTrigger className="w-full">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-blue-950/10">
                      <div className="flex items-center gap-2">
                        <Radio className="w-4 h-4 text-blue-400" />
                        <span className="text-xs font-mono font-bold uppercase tracking-wider">Telemetry Timeline</span>
                        <span className="text-xs text-muted-foreground hidden sm:inline">Real-time event stream from the engine</span>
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
                                {ev.timestamp_ms ? format(new Date(ev.timestamp_ms), "HH:mm:ss.SSS") : "-"}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </CollapsibleContent>
                </Card>
              </Collapsible>

              {/* Emergence */}
              <Collapsible defaultOpen>
                <Card className="glass-panel overflow-hidden" data-testid="card-emergence">
                  <CollapsibleTrigger className="w-full">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-orange-950/10">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-orange-400" />
                        <span className="text-xs font-mono font-bold uppercase tracking-wider">Emergence Events</span>
                        <span className="text-xs text-muted-foreground hidden sm:inline">Unexpected patterns the engine detected in its own behavior</span>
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
                        <div className="flex justify-center p-8"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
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
                                        <span className="font-bold">{ef.detectionClass}: {cls.label} - </span>
                                        {cls.description}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="flex items-center justify-between mb-1.5">
                                        <p className="text-xs font-mono text-muted-foreground uppercase">Reasoning strength</p>
                                        <span className="text-xs font-mono text-muted-foreground">{scoreLabel} · {score}/100</span>
                                      </div>
                                      <div className="h-2 bg-black/40 rounded-full border border-border/30 overflow-hidden">
                                        <div className={`h-full rounded-full transition-all duration-500 ${scoreColor}`} style={{ width: `${score}%` }} />
                                      </div>
                                    </div>
                                    <div>
                                      <p className="text-xs font-mono text-muted-foreground uppercase mb-1">Registry classification</p>
                                      <p className="text-xs text-foreground/70">
                                        <span className="font-mono font-bold text-foreground/50">{ef.registryBucket}</span>{": "}{bucket}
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

              {sessionContent?.compressionAudit && (
                <Collapsible>
                  <Card className="glass-panel overflow-hidden" data-testid="card-compression-audit">
                    <CollapsibleTrigger className="w-full">
                      <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-teal-950/10">
                        <div className="flex items-center gap-2">
                          <Eye className="w-4 h-4 text-teal-400" />
                          <span className="text-xs font-mono font-bold uppercase tracking-wider">Output Compression</span>
                          <Badge variant="outline" className={`h-5 px-1.5 text-xs font-mono font-bold ${sessionContent.compressionAudit.compressionIntegrityPass ? "text-green-400 border-green-500/30" : "text-red-400 border-red-500/30"}`} data-testid="badge-compression-integrity">
                            {sessionContent.compressionAudit.compressionIntegrityPass ? "INTEGRITY PASS" : "INTEGRITY FAIL"}
                          </Badge>
                        </div>
                        <ChevronDown className="w-4 h-4 text-muted-foreground" />
                      </div>
                    </CollapsibleTrigger>
                    <CollapsibleContent>
                      <div className="p-4 space-y-3">
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          <div className="p-3 rounded-lg border border-border/50 bg-black/40" data-testid="text-display-mode">
                            <div className="text-xs text-muted-foreground mb-1">Display Mode</div>
                            <div className="text-sm font-mono font-bold text-teal-400">{sessionContent.compressionAudit.displayMode}</div>
                          </div>
                          <div className="p-3 rounded-lg border border-border/50 bg-black/40" data-testid="text-compression-level">
                            <div className="text-xs text-muted-foreground mb-1">Compression Level</div>
                            <div className="text-sm font-mono font-bold text-teal-400">{sessionContent.compressionAudit.renderedCompressionLevel}</div>
                          </div>
                          <div className="p-3 rounded-lg border border-border/50 bg-black/40" data-testid="text-decisive-count">
                            <div className="text-xs text-muted-foreground mb-1">Decisive Elements</div>
                            <div className="text-sm font-mono font-bold text-teal-400">{sessionContent.compressionAudit.decisiveReasoningElements?.length ?? 0}</div>
                          </div>
                        </div>
                        {sessionContent.compressionAudit.compressedSectionsDiff.length > 0 && (
                          <div className="p-3 rounded-lg border border-amber-500/20 bg-amber-950/10" data-testid="text-compressed-sections">
                            <div className="text-xs text-amber-400/70 mb-1.5 font-mono uppercase tracking-wider">Sections Hidden from User View</div>
                            <div className="flex flex-wrap gap-1.5">
                              {sessionContent.compressionAudit.compressedSectionsDiff.map((s, i) => (
                                <Badge key={i} variant="outline" className="text-xs text-amber-400 border-amber-500/30">{s}</Badge>
                              ))}
                            </div>
                          </div>
                        )}
                        {sessionContent.compressionAudit.decisiveReasoningElements?.length > 0 && (
                          <div className="p-3 rounded-lg border border-border/50 bg-black/40" data-testid="text-decisive-elements">
                            <div className="text-xs text-muted-foreground mb-2 font-mono uppercase tracking-wider">Decisive Reasoning Elements</div>
                            <div className="space-y-1.5">
                              {sessionContent.compressionAudit.decisiveReasoningElements.slice(0, 10).map((el, i) => (
                                <div key={i} className="flex items-start gap-2 text-xs">
                                  <Badge variant="outline" className="h-4 px-1 text-[10px] font-mono shrink-0 text-teal-400 border-teal-500/30">{el.type}</Badge>
                                  <span className="text-muted-foreground line-clamp-1">{el.content}</span>
                                  <span className="ml-auto text-muted-foreground/50 shrink-0">{el.weight.toFixed(1)}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </CollapsibleContent>
                  </Card>
                </Collapsible>
              )}

              {/* Runtime Layers */}
              <Collapsible>
                <Card className="glass-panel overflow-hidden" data-testid="card-layers-section">
                  <CollapsibleTrigger className="w-full">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-purple-950/10">
                      <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-purple-400" />
                        <span className="text-xs font-mono font-bold uppercase tracking-wider">Runtime Layers</span>
                        <span className="text-xs text-muted-foreground hidden sm:inline">Classified output blocks from each engine layer</span>
                        {runtimeLayers?.blocks?.length ? (
                          <Badge variant="outline" className="h-5 px-1.5 text-xs font-mono font-bold">{runtimeLayers.blocks.length}</Badge>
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
                              { key: "repass_directive", label: "Corrections", icon: <RotateCw className="w-3 h-3" />, color: "text-yellow-400 bg-yellow-500/10 border-yellow-500/20" },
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
                            { key: "repass_directive" as const, label: "Correction Directives", icon: <RotateCw className="w-4 h-4 text-yellow-400" />, borderColor: "border-yellow-500/30", headerBg: "bg-yellow-950/20" },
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
                                              {block.timestamp ? format(new Date(block.timestamp), "HH:mm:ss") : "-"}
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

              {/* User Intelligence */}
              <Collapsible>
                <Card className="glass-panel overflow-hidden" data-testid="card-intelligence-section">
                  <CollapsibleTrigger className="w-full">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-blue-950/10">
                      <div className="flex items-center gap-2">
                        <Eye className="w-4 h-4 text-blue-400" />
                        <span className="text-xs font-mono font-bold uppercase tracking-wider">User Intelligence</span>
                        <span className="text-xs text-muted-foreground hidden sm:inline">Behavioral signals and interaction patterns</span>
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

              {/* Adaptive Intelligence Telemetry */}
              <Collapsible>
                <Card className="glass-panel overflow-hidden" data-testid="card-adaptive-intelligence-section">
                  <CollapsibleTrigger className="w-full">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-cyan-950/10">
                      <div className="flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-cyan-400" />
                        <span className="text-xs font-mono font-bold uppercase tracking-wider">Adaptive Intelligence</span>
                        <span className="text-xs text-muted-foreground hidden sm:inline">Goal validation, memory and mutation telemetry</span>
                      </div>
                      <ChevronDown className="w-4 h-4 text-muted-foreground" />
                    </div>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="p-4">
                      <AdaptiveIntelligenceTelemetry sessionId={sessionId} />
                    </div>
                  </CollapsibleContent>
                </Card>
              </Collapsible>

              {/* Evidence Credibility */}
              <Collapsible>
                <Card className="glass-panel overflow-hidden" data-testid="card-evidence-section">
                  <CollapsibleTrigger className="w-full">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-green-950/10">
                      <div className="flex items-center gap-2">
                        <Shield className="w-4 h-4 text-green-400" />
                        <span className="text-xs font-mono font-bold uppercase tracking-wider">Evidence Credibility</span>
                        <span className="text-xs text-muted-foreground hidden sm:inline">Source reliability and evidence quality assessment</span>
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

              {/* Trustworthiness Summary */}
              <Collapsible>
                <Card className="glass-panel overflow-hidden border-violet-500/20" data-testid="card-trustworthiness-section">
                  <CollapsibleTrigger className="w-full">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-violet-950/10">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-violet-400" />
                        <span className="text-xs font-mono font-bold uppercase tracking-wider">Trustworthiness Summary</span>
                        <span className="text-xs text-muted-foreground hidden sm:inline">Claims, evidence, process signals, and outcome derived from persisted records</span>
                      </div>
                      <ChevronDown className="w-4 h-4 text-muted-foreground" />
                    </div>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="p-4">
                      <TrustworthinessSummaryPanel sessionId={sessionId} />
                    </div>
                  </CollapsibleContent>
                </Card>
              </Collapsible>

              {/* Before/After Baseline Comparison */}
              <Collapsible>
                <Card className="glass-panel overflow-hidden border-sky-500/20" data-testid="card-baseline-comparison-section">
                  <CollapsibleTrigger className="w-full">
                    <div className="flex items-center justify-between px-4 py-3 border-b border-border/30 bg-sky-950/10">
                      <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-sky-400" />
                        <span className="text-xs font-mono font-bold uppercase tracking-wider">Before / After Comparison</span>
                        <span className="text-xs text-muted-foreground hidden sm:inline">Raw AI baseline vs. RESONANCE-processed output — structure, qualifications, and unknowns</span>
                      </div>
                      <ChevronDown className="w-4 h-4 text-muted-foreground" />
                    </div>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <div className="p-4">
                      <BaselineComparisonPanel sessionId={sessionId} />
                    </div>
                  </CollapsibleContent>
                </Card>
              </Collapsible>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </section>
    </div>
  );
}
