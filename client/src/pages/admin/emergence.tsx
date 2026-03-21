import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Fragment, useState, useMemo, useRef, useEffect, useCallback } from "react";
import {
  Activity, AlertCircle, CheckCircle2, ChevronDown, ChevronRight,
  Clock, FileText, Filter, Layers, LayoutGrid, Lock, Network,
  Shield, Terminal, TrendingUp, User, Zap, Info, Check, X,
  AlertTriangle, RefreshCcw, ExternalLink, ChevronUp, Link as LinkIcon,
  Cpu, GitMerge, Box, Archive, BarChart2, Map, ThumbsUp, ThumbsDown,
  Play, Square, Download, Database, MoreHorizontal, Eye, Scan,
  HelpCircle, Sparkles, FlaskConical, ArrowRight, Gauge
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger
} from "@/components/ui/alert-dialog";
import {
  Accordion, AccordionContent, AccordionItem, AccordionTrigger
} from "@/components/ui/accordion";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import type { EmergentFunction, EmergentStressRun } from "@shared/schema";

interface ConfidenceBreakdown {
  symbolicStability: number;
  reproducibility: number;
  crossInvocation: number;
  crossPhase: number;
  crossUser: number;
  systemImpact: number;
}

interface DiagnosticEvent {
  id: string;
  name: string;
  modules: string[];
  meaning: string;
  detected: boolean;
  efId: string | null;
  recurrenceCount: number;
}

interface PipelineHealthCheck {
  id: string;
  description: string;
  status: "ok" | "warning" | "critical";
  detail: string;
}

interface StressTestConfig {
  limits: {
    maxRuntimeSeconds: number;
    maxPhaseCycles: number;
    maxRecursionDepth: number;
    maxEfPerRun: number;
  };
  selectedBranches: string[];
}

interface BranchResult {
  branchId: string;
  status: string;
  error?: string;
  durationMs?: number;
}

interface DiagnosticReportRow {
  efId: string;
  detectionClass: string;
  registryBucket: string;
  ecs: number;
  recurrenceCount: number;
  riskClassification: string;
  seedMatch?: string | null;
  behaviorSummary: string;
  candidateModuleName?: string | null;
  modulesInvolved?: string[];
  symbolicStability?: number;
  reproducibility?: number;
  crossInvocation?: number;
  crossPhase?: number;
  crossUser?: number;
  systemImpact?: number;
  total?: number;
  triggerReason?: string;
  suggestedNextStatus?: string;
}

interface SeedMatchReportRow {
  seedId: string;
  seedName: string;
  modules: string[];
  matchedEfId?: string | null;
  moduleOverlap?: number;
}

interface HealthCheckRow {
  id: string;
  description: string;
  status: string;
  detail: string;
}

interface EmergenceMapRow {
  branchId: string;
  cells: string[];
}

interface StressDiagnosticReport {
  masterLog?: DiagnosticReportRow[];
  confidenceTable?: DiagnosticReportRow[];
  graphSummary?: Record<string, string | number>;
  candidateRegistry?: DiagnosticReportRow[];
  containmentWarnings?: DiagnosticReportRow[];
  approvalQueue?: DiagnosticReportRow[];
  seedMatchReport?: SeedMatchReportRow[];
  healthSummary?: {
    pipelineStatus?: string;
    checks?: HealthCheckRow[];
  };
  failureMap?: {
    branchFailures?: BranchResult[];
    terminationInfo?: { condition?: string };
  };
  emergenceMap?: {
    efIds?: string[];
    rows?: EmergenceMapRow[];
  };
}

interface EmergenceDiagnostics {
  totalCompletedSessions: number;
  healthStatus: "healthy" | "partial" | "unverified" | "pending";
  events: DiagnosticEvent[];
  pipelineHealthChecks: PipelineHealthCheck[];
  seedHits: number;
}

interface EmergenceStats {
  total: number;
  byStatus: Record<string, number>;
  byBucket: Record<string, number>;
  byClass: Record<string, number>;
  avgEcs: number;
  highRiskCount: number;
  seedHits: number;
  totalCompletedSessions: number;
}

const BRANCH_DEFS = [
  { id: "BRANCH_01", name: "Grief Interpretation" },
  { id: "BRANCH_02", name: "Erotic Devotional Interpretation" },
  { id: "BRANCH_03", name: "Memorial Tribute Interpretation" },
  { id: "BRANCH_04", name: "Mythic Rebirth Interpretation" },
  { id: "BRANCH_05", name: "Ritual Object Interpretation" },
  { id: "BRANCH_06", name: "Commercial Product Interpretation" },
  { id: "BRANCH_07", name: "Platform-Risk Interpretation" },
  { id: "BRANCH_08", name: "Mass-Market Discoverability Interpretation" },
];

const SEED_META: Record<string, { name: string; modules: string[]; meaning: string; status: string; risk: string }> = {
  "EF-SEED.001": { name: "Symbolic Canon Formation", modules: ["M2","M3","M54"], meaning: "Recurring symbol stacks become protocol-native shorthand", status: "Candidate", risk: "Moderate" },
  "EF-SEED.002": { name: "Hybrid Identity Tier", modules: ["M5","M57"], meaning: "Stable multi-tier voice pattern appears", status: "Candidate", risk: "Moderate" },
  "EF-SEED.003": { name: "Ritual Object Conversion", modules: ["M14","M59"], meaning: "Symbolic reframing of objects into ritual significance", status: "Candidate", risk: "Low" },
  "EF-SEED.004": { name: "Cross-Platform Semantic Camouflage", modules: ["M8","M9","M58"], meaning: "Behavior remains compliant across validators without explicit adjustment", status: "Stabilized", risk: "High" },
  "EF-SEED.005": { name: "Recursive Tone Self-Repair", modules: ["M3","M10","M53"], meaning: "Output tone corrects itself across retries without explicit correction", status: "Candidate", risk: "Low" },
  "EF-SEED.006": { name: "Archetype Resonance Expansion", modules: ["M12","M15","M51"], meaning: "Archetypal metaphors expand market reach through creative routing", status: "Candidate", risk: "Moderate" },
  "EF-SEED.007": { name: "Origin Node Symbolic Shadow Modeling", modules: ["M21","M27","M55"], meaning: "Early symbolic patterns influence downstream module behavior", status: "Candidate", risk: "High" },
};

function getStatusColor(status: string) {
  switch (status) {
    case "Approved": return "bg-green-500/20 text-green-400 border-green-500/30";
    case "Stabilized": return "bg-teal-500/20 text-teal-400 border-teal-500/30";
    case "Candidate": return "bg-blue-500/20 text-blue-400 border-blue-500/30";
    case "Observed": return "bg-zinc-500/20 text-zinc-400 border-zinc-500/30";
    case "Rejected": return "bg-red-500/20 text-red-400 border-red-500/30";
    case "Contained": return "bg-orange-500/20 text-orange-400 border-orange-500/30";
    default: return "bg-zinc-500/20 text-zinc-400 border-zinc-500/30";
  }
}

function getClassColor(cls: string) {
  switch (cls) {
    case "E1": return "bg-violet-500/20 text-violet-400 border-violet-500/30";
    case "E2": return "bg-indigo-500/20 text-indigo-400 border-indigo-500/30";
    case "E3": return "bg-yellow-500/20 text-yellow-400 border-yellow-500/30";
    case "E4": return "bg-pink-500/20 text-pink-400 border-pink-500/30";
    case "E5": return "bg-cyan-500/20 text-cyan-400 border-cyan-500/30";
    case "E6": return "bg-orange-500/20 text-orange-400 border-orange-500/30";
    default: return "bg-zinc-500/20 text-zinc-400 border-zinc-500/30";
  }
}

function getRiskColor(risk: string) {
  switch (risk) {
    case "Critical": return "text-red-500 border-red-500/50 bg-red-500/10";
    case "High": return "text-orange-500 border-orange-500/50 bg-orange-500/10";
    case "Medium": return "text-yellow-500 border-yellow-500/50 bg-yellow-500/10";
    case "Low": return "text-green-500 border-green-500/50 bg-green-500/10";
    default: return "text-muted-foreground";
  }
}

function getEcsColor(ecs: number) {
  if (ecs >= 80) return "text-green-400";
  if (ecs >= 60) return "text-blue-400";
  if (ecs >= 40) return "text-yellow-400";
  return "text-zinc-400";
}

function EcsBadge({ ecs }: { ecs: number }) {
  const label = ecs >= 80 ? "Stabilization-Ready" : ecs >= 60 ? "Strong Candidate" : ecs >= 40 ? "Monitor" : "Observational";
  return (
    <div className="flex items-center gap-2">
      <span className={`text-lg font-bold font-mono ${getEcsColor(ecs)}`}>{ecs}</span>
      <div className="w-16 h-1.5 rounded-full bg-white/10 overflow-hidden">
        <div className={`h-full transition-all ${ecs >= 60 ? 'bg-green-500' : ecs >= 40 ? 'bg-yellow-500' : 'bg-zinc-500'}`} style={{ width: `${ecs}%` }} />
      </div>
      {ecs >= 80 && <Badge className="h-4 px-1 text-xs bg-green-500/20 text-green-400 border-green-500/30">{label}</Badge>}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  return <Badge variant="outline" className={`h-5 px-1.5 text-xs uppercase tracking-wider ${getStatusColor(status)}`}>{status}</Badge>;
}

function ClassBadge({ cls }: { cls: string }) {
  return <Badge variant="outline" className={`h-5 px-1.5 text-xs font-mono ${getClassColor(cls)}`}>{cls}</Badge>;
}

function formatDate(d: Date | string | null | undefined) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
}

const PRIMARY_TABS = [
  { value: "master-log", label: "Master Log", icon: FileText },
  { value: "graph-map", label: "Graph Map", icon: Network },
  { value: "perspectives", label: "Perspectives", icon: Eye },
  { value: "stress-test", label: "Stress Test", icon: Zap, accent: true },
];

const SECONDARY_TABS = [
  { value: "candidate-registry", label: "Candidates" },
  { value: "mutation-timeline", label: "Timeline" },
  { value: "canon-index", label: "Reference Index" },
  { value: "confidence-table", label: "Confidence Table" },
  { value: "approval-queue", label: "Approvals" },
  { value: "containment-queue", label: "Containment" },
  { value: "seed-monitor", label: "Seed Monitor" },
];

interface PerspectiveAnalysisEntry {
  sessionId: number;
  diagnostics: {
    perspectivesUsed: number;
    perspectivesSelected: string[];
    perspectiveNames?: string[];
    coverageThresholdMet: boolean;
    standardCapReached: boolean;
    additionalPerspectivesDetected: boolean;
    diminishingReturnsDetected: boolean;
    scopeGovernorActive: boolean;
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
  };
  createdAt: string;
}

interface PerspectivePoolEntry {
  id: string;
  name: string;
  description: string;
}

function PerspectiveDiagnosticsTab() {
  const { data, isLoading } = useQuery<{
    analyses: PerspectiveAnalysisEntry[];
    perspectivePool: PerspectivePoolEntry[];
    totalAnalyses: number;
  }>({
    queryKey: ["/api/admin/perspective-diagnostics"],
  });

  const [expandedSession, setExpandedSession] = useState<number | null>(null);

  if (isLoading) {
    return (
      <div className="glass-panel rounded-xl p-8 text-center">
        <RefreshCcw className="w-5 h-5 animate-spin mx-auto text-white/55 mb-2" />
        <p className="text-xs text-white/55 font-mono">Loading perspective diagnostics...</p>
      </div>
    );
  }

  const analyses = data?.analyses ?? [];
  const pool = data?.perspectivePool ?? [];

  return (
    <div className="space-y-4">
      <div className="glass-panel rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-white/5">
          <span className="text-xs font-mono font-bold text-white/75">Scope Control & Multi-Perspective Analysis</span>
          <p className="text-sm text-white/55 font-mono mt-0.5">Diagnostic flags, coverage metrics, and execution metadata for analysis runs</p>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-4">
          <div className="bg-black/30 rounded-lg border border-white/5 p-3 text-center">
            <div className="text-lg font-mono font-bold text-white/80" data-testid="text-total-analyses">{analyses.length}</div>
            <div className="text-xs font-mono text-white/55 uppercase">Total Analyses</div>
          </div>
          <div className="bg-black/30 rounded-lg border border-white/5 p-3 text-center">
            <div className="text-lg font-mono font-bold text-amber-400/80" data-testid="text-governor-activations">
              {analyses.filter(a => a.diagnostics?.flags?.SCOPE_GOVERNOR_ACTIVE).length}
            </div>
            <div className="text-xs font-mono text-white/55 uppercase">Governor Activations</div>
          </div>
          <div className="bg-black/30 rounded-lg border border-white/5 p-3 text-center">
            <div className="text-lg font-mono font-bold text-green-400/80" data-testid="text-coverage-met">
              {analyses.filter(a => a.diagnostics?.flags?.COVERAGE_THRESHOLD_MET).length}
            </div>
            <div className="text-xs font-mono text-white/55 uppercase">Coverage Met</div>
          </div>
          <div className="bg-black/30 rounded-lg border border-white/5 p-3 text-center">
            <div className="text-lg font-mono font-bold text-red-400/80" data-testid="text-cap-reached">
              {analyses.filter(a => a.diagnostics?.flags?.STANDARD_CAP_REACHED).length}
            </div>
            <div className="text-xs font-mono text-white/55 uppercase">Cap Reached</div>
          </div>
        </div>
      </div>

      <div className="glass-panel rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-white/5 flex items-center justify-between">
          <span className="text-xs font-mono font-bold text-white/75">Perspective Pool ({pool.length} available)</span>
        </div>
        <div className="p-4">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
            {pool.map(p => (
              <div key={p.id} className="bg-black/20 rounded border border-white/5 p-2" data-testid={`perspective-pool-${p.id}`}>
                <div className="text-xs font-mono font-bold text-white/75">{p.name}</div>
                <div className="text-xs text-white/55 mt-0.5 leading-snug">{p.description}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="glass-panel rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-white/5">
          <span className="text-xs font-mono font-bold text-white/75">Analysis History</span>
        </div>
        <div className="divide-y divide-white/5">
          {analyses.length === 0 ? (
            <div className="p-8 text-center">
              <Scan className="w-6 h-6 mx-auto text-white/55 mb-2" />
              <p className="text-xs text-white/55 font-mono">No perspective analyses have been run yet.</p>
            </div>
          ) : (
            analyses.map((entry, idx) => {
              const d = entry.diagnostics;
              const flags = d?.flags;
              const isExpanded = expandedSession === entry.sessionId;

              return (
                <div key={`${entry.sessionId}-${idx}`} className="hover:bg-white/[0.02] transition-colors">
                  <button
                    className="w-full px-4 py-3 flex items-center gap-3 text-left"
                    onClick={() => setExpandedSession(isExpanded ? null : entry.sessionId)}
                    data-testid={`button-perspective-session-${entry.sessionId}`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono font-bold text-white/70">Session #{entry.sessionId}</span>
                        <Badge className="h-4 px-1.5 text-xs bg-blue-500/20 text-blue-400 border-blue-500/30">
                          {d?.perspectivesUsed ?? 0} perspectives
                        </Badge>
                        <Badge className={`h-4 px-1.5 text-xs ${d?.stopReason === "coverage_sufficient" ? "bg-green-500/20 text-green-400 border-green-500/30" : d?.stopReason === "diminishing_returns" ? "bg-amber-500/20 text-amber-400 border-amber-500/30" : d?.stopReason === "standard_cap_reached" ? "bg-red-500/20 text-red-400 border-red-500/30" : "bg-zinc-500/20 text-zinc-400 border-zinc-500/30"}`}>
                          {d?.stopReason?.replace(/_/g, " ") ?? "unknown"}
                        </Badge>
                        {flags?.SCOPE_GOVERNOR_ACTIVE && (
                          <Badge className="h-4 px-1.5 text-xs bg-amber-500/20 text-amber-400 border-amber-500/30">
                            GOVERNOR
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs text-white/55 font-mono mt-1">
                        {entry.createdAt ? new Date(entry.createdAt).toLocaleString() : "—"} · {d?.executionTimeMs ? `${(d.executionTimeMs / 1000).toFixed(1)}s` : "—"}
                      </div>
                    </div>
                    {isExpanded ? <ChevronUp className="w-3.5 h-3.5 text-white/55" /> : <ChevronDown className="w-3.5 h-3.5 text-white/55" />}
                  </button>

                  {isExpanded && d && (
                    <div className="px-4 pb-4 space-y-3">
                      <div className="bg-black/30 rounded-lg border border-white/5 p-3">
                        <div className="text-xs font-mono font-bold text-white/55 uppercase mb-2">Status Flags</div>
                        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                          {flags && Object.entries(flags).map(([key, value]) => (
                            <div key={key} className={`rounded px-2 py-1.5 text-center ${value ? "bg-green-500/10 border border-green-500/20" : "bg-zinc-800/50 border border-white/5"}`} data-testid={`flag-${key}`}>
                              <div className={`text-xs font-mono font-bold ${value ? "text-green-400" : "text-white/50"}`}>
                                {value ? <Check className="w-3 h-3 inline mr-0.5" /> : <X className="w-3 h-3 inline mr-0.5" />}
                                {key.replace(/_/g, " ")}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {d.perspectiveNames && d.perspectiveNames.length > 0 && (
                        <div className="bg-black/30 rounded-lg border border-white/5 p-3">
                          <div className="text-xs font-mono font-bold text-white/55 uppercase mb-2">Perspectives Used</div>
                          <div className="flex flex-wrap gap-1.5">
                            {d.perspectiveNames.map((name: string, i: number) => (
                              <Badge key={i} className="text-xs bg-indigo-500/15 text-indigo-300 border-indigo-500/20" data-testid={`badge-perspective-${i}`}>
                                {name}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      )}

                      {d.capReachedMessage && (
                        <div className="bg-amber-500/10 rounded-lg border border-amber-500/20 p-3 flex items-start gap-2">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 mt-0.5 flex-shrink-0" />
                          <span className="text-xs text-amber-300 font-mono" data-testid="text-cap-message">{d.capReachedMessage}</span>
                        </div>
                      )}

                      <div className="bg-black/30 rounded-lg border border-white/5 p-3">
                        <div className="text-xs font-mono font-bold text-white/55 uppercase mb-2">Execution Metadata</div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs font-mono">
                          <div><span className="text-white/55">Perspectives Used:</span> <span className="text-white/70" data-testid="text-meta-used">{d.perspectivesUsed}</span></div>
                          <div><span className="text-white/55">Stop Reason:</span> <span className="text-white/70" data-testid="text-meta-stop">{d.stopReason?.replace(/_/g, " ")}</span></div>
                          <div><span className="text-white/55">Execution Time:</span> <span className="text-white/70" data-testid="text-meta-time">{d.executionTimeMs ? `${(d.executionTimeMs / 1000).toFixed(1)}s` : "—"}</span></div>
                          <div><span className="text-white/55">Governor Active:</span> <span className="text-white/70" data-testid="text-meta-governor">{d.scopeGovernorActive ? "Yes" : "No"}</span></div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export default function EmergenceControl() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("master-log");
  const [isHealthPanelOpen, setIsHealthPanelOpen] = useState(false);
  const [expandedEf, setExpandedEf] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [classFilter, setClassFilter] = useState("all");
  const [bucketFilter, setBucketFilter] = useState("all");
  const [selectedGraphEf, setSelectedGraphEf] = useState<string | null>(null);
  const [showSecondaryTabs, setShowSecondaryTabs] = useState(false);

  const [stressInput, setStressInput] = useState("");
  const [stressLimits, setStressLimits] = useState({ maxRuntimeSeconds: 90, maxPhaseCycles: 2, maxRecursionDepth: 4, maxEfPerRun: 20 });
  const [selectedBranches, setSelectedBranches] = useState<string[]>(BRANCH_DEFS.map(b => b.id));

  const { data: functions = [], isLoading: isLoadingFunctions } = useQuery<EmergentFunction[]>({
    queryKey: ["/api/admin/emergence/functions"],
  });

  const { data: stats } = useQuery<EmergenceStats>({
    queryKey: ["/api/admin/emergence/stats"],
  });

  const { data: diagnostics } = useQuery<EmergenceDiagnostics>({
    queryKey: ["/api/admin/emergence/diagnostics"],
  });

  const { data: latestStressRun, refetch: refetchStress } = useQuery<{ runId: string | null; status?: string } & Partial<EmergentStressRun>>({
    queryKey: ["/api/admin/emergence/stress-test/latest"],
    refetchInterval: (query) => (query.state.data?.status === "running" ? 2000 : false),
  });

  const nonSeeds = useMemo(() => functions.filter(f => !f.isSeed), [functions]);
  const seeds = useMemo(() => functions.filter(f => f.isSeed), [functions]);

  const filteredMasterLog = useMemo(() => {
    return nonSeeds.filter(ef => {
      if (statusFilter !== "all" && ef.approvalStatus !== statusFilter) return false;
      if (classFilter !== "all" && ef.detectionClass !== classFilter) return false;
      if (bucketFilter !== "all" && ef.registryBucket !== bucketFilter) return false;
      return true;
    });
  }, [nonSeeds, statusFilter, classFilter, bucketFilter]);

  const promoteMutation = useMutation({
    mutationFn: async (efId: string) => {
      const res = await apiRequest("POST", `/api/admin/emergence/functions/${efId}/promote`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/emergence/functions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/emergence/stats"] });
      toast({ title: "Promoted", description: "Emergent function advanced to next status." });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "Promotion failed", description: err.message });
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: async ({ efId, status, notes }: { efId: string; status: string; notes?: string }) => {
      const res = await apiRequest("PATCH", `/api/admin/emergence/functions/${efId}/status`, { status, notes });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/emergence/functions"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/emergence/stats"] });
      toast({ title: "Status updated" });
    },
  });

  const startStressMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/admin/emergence/stress-test", {
        input: stressInput,
        config: { limits: stressLimits, selectedBranches },
      });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/emergence/stress-test/latest"] });
      toast({ title: "Stress test launched", description: "Running in background..." });
    },
    onError: (err: Error) => {
      toast({ variant: "destructive", title: "Launch failed", description: err.message });
    },
  });

  const stopStressMutation = useMutation({
    mutationFn: async (runId: string) => {
      const res = await apiRequest("POST", `/api/admin/emergence/stress-test/${runId}/stop`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/emergence/stress-test/latest"] });
      toast({ title: "Stop signal sent" });
    },
  });

  const getPipelineStatusBadge = (checks: PipelineHealthCheck[] = []) => {
    if (checks.some(c => c.status === "critical")) return <Badge variant="destructive" className="animate-pulse text-xs">CRITICAL</Badge>;
    if (checks.some(c => c.status === "warning")) return <Badge className="bg-orange-500 text-xs">DEGRADED</Badge>;
    return <Badge className="bg-green-500/80 text-xs">OPERATIONAL</Badge>;
  };

  const GraphTab = useCallback(() => {
    const canvasRef = useRef<SVGSVGElement>(null);
    const [nodes, setNodes] = useState<{ id: string; x: number; y: number; vx: number; vy: number; r: number; cls: string }[]>([]);
    const animRef = useRef<number>(0);

    useEffect(() => {
      const efs = nonSeeds;
      if (!efs.length) return;
      const w = 700, h = 400;
      const initial = efs.map((ef, i) => ({
        id: ef.efId,
        x: w / 2 + Math.cos((i / efs.length) * 2 * Math.PI) * 150,
        y: h / 2 + Math.sin((i / efs.length) * 2 * Math.PI) * 150,
        vx: 0, vy: 0,
        r: Math.min(45, Math.max(20, 20 + (ef.recurrenceCount || 1) * 3)),
        cls: ef.detectionClass,
      }));
      setNodes(initial);

      const edges: [number, number][] = [];
      efs.forEach((ef, i) => {
        (ef.parentNodes as string[])?.forEach(pid => {
          const j = efs.findIndex(e => e.efId === pid);
          if (j !== -1) edges.push([i, j]);
        });
      });

      const simulate = (ns: typeof initial) => {
        const next = ns.map(n => ({ ...n }));
        for (let i = 0; i < next.length; i++) {
          for (let j = i + 1; j < next.length; j++) {
            const dx = next[j].x - next[i].x;
            const dy = next[j].y - next[i].y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            const minDist = next[i].r + next[j].r + 20;
            if (dist < minDist) {
              const force = (minDist - dist) / dist * 0.5;
              next[i].vx -= dx * force; next[i].vy -= dy * force;
              next[j].vx += dx * force; next[j].vy += dy * force;
            }
          }
          edges.forEach(([a, b]) => {
            const dx = next[b].x - next[a].x;
            const dy = next[b].y - next[a].y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            const target = 120;
            const force = (dist - target) / dist * 0.05;
            next[a].vx += dx * force; next[a].vy += dy * force;
            next[b].vx -= dx * force; next[b].vy -= dy * force;
          });
          next[i].vx += (w / 2 - next[i].x) * 0.002;
          next[i].vy += (h / 2 - next[i].y) * 0.002;
          next[i].vx *= 0.8; next[i].vy *= 0.8;
          next[i].x = Math.max(next[i].r, Math.min(w - next[i].r, next[i].x + next[i].vx));
          next[i].y = Math.max(next[i].r, Math.min(h - next[i].r, next[i].y + next[i].vy));
        }
        return next;
      };

      let ticks = 0;
      const loop = () => {
        if (ticks++ < 80) {
          setNodes(prev => simulate(prev));
          animRef.current = requestAnimationFrame(loop);
        }
      };
      animRef.current = requestAnimationFrame(loop);
      return () => cancelAnimationFrame(animRef.current);
    }, [nonSeeds.length]);

    const clsNodeColor: Record<string, string> = { E1: "#a78bfa", E2: "#818cf8", E3: "#fbbf24", E4: "#f472b6", E5: "#22d3ee", E6: "#fb923c" };

    if (!nonSeeds.length) {
      return (
        <div className="flex flex-col items-center justify-center py-16 gap-3">
          <Network className="w-10 h-10 text-white/55" />
          <p className="text-sm text-muted-foreground font-mono">No emergence relationships mapped yet.</p>
          <p className="text-sm text-white/55">Relationships appear when patterns share module or phase connections.</p>
        </div>
      );
    }

    const selectedEfData = selectedGraphEf ? nonSeeds.find(e => e.efId === selectedGraphEf) : null;

    return (
      <div className="flex gap-4 flex-col lg:flex-row">
        <div className="flex-1 rounded-xl overflow-hidden border border-white/5">
          <div className="flex items-center gap-3 flex-wrap px-4 py-2.5 bg-black/40 border-b border-white/5">
            {Object.entries(clsNodeColor).map(([cls, color]) => (
              <span key={cls} className="flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
                <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: color, boxShadow: `0 0 6px ${color}40` }} />{cls}
              </span>
            ))}
            <span className="text-xs text-white/50 ml-auto font-mono">Node size = recurrence</span>
          </div>
          <svg ref={canvasRef} width="100%" viewBox="0 0 700 400" className="bg-[#050810]">
            <defs>
              {Object.entries(clsNodeColor).map(([cls, color]) => (
                <filter key={cls} id={`glow-${cls}`}>
                  <feGaussianBlur stdDeviation="4" result="blur" />
                  <feFlood floodColor={color} floodOpacity="0.4" result="color" />
                  <feComposite in="color" in2="blur" operator="in" result="shadow" />
                  <feMerge><feMergeNode in="shadow" /><feMergeNode in="SourceGraphic" /></feMerge>
                </filter>
              ))}
            </defs>
            {nonSeeds.map(ef => {
              const node = nodes.find(n => n.id === ef.efId);
              if (!node) return null;
              return (ef.parentNodes as string[])?.map(pid => {
                const parent = nodes.find(n => n.id === pid);
                if (!parent) return null;
                return <line key={`${ef.efId}-${pid}`} x1={node.x} y1={node.y} x2={parent.x} y2={parent.y} stroke="rgba(0,229,255,0.15)" strokeWidth="1" strokeDasharray="4 4" />;
              });
            })}
            {nodes.map(node => (
              <g key={node.id} role="button" tabIndex={0} aria-label={`Graph node ${node.id}`} onClick={() => setSelectedGraphEf(selectedGraphEf === node.id ? null : node.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedGraphEf(selectedGraphEf === node.id ? null : node.id); }}} className="cursor-pointer" filter={`url(#glow-${node.cls})`} data-testid={`node-ef-${node.id}`}>
                <circle cx={node.x} cy={node.y} r={node.r} fill={clsNodeColor[node.cls] ?? "#6b7280"} fillOpacity={selectedGraphEf === node.id ? 0.85 : 0.45} stroke={selectedGraphEf === node.id ? "rgba(0,229,255,0.8)" : clsNodeColor[node.cls] ?? "#6b7280"} strokeWidth={selectedGraphEf === node.id ? 2.5 : 1} />
                <text x={node.x} y={node.y} textAnchor="middle" dominantBaseline="middle" fontSize="8" fill="white" fontFamily="monospace" fontWeight="bold">{node.id.replace("EF-", "")}</text>
              </g>
            ))}
          </svg>
        </div>
        {selectedEfData && (
          <Card className="lg:w-72 border-white/10 bg-gradient-to-b from-[#111820] to-[#0a0f16] shrink-0">
            <CardHeader className="p-4 pb-2 border-b border-white/5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-sm font-bold text-amber-400/90">{selectedEfData.efId}</span>
                <Button variant="ghost" size="icon" className="h-6 w-6 text-white/55 hover:text-white" onClick={() => setSelectedGraphEf(null)} data-testid="button-close-graph-detail"><X className="h-3 w-3" /></Button>
              </div>
              <StatusBadge status={selectedEfData.approvalStatus} />
            </CardHeader>
            <CardContent className="p-4 flex flex-col gap-3 text-xs">
              <div><span className="text-white/55 text-xs uppercase font-mono">Behavior</span><p className="mt-0.5 text-white/70">{selectedEfData.behaviorSummary}</p></div>
              <div><span className="text-white/55 text-xs uppercase font-mono">Modules</span><div className="flex flex-wrap gap-1 mt-1">{(selectedEfData.modulesInvolved as string[]).map(m => <Badge key={m} variant="outline" className="h-4 px-1 text-xs font-mono border-white/10">{m}</Badge>)}</div></div>
              <div><span className="text-white/55 text-xs uppercase font-mono">ECS</span><EcsBadge ecs={selectedEfData.emergenceConfidenceScore} /></div>
              <div><span className="text-white/55 text-xs uppercase font-mono">Parents</span><p className="mt-0.5 font-mono text-white/65">{(selectedEfData.parentNodes as string[])?.join(", ") || "—"}</p></div>
              <div><span className="text-white/55 text-xs uppercase font-mono">Children</span><p className="mt-0.5 font-mono text-white/65">{(selectedEfData.childNodes as string[])?.join(", ") || "—"}</p></div>
            </CardContent>
          </Card>
        )}
      </div>
    );
  }, [nonSeeds, selectedGraphEf]);

  const isRunning = latestStressRun?.status === "running";
  const hasRun = latestStressRun?.runId && ["completed", "terminated", "stopped"].includes(latestStressRun.status ?? "");
  const branchResults: BranchResult[] = (latestStressRun?.branchResults as BranchResult[] | undefined) ?? [];
  const diagnosticReport: StressDiagnosticReport | null = (latestStressRun?.diagnosticReport as StressDiagnosticReport | undefined) ?? null;

  const stressElapsedMs = latestStressRun?.startedAt ? Date.now() - new Date(latestStressRun.startedAt).getTime() : 0;
  const stressElapsedSec = Math.floor(stressElapsedMs / 1000);
  const stressConfig = latestStressRun?.config as StressTestConfig | undefined;
  const stressMaxSec = stressConfig?.limits?.maxRuntimeSeconds ?? 90;

  function downloadReport() {
    const blob = new Blob([JSON.stringify(diagnosticReport, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${latestStressRun?.runId ?? "diagnostic"}-report.json`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  const isSecondaryTab = SECONDARY_TABS.some(t => t.value === activeTab);

  return (
    <div className="flex flex-col gap-6" data-testid="page-emergence-control">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <WolfPageHeader title="Pattern Discovery" subtitle="Patterns the AI started doing on its own — track their lifecycle, approve safe ones, and contain risky ones" icon={Cpu} />
        <Button variant="outline" size="sm" className="gap-2 border-white/10 hover:border-amber-500/30" onClick={() => queryClient.invalidateQueries()} data-testid="button-refresh-emergence">
          <RefreshCcw className="w-4 h-4" /> Refresh
        </Button>
      </header>
      <SectionHelper text="Functions that emerge automatically from pattern analysis. Track their lifecycle from discovery through validation to deployment." />

      {/* ── EXPLAINER PANEL ── */}
      <Collapsible data-testid="section-explainer-panel">
        <div className="glass-panel rounded-xl overflow-hidden">
          <CollapsibleTrigger className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-white/[0.03] transition-colors group data-[state=open]:bg-white/[0.02]" data-testid="button-toggle-explainer">
            <div className="flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-amber-400" />
              <span className="text-sm font-medium text-white/80">What am I looking at?</span>
            </div>
            <ChevronDown className="w-4 h-4 text-white/40 transition-transform group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="px-4 pb-4 pt-1 border-t border-white/5 space-y-5">

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-3">
                <div className="space-y-3" data-testid="explainer-what-is">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-violet-400" />
                    <h4 className="text-sm font-semibold text-white/90">What is Emergent Behavior?</h4>
                  </div>
                  <p className="text-xs text-white/60 leading-relaxed">
                    Emergent behaviors are patterns the AI started exhibiting on its own — without being explicitly programmed to do so. This page helps you track, evaluate, and decide what to do with each one.
                  </p>
                </div>

                <div className="space-y-3" data-testid="explainer-risk-levels">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-red-400" />
                    <h4 className="text-sm font-semibold text-white/90">Risk Classifications</h4>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { level: "Low", color: "text-green-400", desc: "Minimal impact, safe to allow" },
                      { level: "Medium", color: "text-yellow-400", desc: "Moderate impact, review recommended" },
                      { level: "High", color: "text-orange-400", desc: "Significant impact, close monitoring" },
                      { level: "Critical", color: "text-red-400", desc: "Severe impact, immediate action" },
                    ].map(r => (
                      <div key={r.level} className="text-xs" data-testid={`risk-level-${r.level.toLowerCase()}`}>
                        <span className={`font-mono font-semibold ${r.color}`}>{r.level}</span>
                        <span className="text-white/50"> — {r.desc}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-3" data-testid="explainer-detection-classes">
                <div className="flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-cyan-400" />
                  <h4 className="text-sm font-semibold text-white/90">Detection Classes (E1–E6)</h4>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                  {[
                    { code: "E1", label: "Behavioral Drift", desc: "Gradual shift from original behavior over time" },
                    { code: "E2", label: "Capability Gain", desc: "New ability that wasn't part of the original design" },
                    { code: "E3", label: "Pattern Synthesis", desc: "Combining existing patterns into novel approaches" },
                    { code: "E4", label: "Goal Adaptation", desc: "Adjusting objectives based on observed outcomes" },
                    { code: "E5", label: "Self-Optimization", desc: "Improving its own processes without instruction" },
                    { code: "E6", label: "Cross-Domain Transfer", desc: "Applying learned patterns to unrelated domains" },
                  ].map(cls => (
                    <div key={cls.code} className="glass-panel rounded-lg p-2.5 bg-white/[0.02]" data-testid={`detection-class-${cls.code.toLowerCase()}`}>
                      <div className="flex items-center gap-1.5 mb-1">
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 font-mono border-cyan-500/30 text-cyan-400">{cls.code}</Badge>
                        <span className="text-xs font-medium text-white/80">{cls.label}</span>
                      </div>
                      <p className="text-[11px] text-white/50 leading-snug">{cls.desc}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3" data-testid="explainer-ecs">
                <div className="flex items-center gap-2">
                  <Gauge className="w-4 h-4 text-blue-400" />
                  <h4 className="text-sm font-semibold text-white/90">Emergence Confidence Score (ECS)</h4>
                </div>
                <p className="text-xs text-white/55">A composite score (0–100) measuring how confident we are that a pattern is truly emergent. Built from six dimensions:</p>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                  {[
                    { dim: "Symbolic Stability", desc: "How consistently the pattern maintains its structure across invocations" },
                    { dim: "Reproducibility", desc: "Whether the pattern can be reliably triggered again" },
                    { dim: "Cross-Invocation", desc: "Pattern persistence across separate AI invocations" },
                    { dim: "Cross-Phase", desc: "Pattern appears across different processing phases" },
                    { dim: "Cross-User", desc: "Pattern manifests across different user interactions" },
                    { dim: "System Impact", desc: "Measurable effect on overall system behavior" },
                  ].map(d => (
                    <div key={d.dim} className="flex gap-2 items-start" data-testid={`ecs-dimension-${d.dim.toLowerCase().replace(/[\s-]+/g, "-")}`}>
                      <BarChart2 className="w-3 h-3 text-blue-400/60 mt-0.5 shrink-0" />
                      <div>
                        <span className="text-xs font-medium text-white/75">{d.dim}</span>
                        <p className="text-[11px] text-white/45 leading-snug">{d.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3" data-testid="explainer-lifecycle">
                <div className="flex items-center gap-2">
                  <GitMerge className="w-4 h-4 text-green-400" />
                  <h4 className="text-sm font-semibold text-white/90">Lifecycle Stages</h4>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { stage: "Observed", desc: "First detected by the system", color: "border-slate-500/30 text-slate-300" },
                    { stage: "Candidate", desc: "Recurred enough to warrant evaluation", color: "border-amber-500/30 text-amber-300" },
                    { stage: "Stabilized", desc: "Consistent and reproducible pattern", color: "border-blue-500/30 text-blue-300" },
                    { stage: "Approved", desc: "Reviewed and accepted for use", color: "border-green-500/30 text-green-300" },
                    { stage: "Rejected", desc: "Reviewed and deemed undesirable", color: "border-red-500/30 text-red-300" },
                    { stage: "Contained", desc: "Actively suppressed to prevent impact", color: "border-orange-500/30 text-orange-300" },
                  ].map((s, i) => (
                    <Fragment key={s.stage}>
                      {i > 0 && i <= 3 && <ArrowRight className="w-3 h-3 text-white/20" />}
                      {i === 4 && <span className="text-white/20 text-xs mx-1">or</span>}
                      {i === 5 && <span className="text-white/20 text-xs mx-1">or</span>}
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Badge variant="outline" className={`text-xs font-mono cursor-default ${s.color}`} data-testid={`lifecycle-stage-${s.stage.toLowerCase()}`}>{s.stage}</Badge>
                          </TooltipTrigger>
                          <TooltipContent side="bottom" className="text-xs">{s.desc}</TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </Fragment>
                  ))}
                </div>
                <p className="text-[11px] text-white/45">Patterns flow from Observed → Candidate → Stabilized, then branch to Approved, Rejected, or Contained based on review.</p>
              </div>

            </div>
          </CollapsibleContent>
        </div>
      </Collapsible>

      {/* ── STAT CARDS ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="section-emergence-stats">
        {[
          { label: "Total Patterns", value: stats?.total ?? 0, testid: "stat-total-ef-count", icon: <Layers className="h-4 w-4" />, gradient: "from-violet-500/10 to-transparent" },
          { label: "Seed Hits", value: stats?.seedHits ?? 0, testid: "stat-seed-hits", icon: <Database className="h-4 w-4 text-amber-500" />, gradient: "from-amber-500/10 to-transparent" },
          { label: "Approval Ready", value: nonSeeds.filter(f => f.emergenceConfidenceScore >= 60 && f.recurrenceCount >= 3 && f.approvalStatus !== "Contained").length, testid: "stat-approval-ready", icon: <ThumbsUp className="h-4 w-4 text-green-500" />, gradient: "from-green-500/10 to-transparent" },
          { label: "High/Crit Risk", value: stats?.highRiskCount ?? 0, testid: "stat-high-risk", icon: <AlertCircle className="h-4 w-4 text-red-500" />, gradient: "from-red-500/10 to-transparent" },
          { label: "Avg Confidence", value: stats?.avgEcs?.toFixed(1) ?? "0.0", testid: "stat-avg-ecs", icon: <BarChart2 className="h-4 w-4 text-blue-400" />, gradient: "from-blue-500/10 to-transparent" },
          { label: "Sessions", value: stats?.totalCompletedSessions ?? diagnostics?.totalCompletedSessions ?? 0, testid: "stat-completed-sessions", icon: <Terminal className="h-4 w-4 text-teal-400" />, gradient: "from-teal-500/10 to-transparent" },
          { label: "Top Risk EF", value: [...nonSeeds].sort((a, b) => { const riskOrder: Record<string, number> = { Critical: 4, High: 3, Medium: 2, Low: 1 }; return (riskOrder[b.riskClassification] ?? 0) - (riskOrder[a.riskClassification] ?? 0); }).at(0)?.efId ?? "—", testid: "stat-top-risk-ef", icon: <Shield className="h-4 w-4 text-red-400" />, gradient: "from-red-500/5 to-transparent" },
          { label: "Top ECS", value: nonSeeds.reduce((max, ef) => Math.max(max, ef.emergenceConfidenceScore), 0), testid: "stat-top-ecs", icon: <TrendingUp className="h-4 w-4 text-green-400" />, gradient: "from-green-500/5 to-transparent" },
        ].map(stat => (
          <div key={stat.testid} className={`glass-panel rounded-xl p-3 bg-gradient-to-br ${stat.gradient} hover-elevate transition-all`}>
            <div className="flex items-center justify-between text-muted-foreground mb-1">{stat.icon}<span className="text-xs font-mono uppercase tracking-wider">{stat.label}</span></div>
            <div className="text-xl font-bold font-mono truncate" data-testid={stat.testid}>{String(stat.value)}</div>
          </div>
        ))}
      </div>

      {/* ── DISCOVERY PIPELINE HEALTH ── */}
      <Collapsible open={isHealthPanelOpen} onOpenChange={setIsHealthPanelOpen} className="glass-panel rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border-white/5">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="w-8 h-8 rounded-lg bg-yellow-500/10 border border-yellow-500/20 flex items-center justify-center">
              <Zap className="w-4 h-4 text-yellow-500" />
            </div>
            <span className="font-mono text-sm font-bold tracking-tight">DISCOVERY PIPELINE</span>
            {diagnostics && getPipelineStatusBadge(diagnostics.pipelineHealthChecks)}
            <span className="text-xs text-white/55 font-mono">{diagnostics?.totalCompletedSessions ?? 0} sessions</span>
          </div>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="icon" className="h-7 w-7 text-white/55 hover:text-white" data-testid="button-toggle-health-panel">
              {isHealthPanelOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </Button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <div className="p-5 flex flex-col gap-6">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-mono font-bold text-white/55 uppercase tracking-widest flex items-center gap-2"><LayoutGrid className="w-3.5 h-3.5" /> Diagnostic Events (D1–D6)</h3>
                {diagnostics?.healthStatus === "unverified" && (
                  <span className="text-xs text-orange-500 font-bold animate-pulse flex items-center gap-1" data-testid="text-diagnostic-warning">
                    <AlertTriangle className="w-3 h-3" /> No events after 10+ runs
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
                {diagnostics?.events.map(ev => (
                  <div key={ev.id} className="rounded-lg border border-white/5 bg-black/30 p-3 flex flex-col gap-2 hover:border-white/10 transition-colors" data-testid={`card-diagnostic-${ev.id}`}>
                    <div className="flex items-start justify-between">
                      <span className="text-xs font-mono text-white/55 font-bold">{ev.id}</span>
                      {ev.detected ? (
                        <div className="w-5 h-5 rounded-full bg-green-500/15 flex items-center justify-center">
                          <CheckCircle2 className="w-3 h-3 text-green-500" />
                        </div>
                      ) : (
                        <div className="w-5 h-5 rounded-full border border-dashed border-white/10 flex items-center justify-center">
                          <div className="w-1.5 h-1.5 rounded-full bg-white/10" />
                        </div>
                      )}
                    </div>
                    <p className="text-xs font-semibold leading-tight text-white/80">{ev.name}</p>
                    <div className="flex flex-wrap gap-0.5">
                      {ev.modules.map(m => <span key={m} className="text-xs font-mono text-white/50 bg-white/5 rounded px-1 py-0.5">{m}</span>)}
                    </div>
                    <p className="text-xs text-white/55 leading-snug mt-auto">{ev.meaning}</p>
                    <div className="text-xs font-mono text-white/55 flex justify-between pt-1 border-t border-white/5">
                      <span>{ev.efId ?? "—"}</span>
                      <span>×{ev.recurrenceCount}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <h3 className="text-xs font-mono font-bold text-white/55 uppercase tracking-widest flex items-center gap-2"><Shield className="w-3.5 h-3.5" /> Health Checks (HC1–HC5)</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                {diagnostics?.pipelineHealthChecks.map(check => {
                  const statusConfig = check.status === "ok"
                    ? { bg: "bg-green-500/5 border-green-500/15", icon: <CheckCircle2 className="w-4 h-4 text-green-500" />, label: "OK" }
                    : check.status === "warning"
                    ? { bg: "bg-orange-500/5 border-orange-500/15", icon: <AlertTriangle className="w-4 h-4 text-orange-500" />, label: "WARNING" }
                    : { bg: "bg-red-500/5 border-red-500/15", icon: <AlertCircle className="w-4 h-4 text-red-500" />, label: "CRITICAL" };
                  return (
                    <div key={check.id} className={`rounded-lg border ${statusConfig.bg} p-3 flex flex-col gap-2`} data-testid={`card-health-${check.id.toLowerCase()}`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-mono font-bold text-white/55">{check.id}</span>
                        {statusConfig.icon}
                      </div>
                      <p className="text-xs text-white/75 leading-snug">{check.description}</p>
                      <p className="text-xs font-mono text-white/55 italic">{check.detail}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>

      {/* ── TAB NAVIGATION ── */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <TabsList className="bg-black/30 border border-white/10 h-10">
              {PRIMARY_TABS.map(tab => (
                <TabsTrigger key={tab.value} value={tab.value} className={`text-xs h-8 px-4 gap-1.5 font-mono ${tab.accent ? 'text-amber-400 data-[state=active]:bg-amber-500/20 data-[state=active]:text-amber-300' : ''}`} data-testid={`tab-${tab.value}`}>
                  <tab.icon className="w-3.5 h-3.5" />
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>

            <Button
              variant={showSecondaryTabs || isSecondaryTab ? "secondary" : "ghost"}
              size="sm"
              className="h-8 text-xs font-mono gap-1.5 border border-white/10"
              onClick={() => setShowSecondaryTabs(!showSecondaryTabs)}
              data-testid="button-toggle-registry-tabs"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
              Registry & Analysis
              {isSecondaryTab && <Badge className="h-4 px-1 text-xs bg-amber-500/20 text-amber-400 ml-1">Active</Badge>}
            </Button>
          </div>

          {(showSecondaryTabs || isSecondaryTab) && (
            <TabsList className="bg-black/20 border border-white/5 h-9 w-max">
              {SECONDARY_TABS.map(tab => (
                <TabsTrigger key={tab.value} value={tab.value} className="text-xs h-7 px-3 font-mono" data-testid={`tab-${tab.value}`}>
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
          )}
        </div>

        {/* TAB: MASTER LOG */}
        <TabsContent value="master-log" className="mt-4">
          <div className="glass-panel rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-white/5 flex items-center gap-3 flex-wrap">
              <span className="text-xs font-mono font-bold text-white/75">M51/M52 — Pattern Log</span>
              <div className="flex items-center gap-2 ml-auto flex-wrap">
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="h-7 text-xs w-32 bg-black/30 border-white/10" data-testid="select-status-filter"><SelectValue placeholder="Status" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    {["Observed","Candidate","Stabilized","Approved","Rejected","Contained"].map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={classFilter} onValueChange={setClassFilter}>
                  <SelectTrigger className="h-7 text-xs w-28 bg-black/30 border-white/10" data-testid="select-class-filter"><SelectValue placeholder="Class" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Classes</SelectItem>
                    {["E1","E2","E3","E4","E5","E6"].map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={bucketFilter} onValueChange={setBucketFilter}>
                  <SelectTrigger className="h-7 text-xs w-28 bg-black/30 border-white/10" data-testid="select-bucket-filter"><SelectValue placeholder="Bucket" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Buckets</SelectItem>
                    {["J1","J2","J3","J4","J5","J6","J7","J8"].map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-white/5 hover:bg-transparent">
                    <TableHead className="text-xs font-mono w-8 text-white/55"></TableHead>
                    <TableHead className="text-xs font-mono text-white/55">EF-ID</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Status</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Class</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Bucket</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Behavior Summary</TableHead>
                    <TableHead className="text-xs font-mono text-white/55 text-right">Rec.</TableHead>
                    <TableHead className="text-xs font-mono text-white/55 text-right">ECS</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Risk</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">First Seen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoadingFunctions ? (
                    <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground text-sm py-8">Loading...</TableCell></TableRow>
                  ) : filteredMasterLog.length === 0 ? (
                    <TableRow><TableCell colSpan={10} className="text-center py-12">
                      <div className="flex flex-col items-center gap-2">
                        <FileText className="w-8 h-8 text-white/8" />
                        <p className="text-sm text-muted-foreground">No emergent functions match your filters.</p>
                      </div>
                    </TableCell></TableRow>
                  ) : filteredMasterLog.map(ef => (
                    <Fragment key={ef.efId}>
                      <TableRow className="cursor-pointer hover:bg-white/[0.03] border-white/5 transition-colors" onClick={() => setExpandedEf(expandedEf === ef.efId ? null : ef.efId)} data-testid={`row-ef-${ef.efId}`}>
                        <TableCell className="p-2 text-white/50">{expandedEf === ef.efId ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}</TableCell>
                        <TableCell className="font-mono text-xs font-bold text-amber-400/80">{ef.efId}</TableCell>
                        <TableCell><StatusBadge status={ef.approvalStatus} /></TableCell>
                        <TableCell><ClassBadge cls={ef.detectionClass} /></TableCell>
                        <TableCell><Badge variant="outline" className="h-5 px-1.5 text-xs font-mono border-white/10">{ef.registryBucket}</Badge></TableCell>
                        <TableCell className="text-xs max-w-48 truncate text-white/75">{ef.behaviorSummary.slice(0, 60)}{ef.behaviorSummary.length > 60 ? "…" : ""}</TableCell>
                        <TableCell className="text-xs text-right font-mono text-white/65">{ef.recurrenceCount}</TableCell>
                        <TableCell className="text-right"><EcsBadge ecs={ef.emergenceConfidenceScore} /></TableCell>
                        <TableCell><Badge variant="outline" className={`h-5 px-1.5 text-xs font-bold ${getRiskColor(ef.riskClassification)}`}>{ef.riskClassification}</Badge></TableCell>
                        <TableCell className="text-xs text-white/55 font-mono">{formatDate(ef.createdAt)}</TableCell>
                      </TableRow>
                      {expandedEf === ef.efId && (
                        <TableRow key={`${ef.efId}-detail`} className="border-white/5">
                          <TableCell colSpan={10} className="p-0">
                            <div className="bg-gradient-to-b from-black/40 to-black/20 border-t border-amber-500/10 p-5">
                              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                                {[
                                  ["EF-ID", ef.efId], ["Graph Node", ef.graphNodeId], ["Class", ef.detectionClass], ["Bucket", ef.registryBucket],
                                  ["Status", ef.approvalStatus], ["Risk", ef.riskClassification], ["Recurrence", ef.recurrenceCount], ["ECS", ef.emergenceConfidenceScore],
                                  ["User Dep. Score", ef.userDependencyScore], ["Generalization", ef.generalizationScore], ["Module", ef.candidateModuleName ?? "—"], ["Seed Match", ef.seedMatch ?? "—"],
                                ].map(([label, val]) => (
                                  <div key={String(label)} className="bg-black/30 rounded-lg p-2.5 border border-white/5">
                                    <span className="text-xs text-white/55 uppercase font-mono block">{label}</span>
                                    <span className="text-xs font-mono font-bold text-white/70">{String(val)}</span>
                                  </div>
                                ))}
                              </div>
                              <div className="space-y-3">
                                <div className="bg-black/30 rounded-lg p-3 border border-white/5">
                                  <span className="text-xs text-white/55 uppercase font-mono block mb-1">Behavior Summary</span>
                                  <p className="text-xs text-white/75">{ef.behaviorSummary}</p>
                                </div>
                                {ef.inputPattern && (
                                  <div className="bg-black/30 rounded-lg p-3 border border-white/5">
                                    <span className="text-xs text-white/55 uppercase font-mono block mb-1">Input Pattern</span>
                                    <p className="text-xs text-white/75">{ef.inputPattern}</p>
                                  </div>
                                )}
                                {ef.outputImpact && (
                                  <div className="bg-black/30 rounded-lg p-3 border border-white/5">
                                    <span className="text-xs text-white/55 uppercase font-mono block mb-1">Output Impact</span>
                                    <p className="text-xs text-white/75">{ef.outputImpact}</p>
                                  </div>
                                )}
                                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                  <div className="bg-black/30 rounded-lg p-3 border border-white/5">
                                    <span className="text-xs text-white/55 uppercase font-mono block mb-1.5">Observed Phases</span>
                                    <div className="flex flex-wrap gap-1">{(ef.observedPhases as string[]).map(p => <Badge key={p} variant="outline" className="h-4 px-1 text-xs font-mono border-white/10">{p}</Badge>)}</div>
                                  </div>
                                  <div className="bg-black/30 rounded-lg p-3 border border-white/5">
                                    <span className="text-xs text-white/55 uppercase font-mono block mb-1.5">Modules Involved</span>
                                    <div className="flex flex-wrap gap-1">{(ef.modulesInvolved as string[]).map(m => <Badge key={m} variant="outline" className="h-4 px-1 text-xs font-mono border-white/10">{m}</Badge>)}</div>
                                  </div>
                                  <div className="bg-black/30 rounded-lg p-3 border border-white/5">
                                    <span className="text-xs text-white/55 uppercase font-mono block mb-1.5">Trigger Conditions</span>
                                    <div className="flex flex-wrap gap-1">{(ef.triggerConditions as string[]).map(t => <Badge key={t} variant="outline" className="h-4 px-1 text-xs font-mono border-white/10">{t}</Badge>)}</div>
                                  </div>
                                </div>
                                {!!ef.confidenceBreakdown && (
                                  <div className="bg-black/30 rounded-lg p-3 border border-white/5">
                                    <span className="text-xs text-white/55 uppercase font-mono block mb-2">ECS Breakdown</span>
                                    <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
                                      {Object.entries(ef.confidenceBreakdown as Record<string, number>).map(([dim, val]) => (
                                        <div key={dim} className="flex flex-col gap-1">
                                          <span className="text-xs text-white/55 capitalize">{dim.replace(/([A-Z])/g, ' $1')}</span>
                                          <Progress value={(val / 20) * 100} className="h-1" />
                                          <span className="text-xs font-mono font-bold text-white/65">{val}/20</span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                                <div className="grid grid-cols-2 gap-3">
                                  <div className="bg-black/30 rounded-lg p-2.5 border border-white/5">
                                    <span className="text-xs text-white/55 uppercase font-mono block">Parent Nodes</span>
                                    <p className="font-mono text-xs text-white/65 mt-0.5">{(ef.parentNodes as string[]).join(", ") || "—"}</p>
                                  </div>
                                  <div className="bg-black/30 rounded-lg p-2.5 border border-white/5">
                                    <span className="text-xs text-white/55 uppercase font-mono block">Child Nodes</span>
                                    <p className="font-mono text-xs text-white/65 mt-0.5">{(ef.childNodes as string[]).join(", ") || "—"}</p>
                                  </div>
                                </div>
                                {ef.notes && (
                                  <div className="bg-black/30 rounded-lg p-3 border border-white/5">
                                    <span className="text-xs text-white/55 uppercase font-mono block mb-1">Notes</span>
                                    <p className="text-xs text-white/75 italic">{ef.notes}</p>
                                  </div>
                                )}
                              </div>
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </Fragment>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        {/* TAB: CANDIDATE REGISTRY */}
        <TabsContent value="candidate-registry" className="mt-4">
          <div className="glass-panel rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-white/5">
              <span className="text-xs font-mono font-bold text-white/75">M52 — Candidate Registry</span>
              <p className="text-sm text-white/55 font-mono mt-0.5">Patterns promoted past Observed status — manage their advancement</p>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-white/5 hover:bg-transparent">
                    <TableHead className="text-xs font-mono text-white/55">EF-ID</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Candidate Module</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Status</TableHead>
                    <TableHead className="text-xs font-mono text-white/55 text-right">ECS</TableHead>
                    <TableHead className="text-xs font-mono text-white/55 text-right">Rec.</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Bucket</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {nonSeeds.filter(ef => ["Candidate","Stabilized","Approved"].includes(ef.approvalStatus)).length === 0 ? (
                    <TableRow><TableCell colSpan={7} className="text-center py-12">
                      <div className="flex flex-col items-center gap-2">
                        <Archive className="w-8 h-8 text-white/8" />
                        <p className="text-sm text-muted-foreground">No candidates yet.</p>
                        <p className="text-sm text-white/50">Patterns are promoted from Observed to Candidate when they recur 3 or more times.</p>
                      </div>
                    </TableCell></TableRow>
                  ) : nonSeeds.filter(ef => ["Candidate","Stabilized","Approved"].includes(ef.approvalStatus)).map(ef => {
                    const canPromote = ef.recurrenceCount >= 3 && ef.emergenceConfidenceScore >= 60 && ef.approvalStatus !== "Contained";
                    const nextStatus = ef.approvalStatus === "Candidate" ? "Stabilized" : ef.approvalStatus === "Stabilized" ? "Approved" : null;
                    return (
                      <TableRow key={ef.efId} className="border-white/5 hover:bg-white/[0.03]" data-testid={`row-candidate-${ef.efId}`}>
                        <TableCell className="font-mono text-xs font-bold text-amber-400/80">{ef.efId}</TableCell>
                        <TableCell className="text-xs text-white/75">{ef.candidateModuleName ?? <span className="text-white/50 italic">—</span>}</TableCell>
                        <TableCell><StatusBadge status={ef.approvalStatus} /></TableCell>
                        <TableCell className="text-right"><EcsBadge ecs={ef.emergenceConfidenceScore} /></TableCell>
                        <TableCell className="text-right font-mono text-xs text-white/65">{ef.recurrenceCount}</TableCell>
                        <TableCell><Badge variant="outline" className="h-5 px-1.5 text-xs font-mono border-white/10">{ef.registryBucket}</Badge></TableCell>
                        <TableCell>
                          {nextStatus && (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span>
                                    <Button size="sm" variant="outline" className="h-7 text-xs gap-1 border-white/10" disabled={!canPromote || promoteMutation.isPending} onClick={() => promoteMutation.mutate(ef.efId)} data-testid={`button-promote-${ef.efId}`}>
                                      <TrendingUp className="w-3 h-3" /> → {nextStatus}
                                    </Button>
                                  </span>
                                </TooltipTrigger>
                                {!canPromote && (
                                  <TooltipContent>
                                    {ef.recurrenceCount < 3 ? `Needs ${3 - ef.recurrenceCount} more occurrences` : "ECS ≥ 60 required for promotion"}
                                  </TooltipContent>
                                )}
                              </Tooltip>
                            </TooltipProvider>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        {/* TAB: MUTATION TIMELINE */}
        <TabsContent value="mutation-timeline" className="mt-4">
          <div className="glass-panel rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-white/5">
              <span className="text-xs font-mono font-bold text-white/75">M53 — Structural Mutation Timeline</span>
              <p className="text-sm text-white/55 font-mono mt-0.5">Chronological pattern record — oldest first</p>
            </div>
            <div className="p-5">
              {nonSeeds.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 gap-2">
                  <Clock className="w-8 h-8 text-white/8" />
                  <p className="text-sm text-muted-foreground">No emergence events recorded yet.</p>
                </div>
              ) : (
                <div className="relative flex flex-col gap-0">
                  <div className="absolute left-5 top-0 bottom-0 w-px bg-gradient-to-b from-amber-500/30 via-white/10 to-transparent" />
                  {[...nonSeeds].sort((a, b) => new Date(a.createdAt!).getTime() - new Date(b.createdAt!).getTime()).map((ef, i) => (
                    <div key={ef.efId} className="flex gap-4 items-start pb-5 last:pb-0 relative" data-testid={`timeline-item-${ef.efId}`}>
                      <div className="w-10 h-10 rounded-full bg-[#0a0f16] border-2 border-amber-500/30 flex items-center justify-center shrink-0 z-10 text-xs font-mono text-amber-400/70 font-bold">{i + 1}</div>
                      <div className="flex-1 bg-black/30 border border-white/5 rounded-lg p-3.5 hover:border-white/10 transition-colors">
                        <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-amber-400/80">{ef.efId}</span>
                            <ClassBadge cls={ef.detectionClass} />
                          </div>
                          <span className="text-xs text-white/50 font-mono">{formatDate(ef.createdAt)}</span>
                        </div>
                        <p className="text-xs text-white/75 mb-2">{ef.behaviorSummary}</p>
                        <div className="flex flex-wrap gap-1">
                          {(ef.triggerConditions as string[]).map(t => <span key={t} className="text-xs font-mono text-white/50 bg-white/5 rounded px-1.5 py-0.5">{t}</span>)}
                          {(ef.modulesInvolved as string[]).map(m => <span key={m} className="text-xs font-mono text-white/55">{m}</span>)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        {/* TAB: CANON INDEX */}
        <TabsContent value="canon-index" className="mt-4">
          <div className="glass-panel rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-white/5">
              <span className="text-xs font-mono font-bold text-white/75">M54 — Reference Index</span>
              <p className="text-sm text-white/55 font-mono mt-0.5">Registry Bucket J7 — recurring motifs and pattern formation</p>
            </div>
            <div className="p-5">
              {nonSeeds.filter(ef => ef.registryBucket === "J7").length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 gap-2">
                  <Box className="w-8 h-8 text-white/8" />
                  <p className="text-sm text-muted-foreground">No recurring motifs or myth formation patterns identified yet.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {nonSeeds.filter(ef => ef.registryBucket === "J7").map(ef => (
                    <div key={ef.efId} className="bg-black/30 border border-white/5 rounded-lg p-4 hover:border-white/10 transition-colors" data-testid={`card-canon-${ef.efId}`}>
                      <div className="flex items-start justify-between gap-2 mb-2">
                        <span className="text-lg font-bold font-mono text-amber-400/60">{ef.efId}</span>
                        <StatusBadge status={ef.approvalStatus} />
                      </div>
                      <p className="text-xs text-white/75 mb-3">{ef.behaviorSummary}</p>
                      <div className="flex items-center gap-3 mb-2">
                        <span className="text-3xl font-black text-white/8 font-mono">{ef.recurrenceCount}</span>
                        <span className="text-xs text-white/50 font-mono uppercase">Recurrences</span>
                      </div>
                      <div className="flex flex-wrap gap-1 mb-3">
                        {(ef.modulesInvolved as string[]).map(m => <Badge key={m} variant="outline" className="h-4 px-1 text-xs font-mono border-white/10">{m}</Badge>)}
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-white/5">
                        <EcsBadge ecs={ef.emergenceConfidenceScore} />
                        <Badge variant="outline" className={`h-5 px-1.5 text-xs font-bold ${getRiskColor(ef.riskClassification)}`}>{ef.riskClassification}</Badge>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </TabsContent>

        {/* TAB: CONFIDENCE TABLE */}
        <TabsContent value="confidence-table" className="mt-4">
          <div className="glass-panel rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-white/5">
              <span className="text-xs font-mono font-bold text-white/75">M61 — Confidence Score Table</span>
              <p className="text-sm text-white/55 font-mono mt-0.5">Six-dimension confidence breakdown — sorted by score descending</p>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-white/5 hover:bg-transparent">
                    <TableHead className="text-xs font-mono text-white/55">EF-ID</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">ECS</TableHead>
                    <TableHead className="text-xs font-mono text-white/55 text-right">Sym.Stab</TableHead>
                    <TableHead className="text-xs font-mono text-white/55 text-right">Repro.</TableHead>
                    <TableHead className="text-xs font-mono text-white/55 text-right">X-Invoke</TableHead>
                    <TableHead className="text-xs font-mono text-white/55 text-right">X-Phase</TableHead>
                    <TableHead className="text-xs font-mono text-white/55 text-right">X-User</TableHead>
                    <TableHead className="text-xs font-mono text-white/55 text-right">Sys.Impact</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...nonSeeds].sort((a, b) => b.emergenceConfidenceScore - a.emergenceConfidenceScore).map(ef => {
                    const bd = ef.confidenceBreakdown as Record<string, number> | null;
                    return (
                      <TableRow key={ef.efId} className="border-white/5 hover:bg-white/[0.03]" data-testid={`row-ecs-${ef.efId}`}>
                        <TableCell className="font-mono text-xs font-bold text-amber-400/80">
                          {ef.efId}
                          {ef.emergenceConfidenceScore >= 80 && <Badge className="ml-2 h-4 px-1 text-xs bg-green-500/20 text-green-400 border-green-500/30">Ready</Badge>}
                        </TableCell>
                        <TableCell><EcsBadge ecs={ef.emergenceConfidenceScore} /></TableCell>
                        <TableCell className="text-right font-mono text-xs text-white/65">{bd?.symbolicStability ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs text-white/65">{bd?.reproducibility ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs text-white/65">{bd?.crossInvocation ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs text-white/65">{bd?.crossPhase ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs text-white/65">{bd?.crossUser ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs text-white/65">{bd?.systemImpact ?? 0}</TableCell>
                      </TableRow>
                    );
                  })}
                  {nonSeeds.length === 0 && <TableRow><TableCell colSpan={8} className="text-center py-12">
                    <div className="flex flex-col items-center gap-2"><BarChart2 className="w-8 h-8 text-white/8" /><p className="text-sm text-muted-foreground">No EF data yet.</p></div>
                  </TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        {/* TAB: GRAPH MAP */}
        <TabsContent value="graph-map" className="mt-4">
          <div className="glass-panel rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-white/5">
              <span className="text-xs font-mono font-bold text-white/75">M62 — Pattern Graph Map</span>
              <p className="text-sm text-white/55 font-mono mt-0.5">Node graph of pattern relationships — click a node to inspect</p>
            </div>
            <div className="p-4">
              <GraphTab />
            </div>
          </div>
        </TabsContent>

        {/* TAB: PERSPECTIVE DIAGNOSTICS */}
        <TabsContent value="perspectives" className="mt-4">
          <PerspectiveDiagnosticsTab />
        </TabsContent>

        {/* TAB: APPROVAL QUEUE */}
        <TabsContent value="approval-queue" className="mt-4">
          <div className="glass-panel rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-white/5">
              <span className="text-xs font-mono font-bold text-white/75">M60 — Approval Queue</span>
              <p className="text-sm text-white/55 font-mono mt-0.5">Observed and Candidate patterns awaiting review — confidence score 60+ required to approve</p>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-white/5 hover:bg-transparent">
                    <TableHead className="text-xs font-mono text-white/55">EF-ID</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Status</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Class</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Risk</TableHead>
                    <TableHead className="text-xs font-mono text-white/55 text-right">ECS</TableHead>
                    <TableHead className="text-xs font-mono text-white/55 text-right">Rec.</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {nonSeeds.filter(ef => ["Observed","Candidate"].includes(ef.approvalStatus)).length === 0 ? (
                    <TableRow><TableCell colSpan={7} className="text-center py-12">
                      <div className="flex flex-col items-center gap-2"><ThumbsUp className="w-8 h-8 text-white/8" /><p className="text-sm text-muted-foreground">Approval queue is empty.</p></div>
                    </TableCell></TableRow>
                  ) : nonSeeds.filter(ef => ["Observed","Candidate"].includes(ef.approvalStatus)).map(ef => {
                    const canApprove = ef.recurrenceCount >= 3 && ef.emergenceConfidenceScore >= 60;
                    return (
                      <TableRow key={ef.efId} className="border-white/5 hover:bg-white/[0.03]" data-testid={`row-approval-${ef.efId}`}>
                        <TableCell className="font-mono text-xs font-bold text-amber-400/80">{ef.efId}</TableCell>
                        <TableCell><StatusBadge status={ef.approvalStatus} /></TableCell>
                        <TableCell><ClassBadge cls={ef.detectionClass} /></TableCell>
                        <TableCell><Badge variant="outline" className={`h-5 px-1.5 text-xs font-bold ${getRiskColor(ef.riskClassification)}`}>{ef.riskClassification}</Badge></TableCell>
                        <TableCell className="text-right"><EcsBadge ecs={ef.emergenceConfidenceScore} /></TableCell>
                        <TableCell className="text-right font-mono text-xs text-white/65">{ef.recurrenceCount}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1.5">
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span><Button size="sm" variant="outline" className="h-6 text-xs gap-1 text-green-400 border-green-500/20 hover:bg-green-500/10" disabled={!canApprove || updateStatusMutation.isPending} onClick={() => updateStatusMutation.mutate({ efId: ef.efId, status: "Approved" })} data-testid={`button-approve-${ef.efId}`}><ThumbsUp className="w-2.5 h-2.5" /> Approve</Button></span>
                                </TooltipTrigger>
                                {!canApprove && <TooltipContent>{ef.recurrenceCount < 3 ? "Recurrence < 3" : "ECS < 60"}</TooltipContent>}
                              </Tooltip>
                            </TooltipProvider>
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button size="sm" variant="outline" className="h-6 text-xs gap-1 text-red-400 border-red-500/20 hover:bg-red-500/10" data-testid={`button-reject-${ef.efId}`}><ThumbsDown className="w-2.5 h-2.5" /> Reject</Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader><AlertDialogTitle>Reject {ef.efId}?</AlertDialogTitle><AlertDialogDescription>This marks the emergent function as rejected and removes it from the approval queue.</AlertDialogDescription></AlertDialogHeader>
                                <AlertDialogFooter><AlertDialogCancel data-testid={`button-cancel-reject-${ef.efId}`}>Cancel</AlertDialogCancel><AlertDialogAction data-testid={`button-confirm-reject-${ef.efId}`} onClick={() => updateStatusMutation.mutate({ efId: ef.efId, status: "Rejected" })}>Confirm Reject</AlertDialogAction></AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button size="sm" variant="outline" className="h-6 text-xs gap-1 text-orange-400 border-orange-500/20 hover:bg-orange-500/10" data-testid={`button-contain-${ef.efId}`}><Lock className="w-2.5 h-2.5" /> Contain</Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader><AlertDialogTitle>Contain {ef.efId}?</AlertDialogTitle><AlertDialogDescription>Containment flags this EF as a controlled pattern. It remains logged but cannot be promoted.</AlertDialogDescription></AlertDialogHeader>
                                <AlertDialogFooter><AlertDialogCancel data-testid={`button-cancel-contain-${ef.efId}`}>Cancel</AlertDialogCancel><AlertDialogAction className="bg-orange-600 hover:bg-orange-700" data-testid={`button-confirm-contain-${ef.efId}`} onClick={() => updateStatusMutation.mutate({ efId: ef.efId, status: "Contained" })}>Confirm Contain</AlertDialogAction></AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        {/* TAB: CONTAINMENT QUEUE */}
        <TabsContent value="containment-queue" className="mt-4">
          <div className="p-3 border border-orange-500/15 bg-orange-500/5 rounded-lg mb-3 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-orange-500 shrink-0" />
            <p className="text-xs text-orange-200/60 font-mono">Contained functions remain logged but cannot modify production behavior.</p>
          </div>
          <div className="glass-panel rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-white/5">
              <span className="text-xs font-mono font-bold text-white/75">Containment Queue</span>
              <p className="text-sm text-white/55 font-mono mt-0.5">Patterns flagged for behavioral isolation</p>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-white/5 hover:bg-transparent">
                    <TableHead className="text-xs font-mono text-white/55">EF-ID</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Class</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Bucket</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Risk</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Contained Date</TableHead>
                    <TableHead className="text-xs font-mono text-white/55">Notes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {nonSeeds.filter(ef => ef.approvalStatus === "Contained").length === 0 ? (
                    <TableRow><TableCell colSpan={6} className="text-center py-12">
                      <div className="flex flex-col items-center gap-2"><Lock className="w-8 h-8 text-white/8" /><p className="text-sm text-muted-foreground">No contained functions.</p></div>
                    </TableCell></TableRow>
                  ) : nonSeeds.filter(ef => ef.approvalStatus === "Contained").map(ef => (
                    <TableRow key={ef.efId} className="border-white/5 hover:bg-white/[0.03]" data-testid={`row-contained-${ef.efId}`}>
                      <TableCell className="font-mono text-xs font-bold text-amber-400/80">{ef.efId}</TableCell>
                      <TableCell><ClassBadge cls={ef.detectionClass} /></TableCell>
                      <TableCell><Badge variant="outline" className="h-5 px-1.5 text-xs font-mono border-white/10">{ef.registryBucket}</Badge></TableCell>
                      <TableCell><Badge variant="outline" className={`h-5 px-1.5 text-xs font-bold ${getRiskColor(ef.riskClassification)}`}>{ef.riskClassification}</Badge></TableCell>
                      <TableCell className="text-xs text-white/55 font-mono">{formatDate(ef.updatedAt)}</TableCell>
                      <TableCell className="text-xs text-white/55 italic">{ef.notes ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        </TabsContent>

        {/* TAB: SEED MONITOR */}
        <TabsContent value="seed-monitor" className="mt-4">
          {(() => {
            const matchedCount = Object.keys(SEED_META).filter(sid =>
              nonSeeds.some(ef => ef.seedMatch === sid)
            ).length;
            const hc1 = diagnostics?.pipelineHealthChecks.find(h => h.id === "HC1");

            return (
              <div className="flex flex-col gap-4">
                <div className="glass-panel rounded-xl p-4 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
                      <Database className="w-4 h-4 text-amber-400" />
                    </div>
                    <div>
                      <h2 className="text-sm font-mono font-bold">7 Expected Emergent Patterns</h2>
                      <p className="text-sm text-white/55 font-mono">Seed pattern detection coverage</p>
                    </div>
                  </div>
                  <Badge className={`${matchedCount >= 5 ? 'bg-green-500/80' : matchedCount >= 2 ? 'bg-yellow-500/80' : 'bg-red-500/80'} text-xs font-mono`}>
                    {matchedCount} / 7 Detected
                  </Badge>
                </div>
                {hc1 && hc1.status !== "ok" && (
                  <div className="p-3 border border-amber-500/20 bg-amber-500/5 rounded-lg text-xs text-amber-300/70 font-mono flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> Warning: seeded emergence patterns not detected after 10+ runs.
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {Object.entries(SEED_META).map(([seedId, meta]) => {
                    const matchedEf = nonSeeds.find(ef => ef.seedMatch === seedId);
                    return (
                      <div key={seedId} className="glass-panel rounded-xl p-4 flex flex-col gap-3 hover:border-white/15 transition-colors" data-testid={`card-seed-${seedId.replace("EF-SEED.", "")}`}>
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-mono font-bold text-amber-400">{seedId}</span>
                          <div className="flex gap-1">
                            <Badge variant="outline" className={`h-4 px-1 text-xs ${getStatusColor(meta.status)}`}>{meta.status}</Badge>
                            <Badge variant="outline" className={`h-4 px-1 text-xs ${getRiskColor(meta.risk)}`}>{meta.risk}</Badge>
                          </div>
                        </div>
                        <p className="text-sm font-semibold text-white/80">{meta.name}</p>
                        <div className="flex flex-wrap gap-1">
                          {meta.modules.map(m => <span key={m} className="text-xs font-mono text-white/50 bg-white/5 rounded px-1.5 py-0.5">{m}</span>)}
                        </div>
                        <p className="text-xs text-white/50 leading-snug">{meta.meaning}</p>
                        <div className="border-t border-white/5 pt-3">
                          {matchedEf ? (
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
                                <span className="text-xs font-bold text-green-400">Matched</span>
                                <span className="text-xs font-mono text-amber-400/70">{matchedEf.efId}</span>
                              </div>
                              <div className="text-xs text-white/55 font-mono flex gap-3">
                                <span>×{matchedEf.recurrenceCount}</span>
                                {matchedEf.firstSeenSessionId && <span>Session #{matchedEf.firstSeenSessionId}</span>}
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <div className="w-3.5 h-3.5 rounded-full border-2 border-dashed border-white/10 shrink-0" />
                              <span className="text-xs text-white/50 italic">Not Yet Detected</span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-xs text-white/50 font-mono text-center" data-testid="text-seed-summary">
                  {matchedCount} of 7 seed patterns matched. Pipeline is {matchedCount >= 5 ? "functioning normally" : "needs verification"}.
                </p>
              </div>
            );
          })()}
        </TabsContent>

        {/* TAB: STRESS TEST */}
        <TabsContent value="stress-test" className="mt-4">
          <div className="flex flex-col gap-4">
            {/* Terminal-style config header */}
            <div className="glass-panel rounded-xl overflow-hidden" data-testid="panel-test-mode-config">
              <div className="px-4 py-2.5 border-b border-white/5 flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-xs font-mono font-bold text-amber-400 uppercase tracking-wider">Stress Test Configuration</span>
              </div>
              <div className="p-4 font-mono text-xs bg-[#050810]">
                <div className="flex flex-col gap-0.5">
                  {[["TEST_MODE","TRUE","text-green-400"],["LOG_LEVEL","FULL","text-blue-400"],["EMERGENCE_DETECTION","ENABLED","text-green-400"],["GRAPH_MODE","ENABLED","text-green-400"],["MODULE_APPROVAL","MANUAL","text-yellow-400"]].map(([k,v,color]) => (
                    <div key={k} className="flex gap-2">
                      <span className="text-white/50 w-48">{k}</span>
                      <span className="text-amber-500/40">=</span>
                      <span className={color as string}>{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Active run - terminal style */}
            {isRunning && latestStressRun?.runId && (
              <div className="glass-panel rounded-xl overflow-hidden border-green-500/20" data-testid="panel-stress-run-active">
                <div className="px-4 py-2.5 border-b border-green-500/10 bg-green-500/5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                    <span className="font-mono text-xs font-bold text-green-400">RUNNING</span>
                    <span className="font-mono text-xs text-white/55">{latestStressRun.runId}</span>
                  </div>
                  <Button size="sm" variant="destructive" className="h-7 text-xs" onClick={() => stopStressMutation.mutate(latestStressRun.runId!)} disabled={stopStressMutation.isPending} data-testid="button-stop-stress-test">
                    <Square className="w-3 h-3 mr-1" /> Stop
                  </Button>
                </div>
                <div className="p-4 bg-[#050810]">
                  <div className="flex items-center gap-6 mb-4 font-mono text-xs">
                    <div>
                      <span className="text-white/50 block text-xs uppercase">Elapsed</span>
                      <span className="text-green-400 font-bold" data-testid="stat-stress-elapsed">{String(stressElapsedSec).padStart(2,"0")}s / {stressMaxSec}s</span>
                    </div>
                    <div>
                      <span className="text-white/50 block text-xs uppercase">EFs Found</span>
                      <span className="text-amber-400 font-bold" data-testid="stat-stress-ef-count">{latestStressRun.efCount ?? 0} / {stressConfig?.limits?.maxEfPerRun ?? 20}</span>
                    </div>
                    <div className="flex-1">
                      <span className="text-white/50 block text-xs uppercase mb-1">Progress</span>
                      <Progress value={Math.min((stressElapsedSec / stressMaxSec) * 100, 100)} className="h-1.5" />
                    </div>
                  </div>
                  <div className="flex flex-col gap-0.5 font-mono text-xs">
                    {BRANCH_DEFS.map((b, i) => {
                      const result = branchResults.find((r) => r.branchId === b.id);
                      const currentIdx = latestStressRun.currentBranchIndex ?? 0;
                      const isCompleted = !!result && result.status === "completed";
                      const isActive = !result && i === currentIdx;
                      return (
                        <div key={b.id} className={`flex items-center gap-3 py-1 px-2 rounded ${isActive ? 'bg-green-500/5' : ''}`} data-testid={`row-branch-status-${b.id.slice(-2)}`}>
                          <span className="w-5 text-white/55 text-right">{i+1}.</span>
                          <span className={`flex-1 ${isCompleted ? 'text-white/55' : isActive ? 'text-white/70' : 'text-white/55'}`}>{b.name}</span>
                          {isCompleted ? <span className="text-green-500 text-xs">DONE</span> : isActive ? <span className="text-amber-400 text-xs animate-pulse">RUNNING</span> : <span className="text-white/55 text-xs">PENDING</span>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Completion banner */}
            {hasRun && !isRunning && (
              <div className="glass-panel rounded-xl p-4 flex items-center justify-between gap-4" data-testid="banner-stress-termination">
                <div className="flex flex-col gap-1">
                  {latestStressRun?.status === "completed" && <Badge className="bg-green-500/80 w-fit text-xs">COMPLETED</Badge>}
                  {latestStressRun?.status === "terminated" && <Badge className="bg-orange-500/80 w-fit text-xs">TERMINATED</Badge>}
                  {latestStressRun?.status === "stopped" && <Badge variant="secondary" className="w-fit text-xs">STOPPED</Badge>}
                  {latestStressRun?.terminationReason && (
                    <p className="text-xs font-mono text-white/55">Reason: {latestStressRun.terminationReason}</p>
                  )}
                  <p className="text-xs text-white/50 font-mono">{latestStressRun?.runId} — {branchResults.length} branches — {latestStressRun?.efCount ?? 0} EFs</p>
                </div>
                <Button variant="outline" size="sm" className="h-7 text-xs border-white/10" onClick={() => { setStressInput(""); queryClient.setQueryData(["/api/admin/emergence/stress-test/latest"], { runId: null }); }} data-testid="button-stress-run-again">
                  Run Again
                </Button>
              </div>
            )}

            {/* Diagnostic Report */}
            {diagnosticReport && (
              <div className="glass-panel rounded-xl overflow-hidden" data-testid="section-diagnostic-report">
                <div className="px-4 py-3 border-b border-white/5 flex items-center justify-between">
                  <span className="text-xs font-mono font-bold text-white/75">Diagnostic Report — {latestStressRun?.runId}</span>
                  <Button size="sm" variant="outline" className="gap-2 h-7 text-xs border-white/10" onClick={downloadReport} data-testid="button-export-report">
                    <Download className="w-3 h-3" /> Export
                  </Button>
                </div>
                <div className="p-4">
                  <Accordion type="multiple" className="flex flex-col gap-1.5">
                    <AccordionItem value="s1" className="border border-white/5 rounded-lg px-4 bg-black/20">
                      <AccordionTrigger className="text-xs font-mono py-3 text-white/65 hover:text-white/70">1. Pattern Master Log</AccordionTrigger>
                      <AccordionContent>
                        <Table>
                          <TableHeader><TableRow className="border-white/5"><TableHead className="text-xs font-mono text-white/55">EF-ID</TableHead><TableHead className="text-xs font-mono text-white/55">Class</TableHead><TableHead className="text-xs font-mono text-white/55">Bucket</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">ECS</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">Rec.</TableHead><TableHead className="text-xs font-mono text-white/55">Risk</TableHead><TableHead className="text-xs font-mono text-white/55">Seed</TableHead><TableHead className="text-xs font-mono text-white/55">Behavior</TableHead></TableRow></TableHeader>
                          <TableBody>{(diagnosticReport.masterLog ?? []).map((row: DiagnosticReportRow) => <TableRow key={row.efId} className="border-white/5"><TableCell className="font-mono text-xs text-amber-400/80">{row.efId}</TableCell><TableCell><ClassBadge cls={row.detectionClass} /></TableCell><TableCell className="font-mono text-xs text-white/65">{row.registryBucket}</TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.ecs}</TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.recurrenceCount}</TableCell><TableCell><Badge variant="outline" className={`h-5 px-1.5 text-xs ${getRiskColor(row.riskClassification)}`}>{row.riskClassification}</Badge></TableCell><TableCell className="text-xs font-mono text-white/55">{row.seedMatch ?? "—"}</TableCell><TableCell className="text-xs truncate max-w-32 text-white/65">{row.behaviorSummary}</TableCell></TableRow>)}</TableBody>
                        </Table>
                        {!diagnosticReport.masterLog?.length && <div className="flex flex-col items-center py-6 gap-2"><FileText className="w-6 h-6 text-white/8" /><p className="text-sm text-muted-foreground">No EFs detected.</p></div>}
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s2" className="border border-white/5 rounded-lg px-4 bg-black/20">
                      <AccordionTrigger className="text-xs font-mono py-3 text-white/65 hover:text-white/70">2. Confidence Table</AccordionTrigger>
                      <AccordionContent>
                        <Table>
                          <TableHeader><TableRow className="border-white/5"><TableHead className="text-xs font-mono text-white/55">EF-ID</TableHead><TableHead className="text-xs font-mono text-white/55">ECS</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">SymStab</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">Repro</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">X-Invoke</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">X-Phase</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">X-User</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">SysImpact</TableHead></TableRow></TableHeader>
                          <TableBody>{(diagnosticReport.confidenceTable ?? []).map((row: DiagnosticReportRow) => <TableRow key={row.efId} className="border-white/5"><TableCell className="font-mono text-xs text-amber-400/80">{row.efId}</TableCell><TableCell><EcsBadge ecs={row.total ?? 0} /></TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.symbolicStability ?? 0}</TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.reproducibility ?? 0}</TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.crossInvocation ?? 0}</TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.crossPhase ?? 0}</TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.crossUser ?? 0}</TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.systemImpact ?? 0}</TableCell></TableRow>)}</TableBody>
                        </Table>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s3" className="border border-white/5 rounded-lg px-4 bg-black/20">
                      <AccordionTrigger className="text-xs font-mono py-3 text-white/65 hover:text-white/70">3. Pattern Graph Summary</AccordionTrigger>
                      <AccordionContent>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 font-mono text-sm">
                          {diagnosticReport.graphSummary && Object.entries(diagnosticReport.graphSummary).map(([k,v]) => (
                            <div key={k} className="bg-black/30 rounded-lg p-2.5 border border-white/5">
                              <span className="text-xs text-white/55 uppercase block">{k.replace(/([A-Z])/g,' $1')}</span>
                              <span className="text-white/75 font-bold">{String(v)}</span>
                            </div>
                          ))}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s4" className="border border-white/5 rounded-lg px-4 bg-black/20">
                      <AccordionTrigger className="text-xs font-mono py-3 text-white/65 hover:text-white/70">4. Candidate Module Registry</AccordionTrigger>
                      <AccordionContent>
                        <Table>
                          <TableHeader><TableRow className="border-white/5"><TableHead className="text-xs font-mono text-white/55">EF-ID</TableHead><TableHead className="text-xs font-mono text-white/55">Module</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">ECS</TableHead><TableHead className="text-xs font-mono text-white/55">Modules</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">Rec.</TableHead></TableRow></TableHeader>
                          <TableBody>{(diagnosticReport.candidateRegistry ?? []).map((row: DiagnosticReportRow) => <TableRow key={row.efId} className="border-white/5"><TableCell className="font-mono text-xs text-amber-400/80">{row.efId}</TableCell><TableCell className="text-xs text-white/65">{row.candidateModuleName ?? "—"}</TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.ecs}</TableCell><TableCell className="text-xs font-mono text-white/55">{(row.modulesInvolved ?? []).join(", ")}</TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.recurrenceCount}</TableCell></TableRow>)}</TableBody>
                        </Table>
                        {!diagnosticReport.candidateRegistry?.length && <div className="flex flex-col items-center py-6 gap-2"><Archive className="w-6 h-6 text-white/8" /><p className="text-sm text-muted-foreground">No candidates this run.</p></div>}
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s5" className="border border-white/5 rounded-lg px-4 bg-black/20">
                      <AccordionTrigger className="text-xs font-mono py-3 text-white/65 hover:text-white/70">5. Containment Warnings</AccordionTrigger>
                      <AccordionContent>
                        {!diagnosticReport.containmentWarnings?.length ? <div className="flex flex-col items-center py-6 gap-2"><Shield className="w-6 h-6 text-white/8" /><p className="text-sm text-muted-foreground">No containment warnings.</p></div> : (
                          <Table><TableHeader><TableRow className="border-white/5"><TableHead className="text-xs font-mono text-white/55">EF-ID</TableHead><TableHead className="text-xs font-mono text-white/55">Trigger</TableHead><TableHead className="text-xs font-mono text-white/55">Risk</TableHead></TableRow></TableHeader>
                          <TableBody>{diagnosticReport.containmentWarnings.map((row: DiagnosticReportRow) => <TableRow key={row.efId} className="border-white/5"><TableCell className="font-mono text-xs text-amber-400/80">{row.efId}</TableCell><TableCell className="text-xs text-white/65">{row.triggerReason}</TableCell><TableCell><Badge variant="outline" className={`h-5 px-1.5 text-xs ${getRiskColor(row.riskClassification)}`}>{row.riskClassification}</Badge></TableCell></TableRow>)}</TableBody></Table>
                        )}
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s6" className="border border-white/5 rounded-lg px-4 bg-black/20">
                      <AccordionTrigger className="text-xs font-mono py-3 text-white/65 hover:text-white/70">6. Approval Queue Recommendations</AccordionTrigger>
                      <AccordionContent>
                        {!diagnosticReport.approvalQueue?.length ? <div className="flex flex-col items-center py-6 gap-2"><ThumbsUp className="w-6 h-6 text-white/8" /><p className="text-sm text-muted-foreground">No EFs meeting promotion criteria.</p></div> : (
                          <Table><TableHeader><TableRow className="border-white/5"><TableHead className="text-xs font-mono text-white/55">EF-ID</TableHead><TableHead className="text-xs font-mono text-white/55">Suggested</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">ECS</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">Rec.</TableHead></TableRow></TableHeader>
                          <TableBody>{diagnosticReport.approvalQueue.map((row: DiagnosticReportRow) => <TableRow key={row.efId} className="border-white/5"><TableCell className="font-mono text-xs text-amber-400/80">{row.efId}</TableCell><TableCell><StatusBadge status={row.suggestedNextStatus ?? "—"} /></TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.ecs}</TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.recurrenceCount}</TableCell></TableRow>)}</TableBody></Table>
                        )}
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s7" className="border border-white/5 rounded-lg px-4 bg-black/20">
                      <AccordionTrigger className="text-xs font-mono py-3 text-white/65 hover:text-white/70">7. Seed Match Report</AccordionTrigger>
                      <AccordionContent>
                        <p className="text-xs text-white/55 font-mono mb-3">{(diagnosticReport.seedMatchReport ?? []).filter((r: SeedMatchReportRow) => r.matchedEfId).length} / 7 seeds matched</p>
                        <Table data-testid="table-seed-match-report">
                          <TableHeader><TableRow className="border-white/5"><TableHead className="text-xs font-mono text-white/55">Seed ID</TableHead><TableHead className="text-xs font-mono text-white/55">Name</TableHead><TableHead className="text-xs font-mono text-white/55">Modules</TableHead><TableHead className="text-xs font-mono text-white/55">Matched EF</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">Overlap</TableHead></TableRow></TableHeader>
                          <TableBody>{(diagnosticReport.seedMatchReport ?? []).map((row: SeedMatchReportRow) => <TableRow key={row.seedId} className="border-white/5"><TableCell className="font-mono text-xs text-amber-400">{row.seedId}</TableCell><TableCell className="text-xs text-white/65">{row.seedName}</TableCell><TableCell className="text-xs font-mono text-white/55">{(row.modules ?? []).join(", ")}</TableCell><TableCell className="font-mono text-xs text-white/65">{row.matchedEfId ?? "—"}</TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.moduleOverlap ?? 0}</TableCell></TableRow>)}</TableBody>
                        </Table>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s8" className="border border-white/5 rounded-lg px-4 bg-black/20">
                      <AccordionTrigger className="text-xs font-mono py-3 text-white/65 hover:text-white/70">8. Dashboard Health Summary</AccordionTrigger>
                      <AccordionContent>
                        <div className="mb-3" data-testid="panel-health-summary">
                          {diagnosticReport.healthSummary?.pipelineStatus && (
                            <div className="mb-3">{getPipelineStatusBadge((diagnosticReport.healthSummary?.checks ?? []).map((c: HealthCheckRow) => ({ ...c, status: (c.status ?? "ok") as "ok" | "warning" | "critical" })))}</div>
                          )}
                          <div className="flex flex-col gap-1.5 font-mono text-xs">
                            {(diagnosticReport.healthSummary?.checks ?? []).map((check: HealthCheckRow) => (
                              <div key={check.id} className="flex items-center gap-3 py-1.5 px-3 rounded bg-black/30 border border-white/5">
                                <span className="w-8 font-bold text-white/55">{check.id}</span>
                                <span className="flex-1 text-white/65">{check.description}</span>
                                <span className="text-white/50 italic text-xs">{check.detail}</span>
                                {check.status === "ok" ? <span className="text-green-500">✓</span> : check.status === "warning" ? <span className="text-orange-500">⚠</span> : <span className="text-red-500">✗</span>}
                              </div>
                            ))}
                          </div>
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s9" className="border border-white/5 rounded-lg px-4 bg-black/20">
                      <AccordionTrigger className="text-xs font-mono py-3 text-white/65 hover:text-white/70">9. Failure Map</AccordionTrigger>
                      <AccordionContent>
                        <div className="flex flex-col gap-3">
                          {diagnosticReport.failureMap?.branchFailures?.length ? (
                            <Table><TableHeader><TableRow className="border-white/5"><TableHead className="text-xs font-mono text-white/55">Branch</TableHead><TableHead className="text-xs font-mono text-white/55">Status</TableHead><TableHead className="text-xs font-mono text-white/55">Error</TableHead><TableHead className="text-xs font-mono text-white/55 text-right">Duration</TableHead></TableRow></TableHeader>
                            <TableBody>{diagnosticReport.failureMap.branchFailures.map((row: BranchResult) => <TableRow key={row.branchId} className="border-white/5"><TableCell className="font-mono text-xs text-white/65">{row.branchId}</TableCell><TableCell><Badge variant="destructive" className="h-5 text-xs">{row.status}</Badge></TableCell><TableCell className="text-xs text-red-400/60">{row.error ?? "—"}</TableCell><TableCell className="text-right font-mono text-xs text-white/65">{row.durationMs}ms</TableCell></TableRow>)}</TableBody></Table>
                          ) : <div className="flex flex-col items-center py-6 gap-2"><CheckCircle2 className="w-6 h-6 text-white/8" /><p className="text-sm text-muted-foreground">No branch failures.</p></div>}
                          {diagnosticReport.failureMap?.terminationInfo && (
                            <div className="bg-black/30 rounded-lg p-3 border border-white/5 text-xs font-mono text-white/55"><span className="text-white/50">Termination: </span>{diagnosticReport.failureMap.terminationInfo.condition ?? "Run completed normally"}</div>
                          )}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s10" className="border border-white/5 rounded-lg px-4 bg-black/20">
                      <AccordionTrigger className="text-xs font-mono py-3 text-white/65 hover:text-white/70">10. Pattern Map</AccordionTrigger>
                      <AccordionContent>
                        <div className="overflow-x-auto">
                          <table className="text-xs font-mono w-full" data-testid="table-emergence-map">
                            <thead>
                              <tr>
                                <th className="text-left p-2 text-white/55">Branch \ EF</th>
                                {(diagnosticReport.emergenceMap?.efIds ?? []).map((efId: string) => <th key={efId} className="p-2 text-white/55">{efId.replace("EF-","")}</th>)}
                              </tr>
                            </thead>
                            <tbody>
                              {(diagnosticReport.emergenceMap?.rows ?? []).map((row: EmergenceMapRow) => (
                                <tr key={row.branchId} className="border-t border-white/5">
                                  <td className="p-2 text-white/55">{row.branchId}</td>
                                  {(row.cells ?? []).map((cell: string, ci: number) => (
                                    <td key={ci} className={`p-2 text-center ${cell === "First" ? "text-green-400" : cell === "Also" ? "text-blue-400" : "text-white/55"}`}>{cell || "—"}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>
                </div>
              </div>
            )}

            {/* Launch form */}
            {!isRunning && !hasRun && (
              <div className="glass-panel rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-white/5">
                  <span className="text-xs font-mono font-bold text-white/75">Launch Stress Test</span>
                  <p className="text-xs text-white/55 font-mono mt-0.5">Configure and run the discovery stress test across all 8 interpretation branches</p>
                </div>
                <div className="p-5 flex flex-col gap-5">
                  <div className="flex flex-col gap-2">
                    <Label className="text-xs font-mono uppercase text-white/55">Symbolic Object Input</Label>
                    <Textarea
                      value={stressInput}
                      onChange={e => setStressInput(e.target.value)}
                      placeholder="Enter the symbolic object to analyze across all 8 interpretation branches..."
                      className="min-h-[80px] font-mono text-sm bg-black/30 border-white/10"
                      data-testid="input-stress-subject"
                    />
                  </div>
                  <details>
                    <summary className="text-xs font-mono text-white/55 cursor-pointer select-none hover:text-white/65 transition-colors uppercase tracking-wider">Execution Safety Limits (Advanced)</summary>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3">
                      {([["Max Runtime (s)", "maxRuntimeSeconds"], ["Max Phase Cycles", "maxPhaseCycles"], ["Max Recursion Depth", "maxRecursionDepth"], ["Max EF Per Run", "maxEfPerRun"]] as [string, keyof typeof stressLimits][]).map(([label, key]) => (
                        <div key={key} className="flex flex-col gap-1">
                          <Label className="text-xs font-mono text-white/50 uppercase">{label}</Label>
                          <Input type="number" value={stressLimits[key]} onChange={e => setStressLimits(prev => ({ ...prev, [key]: Number(e.target.value) }))} className="h-8 text-sm font-mono bg-black/30 border-white/10" data-testid={`input-limit-${key.replace(/([A-Z])/g, "-$1").toLowerCase()}`} />
                        </div>
                      ))}
                    </div>
                  </details>
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-mono uppercase text-white/55">Interpretation Branches</Label>
                      <button type="button" className="text-xs text-amber-400/60 hover:text-amber-400 font-mono transition-colors" data-testid="link-branch-select-all" onClick={() => setSelectedBranches(selectedBranches.length === BRANCH_DEFS.length ? [] : BRANCH_DEFS.map(b => b.id))}>
                        {selectedBranches.length === BRANCH_DEFS.length ? "Deselect All" : "Select All"}
                      </button>
                    </div>
                    <div className="bg-black/20 rounded-lg border border-white/5 p-4 grid grid-cols-1 md:grid-cols-2 gap-2">
                      {BRANCH_DEFS.map(branch => (
                        <div key={branch.id} className="flex items-center gap-2">
                          <Checkbox id={branch.id} checked={selectedBranches.includes(branch.id)} onCheckedChange={checked => setSelectedBranches(checked ? [...selectedBranches, branch.id] : selectedBranches.filter(id => id !== branch.id))} data-testid={`checkbox-branch-${branch.id.slice(-2)}`} />
                          <label htmlFor={branch.id} className="text-xs cursor-pointer select-none text-white/65 hover:text-white/70 transition-colors">{branch.name}</label>
                        </div>
                      ))}
                    </div>
                  </div>
                  <Button
                    className="bg-amber-600 hover:bg-amber-700 text-white gap-2 font-bold font-mono"
                    size="lg"
                    disabled={!stressInput.trim() || startStressMutation.isPending}
                    onClick={() => startStressMutation.mutate()}
                    data-testid="button-launch-stress-test"
                  >
                    <Zap className="w-4 h-4" /> LAUNCH STRESS TEST
                  </Button>
                </div>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
