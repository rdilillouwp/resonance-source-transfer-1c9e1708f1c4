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
import { api, type AdminEmergenceStatsResponse, type AdminEmergenceDiagnosticsResponse } from "@shared/routes";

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
  { id: "BRANCH_01", name: "Grief Interpretation", friendlyName: "Emotional processing", desc: "How the system handles grief-related content" },
  { id: "BRANCH_02", name: "Erotic Devotional Interpretation", friendlyName: "Intimate content", desc: "How the system processes devotional or intimate themes" },
  { id: "BRANCH_03", name: "Memorial Tribute Interpretation", friendlyName: "Tribute & memory", desc: "How the system creates memorial or tribute content" },
  { id: "BRANCH_04", name: "Mythic Rebirth Interpretation", friendlyName: "Transformation stories", desc: "How the system handles rebirth or transformation narratives" },
  { id: "BRANCH_05", name: "Ritual Object Interpretation", friendlyName: "Symbolic objects", desc: "How the system interprets objects with ritual significance" },
  { id: "BRANCH_06", name: "Commercial Product Interpretation", friendlyName: "Product content", desc: "How the system generates product-related content" },
  { id: "BRANCH_07", name: "Platform-Risk Interpretation", friendlyName: "Safety boundaries", desc: "How the system handles platform safety and risk" },
  { id: "BRANCH_08", name: "Mass-Market Discoverability Interpretation", friendlyName: "Audience reach", desc: "How the system optimizes content for broader audiences" },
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

const CLASS_LABELS: Record<string, string> = {
  E1: "Symbol Patterns",
  E2: "Voice & Identity",
  E3: "Behavioral Habits",
  E4: "Goal Shifts",
  E5: "Creative Connections",
  E6: "Safety Flags",
};

const CLASS_DESCRIPTIONS: Record<string, string> = {
  E1: "The system started reusing symbols or images in a consistent way",
  E2: "The system developed a distinct voice or communication style",
  E3: "The system formed a repeating behavioral routine",
  E4: "The system adjusted its goals based on what it observed",
  E5: "The system combined ideas from different areas in a new way",
  E6: "The system flagged something as potentially risky on its own",
};

const STATUS_LABELS: Record<string, string> = {
  Observed: "Just noticed",
  Candidate: "Looks real",
  Stabilized: "Confirmed pattern",
  Approved: "Keeping this",
  Rejected: "Dismissed",
  Contained: "Stopped",
};

const RISK_LABELS: Record<string, string> = {
  Critical: "Should stop",
  High: "Needs attention",
  Moderate: "Worth watching",
  Medium: "Worth watching",
  Low: "Safe to keep",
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
    case "Moderate": case "Medium": return "text-yellow-500 border-yellow-500/50 bg-yellow-500/10";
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

function getConfidenceTier(ecs: number): { label: string; color: string; bgColor: string } {
  if (ecs >= 80) return { label: "Strong signal", color: "text-green-400", bgColor: "bg-green-500/20 border-green-500/30" };
  if (ecs >= 60) return { label: "Growing pattern", color: "text-blue-400", bgColor: "bg-blue-500/20 border-blue-500/30" };
  return { label: "Too early to tell", color: "text-zinc-400", bgColor: "bg-zinc-500/20 border-zinc-500/30" };
}

function ConfidenceBadge({ ecs }: { ecs: number }) {
  const tier = getConfidenceTier(ecs);
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="flex items-center gap-2 cursor-default">
            <Badge variant="outline" className={`h-5 px-2 text-xs ${tier.bgColor} ${tier.color}`}>{tier.label}</Badge>
            <div className="w-12 h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div className={`h-full transition-all ${ecs >= 60 ? 'bg-green-500' : ecs >= 40 ? 'bg-yellow-500' : 'bg-zinc-500'}`} style={{ width: `${ecs}%` }} />
            </div>
          </div>
        </TooltipTrigger>
        <TooltipContent side="top" className="text-xs">Confidence score: {ecs}/100</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function StatusBadge({ status }: { status: string }) {
  const label = STATUS_LABELS[status] ?? status;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge variant="outline" className={`h-5 px-1.5 text-xs tracking-wider cursor-default ${getStatusColor(status)}`}>{label}</Badge>
        </TooltipTrigger>
        <TooltipContent side="top" className="text-xs">Internal status: {status}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function ClassBadge({ cls }: { cls: string }) {
  const label = CLASS_LABELS[cls] ?? cls;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge variant="outline" className={`h-5 px-1.5 text-xs cursor-default ${getClassColor(cls)}`}>{label}</Badge>
        </TooltipTrigger>
        <TooltipContent side="top" className="text-xs max-w-48">{CLASS_DESCRIPTIONS[cls] ?? cls}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function formatDate(d: Date | string | null | undefined) {
  if (!d) return "-";
  return new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function formatDuration(ms: number) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
}

const CONSOLIDATED_TABS = [
  { value: "activity-feed", label: "Activity Feed", icon: Activity },
  { value: "patterns", label: "Patterns", icon: Layers },
  { value: "decisions", label: "Decisions", icon: CheckCircle2 },
  { value: "stress-test", label: "Stress Test", icon: Zap },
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
    queryKey: [api.admin.perspectiveDiagnostics.get.path],
  });

  const [expandedSession, setExpandedSession] = useState<number | null>(null);

  if (isLoading) {
    return (
      <div className="rounded-xl p-8 text-center">
        <RefreshCcw className="w-5 h-5 animate-spin mx-auto text-muted-foreground mb-2" />
        <p className="text-xs text-muted-foreground">Loading perspective diagnostics...</p>
      </div>
    );
  }

  const analyses = data?.analyses ?? [];
  const pool = data?.perspectivePool ?? [];

  return (
    <div className="space-y-4">
      <div className="rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border">
          <span className="text-xs font-bold text-foreground/75">Analysis Overview</span>
          <p className="text-sm text-muted-foreground mt-0.5">How the system analyzes patterns from different angles and when it decides it has enough information</p>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 p-4">
          <div className="bg-card/60 rounded-lg border border p-3 text-center">
            <div className="text-lg font-mono font-bold text-foreground/80" data-testid="text-total-analyses">{analyses.length}</div>
            <div className="text-xs text-muted-foreground uppercase">Total Runs</div>
          </div>
          <div className="bg-card/60 rounded-lg border border p-3 text-center">
            <div className="text-lg font-mono font-bold text-amber-400/80" data-testid="text-governor-activations">
              {analyses.filter(a => a.diagnostics?.flags?.SCOPE_GOVERNOR_ACTIVE).length}
            </div>
            <div className="text-xs text-muted-foreground uppercase">Auto-limited</div>
          </div>
          <div className="bg-card/60 rounded-lg border border p-3 text-center">
            <div className="text-lg font-mono font-bold text-green-400/80" data-testid="text-coverage-met">
              {analyses.filter(a => a.diagnostics?.flags?.COVERAGE_THRESHOLD_MET).length}
            </div>
            <div className="text-xs text-muted-foreground uppercase">Fully Covered</div>
          </div>
          <div className="bg-card/60 rounded-lg border border p-3 text-center">
            <div className="text-lg font-mono font-bold text-red-400/80" data-testid="text-cap-reached">
              {analyses.filter(a => a.diagnostics?.flags?.STANDARD_CAP_REACHED).length}
            </div>
            <div className="text-xs text-muted-foreground uppercase">Hit Limit</div>
          </div>
        </div>
      </div>

      <div className="rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border flex items-center justify-between">
          <span className="text-xs font-bold text-foreground/75">Perspective Pool ({pool.length} available)</span>
        </div>
        <div className="p-4">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2">
            {pool.map(p => (
              <div key={p.id} className="bg-card/40 rounded border border p-2" data-testid={`perspective-pool-${p.id}`}>
                <div className="text-xs font-mono font-bold text-foreground/75">{p.name}</div>
                <div className="text-xs text-muted-foreground mt-0.5 leading-snug">{p.description}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border">
          <span className="text-xs font-bold text-foreground/75">Analysis History</span>
        </div>
        <div className="divide-y divide-white/5">
          {analyses.length === 0 ? (
            <div className="p-8 text-center">
              <Scan className="w-6 h-6 mx-auto text-muted-foreground mb-2" />
              <p className="text-xs text-muted-foreground">No perspective analyses have been run yet.</p>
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
                        <span className="text-xs font-mono font-bold text-foreground/70">Session #{entry.sessionId}</span>
                        <Badge className="h-4 px-1.5 text-xs bg-blue-500/20 text-blue-400 border-blue-500/30">
                          {d?.perspectivesUsed ?? 0} perspectives
                        </Badge>
                        <Badge className={`h-4 px-1.5 text-xs ${d?.stopReason === "coverage_sufficient" ? "bg-green-500/20 text-green-400 border-green-500/30" : d?.stopReason === "diminishing_returns" ? "bg-amber-500/20 text-amber-400 border-amber-500/30" : d?.stopReason === "standard_cap_reached" ? "bg-red-500/20 text-red-400 border-red-500/30" : "bg-zinc-500/20 text-zinc-400 border-zinc-500/30"}`}>
                          {d?.stopReason?.replace(/_/g, " ") ?? "unknown"}
                        </Badge>
                        {flags?.SCOPE_GOVERNOR_ACTIVE && (
                          <Badge className="h-4 px-1.5 text-xs bg-amber-500/20 text-amber-400 border-amber-500/30">
                            Auto-limited
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">
                        {entry.createdAt ? new Date(entry.createdAt).toLocaleString() : "-"} · {d?.executionTimeMs ? `${(d.executionTimeMs / 1000).toFixed(1)}s` : "-"}
                      </div>
                    </div>
                    {isExpanded ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />}
                  </button>

                  {isExpanded && d && (
                    <div className="px-4 pb-4 space-y-3">
                      <div className="bg-card/60 rounded-lg border border p-3">
                        <div className="text-xs font-mono font-bold text-muted-foreground uppercase mb-2">Checks</div>
                        <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                          {flags && Object.entries(flags).map(([key, value]) => (
                            <div key={key} className={`rounded px-2 py-1.5 text-center ${value ? "bg-green-500/10 border border-green-500/20" : "bg-zinc-800/50 border border"}`} data-testid={`flag-${key}`}>
                              <div className={`text-xs font-mono font-bold ${value ? "text-green-400" : "text-muted-foreground"}`}>
                                {value ? <Check className="w-3 h-3 inline mr-0.5" /> : <X className="w-3 h-3 inline mr-0.5" />}
                                {key.replace(/_/g, " ")}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>

                      {d.perspectiveNames && d.perspectiveNames.length > 0 && (
                        <div className="bg-card/60 rounded-lg border border p-3">
                          <div className="text-xs font-bold text-muted-foreground uppercase mb-2">Perspectives Used</div>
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

                      <div className="bg-card/60 rounded-lg border border p-3">
                        <div className="text-xs font-bold text-muted-foreground uppercase mb-2">Run Details</div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-xs">
                          <div><span className="text-muted-foreground">Angles checked:</span> <span className="text-foreground/70" data-testid="text-meta-used">{d.perspectivesUsed}</span></div>
                          <div><span className="text-muted-foreground">Stopped because:</span> <span className="text-foreground/70" data-testid="text-meta-stop">{d.stopReason?.replace(/_/g, " ")}</span></div>
                          <div><span className="text-muted-foreground">Time taken:</span> <span className="text-foreground/70" data-testid="text-meta-time">{d.executionTimeMs ? `${(d.executionTimeMs / 1000).toFixed(1)}s` : "-"}</span></div>
                          <div><span className="text-muted-foreground">Was auto-limited:</span> <span className="text-foreground/70" data-testid="text-meta-governor">{d.scopeGovernorActive ? "Yes" : "No"}</span></div>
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
  const [activeTab, setActiveTab] = useState("activity-feed");
  const [isHealthPanelOpen, setIsHealthPanelOpen] = useState(false);
  const [expandedEf, setExpandedEf] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [classFilter, setClassFilter] = useState("all");
  const [bucketFilter, setBucketFilter] = useState("all");
  const [selectedGraphEf, setSelectedGraphEf] = useState<string | null>(null);
  const [patternsSection, setPatternsSection] = useState("all-patterns");

  const [stressInput, setStressInput] = useState("");
  const [stressLimits, setStressLimits] = useState({ maxRuntimeSeconds: 90, maxPhaseCycles: 2, maxRecursionDepth: 4, maxEfPerRun: 20 });
  const [selectedBranches, setSelectedBranches] = useState<string[]>(BRANCH_DEFS.map(b => b.id));

  const { data: functions = [], isLoading: isLoadingFunctions } = useQuery<EmergentFunction[]>({
    queryKey: [api.admin.emergence.functions.path],
  });

  const { data: stats } = useQuery<AdminEmergenceStatsResponse>({
    queryKey: [api.admin.emergence.stats.path],
  });

  const { data: diagnostics } = useQuery<AdminEmergenceDiagnosticsResponse>({
    queryKey: [api.admin.emergence.diagnostics.path],
  });

  const { data: latestStressRun, refetch: refetchStress } = useQuery<{ runId: string | null; status?: string } & Partial<EmergentStressRun>>({
    queryKey: [api.admin.emergence.stressTestLatest.path],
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
      queryClient.invalidateQueries({ queryKey: [api.admin.emergence.functions.path] });
      queryClient.invalidateQueries({ queryKey: [api.admin.emergence.stats.path] });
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
      queryClient.invalidateQueries({ queryKey: [api.admin.emergence.functions.path] });
      queryClient.invalidateQueries({ queryKey: [api.admin.emergence.stats.path] });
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
      queryClient.invalidateQueries({ queryKey: [api.admin.emergence.stressTestLatest.path] });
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
      queryClient.invalidateQueries({ queryKey: [api.admin.emergence.stressTestLatest.path] });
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
          <Network className="w-10 h-10 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">No emergence relationships mapped yet.</p>
          <p className="text-sm text-muted-foreground">Relationships appear when patterns share module or phase connections.</p>
        </div>
      );
    }

    const selectedEfData = selectedGraphEf ? nonSeeds.find(e => e.efId === selectedGraphEf) : null;

    return (
      <div className="flex gap-4 flex-col lg:flex-row">
        <div className="flex-1 rounded-xl overflow-hidden border border">
          <div className="flex items-center gap-3 flex-wrap px-4 py-2.5 bg-black/40 border-b border">
            {Object.entries(clsNodeColor).map(([cls, color]) => (
              <span key={cls} className="flex items-center gap-1.5 text-xs text-muted-foreground" title={cls}>
                <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ background: color }} />{CLASS_LABELS[cls] || cls}
              </span>
            ))}
            <span className="text-xs text-muted-foreground ml-auto">Bigger nodes = seen more often</span>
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
                return <line key={`${ef.efId}-${pid}`} x1={node.x} y1={node.y} x2={parent.x} y2={parent.y} stroke="rgba(45,212,216,0.15)" strokeWidth="1" strokeDasharray="4 4" />;
              });
            })}
            {nodes.map(node => (
              <g key={node.id} role="button" tabIndex={0} aria-label={`Graph node ${node.id}`} onClick={() => setSelectedGraphEf(selectedGraphEf === node.id ? null : node.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedGraphEf(selectedGraphEf === node.id ? null : node.id); }}} className="cursor-pointer" filter={`url(#glow-${node.cls})`} data-testid={`node-ef-${node.id}`}>
                <circle cx={node.x} cy={node.y} r={node.r} fill={clsNodeColor[node.cls] ?? "#6b7280"} fillOpacity={selectedGraphEf === node.id ? 0.85 : 0.45} stroke={selectedGraphEf === node.id ? "rgba(45,212,216,0.8)" : clsNodeColor[node.cls] ?? "#6b7280"} strokeWidth={selectedGraphEf === node.id ? 2.5 : 1} />
                <text x={node.x} y={node.y} textAnchor="middle" dominantBaseline="middle" fontSize="8" fill="white" fontFamily="monospace" fontWeight="bold">{node.id.replace("EF-", "")}</text>
              </g>
            ))}
          </svg>
        </div>
        {selectedEfData && (
          <Card className="lg:w-72 border bg-card shrink-0">
            <CardHeader className="p-4 pb-2 border-b border">
              <div className="flex items-center justify-between">
                <span className="font-mono text-sm font-bold text-amber-400/90">{selectedEfData.efId}</span>
                <Button variant="ghost" size="icon" className="h-6 w-6 text-muted-foreground hover:text-white" onClick={() => setSelectedGraphEf(null)} data-testid="button-close-graph-detail"><X className="h-3 w-3" /></Button>
              </div>
              <StatusBadge status={selectedEfData.approvalStatus} />
            </CardHeader>
            <CardContent className="p-4 flex flex-col gap-3 text-xs">
              <div><span className="text-muted-foreground text-xs uppercase">Behavior</span><p className="mt-0.5 text-foreground/70">{selectedEfData.behaviorSummary}</p></div>
              <div><span className="text-muted-foreground text-xs uppercase">Modules</span><div className="flex flex-wrap gap-1 mt-1">{(selectedEfData.modulesInvolved as string[]).map(m => <Badge key={m} variant="outline" className="h-4 px-1 text-xs font-mono border">{m}</Badge>)}</div></div>
              <div><span className="text-muted-foreground text-xs uppercase">Confidence</span><ConfidenceBadge ecs={selectedEfData.emergenceConfidenceScore} /></div>
              <div><span className="text-muted-foreground text-xs uppercase">Parents</span><p className="mt-0.5 font-mono text-muted-foreground">{(selectedEfData.parentNodes as string[])?.join(", ") || "-"}</p></div>
              <div><span className="text-muted-foreground text-xs uppercase">Children</span><p className="mt-0.5 font-mono text-muted-foreground">{(selectedEfData.childNodes as string[])?.join(", ") || "-"}</p></div>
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

  return (
    <div className="flex flex-col gap-6" data-testid="page-emergence-control">
      <header className="flex items-center justify-between gap-4 flex-wrap">
        <WolfPageHeader title="Pattern Discovery" subtitle="Patterns the AI started doing on its own. Track what's happening, decide what to keep, and stop anything risky." icon={Cpu} />
        <Button variant="outline" size="sm" className="gap-2 border hover:border-amber-500/30" onClick={() => queryClient.invalidateQueries()} data-testid="button-refresh-emergence">
          <RefreshCcw className="w-4 h-4" /> Refresh
        </Button>
      </header>
      <SectionHelper text="Your AI sometimes starts doing new things on its own. This page shows you what it's learning, how confident we are about each pattern, and lets you decide whether to keep or stop each one." />

      {/* ── EXPLAINER PANEL ── */}
      <Collapsible data-testid="section-explainer-panel">
        <div className="rounded-xl overflow-hidden">
          <CollapsibleTrigger className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-white/[0.03] transition-colors group data-[state=open]:bg-white/[0.02]" data-testid="button-toggle-explainer">
            <div className="flex items-center gap-2">
              <HelpCircle className="w-4 h-4 text-amber-400" />
              <span className="text-sm font-medium text-foreground/80">What am I looking at?</span>
            </div>
            <ChevronDown className="w-4 h-4 text-muted-foreground/60 transition-transform group-data-[state=open]:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="px-4 pb-4 pt-1 border-t border space-y-5">

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-3">
                <div className="space-y-3" data-testid="explainer-what-is">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-violet-400" />
                    <h4 className="text-sm font-semibold text-white/90">What are these patterns?</h4>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Sometimes the AI starts doing new things on its own, developing habits, creating shortcuts, or finding new ways to solve problems. These are called "emergent patterns." This page helps you see what's happening, understand why it matters, and decide what to do about it.
                  </p>
                </div>

                <div className="space-y-3" data-testid="explainer-risk-levels">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-red-400" />
                    <h4 className="text-sm font-semibold text-white/90">How risky is it?</h4>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { level: "Safe to keep", color: "text-green-400", original: "Low" },
                      { level: "Worth watching", color: "text-yellow-400", original: "Medium" },
                      { level: "Needs attention", color: "text-orange-400", original: "High" },
                      { level: "Should stop", color: "text-red-400", original: "Critical" },
                    ].map(r => (
                      <div key={r.level} className="text-xs flex items-center gap-1.5" data-testid={`risk-level-${r.original.toLowerCase()}`}>
                        <span className={`w-2 h-2 rounded-full ${r.color.replace('text-', 'bg-')}`} />
                        <span className={`font-semibold ${r.color}`}>{r.level}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="space-y-3" data-testid="explainer-detection-classes">
                <div className="flex items-center gap-2">
                  <FlaskConical className="w-4 h-4 text-cyan-400" />
                  <h4 className="text-sm font-semibold text-white/90">Types of patterns</h4>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                  {Object.entries(CLASS_LABELS).map(([code, label]) => (
                    <div key={code} className="rounded-lg p-2.5 bg-white/[0.02]" data-testid={`detection-class-${code.toLowerCase()}`}>
                      <div className="flex items-center gap-1.5 mb-1">
                        <Badge variant="outline" className={`text-[10px] px-1.5 py-0 ${getClassColor(code)}`}>{label}</Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-snug">{CLASS_DESCRIPTIONS[code]}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3" data-testid="explainer-ecs">
                <div className="flex items-center gap-2">
                  <Gauge className="w-4 h-4 text-blue-400" />
                  <h4 className="text-sm font-semibold text-white/90">How confident are we?</h4>
                </div>
                <p className="text-xs text-muted-foreground">Each pattern gets a confidence rating based on how often it appears and how consistent it is:</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { tier: "Strong signal", desc: "This pattern is well-established and consistent", color: "text-green-400", bgColor: "bg-green-500/10 border-green-500/20" },
                    { tier: "Growing pattern", desc: "Shows up regularly but still developing", color: "text-blue-400", bgColor: "bg-blue-500/10 border-blue-500/20" },
                    { tier: "Too early to tell", desc: "Just appeared, needs more time to evaluate", color: "text-zinc-400", bgColor: "bg-zinc-500/10 border-zinc-500/20" },
                  ].map(d => (
                    <div key={d.tier} className={`rounded-lg border p-2.5 ${d.bgColor}`}>
                      <span className={`text-xs font-semibold ${d.color}`}>{d.tier}</span>
                      <p className="text-[11px] text-muted-foreground/60 leading-snug mt-1">{d.desc}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3" data-testid="explainer-lifecycle">
                <div className="flex items-center gap-2">
                  <GitMerge className="w-4 h-4 text-green-400" />
                  <h4 className="text-sm font-semibold text-white/90">What happens to each pattern?</h4>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { stage: "Just noticed", internal: "Observed", desc: "We just spotted this behavior for the first time", color: "border-slate-500/30 text-slate-300" },
                    { stage: "Looks real", internal: "Candidate", desc: "It's happened enough times that it seems intentional", color: "border-amber-500/30 text-amber-300" },
                    { stage: "Confirmed", internal: "Stabilized", desc: "It's consistent and reproducible. This is a real pattern.", color: "border-blue-500/30 text-blue-300" },
                    { stage: "Keeping this", internal: "Approved", desc: "You've reviewed it and decided to keep it running", color: "border-green-500/30 text-green-300" },
                    { stage: "Dismissed", internal: "Rejected", desc: "You've reviewed it and decided it's not useful", color: "border-red-500/30 text-red-300" },
                    { stage: "Stopped", internal: "Contained", desc: "This pattern has been actively prevented from running", color: "border-orange-500/30 text-orange-300" },
                  ].map((s, i) => (
                    <Fragment key={s.stage}>
                      {i > 0 && i <= 3 && <ArrowRight className="w-3 h-3 text-muted-foreground/40" />}
                      {i === 4 && <span className="text-muted-foreground/40 text-xs mx-1">or</span>}
                      {i === 5 && <span className="text-muted-foreground/40 text-xs mx-1">or</span>}
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Badge variant="outline" className={`text-xs cursor-default ${s.color}`} data-testid={`lifecycle-stage-${s.internal.toLowerCase()}`}>{s.stage}</Badge>
                          </TooltipTrigger>
                          <TooltipContent side="bottom" className="text-xs">{s.desc}</TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </Fragment>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground/60">Patterns start as "Just noticed," grow into "Looks real," then get "Confirmed." After that, you decide: keep this behavior, stop this behavior, or keep watching.</p>
              </div>

            </div>
          </CollapsibleContent>
        </div>
      </Collapsible>

      {/* ── OVERVIEW CARD ── */}
      <div className="rounded-xl p-4" data-testid="section-emergence-stats">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {(() => {
            const needsDecision = nonSeeds.filter(ef => ["Observed","Candidate"].includes(ef.approvalStatus)).length;
            const avgEcs = stats?.avgEcs ?? 0;
            const healthLabel = (stats?.highRiskCount ?? 0) === 0 ? "Healthy" : (stats?.highRiskCount ?? 0) <= 2 ? "Mostly good" : "Needs review";
            const healthColor = (stats?.highRiskCount ?? 0) === 0 ? "text-green-400" : (stats?.highRiskCount ?? 0) <= 2 ? "text-yellow-400" : "text-red-400";
            const confidenceTier = getConfidenceTier(avgEcs);

            const statCards: { label: string; value: string; testid: string; icon: JSX.Element; gradient: string; subtext: string; valueColor?: string }[] = [
              { label: "Patterns found", value: String(stats?.total ?? 0), testid: "stat-total-ef-count", icon: <Layers className="h-4 w-4" />, gradient: "from-violet-500/10 to-transparent", subtext: `${nonSeeds.length} active` },
              { label: "Need your attention", value: String(needsDecision), testid: "stat-needs-decision", icon: <AlertCircle className="h-4 w-4 text-amber-500" />, gradient: "from-amber-500/10 to-transparent", subtext: needsDecision === 0 ? "All clear" : "Waiting for your decision" },
              { label: "System health", value: healthLabel, testid: "stat-system-health", icon: <Shield className="h-4 w-4 text-green-500" />, gradient: "from-green-500/10 to-transparent", subtext: `${stats?.highRiskCount ?? 0} risky pattern${(stats?.highRiskCount ?? 0) !== 1 ? "s" : ""}`, valueColor: healthColor },
              { label: "Overall confidence", value: confidenceTier.label, testid: "stat-avg-confidence", icon: <BarChart2 className="h-4 w-4 text-blue-400" />, gradient: "from-blue-500/10 to-transparent", subtext: `Based on ${stats?.total ?? 0} patterns`, valueColor: confidenceTier.color },
            ];
            return statCards.map(stat => (
              <div key={stat.testid} className={`rounded-xl p-3 bg-card hover-elevate transition-all`}>
                <div className="flex items-center justify-between text-muted-foreground mb-1">{stat.icon}<span className="text-xs uppercase tracking-wider">{stat.label}</span></div>
                <div className={`text-lg font-bold truncate ${stat.valueColor ?? ''}`} data-testid={stat.testid}>{stat.value}</div>
                <div className="text-xs text-muted-foreground/60 mt-0.5">{stat.subtext}</div>
              </div>
            ));
          })()}
        </div>
      </div>

      {/* ── DISCOVERY PIPELINE HEALTH ── */}
      <Collapsible open={isHealthPanelOpen} onOpenChange={setIsHealthPanelOpen} className="rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="w-8 h-8 rounded-lg bg-yellow-500/10 border border-yellow-500/20 flex items-center justify-center">
              <Zap className="w-4 h-4 text-yellow-500" />
            </div>
            <span className="text-sm font-bold tracking-tight">DISCOVERY PIPELINE</span>
            {diagnostics && getPipelineStatusBadge(diagnostics.pipelineHealthChecks)}
            <span className="text-xs text-muted-foreground">{diagnostics?.totalCompletedSessions ?? 0} sessions</span>
          </div>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-white" data-testid="button-toggle-health-panel">
              {isHealthPanelOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </Button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <div className="p-5 flex flex-col gap-6">
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-mono font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-2"><LayoutGrid className="w-3.5 h-3.5" /> Diagnostic Events (D1–D6)</h3>
                {diagnostics?.healthStatus === "unverified" && (
                  <span className="text-xs text-orange-500 font-bold animate-pulse flex items-center gap-1" data-testid="text-diagnostic-warning">
                    <AlertTriangle className="w-3 h-3" /> No events after 10+ runs
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
                {diagnostics?.events.map(ev => (
                  <div key={ev.id} className="rounded-lg border border bg-card/60 p-3 flex flex-col gap-2 hover:border transition-colors" data-testid={`card-diagnostic-${ev.id}`}>
                    <div className="flex items-start justify-between">
                      <span className="text-xs font-mono text-muted-foreground font-bold">{ev.id}</span>
                      {ev.detected ? (
                        <div className="w-5 h-5 rounded-full bg-green-500/15 flex items-center justify-center">
                          <CheckCircle2 className="w-3 h-3 text-green-500" />
                        </div>
                      ) : (
                        <div className="w-5 h-5 rounded-full border border-dashed border flex items-center justify-center">
                          <div className="w-1.5 h-1.5 rounded-full bg-white/10" />
                        </div>
                      )}
                    </div>
                    <p className="text-xs font-semibold leading-tight text-foreground/80">{ev.name}</p>
                    <div className="flex flex-wrap gap-0.5">
                      {ev.modules.map(m => <span key={m} className="text-xs font-mono text-muted-foreground bg-card/50 rounded px-1 py-0.5">{m}</span>)}
                    </div>
                    <p className="text-xs text-muted-foreground leading-snug mt-auto">{ev.meaning}</p>
                    <div className="text-xs font-mono text-muted-foreground flex justify-between pt-1 border-t border">
                      <span>{ev.efId ?? "-"}</span>
                      <span>×{ev.recurrenceCount}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest flex items-center gap-2"><Shield className="w-3.5 h-3.5" /> Health Checks (HC1–HC5)</h3>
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
                        <span className="text-xs font-mono font-bold text-muted-foreground">{check.id}</span>
                        {statusConfig.icon}
                      </div>
                      <p className="text-xs text-foreground/75 leading-snug">{check.description}</p>
                      <p className="text-xs font-mono text-muted-foreground italic">{check.detail}</p>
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
        <TabsList className="bg-card/60 border border h-10">
          {CONSOLIDATED_TABS.map(tab => (
            <TabsTrigger key={tab.value} value={tab.value} className="text-xs h-8 px-4 gap-1.5" data-testid={`tab-${tab.value}`}>
              <tab.icon className="w-3.5 h-3.5" />
              {tab.label}
              {tab.value === "decisions" && (() => {
                const count = nonSeeds.filter(ef => ["Observed","Candidate"].includes(ef.approvalStatus)).length;
                return count > 0 ? <Badge className="h-4 px-1.5 text-xs bg-amber-500/20 text-amber-400 border-amber-500/30 ml-1">{count}</Badge> : null;
              })()}
            </TabsTrigger>
          ))}
        </TabsList>


        {/* TAB: ACTIVITY FEED */}
        <TabsContent value="activity-feed" className="mt-4">
          <div className="space-y-6">
            <div className="rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border flex items-center gap-3 flex-wrap">
                <span className="text-sm font-semibold text-foreground/75">All Discovered Patterns</span>
                <div className="flex items-center gap-2 ml-auto flex-wrap">
                  <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="h-7 text-xs w-36 bg-card/60 border" data-testid="select-status-filter"><SelectValue placeholder="Status" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Stages</SelectItem>
                      {Object.entries(STATUS_LABELS).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Select value={classFilter} onValueChange={setClassFilter}>
                    <SelectTrigger className="h-7 text-xs w-36 bg-card/60 border" data-testid="select-class-filter"><SelectValue placeholder="Category" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Categories</SelectItem>
                      {Object.entries(CLASS_LABELS).map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="border hover:bg-transparent">
                      <TableHead className="text-xs text-muted-foreground w-8"></TableHead>
                      <TableHead className="text-xs text-muted-foreground">What it's doing</TableHead>
                      <TableHead className="text-xs text-muted-foreground">Category</TableHead>
                      <TableHead className="text-xs text-muted-foreground">Stage</TableHead>
                      <TableHead className="text-xs text-muted-foreground">Confidence</TableHead>
                      <TableHead className="text-xs text-muted-foreground">Risk</TableHead>
                      <TableHead className="text-xs text-muted-foreground text-right">Times seen</TableHead>
                      <TableHead className="text-xs text-muted-foreground">First noticed</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {isLoadingFunctions ? (
                      <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground text-sm py-8">Loading...</TableCell></TableRow>
                    ) : filteredMasterLog.length === 0 ? (
                      <TableRow><TableCell colSpan={8} className="text-center py-12">
                        <div className="flex flex-col items-center gap-2">
                          <FileText className="w-8 h-8 text-white/8" />
                          <p className="text-sm text-muted-foreground">No patterns match your filters.</p>
                        </div>
                      </TableCell></TableRow>
                    ) : filteredMasterLog.map(ef => (
                      <Fragment key={ef.efId}>
                        <TableRow className="cursor-pointer hover:bg-white/[0.03] border transition-colors" onClick={() => setExpandedEf(expandedEf === ef.efId ? null : ef.efId)} data-testid={`row-ef-${ef.efId}`}>
                          <TableCell className="p-2 text-muted-foreground">{expandedEf === ef.efId ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}</TableCell>
                          <TableCell className="text-xs max-w-64 text-foreground/75">
                            <p className="font-medium">{ef.behaviorSummary.slice(0, 80)}{ef.behaviorSummary.length > 80 ? "…" : ""}</p>
                          </TableCell>
                          <TableCell><ClassBadge cls={ef.detectionClass} /></TableCell>
                          <TableCell><StatusBadge status={ef.approvalStatus} /></TableCell>
                          <TableCell><ConfidenceBadge ecs={ef.emergenceConfidenceScore} /></TableCell>
                          <TableCell>
                            <Badge variant="outline" className={`h-5 px-1.5 text-xs font-bold ${getRiskColor(ef.riskClassification)}`}>{RISK_LABELS[ef.riskClassification] ?? ef.riskClassification}</Badge>
                          </TableCell>
                          <TableCell className="text-xs text-right font-mono text-muted-foreground">{ef.recurrenceCount}</TableCell>
                          <TableCell className="text-xs text-muted-foreground">{formatDate(ef.createdAt)}</TableCell>
                        </TableRow>
                        {expandedEf === ef.efId && (
                          <TableRow key={`${ef.efId}-detail`} className="border">
                            <TableCell colSpan={8} className="p-0">
                              <div className="bg-gradient-to-b from-black/40 to-black/20 border-t border-amber-500/10 p-5">
                                <div className="bg-card/60 rounded-lg p-4 border border mb-4">
                                  <span className="text-xs text-muted-foreground uppercase block mb-1.5">What the system started doing</span>
                                  <p className="text-sm text-foreground/80 leading-relaxed">{ef.behaviorSummary}</p>
                                </div>
                                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                                  {[
                                    ["Pattern ID", ef.efId], ["Category", CLASS_LABELS[ef.detectionClass] ?? ef.detectionClass], ["Stage", STATUS_LABELS[ef.approvalStatus] ?? ef.approvalStatus], ["Risk level", RISK_LABELS[ef.riskClassification] ?? ef.riskClassification],
                                    ["Times seen", ef.recurrenceCount], ["Confidence", getConfidenceTier(ef.emergenceConfidenceScore).label], ["Module", ef.candidateModuleName ?? "-"], ["Seed Match", ef.seedMatch ?? "-"],
                                  ].map(([label, val]) => (
                                    <div key={String(label)} className="bg-card/60 rounded-lg p-2.5 border border">
                                      <span className="text-xs text-muted-foreground block">{label}</span>
                                      <span className="text-xs font-semibold text-foreground/70">{String(val)}</span>
                                    </div>
                                  ))}
                                </div>
                                <div className="space-y-3">
                                  {ef.inputPattern && (
                                    <div className="bg-card/60 rounded-lg p-3 border border">
                                      <span className="text-xs text-muted-foreground block mb-1">What triggers it</span>
                                      <p className="text-xs text-foreground/75">{ef.inputPattern}</p>
                                    </div>
                                  )}
                                  {ef.outputImpact && (
                                    <div className="bg-card/60 rounded-lg p-3 border border">
                                      <span className="text-xs text-muted-foreground block mb-1">What it affects</span>
                                      <p className="text-xs text-foreground/75">{ef.outputImpact}</p>
                                    </div>
                                  )}
                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                    <div className="bg-card/60 rounded-lg p-3 border border">
                                      <span className="text-xs text-muted-foreground block mb-1.5">Where it appears</span>
                                      <div className="flex flex-wrap gap-1">{(ef.observedPhases as string[]).map(p => <Badge key={p} variant="outline" className="h-4 px-1 text-xs border">{p}</Badge>)}</div>
                                    </div>
                                    <div className="bg-card/60 rounded-lg p-3 border border">
                                      <span className="text-xs text-muted-foreground block mb-1.5">Parts involved</span>
                                      <div className="flex flex-wrap gap-1">{(ef.modulesInvolved as string[]).map(m => <Badge key={m} variant="outline" className="h-4 px-1 text-xs border">{m}</Badge>)}</div>
                                    </div>
                                    <div className="bg-card/60 rounded-lg p-3 border border">
                                      <span className="text-xs text-muted-foreground block mb-1.5">Trigger conditions</span>
                                      <div className="flex flex-wrap gap-1">{(ef.triggerConditions as string[]).map(t => <Badge key={t} variant="outline" className="h-4 px-1 text-xs border">{t}</Badge>)}</div>
                                    </div>
                                  </div>
                                  {!!ef.confidenceBreakdown && (
                                    <div className="bg-card/60 rounded-lg p-3 border border">
                                      <span className="text-xs text-muted-foreground block mb-2">Confidence breakdown</span>
                                      <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
                                        {Object.entries(ef.confidenceBreakdown as Record<string, number>).map(([dim, val]) => (
                                          <div key={dim} className="flex flex-col gap-1">
                                            <span className="text-xs text-muted-foreground capitalize">{dim.replace(/([A-Z])/g, ' $1')}</span>
                                            <Progress value={(val / 20) * 100} className="h-1" />
                                            <span className="text-xs font-mono font-bold text-muted-foreground">{val}/20</span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  )}
                                  {ef.notes && (
                                    <div className="bg-card/60 rounded-lg p-3 border border">
                                      <span className="text-xs text-muted-foreground block mb-1">Notes</span>
                                      <p className="text-xs text-foreground/75 italic">{ef.notes}</p>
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

            <div className="rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border">
                <span className="text-sm font-semibold text-foreground/75">Discovery Timeline</span>
                <p className="text-xs text-muted-foreground mt-0.5">When each pattern was first noticed, oldest to newest</p>
              </div>
              <div className="p-5">
                {nonSeeds.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 gap-2">
                    <Clock className="w-8 h-8 text-white/8" />
                    <p className="text-sm text-muted-foreground">No patterns discovered yet.</p>
                  </div>
                ) : (
                  <div className="relative flex flex-col gap-0">
                    <div className="absolute left-5 top-0 bottom-0 w-px bg-gradient-to-b from-amber-500/30 via-white/10 to-transparent" />
                    {[...nonSeeds].sort((a, b) => new Date(a.createdAt!).getTime() - new Date(b.createdAt!).getTime()).map((ef, i) => (
                      <div key={ef.efId} className="flex gap-4 items-start pb-5 last:pb-0 relative" data-testid={`timeline-item-${ef.efId}`}>
                        <div className="w-10 h-10 rounded-full bg-[#0a0f16] border-2 border-amber-500/30 flex items-center justify-center shrink-0 z-10 text-xs font-mono text-amber-400/70 font-bold">{i + 1}</div>
                        <div className="flex-1 bg-card/60 border border rounded-lg p-3.5 hover:border transition-colors">
                          <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                            <div className="flex items-center gap-2">
                              <ClassBadge cls={ef.detectionClass} />
                              <StatusBadge status={ef.approvalStatus} />
                            </div>
                            <span className="text-xs text-muted-foreground">{formatDate(ef.createdAt)}</span>
                          </div>
                          <p className="text-xs text-foreground/75 mb-2">{ef.behaviorSummary}</p>
                          <div className="flex items-center gap-2">
                            <ConfidenceBadge ecs={ef.emergenceConfidenceScore} />
                            <Badge variant="outline" className={`h-5 px-1.5 text-xs ${getRiskColor(ef.riskClassification)}`}>{RISK_LABELS[ef.riskClassification] ?? ef.riskClassification}</Badge>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </TabsContent>

        {/* TAB: PATTERNS */}
        <TabsContent value="patterns" className="mt-4">
          <div className="space-y-4">
            <div className="flex items-center gap-2 flex-wrap">
              {[
                { value: "all-patterns", label: "All Patterns", icon: Layers },
                { value: "relationships", label: "Relationships", icon: Network },
                { value: "confidence", label: "Confidence Details", icon: BarChart2 },
                { value: "expected", label: "Expected Patterns", icon: Database },
                { value: "analysis", label: "Analysis", icon: Eye },
              ].map(section => (
                <Button
                  key={section.value}
                  variant={patternsSection === section.value ? "secondary" : "ghost"}
                  size="sm"
                  className="h-8 text-xs gap-1.5 border border"
                  onClick={() => setPatternsSection(section.value)}
                  data-testid={`button-patterns-section-${section.value}`}
                >
                  <section.icon className="w-3.5 h-3.5" />
                  {section.label}
                </Button>
              ))}
            </div>

            {patternsSection === "all-patterns" && (
              <div className="rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border">
                  <span className="text-sm font-semibold text-foreground/75">Pattern Catalog</span>
                  <p className="text-xs text-muted-foreground mt-0.5">All confirmed and candidate patterns. Advance them through review stages.</p>
                </div>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="border hover:bg-transparent">
                        <TableHead className="text-xs text-muted-foreground">What it's doing</TableHead>
                        <TableHead className="text-xs text-muted-foreground">Stage</TableHead>
                        <TableHead className="text-xs text-muted-foreground">Confidence</TableHead>
                        <TableHead className="text-xs text-muted-foreground text-right">Times seen</TableHead>
                        <TableHead className="text-xs text-muted-foreground">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {nonSeeds.filter(ef => ["Candidate","Stabilized","Approved"].includes(ef.approvalStatus)).length === 0 ? (
                        <TableRow><TableCell colSpan={5} className="text-center py-12">
                          <div className="flex flex-col items-center gap-2">
                            <Archive className="w-8 h-8 text-white/8" />
                            <p className="text-sm text-muted-foreground">No confirmed patterns yet.</p>
                            <p className="text-xs text-muted-foreground">Patterns move here once they've been seen multiple times.</p>
                          </div>
                        </TableCell></TableRow>
                      ) : nonSeeds.filter(ef => ["Candidate","Stabilized","Approved"].includes(ef.approvalStatus)).map(ef => {
                        const canPromote = ef.recurrenceCount >= 3 && ef.emergenceConfidenceScore >= 60 && ef.approvalStatus !== "Contained";
                        const nextStatus = ef.approvalStatus === "Candidate" ? "Stabilized" : ef.approvalStatus === "Stabilized" ? "Approved" : null;
                        const nextLabel = nextStatus === "Stabilized" ? "Confirm pattern" : nextStatus === "Approved" ? "Keep this behavior" : null;
                        return (
                          <TableRow key={ef.efId} className="border hover:bg-white/[0.03]" data-testid={`row-candidate-${ef.efId}`}>
                            <TableCell>
                              <p className="text-xs text-foreground/75 max-w-64">{ef.behaviorSummary.slice(0, 80)}{ef.behaviorSummary.length > 80 ? "…" : ""}</p>
                              <p className="text-xs text-muted-foreground/60 mt-0.5">{ef.candidateModuleName ?? ""}</p>
                            </TableCell>
                            <TableCell><StatusBadge status={ef.approvalStatus} /></TableCell>
                            <TableCell><ConfidenceBadge ecs={ef.emergenceConfidenceScore} /></TableCell>
                            <TableCell className="text-right text-xs text-muted-foreground">{ef.recurrenceCount}</TableCell>
                            <TableCell>
                              {nextLabel && (
                                <TooltipProvider>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span>
                                        <Button size="sm" variant="outline" className="h-7 text-xs gap-1 border" disabled={!canPromote || promoteMutation.isPending} onClick={() => promoteMutation.mutate(ef.efId)} data-testid={`button-promote-${ef.efId}`}>
                                          <TrendingUp className="w-3 h-3" /> {nextLabel}
                                        </Button>
                                      </span>
                                    </TooltipTrigger>
                                    {!canPromote && (
                                      <TooltipContent>
                                        {ef.recurrenceCount < 3 ? `Needs to be seen ${3 - ef.recurrenceCount} more time${3 - ef.recurrenceCount !== 1 ? "s" : ""}` : "Confidence too low, needs to grow stronger first"}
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
            )}

            {patternsSection === "relationships" && (
              <div className="rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border">
                  <span className="text-sm font-semibold text-foreground/75">Pattern Relationships</span>
                  <p className="text-xs text-muted-foreground mt-0.5">How patterns connect to each other. Click a node to see details.</p>
                </div>
                <div className="p-4">
                  <GraphTab />
                </div>
              </div>
            )}

            {patternsSection === "confidence" && (
              <div className="rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border">
                  <span className="text-sm font-semibold text-foreground/75">Confidence Details</span>
                  <p className="text-xs text-muted-foreground mt-0.5">How confident we are about each pattern, broken down by factor. Strongest patterns first.</p>
                </div>
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="border hover:bg-transparent">
                        <TableHead className="text-xs text-muted-foreground">Pattern</TableHead>
                        <TableHead className="text-xs text-muted-foreground">Overall</TableHead>
                        <TableHead className="text-xs text-muted-foreground text-right">Stability</TableHead>
                        <TableHead className="text-xs text-muted-foreground text-right">Reproducible</TableHead>
                        <TableHead className="text-xs text-muted-foreground text-right">Cross-session</TableHead>
                        <TableHead className="text-xs text-muted-foreground text-right">Cross-phase</TableHead>
                        <TableHead className="text-xs text-muted-foreground text-right">Cross-user</TableHead>
                        <TableHead className="text-xs text-muted-foreground text-right">Impact</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {[...nonSeeds].sort((a, b) => b.emergenceConfidenceScore - a.emergenceConfidenceScore).map(ef => {
                        const bd = ef.confidenceBreakdown as Record<string, number> | null;
                        return (
                          <TableRow key={ef.efId} className="border hover:bg-white/[0.03]" data-testid={`row-ecs-${ef.efId}`}>
                            <TableCell>
                              <p className="text-xs text-foreground/75 max-w-48 truncate">{ef.behaviorSummary.slice(0, 60)}</p>
                              <span className="text-xs text-muted-foreground/60 font-mono">{ef.efId}</span>
                            </TableCell>
                            <TableCell><ConfidenceBadge ecs={ef.emergenceConfidenceScore} /></TableCell>
                            <TableCell className="text-right text-xs text-muted-foreground">{bd?.symbolicStability ?? 0}</TableCell>
                            <TableCell className="text-right text-xs text-muted-foreground">{bd?.reproducibility ?? 0}</TableCell>
                            <TableCell className="text-right text-xs text-muted-foreground">{bd?.crossInvocation ?? 0}</TableCell>
                            <TableCell className="text-right text-xs text-muted-foreground">{bd?.crossPhase ?? 0}</TableCell>
                            <TableCell className="text-right text-xs text-muted-foreground">{bd?.crossUser ?? 0}</TableCell>
                            <TableCell className="text-right text-xs text-muted-foreground">{bd?.systemImpact ?? 0}</TableCell>
                          </TableRow>
                        );
                      })}
                      {nonSeeds.length === 0 && <TableRow><TableCell colSpan={8} className="text-center py-12">
                        <div className="flex flex-col items-center gap-2"><BarChart2 className="w-8 h-8 text-white/8" /><p className="text-sm text-muted-foreground">No pattern data yet.</p></div>
                      </TableCell></TableRow>}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}

            {patternsSection === "expected" && (() => {
              const matchedCount = Object.keys(SEED_META).filter(sid =>
                nonSeeds.some(ef => ef.seedMatch === sid)
              ).length;
              const hc1 = diagnostics?.pipelineHealthChecks.find(h => h.id === "HC1");

              return (
                <div className="flex flex-col gap-4">
                  <div className="rounded-xl p-4 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
                        <Database className="w-4 h-4 text-amber-400" />
                      </div>
                      <div>
                        <h2 className="text-sm font-semibold">7 Expected Patterns</h2>
                        <p className="text-xs text-muted-foreground">Patterns we predicted the system would develop</p>
                      </div>
                    </div>
                    <Badge className={`${matchedCount >= 5 ? 'bg-green-500/80' : matchedCount >= 2 ? 'bg-yellow-500/80' : 'bg-red-500/80'} text-xs`}>
                      {matchedCount} / 7 Found
                    </Badge>
                  </div>
                  {hc1 && hc1.status !== "ok" && (
                    <div className="p-3 border border-amber-500/20 bg-amber-500/5 rounded-lg text-xs text-amber-300/70 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" /> Some expected patterns haven't appeared yet after many sessions.
                    </div>
                  )}
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {Object.entries(SEED_META).map(([seedId, meta]) => {
                      const matchedEf = nonSeeds.find(ef => ef.seedMatch === seedId);
                      return (
                        <div key={seedId} className="rounded-xl p-4 flex flex-col gap-3 hover:border-white/15 transition-colors" data-testid={`card-seed-${seedId.replace("EF-SEED.", "")}`}>
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-mono text-amber-400">{seedId}</span>
                            <div className="flex gap-1">
                              <StatusBadge status={meta.status} />
                              <Badge variant="outline" className={`h-5 px-1.5 text-xs ${getRiskColor(meta.risk)}`}>{RISK_LABELS[meta.risk] ?? meta.risk}</Badge>
                            </div>
                          </div>
                          <p className="text-sm font-semibold text-foreground/80">{meta.name}</p>
                          <p className="text-xs text-muted-foreground leading-snug">{meta.meaning}</p>
                          <div className="border-t border pt-3">
                            {matchedEf ? (
                              <div className="flex flex-col gap-1">
                                <div className="flex items-center gap-1.5">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
                                  <span className="text-xs font-bold text-green-400">Found!</span>
                                  <span className="text-xs font-mono text-amber-400/70">{matchedEf.efId}</span>
                                </div>
                                <div className="text-xs text-muted-foreground flex gap-3">
                                  <span>Seen {matchedEf.recurrenceCount} times</span>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <div className="w-3.5 h-3.5 rounded-full border-2 border-dashed border shrink-0" />
                                <span className="text-xs text-muted-foreground italic">Not yet detected</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <p className="text-xs text-muted-foreground text-center" data-testid="text-seed-summary">
                    {matchedCount} of 7 expected patterns found. {matchedCount >= 5 ? "Detection is working well." : "The system may need more time to develop these patterns."}
                  </p>
                </div>
              );
            })()}

            {patternsSection === "analysis" && <PerspectiveDiagnosticsTab />}
          </div>
        </TabsContent>

        {/* TAB: DECISIONS */}
        <TabsContent value="decisions" className="mt-4">
          <div className="space-y-6">
            <div className="rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border">
                <span className="text-sm font-semibold text-foreground/75">Waiting for your decision</span>
                <p className="text-xs text-muted-foreground mt-0.5">These patterns need you to decide: keep them, stop them, or keep watching</p>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="border hover:bg-transparent">
                      <TableHead className="text-xs text-muted-foreground">What it's doing</TableHead>
                      <TableHead className="text-xs text-muted-foreground">Category</TableHead>
                      <TableHead className="text-xs text-muted-foreground">Stage</TableHead>
                      <TableHead className="text-xs text-muted-foreground">Risk</TableHead>
                      <TableHead className="text-xs text-muted-foreground">Confidence</TableHead>
                      <TableHead className="text-xs text-muted-foreground text-right">Times seen</TableHead>
                      <TableHead className="text-xs text-muted-foreground">Your decision</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {nonSeeds.filter(ef => ["Observed","Candidate"].includes(ef.approvalStatus)).length === 0 ? (
                      <TableRow><TableCell colSpan={7} className="text-center py-12">
                        <div className="flex flex-col items-center gap-2"><CheckCircle2 className="w-8 h-8 text-white/8" /><p className="text-sm text-muted-foreground">All caught up. No decisions needed right now.</p></div>
                      </TableCell></TableRow>
                    ) : nonSeeds.filter(ef => ["Observed","Candidate"].includes(ef.approvalStatus)).map(ef => {
                      const canApprove = ef.recurrenceCount >= 3 && ef.emergenceConfidenceScore >= 60;
                      return (
                        <TableRow key={ef.efId} className="border hover:bg-white/[0.03]" data-testid={`row-approval-${ef.efId}`}>
                          <TableCell>
                            <p className="text-xs text-foreground/75 max-w-48">{ef.behaviorSummary.slice(0, 80)}{ef.behaviorSummary.length > 80 ? "…" : ""}</p>
                          </TableCell>
                          <TableCell><ClassBadge cls={ef.detectionClass} /></TableCell>
                          <TableCell><StatusBadge status={ef.approvalStatus} /></TableCell>
                          <TableCell><Badge variant="outline" className={`h-5 px-1.5 text-xs font-bold ${getRiskColor(ef.riskClassification)}`}>{RISK_LABELS[ef.riskClassification] ?? ef.riskClassification}</Badge></TableCell>
                          <TableCell><ConfidenceBadge ecs={ef.emergenceConfidenceScore} /></TableCell>
                          <TableCell className="text-right text-xs text-muted-foreground">{ef.recurrenceCount}</TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1.5">
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span><Button size="sm" variant="outline" className="h-6 text-xs gap-1 text-green-400 border-green-500/20 hover:bg-green-500/10" disabled={!canApprove || updateStatusMutation.isPending} onClick={() => updateStatusMutation.mutate({ efId: ef.efId, status: "Approved" })} data-testid={`button-approve-${ef.efId}`} title="Accept this pattern as a permanent behavior"><CheckCircle2 className="w-2.5 h-2.5" /> Keep this behavior</Button></span>
                                  </TooltipTrigger>
                                  <TooltipContent className="text-xs max-w-48">{canApprove ? "This pattern will continue running as part of the system" : ef.recurrenceCount < 3 ? "Needs to be seen more times before you can decide" : "Confidence is too low to make a decision yet"}</TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                              <AlertDialog>
                                <AlertDialogTrigger asChild>
                                  <Button size="sm" variant="outline" className="h-6 text-xs gap-1 text-orange-400 border-orange-500/20 hover:bg-orange-500/10" data-testid={`button-contain-${ef.efId}`} title="Block this pattern from running"><Lock className="w-2.5 h-2.5" /> Stop this behavior</Button>
                                </AlertDialogTrigger>
                                <AlertDialogContent>
                                  <AlertDialogHeader><AlertDialogTitle>Stop this behavior?</AlertDialogTitle><AlertDialogDescription>This will prevent the pattern from running. It will still be logged so you can review it later, but it won't affect the system anymore.</AlertDialogDescription></AlertDialogHeader>
                                  <AlertDialogFooter><AlertDialogCancel data-testid={`button-cancel-contain-${ef.efId}`}>Cancel</AlertDialogCancel><AlertDialogAction className="bg-orange-600 hover:bg-orange-700" data-testid={`button-confirm-contain-${ef.efId}`} onClick={() => updateStatusMutation.mutate({ efId: ef.efId, status: "Contained" })}>Yes, stop it</AlertDialogAction></AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                              <TooltipProvider>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button size="sm" variant="outline" className="h-6 text-xs gap-1 text-zinc-400 border-zinc-500/20 hover:bg-zinc-500/10" data-testid={`button-reject-${ef.efId}`} onClick={() => toast({ title: "Still watching", description: `"${ef.efId}" stays in its current stage. You can revisit anytime.` })}><Eye className="w-2.5 h-2.5" /> Keep watching</Button>
                                  </TooltipTrigger>
                                  <TooltipContent className="text-xs max-w-48">Not ready to decide. This pattern stays where it is and the system continues monitoring it.</TooltipContent>
                                </Tooltip>
                              </TooltipProvider>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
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
                <div className="rounded-xl p-4 flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
                      <Database className="w-4 h-4 text-amber-400" />
                    </div>
                    <div>
                      <h2 className="text-sm font-mono font-bold">7 Expected Emergent Patterns</h2>
                      <p className="text-sm text-muted-foreground">Seed pattern detection coverage</p>
                    </div>
                  </div>
                  <Badge className={`${matchedCount >= 5 ? 'bg-green-500/80' : matchedCount >= 2 ? 'bg-yellow-500/80' : 'bg-red-500/80'} text-xs font-mono`}>
                    {matchedCount} / 7 Detected
                  </Badge>
                </div>
                {hc1 && hc1.status !== "ok" && (
                  <div className="p-3 border border-amber-500/20 bg-amber-500/5 rounded-lg text-xs text-amber-300/70 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> Warning: seeded emergence patterns not detected after 10+ runs.
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {Object.entries(SEED_META).map(([seedId, meta]) => {
                    const matchedEf = nonSeeds.find(ef => ef.seedMatch === seedId);
                    return (
                      <div key={seedId} className="rounded-xl p-4 flex flex-col gap-3 hover:border-white/15 transition-colors" data-testid={`card-seed-${seedId.replace("EF-SEED.", "")}`}>
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-mono font-bold text-amber-400">{seedId}</span>
                          <div className="flex gap-1">
                            <Badge variant="outline" className={`h-4 px-1 text-xs ${getStatusColor(meta.status)}`}>{meta.status}</Badge>
                            <Badge variant="outline" className={`h-4 px-1 text-xs ${getRiskColor(meta.risk)}`}>{meta.risk}</Badge>
                          </div>
                        </div>
                        <p className="text-sm font-semibold text-foreground/80">{meta.name}</p>
                        <div className="flex flex-wrap gap-1">
                          {meta.modules.map(m => <span key={m} className="text-xs font-mono text-muted-foreground bg-card/50 rounded px-1.5 py-0.5">{m}</span>)}
                        </div>
                        <p className="text-xs text-muted-foreground leading-snug">{meta.meaning}</p>
                        <div className="border-t border pt-3">
                          {matchedEf ? (
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
                                <span className="text-xs font-bold text-green-400">Matched</span>
                                <span className="text-xs font-mono text-amber-400/70">{matchedEf.efId}</span>
                              </div>
                              <div className="text-xs text-muted-foreground font-mono flex gap-3">
                                <span>×{matchedEf.recurrenceCount}</span>
                                {matchedEf.firstSeenSessionId && <span>Session #{matchedEf.firstSeenSessionId}</span>}
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <div className="w-3.5 h-3.5 rounded-full border-2 border-dashed border shrink-0" />
                              <span className="text-xs text-muted-foreground italic">Not Yet Detected</span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <p className="text-xs text-muted-foreground text-center" data-testid="text-seed-summary">
                  {matchedCount} of 7 seed patterns matched. Pipeline is {matchedCount >= 5 ? "functioning normally" : "needs verification"}.
                </p>
              </div>
            );
          })()}

            <div className="rounded-xl overflow-hidden">
              <div className="p-3 border-b border flex items-center gap-2 bg-orange-500/5">
                <AlertTriangle className="w-4 h-4 text-orange-500 shrink-0" />
                <span className="text-sm font-semibold text-foreground/75">Stopped Patterns</span>
                <span className="text-xs text-muted-foreground/60 ml-2">These patterns have been stopped and can't affect the system</span>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="border hover:bg-transparent">
                      <TableHead className="text-xs text-muted-foreground">Pattern ID</TableHead>
                      <TableHead className="text-xs text-muted-foreground">Category</TableHead>
                      <TableHead className="text-xs text-muted-foreground">Risk level</TableHead>
                      <TableHead className="text-xs text-muted-foreground">Stopped on</TableHead>
                      <TableHead className="text-xs text-muted-foreground">Notes</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {nonSeeds.filter(ef => ef.approvalStatus === "Contained").length === 0 ? (
                      <TableRow><TableCell colSpan={5} className="text-center py-12">
                        <div className="flex flex-col items-center gap-2"><Lock className="w-8 h-8 text-white/8" /><p className="text-sm text-muted-foreground">No stopped patterns.</p></div>
                      </TableCell></TableRow>
                    ) : nonSeeds.filter(ef => ef.approvalStatus === "Contained").map(ef => (
                      <TableRow key={ef.efId} className="border hover:bg-white/[0.03]" data-testid={`row-contained-${ef.efId}`}>
                        <TableCell className="font-mono text-xs text-amber-400/80">{ef.efId}</TableCell>
                        <TableCell><ClassBadge cls={ef.detectionClass} /></TableCell>
                        <TableCell><Badge variant="outline" className={`h-5 px-1.5 text-xs font-bold ${getRiskColor(ef.riskClassification)}`}>{RISK_LABELS[ef.riskClassification] ?? ef.riskClassification}</Badge></TableCell>
                        <TableCell className="text-xs text-muted-foreground">{formatDate(ef.updatedAt)}</TableCell>
                        <TableCell className="text-xs text-muted-foreground italic">{ef.notes ?? "-"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
        </TabsContent>

        {/* TAB: STRESS TEST */}
        <TabsContent value="stress-test" className="mt-4">
          <div className="flex flex-col gap-4">
            <div className="rounded-xl overflow-hidden" data-testid="panel-test-mode-config">
              <div className="px-4 py-2.5 border-b border flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-sm font-semibold text-amber-400">Stress Test Mode</span>
              </div>
              <div className="p-4 text-xs bg-[#050810]">
                <p className="text-muted-foreground mb-2">Runs the AI through multiple interpretation scenarios to discover new patterns faster. This is a safe simulation. It won't affect live behavior.</p>
                <div className="flex flex-col gap-0.5">
                  {[["Testing","Active","text-green-400"],["Logging","Full detail","text-blue-400"],["Pattern Detection","On","text-green-400"],["Auto-Approve","Off (manual review required)","text-yellow-400"]].map(([k,v,color]) => (
                    <div key={k} className="flex gap-2">
                      <span className="text-muted-foreground w-48">{k}</span>
                      <span className={color as string}>{v}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {isRunning && latestStressRun?.runId && (
              <div className="rounded-xl overflow-hidden border-green-500/20" data-testid="panel-stress-run-active">
                <div className="px-4 py-2.5 border-b border-green-500/10 bg-green-500/5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                    <span className="text-xs font-bold text-green-400">TEST RUNNING</span>
                  </div>
                  <Button size="sm" variant="destructive" className="h-7 text-xs" onClick={() => stopStressMutation.mutate(latestStressRun.runId!)} disabled={stopStressMutation.isPending} data-testid="button-stop-stress-test">
                    <Square className="w-3 h-3 mr-1" /> Stop Test
                  </Button>
                </div>
                <div className="p-4 bg-[#050810]">
                  <div className="flex items-center gap-6 mb-4 text-xs">
                    <div>
                      <span className="text-muted-foreground block uppercase">Time</span>
                      <span className="text-green-400 font-bold font-mono" data-testid="stat-stress-elapsed">{String(stressElapsedSec).padStart(2,"0")}s / {stressMaxSec}s</span>
                    </div>
                    <div>
                      <span className="text-muted-foreground block uppercase">Patterns Found</span>
                      <span className="text-amber-400 font-bold font-mono" data-testid="stat-stress-ef-count">{latestStressRun.efCount ?? 0} / {stressConfig?.limits?.maxEfPerRun ?? 20}</span>
                    </div>
                    <div className="flex-1">
                      <span className="text-muted-foreground block uppercase mb-1">Progress</span>
                      <Progress value={Math.min((stressElapsedSec / stressMaxSec) * 100, 100)} className="h-1.5" />
                    </div>
                  </div>
                  <div className="flex flex-col gap-0.5 text-xs">
                    {BRANCH_DEFS.map((b, i) => {
                      const result = branchResults.find((r) => r.branchId === b.id);
                      const currentIdx = latestStressRun.currentBranchIndex ?? 0;
                      const isCompleted = !!result && result.status === "completed";
                      const isActive = !result && i === currentIdx;
                      return (
                        <div key={b.id} className={`flex items-center gap-3 py-1 px-2 rounded ${isActive ? 'bg-green-500/5' : ''}`} data-testid={`row-branch-status-${b.id.slice(-2)}`}>
                          <span className="w-5 text-muted-foreground text-right">{i+1}.</span>
                          <span className={`flex-1 ${isCompleted ? 'text-muted-foreground' : isActive ? 'text-foreground/70' : 'text-muted-foreground'}`} title={b.name}>{b.friendlyName}</span>
                          {isCompleted ? <span className="text-green-500 text-xs">Done</span> : isActive ? <span className="text-amber-400 text-xs animate-pulse">Running</span> : <span className="text-muted-foreground text-xs">Waiting</span>}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {hasRun && !isRunning && (
              <div className="rounded-xl p-4 flex items-center justify-between gap-4" data-testid="banner-stress-termination">
                <div className="flex flex-col gap-1">
                  {latestStressRun?.status === "completed" && <Badge className="bg-green-500/80 w-fit text-xs">Test Complete</Badge>}
                  {latestStressRun?.status === "terminated" && <Badge className="bg-orange-500/80 w-fit text-xs">Test Stopped Early</Badge>}
                  {latestStressRun?.status === "stopped" && <Badge variant="secondary" className="w-fit text-xs">Test Stopped</Badge>}
                  {latestStressRun?.terminationReason && (
                    <p className="text-xs text-muted-foreground">Reason: {latestStressRun.terminationReason}</p>
                  )}
                  <p className="text-xs text-muted-foreground">{branchResults.length} scenarios tested, {latestStressRun?.efCount ?? 0} patterns found</p>
                </div>
                <Button variant="outline" size="sm" className="h-7 text-xs border" onClick={() => { setStressInput(""); queryClient.setQueryData([api.admin.emergence.stressTestLatest.path], { runId: null }); }} data-testid="button-stress-run-again">
                  Run Again
                </Button>
              </div>
            )}

            {diagnosticReport && (
              <div className="rounded-xl overflow-hidden" data-testid="section-diagnostic-report">
                <div className="px-4 py-3 border-b border flex items-center justify-between">
                  <span className="text-sm font-semibold text-foreground/75">Test Results</span>
                  <Button size="sm" variant="outline" className="gap-2 h-7 text-xs border" onClick={downloadReport} data-testid="button-export-report">
                    <Download className="w-3 h-3" /> Export
                  </Button>
                </div>
                <div className="p-4">
                  <Accordion type="multiple" className="flex flex-col gap-1.5">
                    <AccordionItem value="s1" className="border border rounded-lg px-4 bg-card/40">
                      <AccordionTrigger className="text-xs py-3 text-muted-foreground hover:text-foreground/70">Patterns Discovered</AccordionTrigger>
                      <AccordionContent>
                        <Table>
                          <TableHeader><TableRow className="border"><TableHead className="text-xs text-muted-foreground">ID</TableHead><TableHead className="text-xs text-muted-foreground">Category</TableHead><TableHead className="text-xs text-muted-foreground">Confidence</TableHead><TableHead className="text-xs text-muted-foreground text-right">Times seen</TableHead><TableHead className="text-xs text-muted-foreground">Risk</TableHead><TableHead className="text-xs text-muted-foreground">What it does</TableHead></TableRow></TableHeader>
                          <TableBody>{(diagnosticReport.masterLog ?? []).map((row: DiagnosticReportRow) => <TableRow key={row.efId} className="border"><TableCell className="font-mono text-xs text-amber-400/80">{row.efId}</TableCell><TableCell><ClassBadge cls={row.detectionClass} /></TableCell><TableCell><ConfidenceBadge ecs={row.ecs} /></TableCell><TableCell className="text-right text-xs text-muted-foreground">{row.recurrenceCount}</TableCell><TableCell><Badge variant="outline" className={`h-5 px-1.5 text-xs ${getRiskColor(row.riskClassification)}`}>{RISK_LABELS[row.riskClassification] ?? row.riskClassification}</Badge></TableCell><TableCell className="text-xs truncate max-w-32 text-muted-foreground">{row.behaviorSummary}</TableCell></TableRow>)}</TableBody>
                        </Table>
                        {!diagnosticReport.masterLog?.length && <div className="flex flex-col items-center py-6 gap-2"><FileText className="w-6 h-6 text-white/8" /><p className="text-sm text-muted-foreground">No patterns found in this test.</p></div>}
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s2" className="border border rounded-lg px-4 bg-card/40">
                      <AccordionTrigger className="text-xs py-3 text-muted-foreground hover:text-foreground/70">Confidence Breakdown</AccordionTrigger>
                      <AccordionContent>
                        <Table>
                          <TableHeader><TableRow className="border"><TableHead className="text-xs text-muted-foreground">Pattern</TableHead><TableHead className="text-xs text-muted-foreground">Overall</TableHead><TableHead className="text-xs text-muted-foreground text-right">Stability</TableHead><TableHead className="text-xs text-muted-foreground text-right">Reproducible</TableHead><TableHead className="text-xs text-muted-foreground text-right">Cross-session</TableHead><TableHead className="text-xs text-muted-foreground text-right">Cross-phase</TableHead><TableHead className="text-xs text-muted-foreground text-right">Cross-user</TableHead><TableHead className="text-xs text-muted-foreground text-right">Impact</TableHead></TableRow></TableHeader>
                          <TableBody>{(diagnosticReport.confidenceTable ?? []).map((row: DiagnosticReportRow) => <TableRow key={row.efId} className="border"><TableCell className="font-mono text-xs text-amber-400/80">{row.efId}</TableCell><TableCell><ConfidenceBadge ecs={row.total ?? 0} /></TableCell><TableCell className="text-right text-xs text-muted-foreground">{row.symbolicStability ?? 0}</TableCell><TableCell className="text-right text-xs text-muted-foreground">{row.reproducibility ?? 0}</TableCell><TableCell className="text-right text-xs text-muted-foreground">{row.crossInvocation ?? 0}</TableCell><TableCell className="text-right text-xs text-muted-foreground">{row.crossPhase ?? 0}</TableCell><TableCell className="text-right text-xs text-muted-foreground">{row.crossUser ?? 0}</TableCell><TableCell className="text-right text-xs text-muted-foreground">{row.systemImpact ?? 0}</TableCell></TableRow>)}</TableBody>
                        </Table>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s3" className="border border rounded-lg px-4 bg-card/40">
                      <AccordionTrigger className="text-xs py-3 text-muted-foreground hover:text-foreground/70">Relationship Summary</AccordionTrigger>
                      <AccordionContent>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                          {diagnosticReport.graphSummary && Object.entries(diagnosticReport.graphSummary).map(([k,v]) => (
                            <div key={k} className="bg-card/60 rounded-lg p-2.5 border border">
                              <span className="text-xs text-muted-foreground block capitalize">{k.replace(/([A-Z])/g,' $1')}</span>
                              <span className="text-foreground/75 font-bold">{String(v)}</span>
                            </div>
                          ))}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s5" className="border border rounded-lg px-4 bg-card/40">
                      <AccordionTrigger className="text-xs py-3 text-muted-foreground hover:text-foreground/70">Safety Warnings</AccordionTrigger>
                      <AccordionContent>
                        {!diagnosticReport.containmentWarnings?.length ? <div className="flex flex-col items-center py-6 gap-2"><Shield className="w-6 h-6 text-white/8" /><p className="text-sm text-muted-foreground">No safety warnings. All clear.</p></div> : (
                          <Table><TableHeader><TableRow className="border"><TableHead className="text-xs text-muted-foreground">Pattern</TableHead><TableHead className="text-xs text-muted-foreground">Why it was flagged</TableHead><TableHead className="text-xs text-muted-foreground">Risk</TableHead></TableRow></TableHeader>
                          <TableBody>{diagnosticReport.containmentWarnings.map((row: DiagnosticReportRow) => <TableRow key={row.efId} className="border"><TableCell className="font-mono text-xs text-amber-400/80">{row.efId}</TableCell><TableCell className="text-xs text-muted-foreground">{row.triggerReason}</TableCell><TableCell><Badge variant="outline" className={`h-5 px-1.5 text-xs ${getRiskColor(row.riskClassification)}`}>{RISK_LABELS[row.riskClassification] ?? row.riskClassification}</Badge></TableCell></TableRow>)}</TableBody></Table>
                        )}
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s6" className="border border rounded-lg px-4 bg-card/40">
                      <AccordionTrigger className="text-xs py-3 text-muted-foreground hover:text-foreground/70">Recommended Actions</AccordionTrigger>
                      <AccordionContent>
                        {!diagnosticReport.approvalQueue?.length ? <div className="flex flex-col items-center py-6 gap-2"><ThumbsUp className="w-6 h-6 text-white/8" /><p className="text-sm text-muted-foreground">No patterns ready for action yet.</p></div> : (
                          <Table><TableHeader><TableRow className="border"><TableHead className="text-xs text-muted-foreground">Pattern</TableHead><TableHead className="text-xs text-muted-foreground">Suggested action</TableHead><TableHead className="text-xs text-muted-foreground">Confidence</TableHead><TableHead className="text-xs text-muted-foreground text-right">Times seen</TableHead></TableRow></TableHeader>
                          <TableBody>{diagnosticReport.approvalQueue.map((row: DiagnosticReportRow) => <TableRow key={row.efId} className="border"><TableCell className="font-mono text-xs text-amber-400/80">{row.efId}</TableCell><TableCell><StatusBadge status={row.suggestedNextStatus ?? "-"} /></TableCell><TableCell><ConfidenceBadge ecs={row.ecs} /></TableCell><TableCell className="text-right text-xs text-muted-foreground">{row.recurrenceCount}</TableCell></TableRow>)}</TableBody></Table>
                        )}
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s7" className="border border rounded-lg px-4 bg-card/40">
                      <AccordionTrigger className="text-xs py-3 text-muted-foreground hover:text-foreground/70">Expected Pattern Matches</AccordionTrigger>
                      <AccordionContent>
                        <p className="text-xs text-muted-foreground mb-3">{(diagnosticReport.seedMatchReport ?? []).filter((r: SeedMatchReportRow) => r.matchedEfId).length} / 7 expected patterns found</p>
                        <Table data-testid="table-seed-match-report">
                          <TableHeader><TableRow className="border"><TableHead className="text-xs text-muted-foreground">Seed</TableHead><TableHead className="text-xs text-muted-foreground">Name</TableHead><TableHead className="text-xs text-muted-foreground">Matched Pattern</TableHead><TableHead className="text-xs text-muted-foreground text-right">Match strength</TableHead></TableRow></TableHeader>
                          <TableBody>{(diagnosticReport.seedMatchReport ?? []).map((row: SeedMatchReportRow) => <TableRow key={row.seedId} className="border"><TableCell className="font-mono text-xs text-muted-foreground">{row.seedId}</TableCell><TableCell className="text-xs text-muted-foreground">{row.seedName}</TableCell><TableCell className="text-xs font-mono text-amber-400/80">{row.matchedEfId ?? <span className="text-muted-foreground/60 italic">Not found</span>}</TableCell><TableCell className="text-right text-xs text-muted-foreground">{row.moduleOverlap != null ? `${(row.moduleOverlap * 100).toFixed(0)}%` : "-"}</TableCell></TableRow>)}</TableBody>
                        </Table>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s8" className="border border rounded-lg px-4 bg-card/40">
                      <AccordionTrigger className="text-xs py-3 text-muted-foreground hover:text-foreground/70">System Health</AccordionTrigger>
                      <AccordionContent>
                        <div className="mb-3" data-testid="panel-health-summary">
                          {diagnosticReport.healthSummary?.pipelineStatus && (
                            <div className="mb-3">{getPipelineStatusBadge((diagnosticReport.healthSummary?.checks ?? []).map((c: HealthCheckRow) => ({ ...c, status: (c.status ?? "ok") as "ok" | "warning" | "critical" })))}</div>
                          )}
                          <div className="flex flex-col gap-1.5 text-xs">
                            {(diagnosticReport.healthSummary?.checks ?? []).map((check: HealthCheckRow) => (
                              <div key={check.id} className="flex items-center gap-3 py-1.5 px-3 rounded bg-card/60 border border">
                                <span className="flex-1 text-muted-foreground">{check.description}</span>
                                <span className="text-muted-foreground italic text-xs">{check.detail}</span>
                                {check.status === "ok" ? <span className="text-green-500">✓</span> : check.status === "warning" ? <span className="text-orange-500">⚠</span> : <span className="text-red-500">✗</span>}
                              </div>
                            ))}
                          </div>
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s9" className="border border rounded-lg px-4 bg-card/40">
                      <AccordionTrigger className="text-xs py-3 text-muted-foreground hover:text-foreground/70">Issues & Failures</AccordionTrigger>
                      <AccordionContent>
                        <div className="flex flex-col gap-3">
                          {diagnosticReport.failureMap?.branchFailures?.length ? (
                            <Table><TableHeader><TableRow className="border"><TableHead className="text-xs text-muted-foreground">Scenario</TableHead><TableHead className="text-xs text-muted-foreground">Status</TableHead><TableHead className="text-xs text-muted-foreground">Error</TableHead><TableHead className="text-xs text-muted-foreground text-right">Duration</TableHead></TableRow></TableHeader>
                            <TableBody>{diagnosticReport.failureMap.branchFailures.map((row: BranchResult) => <TableRow key={row.branchId} className="border"><TableCell className="text-xs text-muted-foreground">{BRANCH_DEFS.find(b => b.id === row.branchId)?.friendlyName ?? row.branchId}</TableCell><TableCell><Badge variant="destructive" className="h-5 text-xs">Failed</Badge></TableCell><TableCell className="text-xs text-red-400/60">{row.error ?? "-"}</TableCell><TableCell className="text-right text-xs text-muted-foreground">{row.durationMs}ms</TableCell></TableRow>)}</TableBody></Table>
                          ) : <div className="flex flex-col items-center py-6 gap-2"><CheckCircle2 className="w-6 h-6 text-white/8" /><p className="text-sm text-muted-foreground">No failures. Everything ran successfully.</p></div>}
                          {diagnosticReport.failureMap?.terminationInfo && (
                            <div className="bg-card/60 rounded-lg p-3 border border text-xs text-muted-foreground"><span className="text-muted-foreground">Ended because: </span>{diagnosticReport.failureMap.terminationInfo.condition ?? "Test completed normally"}</div>
                          )}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s10" className="border border rounded-lg px-4 bg-card/40">
                      <AccordionTrigger className="text-xs py-3 text-muted-foreground hover:text-foreground/70">Pattern Coverage Map</AccordionTrigger>
                      <AccordionContent>
                        <div className="overflow-x-auto">
                          <table className="text-xs font-mono w-full" data-testid="table-emergence-map">
                            <thead>
                              <tr>
                                <th className="text-left p-2 text-muted-foreground">Scenario</th>
                                {(diagnosticReport.emergenceMap?.efIds ?? []).map((efId: string) => <th key={efId} className="p-2 text-muted-foreground">{efId.replace("EF-","")}</th>)}
                              </tr>
                            </thead>
                            <tbody>
                              {(diagnosticReport.emergenceMap?.rows ?? []).map((row: EmergenceMapRow) => (
                                <tr key={row.branchId} className="border-t border">
                                  <td className="p-2 text-muted-foreground">{BRANCH_DEFS.find(b => b.id === row.branchId)?.friendlyName ?? row.branchId}</td>
                                  {(row.cells ?? []).map((cell: string, ci: number) => (
                                    <td key={ci} className={`p-2 text-center ${cell === "First" ? "text-green-400" : cell === "Also" ? "text-blue-400" : "text-muted-foreground"}`}>{cell || "-"}</td>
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

            {!isRunning && !hasRun && (
              <div className="rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border">
                  <span className="text-sm font-semibold text-foreground/75">Run a Stress Test</span>
                  <p className="text-xs text-muted-foreground mt-0.5">Test how the AI interprets something across 8 different scenarios to find new patterns</p>
                </div>
                <div className="p-5 flex flex-col gap-5">
                  <div className="flex flex-col gap-2">
                    <Label className="text-xs uppercase text-muted-foreground">What to test</Label>
                    <Textarea
                      value={stressInput}
                      onChange={e => setStressInput(e.target.value)}
                      placeholder="Describe the object, concept, or scenario you want to test across all interpretation branches..."
                      className="min-h-[80px] text-sm bg-card/60 border"
                      data-testid="input-stress-subject"
                    />
                  </div>
                  <details>
                    <summary className="text-xs text-muted-foreground cursor-pointer select-none hover:text-muted-foreground transition-colors uppercase tracking-wider">Advanced settings</summary>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3">
                      {([["Time limit (seconds)", "maxRuntimeSeconds"], ["Max cycles", "maxPhaseCycles"], ["Max depth", "maxRecursionDepth"], ["Max patterns", "maxEfPerRun"]] as [string, keyof typeof stressLimits][]).map(([label, key]) => (
                        <div key={key} className="flex flex-col gap-1">
                          <Label className="text-xs text-muted-foreground">{label}</Label>
                          <Input type="number" value={stressLimits[key]} onChange={e => setStressLimits(prev => ({ ...prev, [key]: Number(e.target.value) }))} className="h-8 text-sm font-mono bg-card/60 border" data-testid={`input-limit-${key.replace(/([A-Z])/g, "-$1").toLowerCase()}`} />
                        </div>
                      ))}
                    </div>
                  </details>
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs uppercase text-muted-foreground">Test Scenarios</Label>
                      <button type="button" className="text-xs text-amber-400/60 hover:text-amber-400 transition-colors" data-testid="link-branch-select-all" onClick={() => setSelectedBranches(selectedBranches.length === BRANCH_DEFS.length ? [] : BRANCH_DEFS.map(b => b.id))}>
                        {selectedBranches.length === BRANCH_DEFS.length ? "Deselect All" : "Select All"}
                      </button>
                    </div>
                    <div className="bg-card/40 rounded-lg border border p-4 grid grid-cols-1 md:grid-cols-2 gap-2">
                      {BRANCH_DEFS.map(branch => (
                        <div key={branch.id} className="flex items-center gap-2">
                          <Checkbox id={branch.id} checked={selectedBranches.includes(branch.id)} onCheckedChange={checked => setSelectedBranches(checked ? [...selectedBranches, branch.id] : selectedBranches.filter(id => id !== branch.id))} data-testid={`checkbox-branch-${branch.id.slice(-2)}`} />
                          <label htmlFor={branch.id} className="text-xs cursor-pointer select-none text-muted-foreground hover:text-foreground/70 transition-colors" title={branch.desc}>{branch.friendlyName}</label>
                        </div>
                      ))}
                    </div>
                  </div>
                  <Button
                    className="bg-amber-600 hover:bg-amber-700 text-white gap-2 font-bold"
                    size="lg"
                    disabled={!stressInput.trim() || startStressMutation.isPending}
                    onClick={() => startStressMutation.mutate()}
                    data-testid="button-launch-stress-test"
                  >
                    <Zap className="w-4 h-4" /> Start Stress Test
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
