import { useQuery, useMutation } from "@tanstack/react-query";
import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import {
  Activity, AlertCircle, CheckCircle2, ChevronDown, ChevronRight,
  Clock, FileText, Filter, Layers, LayoutGrid, Lock, Network,
  Shield, Terminal, TrendingUp, User, Zap, Info, Check, X,
  AlertTriangle, RefreshCcw, ExternalLink, ChevronUp, Link as LinkIcon,
  Cpu, GitMerge, Box, Archive, BarChart2, Map, ThumbsUp, ThumbsDown,
  Play, Square, Download, Database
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
      {ecs >= 80 && <Badge className="h-4 px-1 text-[9px] bg-green-500/20 text-green-400 border-green-500/30">{label}</Badge>}
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  return <Badge variant="outline" className={`h-5 px-1.5 text-[10px] uppercase tracking-wider ${getStatusColor(status)}`}>{status}</Badge>;
}

function ClassBadge({ cls }: { cls: string }) {
  return <Badge variant="outline" className={`h-5 px-1.5 text-[10px] font-mono ${getClassColor(cls)}`}>{cls}</Badge>;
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

export default function EmergenceControl() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("master-log");
  const [isHealthPanelOpen, setIsHealthPanelOpen] = useState(true);
  const [expandedEf, setExpandedEf] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [classFilter, setClassFilter] = useState("all");
  const [bucketFilter, setBucketFilter] = useState("all");
  const [selectedGraphEf, setSelectedGraphEf] = useState<string | null>(null);

  // Stress test form state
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

  const getHealthBadge = (status: string) => {
    const map: Record<string, JSX.Element> = {
      healthy: <Badge className="bg-green-500 hover:bg-green-600">HEALTHY</Badge>,
      partial: <Badge className="bg-blue-500 hover:bg-blue-600">PARTIAL</Badge>,
      unverified: <Badge className="bg-orange-500 hover:bg-orange-600">UNVERIFIED</Badge>,
      pending: <Badge variant="secondary">PENDING</Badge>,
    };
    return map[status] ?? null;
  };

  const getPipelineStatusBadge = (checks: PipelineHealthCheck[] = []) => {
    if (checks.some(c => c.status === "critical")) return <Badge variant="destructive" className="animate-pulse">CRITICAL</Badge>;
    if (checks.some(c => c.status === "warning")) return <Badge className="bg-orange-500">DEGRADED</Badge>;
    return <Badge className="bg-green-500">OPERATIONAL</Badge>;
  };

  // === TAB 6: GRAPH ===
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
    }, []);

    const clsNodeColor: Record<string, string> = { E1: "#a78bfa", E2: "#818cf8", E3: "#fbbf24", E4: "#f472b6", E5: "#22d3ee", E6: "#fb923c" };

    if (!nonSeeds.length) {
      return (
        <Card className="border-border/50 p-12 text-center">
          <p className="text-muted-foreground text-sm">No emergence relationships mapped yet. Relationships appear when EFs share module or phase patterns.</p>
        </Card>
      );
    }

    const selectedEfData = selectedGraphEf ? nonSeeds.find(e => e.efId === selectedGraphEf) : null;

    return (
      <div className="flex gap-4">
        <Card className="flex-1 border-border/50 overflow-hidden">
          <CardHeader className="p-3 border-b border-border/20">
            <div className="flex items-center gap-3 flex-wrap">
              {Object.entries(clsNodeColor).map(([cls, color]) => (
                <span key={cls} className="flex items-center gap-1 text-[10px] font-mono text-muted-foreground">
                  <span className="w-2 h-2 rounded-full inline-block" style={{ background: color }} />{cls}
                </span>
              ))}
              <span className="text-[10px] text-muted-foreground ml-2">Node size = recurrence</span>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <svg ref={canvasRef} width="100%" viewBox="0 0 700 400" className="bg-black/20">
              {nonSeeds.map(ef => {
                const node = nodes.find(n => n.id === ef.efId);
                if (!node) return null;
                return (ef.parentNodes as string[])?.map(pid => {
                  const parent = nodes.find(n => n.id === pid);
                  if (!parent) return null;
                  return <line key={`${ef.efId}-${pid}`} x1={node.x} y1={node.y} x2={parent.x} y2={parent.y} stroke="rgba(255,255,255,0.15)" strokeWidth="1.5" />;
                });
              })}
              {nodes.map(node => (
                <g key={node.id} onClick={() => setSelectedGraphEf(selectedGraphEf === node.id ? null : node.id)} className="cursor-pointer">
                  <circle cx={node.x} cy={node.y} r={node.r} fill={clsNodeColor[node.cls] ?? "#6b7280"} fillOpacity={selectedGraphEf === node.id ? 0.9 : 0.5} stroke={clsNodeColor[node.cls] ?? "#6b7280"} strokeWidth={selectedGraphEf === node.id ? 2.5 : 1} />
                  <text x={node.x} y={node.y} textAnchor="middle" dominantBaseline="middle" fontSize="8" fill="white" fontFamily="monospace">{node.id.replace("EF-", "")}</text>
                </g>
              ))}
            </svg>
          </CardContent>
        </Card>
        {selectedEfData && (
          <Card className="w-72 border-border/50 shrink-0">
            <CardHeader className="p-4 pb-2 border-b border-border/20">
              <div className="flex items-center justify-between">
                <span className="font-mono text-sm font-bold">{selectedEfData.efId}</span>
                <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => setSelectedGraphEf(null)}><X className="h-3 w-3" /></Button>
              </div>
              <StatusBadge status={selectedEfData.approvalStatus} />
            </CardHeader>
            <CardContent className="p-4 flex flex-col gap-3 text-xs">
              <div><span className="text-muted-foreground">Behavior:</span><p className="mt-0.5">{selectedEfData.behaviorSummary}</p></div>
              <div><span className="text-muted-foreground">Modules:</span><div className="flex flex-wrap gap-1 mt-0.5">{(selectedEfData.modulesInvolved as string[]).map(m => <Badge key={m} variant="outline" className="h-4 px-1 text-[9px] font-mono">{m}</Badge>)}</div></div>
              <div><span className="text-muted-foreground">ECS:</span><EcsBadge ecs={selectedEfData.emergenceConfidenceScore} /></div>
              <div><span className="text-muted-foreground">Parents:</span><p className="mt-0.5 font-mono">{(selectedEfData.parentNodes as string[])?.join(", ") || "—"}</p></div>
              <div><span className="text-muted-foreground">Children:</span><p className="mt-0.5 font-mono">{(selectedEfData.childNodes as string[])?.join(", ") || "—"}</p></div>
            </CardContent>
          </Card>
        )}
      </div>
    );
  }, [nonSeeds, selectedGraphEf]);

  // === STRESS TEST TAB ===
  const isRunning = latestStressRun?.status === "running";
  const hasRun = latestStressRun?.runId && ["completed", "terminated", "stopped"].includes(latestStressRun.status ?? "");
  const branchResults: any[] = (latestStressRun?.branchResults as any[]) ?? [];
  const diagnosticReport: any = latestStressRun?.diagnosticReport ?? null;

  const stressElapsedMs = latestStressRun?.startedAt ? Date.now() - new Date(latestStressRun.startedAt).getTime() : 0;
  const stressElapsedSec = Math.floor(stressElapsedMs / 1000);
  const stressMaxSec = (latestStressRun?.config as any)?.limits?.maxRuntimeSeconds ?? 90;

  function downloadReport() {
    const blob = new Blob([JSON.stringify(diagnosticReport, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${latestStressRun?.runId ?? "diagnostic"}-report.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Emergence Control</h1>
          <p className="text-muted-foreground text-sm">EFDL pipeline monitor and emergent function lifecycle management — M51–M62</p>
        </div>
        <Button variant="outline" size="sm" className="gap-2" onClick={() => queryClient.invalidateQueries()}>
          <RefreshCcw className="w-4 h-4" /> Refresh
        </Button>
      </header>

      {/* ── STATS CARDS (8) ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
        {[
          { label: "Total EF Count", value: stats?.total ?? 0, testid: "stat-total-ef-count", icon: <Layers className="h-4 w-4" /> },
          { label: "Seed Hits", value: stats?.seedHits ?? 0, testid: "stat-seed-hits", icon: <Database className="h-4 w-4 text-amber-500" /> },
          { label: "Approval Ready", value: nonSeeds.filter(f => f.emergenceConfidenceScore >= 60 && f.recurrenceCount >= 3 && f.approvalStatus !== "Contained").length, testid: "stat-approval-ready", icon: <ThumbsUp className="h-4 w-4 text-green-500" /> },
          { label: "High/Critical Risk", value: stats?.highRiskCount ?? 0, testid: "stat-high-risk", icon: <AlertCircle className="h-4 w-4 text-red-500" /> },
          { label: "Avg ECS", value: stats?.avgEcs?.toFixed(1) ?? "0.0", testid: "stat-avg-ecs", icon: <BarChart2 className="h-4 w-4" /> },
          { label: "Completed Sessions", value: stats?.totalCompletedSessions ?? diagnostics?.totalCompletedSessions ?? 0, testid: "stat-completed-sessions", icon: <Terminal className="h-4 w-4" /> },
          { label: "Top Risk EF", value: nonSeeds.sort((a, b) => (b.riskClassification === "Critical" ? 1 : -1)).at(0)?.efId ?? "—", testid: "stat-top-risk-ef", icon: <Shield className="h-4 w-4 text-red-400" /> },
          { label: "Top ECS", value: nonSeeds.reduce((max, ef) => Math.max(max, ef.emergenceConfidenceScore), 0), testid: "stat-top-ecs", icon: <TrendingUp className="h-4 w-4 text-green-400" /> },
        ].map(stat => (
          <Card key={stat.testid} className="hover-elevate">
            <CardContent className="p-3 flex flex-col gap-1">
              <div className="flex items-center justify-between text-muted-foreground">{stat.icon}<span className="text-[9px] font-mono uppercase tracking-wider">{stat.label}</span></div>
              <div className="text-lg font-bold font-mono truncate" data-testid={stat.testid}>{String(stat.value)}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* ── EFDL PIPELINE HEALTH PANEL ── */}
      <Collapsible open={isHealthPanelOpen} onOpenChange={setIsHealthPanelOpen} className="border border-border/50 rounded-lg bg-black/40 backdrop-blur-sm overflow-hidden">
        <div className="flex items-center justify-between p-4 bg-black/20 border-b border-border/20">
          <div className="flex items-center gap-3">
            <Zap className="w-5 h-5 text-yellow-500" />
            <span className="font-mono text-sm font-bold tracking-tight">EFDL PIPELINE HEALTH</span>
            <div className="flex items-center gap-2 ml-4">
              {diagnostics && getHealthBadge(diagnostics.healthStatus)}
              {diagnostics && getPipelineStatusBadge(diagnostics.pipelineHealthChecks)}
            </div>
            <span className="text-xs text-muted-foreground font-mono" data-testid="stat-completed-sessions-panel">{diagnostics?.totalCompletedSessions ?? 0} sessions completed</span>
          </div>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8">
              {isHealthPanelOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </Button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent>
          <div className="p-6 flex flex-col gap-8">
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-mono font-bold text-muted-foreground flex items-center gap-2 uppercase"><LayoutGrid className="w-4 h-4" /> Early Emergence Diagnostic Events (D1–D6)</h3>
                {diagnostics?.healthStatus === "unverified" && (
                  <span className="text-xs text-orange-500 font-bold animate-pulse flex items-center gap-1" data-testid="text-diagnostic-warning">
                    <AlertTriangle className="w-3 h-3" /> No diagnostic events detected after 10+ runs.
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
                {diagnostics?.events.map(ev => (
                  <Card key={ev.id} className="border-border/40 bg-black/20">
                    <CardContent className="p-3 flex flex-col gap-2">
                      <div className="flex items-start justify-between">
                        <span className="text-[10px] font-mono text-muted-foreground">{ev.id}</span>
                        {ev.detected ? <CheckCircle2 className="w-3.5 h-3.5 text-green-500 shrink-0" /> : <div className="w-3.5 h-3.5 rounded-full border-2 border-dashed border-muted shrink-0" />}
                      </div>
                      <p className="text-[11px] font-semibold leading-tight">{ev.name}</p>
                      <div className="flex flex-wrap gap-0.5">
                        {ev.modules.map(m => <Badge key={m} variant="outline" className="h-3.5 px-1 text-[8px] font-mono">{m}</Badge>)}
                      </div>
                      <p className="text-[9px] text-muted-foreground leading-snug">{ev.meaning}</p>
                      <div className="text-[9px] font-mono text-muted-foreground/60 flex justify-between mt-auto">
                        <span>{ev.efId ?? "Not Yet Observed"}</span>
                        <span>×{ev.recurrenceCount}</span>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-3 border-t border-border/20 pt-6">
              <h3 className="text-xs font-mono font-bold text-muted-foreground flex items-center gap-2 uppercase"><Shield className="w-4 h-4" /> Pipeline Integrity Health Checks (HC1–HC5)</h3>
              <div className="flex flex-col gap-1.5 font-mono">
                {diagnostics?.pipelineHealthChecks.map(check => (
                  <div key={check.id} className="flex items-center gap-3 py-2 px-4 rounded bg-white/5 hover:bg-white/8 transition-colors" data-testid={`row-health-check-${check.id.toLowerCase()}`}>
                    <span className="w-8 text-xs font-bold text-muted-foreground">{check.id}</span>
                    <span className="flex-1 text-xs">{check.description}</span>
                    <span className="text-[10px] text-muted-foreground italic">{check.detail}</span>
                    {check.status === "ok" ? <span className="text-green-500 text-xs whitespace-nowrap">✓ OK</span> : check.status === "warning" ? <span className="text-orange-500 text-xs whitespace-nowrap">⚠ WARNING</span> : <span className="text-red-500 text-xs whitespace-nowrap">✗ CRITICAL</span>}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>

      {/* ── 10 TABS ── */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
        <div className="overflow-x-auto pb-1">
          <TabsList className="bg-black/20 border border-border/50 h-10 w-max">
            <TabsTrigger value="master-log" className="text-xs h-8 px-3">Master Log</TabsTrigger>
            <TabsTrigger value="candidate-registry" className="text-xs h-8 px-3">Candidate Registry</TabsTrigger>
            <TabsTrigger value="mutation-timeline" className="text-xs h-8 px-3">Mutation Timeline</TabsTrigger>
            <TabsTrigger value="canon-index" className="text-xs h-8 px-3">Canon Index</TabsTrigger>
            <TabsTrigger value="confidence-table" className="text-xs h-8 px-3">Confidence Table</TabsTrigger>
            <TabsTrigger value="graph-map" className="text-xs h-8 px-3">Graph Map</TabsTrigger>
            <TabsTrigger value="approval-queue" className="text-xs h-8 px-3">Approval Queue</TabsTrigger>
            <TabsTrigger value="containment-queue" className="text-xs h-8 px-3">Containment Queue</TabsTrigger>
            <TabsTrigger value="seed-monitor" className="text-xs h-8 px-3">Seed Match Monitor</TabsTrigger>
            <TabsTrigger value="stress-test" className="text-xs h-8 px-3 text-amber-400 data-[state=active]:bg-amber-500/20 data-[state=active]:text-amber-300">⚡ Stress Test</TabsTrigger>
          </TabsList>
        </div>

        {/* TAB 1 — MASTER LOG */}
        <TabsContent value="master-log" className="mt-4">
          <Card className="border-border/50">
            <CardHeader className="p-4 border-b border-border/20 flex flex-row items-center gap-3 flex-wrap">
              <CardTitle className="text-sm font-mono">M51/M52 — Master EF Log</CardTitle>
              <div className="flex items-center gap-2 ml-auto flex-wrap">
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="h-7 text-xs w-32" data-testid="select-status-filter"><SelectValue placeholder="Status" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    {["Observed","Candidate","Stabilized","Approved","Rejected","Contained"].map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={classFilter} onValueChange={setClassFilter}>
                  <SelectTrigger className="h-7 text-xs w-28" data-testid="select-class-filter"><SelectValue placeholder="Class" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Classes</SelectItem>
                    {["E1","E2","E3","E4","E5","E6"].map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={bucketFilter} onValueChange={setBucketFilter}>
                  <SelectTrigger className="h-7 text-xs w-28" data-testid="select-bucket-filter"><SelectValue placeholder="Bucket" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Buckets</SelectItem>
                    {["J1","J2","J3","J4","J5","J6","J7","J8"].map(b => <SelectItem key={b} value={b}>{b}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </CardHeader>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs font-mono w-8"></TableHead>
                    <TableHead className="text-xs font-mono">EF-ID</TableHead>
                    <TableHead className="text-xs font-mono">Status</TableHead>
                    <TableHead className="text-xs font-mono">Class</TableHead>
                    <TableHead className="text-xs font-mono">Bucket</TableHead>
                    <TableHead className="text-xs font-mono">Behavior Summary</TableHead>
                    <TableHead className="text-xs font-mono text-right">Rec.</TableHead>
                    <TableHead className="text-xs font-mono text-right">ECS</TableHead>
                    <TableHead className="text-xs font-mono">Risk</TableHead>
                    <TableHead className="text-xs font-mono">First Seen</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoadingFunctions ? (
                    <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground text-sm py-8">Loading...</TableCell></TableRow>
                  ) : filteredMasterLog.length === 0 ? (
                    <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground text-sm py-8">No emergent functions match your filters.</TableCell></TableRow>
                  ) : filteredMasterLog.map(ef => (
                    <>
                      <TableRow key={ef.efId} className="cursor-pointer hover:bg-white/5" onClick={() => setExpandedEf(expandedEf === ef.efId ? null : ef.efId)} data-testid={`row-ef-${ef.efId}`}>
                        <TableCell className="p-2">{expandedEf === ef.efId ? <ChevronDown className="h-3 w-3 text-muted-foreground" /> : <ChevronRight className="h-3 w-3 text-muted-foreground" />}</TableCell>
                        <TableCell className="font-mono text-xs font-bold">{ef.efId}</TableCell>
                        <TableCell><StatusBadge status={ef.approvalStatus} /></TableCell>
                        <TableCell><ClassBadge cls={ef.detectionClass} /></TableCell>
                        <TableCell><Badge variant="outline" className="h-5 px-1.5 text-[10px] font-mono">{ef.registryBucket}</Badge></TableCell>
                        <TableCell className="text-xs max-w-48 truncate">{ef.behaviorSummary.slice(0, 60)}{ef.behaviorSummary.length > 60 ? "…" : ""}</TableCell>
                        <TableCell className="text-xs text-right font-mono">{ef.recurrenceCount}</TableCell>
                        <TableCell className="text-right"><EcsBadge ecs={ef.emergenceConfidenceScore} /></TableCell>
                        <TableCell><Badge variant="outline" className={`h-5 px-1.5 text-[10px] font-bold ${getRiskColor(ef.riskClassification)}`}>{ef.riskClassification}</Badge></TableCell>
                        <TableCell className="text-[10px] text-muted-foreground">{formatDate(ef.createdAt)}</TableCell>
                      </TableRow>
                      {expandedEf === ef.efId && (
                        <TableRow key={`${ef.efId}-detail`}>
                          <TableCell colSpan={10} className="bg-black/20 p-6">
                            <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-xs">
                              {[
                                ["EF-ID", ef.efId], ["Graph Node ID", ef.graphNodeId], ["Detection Class", ef.detectionClass],
                                ["Registry Bucket", ef.registryBucket], ["Approval Status", ef.approvalStatus], ["Risk Classification", ef.riskClassification],
                                ["Recurrence Count", ef.recurrenceCount], ["ECS Total", ef.emergenceConfidenceScore], ["User Dependency Score", ef.userDependencyScore],
                                ["Generalization Score", ef.generalizationScore], ["Candidate Module", ef.candidateModuleName ?? "—"], ["Seed Match", ef.seedMatch ?? "—"],
                                ["First Seen Session", ef.firstSeenSessionId ?? "—"], ["Last Seen Session", ef.lastSeenSessionId ?? "—"],
                              ].map(([label, val]) => (
                                <div key={String(label)}>
                                  <span className="text-muted-foreground uppercase text-[9px] font-mono block">{label}</span>
                                  <span className="font-mono">{String(val)}</span>
                                </div>
                              ))}
                              <div className="col-span-full">
                                <span className="text-muted-foreground uppercase text-[9px] font-mono block">Behavior Summary</span>
                                <p>{ef.behaviorSummary}</p>
                              </div>
                              {ef.inputPattern && <div className="col-span-full"><span className="text-muted-foreground uppercase text-[9px] font-mono block">Input Pattern</span><p>{ef.inputPattern}</p></div>}
                              {ef.outputImpact && <div className="col-span-full"><span className="text-muted-foreground uppercase text-[9px] font-mono block">Output Impact</span><p>{ef.outputImpact}</p></div>}
                              <div>
                                <span className="text-muted-foreground uppercase text-[9px] font-mono block">Observed Phases</span>
                                <div className="flex flex-wrap gap-1 mt-1">{(ef.observedPhases as string[]).map(p => <Badge key={p} variant="outline" className="h-4 px-1 text-[9px] font-mono">{p}</Badge>)}</div>
                              </div>
                              <div>
                                <span className="text-muted-foreground uppercase text-[9px] font-mono block">Modules Involved</span>
                                <div className="flex flex-wrap gap-1 mt-1">{(ef.modulesInvolved as string[]).map(m => <Badge key={m} variant="outline" className="h-4 px-1 text-[9px] font-mono">{m}</Badge>)}</div>
                              </div>
                              <div>
                                <span className="text-muted-foreground uppercase text-[9px] font-mono block">Trigger Conditions</span>
                                <div className="flex flex-wrap gap-1 mt-1">{(ef.triggerConditions as string[]).map(t => <Badge key={t} variant="outline" className="h-4 px-1 text-[9px] font-mono">{t}</Badge>)}</div>
                              </div>
                              {!!ef.confidenceBreakdown && (
                                <div className="col-span-full">
                                  <span className="text-muted-foreground uppercase text-[9px] font-mono block mb-2">ECS Breakdown</span>
                                  <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
                                    {Object.entries(ef.confidenceBreakdown as Record<string, number>).map(([dim, val]) => (
                                      <div key={dim} className="flex flex-col gap-1">
                                        <span className="text-[9px] text-muted-foreground capitalize">{dim.replace(/([A-Z])/g, ' $1')}</span>
                                        <Progress value={(val / 20) * 100} className="h-1" />
                                        <span className="text-[9px] font-mono">{val}</span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}
                              <div>
                                <span className="text-muted-foreground uppercase text-[9px] font-mono block">Parent Nodes</span>
                                <p className="font-mono">{(ef.parentNodes as string[]).join(", ") || "—"}</p>
                              </div>
                              <div>
                                <span className="text-muted-foreground uppercase text-[9px] font-mono block">Child Nodes</span>
                                <p className="font-mono">{(ef.childNodes as string[]).join(", ") || "—"}</p>
                              </div>
                              {ef.notes && <div className="col-span-full"><span className="text-muted-foreground uppercase text-[9px] font-mono block">Notes</span><p>{ef.notes}</p></div>}
                            </div>
                          </TableCell>
                        </TableRow>
                      )}
                    </>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        </TabsContent>

        {/* TAB 2 — CANDIDATE REGISTRY */}
        <TabsContent value="candidate-registry" className="mt-4">
          <Card className="border-border/50">
            <CardHeader className="p-4 border-b border-border/20">
              <CardTitle className="text-sm font-mono">M52 — Candidate Registry</CardTitle>
              <CardDescription className="text-xs">EFs promoted past Observed; manage advancement toward protocol formalization</CardDescription>
            </CardHeader>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs font-mono">EF-ID</TableHead>
                    <TableHead className="text-xs font-mono">Candidate Module</TableHead>
                    <TableHead className="text-xs font-mono">Status</TableHead>
                    <TableHead className="text-xs font-mono text-right">ECS</TableHead>
                    <TableHead className="text-xs font-mono text-right">Rec.</TableHead>
                    <TableHead className="text-xs font-mono">Bucket</TableHead>
                    <TableHead className="text-xs font-mono">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {nonSeeds.filter(ef => ["Candidate","Stabilized","Approved"].includes(ef.approvalStatus)).length === 0 ? (
                    <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground text-sm py-8">No candidates yet. EFs are promoted from Observed → Candidate when recurrence ≥ 3.</TableCell></TableRow>
                  ) : nonSeeds.filter(ef => ["Candidate","Stabilized","Approved"].includes(ef.approvalStatus)).map(ef => {
                    const canPromote = ef.recurrenceCount >= 3 && ef.emergenceConfidenceScore >= 60 && ef.approvalStatus !== "Contained";
                    const nextStatus = ef.approvalStatus === "Candidate" ? "Stabilized" : ef.approvalStatus === "Stabilized" ? "Approved" : null;
                    return (
                      <TableRow key={ef.efId} data-testid={`row-candidate-${ef.efId}`}>
                        <TableCell className="font-mono text-xs font-bold">{ef.efId}</TableCell>
                        <TableCell className="text-xs">{ef.candidateModuleName ?? <span className="text-muted-foreground italic">—</span>}</TableCell>
                        <TableCell><StatusBadge status={ef.approvalStatus} /></TableCell>
                        <TableCell className="text-right"><EcsBadge ecs={ef.emergenceConfidenceScore} /></TableCell>
                        <TableCell className="text-right font-mono text-xs">{ef.recurrenceCount}</TableCell>
                        <TableCell><Badge variant="outline" className="h-5 px-1.5 text-[10px] font-mono">{ef.registryBucket}</Badge></TableCell>
                        <TableCell>
                          {nextStatus && (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span>
                                    <Button size="sm" variant="outline" className="h-7 text-xs gap-1" disabled={!canPromote || promoteMutation.isPending} onClick={() => promoteMutation.mutate(ef.efId)} data-testid={`button-promote-${ef.efId}`}>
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
          </Card>
        </TabsContent>

        {/* TAB 3 — STRUCTURAL MUTATION TIMELINE */}
        <TabsContent value="mutation-timeline" className="mt-4">
          <Card className="border-border/50">
            <CardHeader className="p-4 border-b border-border/20">
              <CardTitle className="text-sm font-mono">M53 — Structural Mutation Timeline</CardTitle>
              <CardDescription className="text-xs">Chronological emergence record — oldest first</CardDescription>
            </CardHeader>
            <CardContent className="p-6">
              {nonSeeds.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">No emergence events recorded yet.</p>
              ) : (
                <div className="relative flex flex-col gap-0">
                  <div className="absolute left-5 top-0 bottom-0 w-px bg-border/40" />
                  {[...nonSeeds].sort((a, b) => new Date(a.createdAt!).getTime() - new Date(b.createdAt!).getTime()).map((ef, i) => (
                    <div key={ef.efId} className="flex gap-4 items-start pb-6 last:pb-0 relative" data-testid={`timeline-item-${ef.efId}`}>
                      <div className="w-10 h-10 rounded-full bg-black border-2 border-primary/50 flex items-center justify-center shrink-0 z-10 text-[10px] font-mono text-primary">{i + 1}</div>
                      <Card className="flex-1 border-border/30 bg-black/20">
                        <CardContent className="p-4 flex flex-col gap-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2">
                              <Badge variant="outline" className="h-5 px-1.5 text-[10px] font-mono font-bold">{ef.efId}</Badge>
                              <ClassBadge cls={ef.detectionClass} />
                              <span className="text-[10px] text-muted-foreground font-mono">{formatDate(ef.createdAt)}</span>
                            </div>
                          </div>
                          <p className="text-sm font-medium">{ef.behaviorSummary}</p>
                          <div className="flex flex-wrap gap-1">
                            {(ef.triggerConditions as string[]).map(t => <Badge key={t} variant="outline" className="h-4 px-1 text-[9px] font-mono">{t}</Badge>)}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {(ef.modulesInvolved as string[]).map(m => <span key={m} className="text-[10px] text-muted-foreground font-mono">{m}</span>)}
                          </div>
                        </CardContent>
                      </Card>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4 — CANON FORMATION INDEX */}
        <TabsContent value="canon-index" className="mt-4">
          <Card className="border-border/50">
            <CardHeader className="p-4 border-b border-border/20">
              <CardTitle className="text-sm font-mono">M54 — Canon Formation Index</CardTitle>
              <CardDescription className="text-xs">Registry Bucket J7 — recurring motifs and myth formation patterns</CardDescription>
            </CardHeader>
            <CardContent className="p-6">
              {nonSeeds.filter(ef => ef.registryBucket === "J7").length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">No recurring motifs or myth formation patterns identified yet.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {nonSeeds.filter(ef => ef.registryBucket === "J7").map(ef => (
                    <Card key={ef.efId} className="border-border/40 bg-black/20 overflow-hidden" data-testid={`card-canon-${ef.efId}`}>
                      <CardContent className="p-5 flex flex-col gap-3">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-2xl font-bold font-mono text-primary/80">{ef.efId}</span>
                          <StatusBadge status={ef.approvalStatus} />
                        </div>
                        <p className="text-sm font-medium">{ef.behaviorSummary}</p>
                        <div className="text-5xl font-black text-primary/10 leading-none">{ef.recurrenceCount}</div>
                        <p className="text-[10px] text-muted-foreground -mt-2 font-mono">RECURRENCES</p>
                        <div className="flex flex-wrap gap-1">
                          {(ef.modulesInvolved as string[]).map(m => <Badge key={m} variant="outline" className="h-4 px-1 text-[9px] font-mono">{m}</Badge>)}
                        </div>
                        <div className="flex items-center justify-between">
                          <EcsBadge ecs={ef.emergenceConfidenceScore} />
                          <Badge variant="outline" className={`h-5 px-1.5 text-[10px] font-bold ${getRiskColor(ef.riskClassification)}`}>{ef.riskClassification}</Badge>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 5 — EMERGENCE CONFIDENCE TABLE */}
        <TabsContent value="confidence-table" className="mt-4">
          <Card className="border-border/50">
            <CardHeader className="p-4 border-b border-border/20">
              <CardTitle className="text-sm font-mono">M61 — Emergence Confidence Score Table</CardTitle>
              <CardDescription className="text-xs">Six-dimension ECS breakdown — sorted by score descending</CardDescription>
            </CardHeader>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs font-mono">EF-ID</TableHead>
                    <TableHead className="text-xs font-mono">ECS</TableHead>
                    <TableHead className="text-xs font-mono text-right">Sym.Stability</TableHead>
                    <TableHead className="text-xs font-mono text-right">Reproduce.</TableHead>
                    <TableHead className="text-xs font-mono text-right">X-Invoke</TableHead>
                    <TableHead className="text-xs font-mono text-right">X-Phase</TableHead>
                    <TableHead className="text-xs font-mono text-right">X-User</TableHead>
                    <TableHead className="text-xs font-mono text-right">Sys.Impact</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...nonSeeds].sort((a, b) => b.emergenceConfidenceScore - a.emergenceConfidenceScore).map(ef => {
                    const bd = ef.confidenceBreakdown as Record<string, number> | null;
                    return (
                      <TableRow key={ef.efId} data-testid={`row-ecs-${ef.efId}`}>
                        <TableCell className="font-mono text-xs font-bold">
                          {ef.efId}
                          {ef.emergenceConfidenceScore >= 80 && <Badge className="ml-2 h-4 px-1 text-[9px] bg-green-500/20 text-green-400 border-green-500/30">Stabilization-Ready</Badge>}
                        </TableCell>
                        <TableCell><EcsBadge ecs={ef.emergenceConfidenceScore} /></TableCell>
                        <TableCell className="text-right font-mono text-xs">{bd?.symbolicStability ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{bd?.reproducibility ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{bd?.crossInvocation ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{bd?.crossPhase ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{bd?.crossUser ?? 0}</TableCell>
                        <TableCell className="text-right font-mono text-xs">{bd?.systemImpact ?? 0}</TableCell>
                      </TableRow>
                    );
                  })}
                  {nonSeeds.length === 0 && <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground text-sm py-8">No EF data yet.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          </Card>
        </TabsContent>

        {/* TAB 6 — EMERGENCE GRAPH MAP */}
        <TabsContent value="graph-map" className="mt-4">
          <Card className="border-border/50">
            <CardHeader className="p-4 border-b border-border/20">
              <CardTitle className="text-sm font-mono">M62 — Emergence Graph Map</CardTitle>
              <CardDescription className="text-xs">Node graph of EF relationships — click a node to inspect</CardDescription>
            </CardHeader>
            <CardContent className="p-4">
              <GraphTab />
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 7 — APPROVAL QUEUE */}
        <TabsContent value="approval-queue" className="mt-4">
          <Card className="border-border/50">
            <CardHeader className="p-4 border-b border-border/20">
              <CardTitle className="text-sm font-mono">M60 — Approval Queue</CardTitle>
              <CardDescription className="text-xs">Observed and Candidate EFs awaiting disposition — ECS ≥ 60 required for Approve</CardDescription>
            </CardHeader>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs font-mono">EF-ID</TableHead>
                    <TableHead className="text-xs font-mono">Status</TableHead>
                    <TableHead className="text-xs font-mono">Class</TableHead>
                    <TableHead className="text-xs font-mono">Risk</TableHead>
                    <TableHead className="text-xs font-mono text-right">ECS</TableHead>
                    <TableHead className="text-xs font-mono text-right">Rec.</TableHead>
                    <TableHead className="text-xs font-mono">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {nonSeeds.filter(ef => ["Observed","Candidate"].includes(ef.approvalStatus)).length === 0 ? (
                    <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground text-sm py-8">Approval queue is empty.</TableCell></TableRow>
                  ) : nonSeeds.filter(ef => ["Observed","Candidate"].includes(ef.approvalStatus)).map(ef => {
                    const canApprove = ef.recurrenceCount >= 3 && ef.emergenceConfidenceScore >= 60;
                    return (
                      <TableRow key={ef.efId} data-testid={`row-approval-${ef.efId}`}>
                        <TableCell className="font-mono text-xs font-bold">{ef.efId}</TableCell>
                        <TableCell><StatusBadge status={ef.approvalStatus} /></TableCell>
                        <TableCell><ClassBadge cls={ef.detectionClass} /></TableCell>
                        <TableCell><Badge variant="outline" className={`h-5 px-1.5 text-[10px] font-bold ${getRiskColor(ef.riskClassification)}`}>{ef.riskClassification}</Badge></TableCell>
                        <TableCell className="text-right"><EcsBadge ecs={ef.emergenceConfidenceScore} /></TableCell>
                        <TableCell className="text-right font-mono text-xs">{ef.recurrenceCount}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span><Button size="sm" variant="outline" className="h-7 text-xs gap-1 text-green-400 border-green-500/30 hover:bg-green-500/10" disabled={!canApprove || updateStatusMutation.isPending} onClick={() => updateStatusMutation.mutate({ efId: ef.efId, status: "Approved" })} data-testid={`button-approve-${ef.efId}`}><ThumbsUp className="w-3 h-3" /> Approve</Button></span>
                                </TooltipTrigger>
                                {!canApprove && <TooltipContent>{ef.recurrenceCount < 3 ? "Recurrence < 3" : "ECS < 60"}</TooltipContent>}
                              </Tooltip>
                            </TooltipProvider>
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button size="sm" variant="outline" className="h-7 text-xs gap-1 text-red-400 border-red-500/30 hover:bg-red-500/10" data-testid={`button-reject-${ef.efId}`}><ThumbsDown className="w-3 h-3" /> Reject</Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader><AlertDialogTitle>Reject {ef.efId}?</AlertDialogTitle><AlertDialogDescription>This marks the emergent function as rejected and removes it from the approval queue.</AlertDialogDescription></AlertDialogHeader>
                                <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => updateStatusMutation.mutate({ efId: ef.efId, status: "Rejected" })}>Confirm Reject</AlertDialogAction></AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button size="sm" variant="outline" className="h-7 text-xs gap-1 text-orange-400 border-orange-500/30 hover:bg-orange-500/10" data-testid={`button-contain-${ef.efId}`}><Lock className="w-3 h-3" /> Contain</Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader><AlertDialogTitle>Contain {ef.efId}?</AlertDialogTitle><AlertDialogDescription>Containment flags this EF as a controlled pattern. It remains logged but cannot be promoted.</AlertDialogDescription></AlertDialogHeader>
                                <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction className="bg-orange-600 hover:bg-orange-700" onClick={() => updateStatusMutation.mutate({ efId: ef.efId, status: "Contained" })}>Confirm Contain</AlertDialogAction></AlertDialogFooter>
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
          </Card>
        </TabsContent>

        {/* TAB 8 — CONTAINMENT QUEUE */}
        <TabsContent value="containment-queue" className="mt-4">
          <div className="p-4 border border-orange-500/20 bg-orange-500/5 rounded-lg mb-4 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-orange-500 shrink-0" />
            <p className="text-sm text-orange-200/80">Contained functions remain logged but cannot modify production behavior.</p>
          </div>
          <Card className="border-border/50">
            <CardHeader className="p-4 border-b border-border/20">
              <CardTitle className="text-sm font-mono">Containment Queue</CardTitle>
              <CardDescription className="text-xs">EFs flagged for behavioral isolation</CardDescription>
            </CardHeader>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs font-mono">EF-ID</TableHead>
                    <TableHead className="text-xs font-mono">Class</TableHead>
                    <TableHead className="text-xs font-mono">Bucket</TableHead>
                    <TableHead className="text-xs font-mono">Risk</TableHead>
                    <TableHead className="text-xs font-mono">Contained Date</TableHead>
                    <TableHead className="text-xs font-mono">Notes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {nonSeeds.filter(ef => ef.approvalStatus === "Contained").length === 0 ? (
                    <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground text-sm py-8">No contained functions.</TableCell></TableRow>
                  ) : nonSeeds.filter(ef => ef.approvalStatus === "Contained").map(ef => (
                    <TableRow key={ef.efId} data-testid={`row-contained-${ef.efId}`}>
                      <TableCell className="font-mono text-xs font-bold">{ef.efId}</TableCell>
                      <TableCell><ClassBadge cls={ef.detectionClass} /></TableCell>
                      <TableCell><Badge variant="outline" className="h-5 px-1.5 text-[10px] font-mono">{ef.registryBucket}</Badge></TableCell>
                      <TableCell><Badge variant="outline" className={`h-5 px-1.5 text-[10px] font-bold ${getRiskColor(ef.riskClassification)}`}>{ef.riskClassification}</Badge></TableCell>
                      <TableCell className="text-[10px] text-muted-foreground">{formatDate(ef.updatedAt)}</TableCell>
                      <TableCell className="text-xs text-muted-foreground italic">{ef.notes ?? "—"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        </TabsContent>

        {/* TAB 9 — SEED MATCH MONITOR */}
        <TabsContent value="seed-monitor" className="mt-4">
          {(() => {
            const matchedCount = Object.keys(SEED_META).filter(sid =>
              nonSeeds.some(ef => ef.seedMatch === sid)
            ).length;
            const coverageBadge = matchedCount >= 5
              ? <Badge className="bg-green-500">{matchedCount} / 7 Detected</Badge>
              : matchedCount >= 2
              ? <Badge className="bg-yellow-500">{matchedCount} / 7 Detected</Badge>
              : <Badge className="bg-red-500/80">{matchedCount} / 7 Detected</Badge>;
            const hc1 = diagnostics?.pipelineHealthChecks.find(h => h.id === "HC1");

            return (
              <div className="flex flex-col gap-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-mono font-bold">7 Expected Emergent Patterns</h2>
                  {coverageBadge}
                </div>
                {hc1 && hc1.status !== "ok" && (
                  <div className="p-3 border border-amber-500/30 bg-amber-500/5 rounded text-xs text-amber-300 font-mono flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" /> Warning: seeded emergence patterns not detected after 10+ runs. Verify pipeline.
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
                  {Object.entries(SEED_META).map(([seedId, meta]) => {
                    const matchedEf = nonSeeds.find(ef => ef.seedMatch === seedId);
                    const seedRecord = seeds.find(s => s.efId === seedId);
                    return (
                      <Card key={seedId} className="border-border/40 bg-black/20" data-testid={`card-seed-${seedId.replace("EF-SEED.", "")}`}>
                        <CardContent className="p-4 flex flex-col gap-3">
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-mono font-bold text-amber-400">{seedId}</span>
                            <div className="flex gap-1">
                              <Badge variant="outline" className={`h-4 px-1 text-[9px] ${getStatusColor(meta.status)}`}>{meta.status}</Badge>
                              <Badge variant="outline" className={`h-4 px-1 text-[9px] ${getRiskColor(meta.risk)}`}>{meta.risk}</Badge>
                            </div>
                          </div>
                          <p className="text-sm font-semibold">{meta.name}</p>
                          <div className="flex flex-wrap gap-1">
                            {meta.modules.map(m => <Badge key={m} variant="outline" className="h-4 px-1 text-[9px] font-mono">{m}</Badge>)}
                          </div>
                          <p className="text-[11px] text-muted-foreground leading-snug">{meta.meaning}</p>
                          <div className="border-t border-border/20 pt-3 flex flex-col gap-1">
                            {matchedEf ? (
                              <div className="flex flex-col gap-1">
                                <div className="flex items-center gap-1.5">
                                  <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
                                  <span className="text-xs font-bold text-green-400">Matched</span>
                                  <span className="text-xs font-mono text-primary">{matchedEf.efId}</span>
                                </div>
                                <div className="text-[10px] text-muted-foreground font-mono flex gap-3">
                                  <span>×{matchedEf.recurrenceCount} recurrences</span>
                                  {matchedEf.firstSeenSessionId && <span>Session #{matchedEf.firstSeenSessionId}</span>}
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5">
                                <div className="w-3.5 h-3.5 rounded-full border-2 border-dashed border-muted/40 shrink-0" />
                                <span className="text-[11px] text-muted-foreground/60 italic">Not Yet Detected</span>
                              </div>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
                <p className="text-xs text-muted-foreground font-mono text-center" data-testid="text-seed-summary">
                  {matchedCount} of 7 seed patterns matched. Pipeline is {matchedCount >= 5 ? "functioning normally" : "needs verification"}.
                </p>
              </div>
            );
          })()}
        </TabsContent>

        {/* TAB 10 — STRESS TEST */}
        <TabsContent value="stress-test" className="mt-4">
          <div className="flex flex-col gap-4">
            {/* Config Banner */}
            <Card className="border-amber-500/30 bg-amber-500/5" data-testid="panel-test-mode-config">
              <CardContent className="p-4 font-mono text-xs">
                <p className="text-amber-400 font-bold mb-2">TEST MODE CONFIGURATION — EMERGENT FUNCTION STRESS TEST</p>
                {[["TEST_MODE","TRUE"],["LOG_LEVEL","FULL"],["EMERGENCE_DETECTION","ENABLED"],["GRAPH_MODE","ENABLED"],["MODULE_APPROVAL","MANUAL"]].map(([k,v]) => (
                  <div key={k} className="flex gap-4"><span className="text-muted-foreground w-44">{k}</span><span className="text-green-400">{v}</span></div>
                ))}
              </CardContent>
            </Card>

            {/* Active Run */}
            {isRunning && latestStressRun?.runId && (
              <Card className="border-green-500/30 bg-green-500/5" data-testid="panel-stress-run-active">
                <CardContent className="p-4 flex flex-col gap-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                      <span className="font-mono text-sm font-bold">RUNNING — {latestStressRun.runId}</span>
                    </div>
                    <Button size="sm" variant="destructive" onClick={() => stopStressMutation.mutate(latestStressRun.runId!)} disabled={stopStressMutation.isPending} data-testid="button-stop-stress-test">
                      <Square className="w-3 h-3 mr-1" /> Stop Test Run
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-4 text-sm font-mono">
                    <div>
                      <span className="text-muted-foreground text-xs">Elapsed</span>
                      <p data-testid="stat-stress-elapsed">{String(stressElapsedSec).padStart(2,"0")}s / {stressMaxSec}s</p>
                    </div>
                    <div>
                      <span className="text-muted-foreground text-xs">EF Count</span>
                      <p data-testid="stat-stress-ef-count">{latestStressRun.efCount ?? 0} / {(latestStressRun.config as any)?.limits?.maxEfPerRun ?? 20} EFs</p>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    {BRANCH_DEFS.map((b, i) => {
                      const result = branchResults.find((r: any) => r.branchId === b.id);
                      const currentIdx = latestStressRun.currentBranchIndex ?? 0;
                      const isCompleted = !!result && result.status === "completed";
                      const isActive = !result && i === currentIdx;
                      return (
                        <div key={b.id} className="flex items-center gap-3 text-xs font-mono" data-testid={`row-branch-status-${b.id.slice(-2)}`}>
                          <span className="w-6 text-muted-foreground">{i+1}.</span>
                          <span className="flex-1">{b.name}</span>
                          {isCompleted ? <span className="text-green-500">✓ Complete</span> : isActive ? <span className="text-yellow-400 animate-pulse">⟳ Running</span> : <span className="text-muted-foreground/50">— Pending</span>}
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            )}

            {/* Termination Banner */}
            {hasRun && !isRunning && (
              <Card className="border-border/50" data-testid="banner-stress-termination">
                <CardContent className="p-4 flex items-center justify-between gap-4">
                  <div className="flex flex-col gap-1">
                    {latestStressRun?.status === "completed" && <Badge className="bg-green-500 w-fit">COMPLETED</Badge>}
                    {latestStressRun?.status === "terminated" && <Badge className="bg-orange-500 w-fit">TERMINATED</Badge>}
                    {latestStressRun?.status === "stopped" && <Badge variant="secondary" className="w-fit">STOPPED</Badge>}
                    {latestStressRun?.terminationReason && (
                      <p className="text-xs font-mono text-muted-foreground">Reason: {latestStressRun.terminationReason}</p>
                    )}
                    <p className="text-xs text-muted-foreground">{latestStressRun?.runId} — {branchResults.length} branches — {latestStressRun?.efCount ?? 0} EFs found</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => { setStressInput(""); queryClient.setQueryData(["/api/admin/emergence/stress-test/latest"], { runId: null }); }} data-testid="button-stress-run-again">
                    Run Again
                  </Button>
                </CardContent>
              </Card>
            )}

            {/* Diagnostic Report */}
            {diagnosticReport && (
              <Card className="border-border/50" data-testid="section-diagnostic-report">
                <CardHeader className="p-4 border-b border-border/20 flex flex-row items-center justify-between">
                  <CardTitle className="text-sm font-mono">Final Diagnostic Report — {latestStressRun?.runId}</CardTitle>
                  <Button size="sm" variant="outline" className="gap-2" onClick={downloadReport} data-testid="button-export-report">
                    <Download className="w-3 h-3" /> Export JSON
                  </Button>
                </CardHeader>
                <CardContent className="p-4">
                  <Accordion type="multiple" className="flex flex-col gap-1">
                    <AccordionItem value="s1" className="border border-border/30 rounded-md px-4">
                      <AccordionTrigger className="text-xs font-mono py-3">1. Emergent Function Master Log</AccordionTrigger>
                      <AccordionContent>
                        <Table>
                          <TableHeader><TableRow><TableHead className="text-xs">EF-ID</TableHead><TableHead className="text-xs">Class</TableHead><TableHead className="text-xs">Bucket</TableHead><TableHead className="text-xs text-right">ECS</TableHead><TableHead className="text-xs text-right">Rec.</TableHead><TableHead className="text-xs">Risk</TableHead><TableHead className="text-xs">Seed Match</TableHead><TableHead className="text-xs">Behavior</TableHead></TableRow></TableHeader>
                          <TableBody>{(diagnosticReport.masterLog ?? []).map((row: any) => <TableRow key={row.efId}><TableCell className="font-mono text-xs">{row.efId}</TableCell><TableCell><ClassBadge cls={row.detectionClass} /></TableCell><TableCell className="font-mono text-xs">{row.registryBucket}</TableCell><TableCell className="text-right font-mono text-xs">{row.ecs}</TableCell><TableCell className="text-right font-mono text-xs">{row.recurrenceCount}</TableCell><TableCell><Badge variant="outline" className={`h-5 px-1.5 text-[10px] ${getRiskColor(row.riskClassification)}`}>{row.riskClassification}</Badge></TableCell><TableCell className="text-xs font-mono">{row.seedMatch ?? "—"}</TableCell><TableCell className="text-xs truncate max-w-32">{row.behaviorSummary}</TableCell></TableRow>)}</TableBody>
                        </Table>
                        {!diagnosticReport.masterLog?.length && <p className="text-sm text-muted-foreground text-center py-4">No EFs detected in this run.</p>}
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s2" className="border border-border/30 rounded-md px-4">
                      <AccordionTrigger className="text-xs font-mono py-3">2. Emergence Confidence Table</AccordionTrigger>
                      <AccordionContent>
                        <Table>
                          <TableHeader><TableRow><TableHead className="text-xs">EF-ID</TableHead><TableHead className="text-xs">ECS</TableHead><TableHead className="text-xs text-right">SymStab</TableHead><TableHead className="text-xs text-right">Repro</TableHead><TableHead className="text-xs text-right">X-Invoke</TableHead><TableHead className="text-xs text-right">X-Phase</TableHead><TableHead className="text-xs text-right">X-User</TableHead><TableHead className="text-xs text-right">SysImpact</TableHead></TableRow></TableHeader>
                          <TableBody>{(diagnosticReport.confidenceTable ?? []).map((row: any) => <TableRow key={row.efId}><TableCell className="font-mono text-xs">{row.efId}</TableCell><TableCell><EcsBadge ecs={row.total ?? 0} /></TableCell><TableCell className="text-right font-mono text-xs">{row.symbolicStability ?? 0}</TableCell><TableCell className="text-right font-mono text-xs">{row.reproducibility ?? 0}</TableCell><TableCell className="text-right font-mono text-xs">{row.crossInvocation ?? 0}</TableCell><TableCell className="text-right font-mono text-xs">{row.crossPhase ?? 0}</TableCell><TableCell className="text-right font-mono text-xs">{row.crossUser ?? 0}</TableCell><TableCell className="text-right font-mono text-xs">{row.systemImpact ?? 0}</TableCell></TableRow>)}</TableBody>
                        </Table>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s3" className="border border-border/30 rounded-md px-4">
                      <AccordionTrigger className="text-xs font-mono py-3">3. Emergence Graph Summary</AccordionTrigger>
                      <AccordionContent>
                        <Card className="border-border/30 bg-black/20">
                          <CardContent className="p-4 grid grid-cols-2 md:grid-cols-4 gap-4 font-mono text-sm">
                            {diagnosticReport.graphSummary && Object.entries(diagnosticReport.graphSummary).map(([k,v]) => <div key={k}><span className="text-[10px] text-muted-foreground uppercase block">{k.replace(/([A-Z])/g,' $1')}</span><span>{String(v)}</span></div>)}
                          </CardContent>
                        </Card>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s4" className="border border-border/30 rounded-md px-4">
                      <AccordionTrigger className="text-xs font-mono py-3">4. Candidate Module Registry</AccordionTrigger>
                      <AccordionContent>
                        <Table>
                          <TableHeader><TableRow><TableHead className="text-xs">EF-ID</TableHead><TableHead className="text-xs">Candidate Module</TableHead><TableHead className="text-xs text-right">ECS</TableHead><TableHead className="text-xs">Modules</TableHead><TableHead className="text-xs text-right">Rec.</TableHead></TableRow></TableHeader>
                          <TableBody>{(diagnosticReport.candidateRegistry ?? []).map((row: any) => <TableRow key={row.efId}><TableCell className="font-mono text-xs">{row.efId}</TableCell><TableCell className="text-xs">{row.candidateModuleName ?? "—"}</TableCell><TableCell className="text-right font-mono text-xs">{row.ecs}</TableCell><TableCell className="text-xs font-mono">{(row.modulesInvolved ?? []).join(", ")}</TableCell><TableCell className="text-right font-mono text-xs">{row.recurrenceCount}</TableCell></TableRow>)}</TableBody>
                        </Table>
                        {!diagnosticReport.candidateRegistry?.length && <p className="text-sm text-muted-foreground text-center py-4">No candidates this run.</p>}
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s5" className="border border-border/30 rounded-md px-4">
                      <AccordionTrigger className="text-xs font-mono py-3">5. Containment Warnings</AccordionTrigger>
                      <AccordionContent>
                        {!diagnosticReport.containmentWarnings?.length ? <p className="text-sm text-muted-foreground text-center py-4">No containment warnings.</p> : (
                          <Table><TableHeader><TableRow><TableHead className="text-xs">EF-ID</TableHead><TableHead className="text-xs">Trigger</TableHead><TableHead className="text-xs">Risk</TableHead></TableRow></TableHeader>
                          <TableBody>{diagnosticReport.containmentWarnings.map((row: any) => <TableRow key={row.efId}><TableCell className="font-mono text-xs">{row.efId}</TableCell><TableCell className="text-xs">{row.triggerReason}</TableCell><TableCell><Badge variant="outline" className={`h-5 px-1.5 text-[10px] ${getRiskColor(row.riskClassification)}`}>{row.riskClassification}</Badge></TableCell></TableRow>)}</TableBody></Table>
                        )}
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s6" className="border border-border/30 rounded-md px-4">
                      <AccordionTrigger className="text-xs font-mono py-3">6. Approval Queue Recommendations</AccordionTrigger>
                      <AccordionContent>
                        {!diagnosticReport.approvalQueue?.length ? <p className="text-sm text-muted-foreground text-center py-4">No EFs currently meeting promotion criteria.</p> : (
                          <Table><TableHeader><TableRow><TableHead className="text-xs">EF-ID</TableHead><TableHead className="text-xs">Suggested Status</TableHead><TableHead className="text-xs text-right">ECS</TableHead><TableHead className="text-xs text-right">Rec.</TableHead></TableRow></TableHeader>
                          <TableBody>{diagnosticReport.approvalQueue.map((row: any) => <TableRow key={row.efId}><TableCell className="font-mono text-xs">{row.efId}</TableCell><TableCell><StatusBadge status={row.suggestedNextStatus} /></TableCell><TableCell className="text-right font-mono text-xs">{row.ecs}</TableCell><TableCell className="text-right font-mono text-xs">{row.recurrenceCount}</TableCell></TableRow>)}</TableBody></Table>
                        )}
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s7" className="border border-border/30 rounded-md px-4">
                      <AccordionTrigger className="text-xs font-mono py-3">7. Seed Match Report</AccordionTrigger>
                      <AccordionContent>
                        <p className="text-xs text-muted-foreground font-mono mb-3">{(diagnosticReport.seedMatchReport ?? []).filter((r: any) => r.matchedEfId).length} / 7 seeds matched this run</p>
                        <Table data-testid="table-seed-match-report">
                          <TableHeader><TableRow><TableHead className="text-xs">Seed ID</TableHead><TableHead className="text-xs">Name</TableHead><TableHead className="text-xs">Modules</TableHead><TableHead className="text-xs">Matched EF</TableHead><TableHead className="text-xs text-right">Overlap</TableHead></TableRow></TableHeader>
                          <TableBody>{(diagnosticReport.seedMatchReport ?? []).map((row: any) => <TableRow key={row.seedId}><TableCell className="font-mono text-xs text-amber-400">{row.seedId}</TableCell><TableCell className="text-xs">{row.seedName}</TableCell><TableCell className="text-xs font-mono">{(row.modules ?? []).join(", ")}</TableCell><TableCell className="font-mono text-xs">{row.matchedEfId ?? "—"}</TableCell><TableCell className="text-right font-mono text-xs">{row.moduleOverlap ?? 0}</TableCell></TableRow>)}</TableBody>
                        </Table>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s8" className="border border-border/30 rounded-md px-4">
                      <AccordionTrigger className="text-xs font-mono py-3">8. Dashboard Health Summary</AccordionTrigger>
                      <AccordionContent>
                        <Card className="border-border/30 bg-black/20 mb-3" data-testid="panel-health-summary">
                          <CardContent className="p-4">
                            {diagnosticReport.healthSummary?.pipelineStatus && (
                              <div className="mb-3">{getPipelineStatusBadge((diagnosticReport.healthSummary?.checks ?? []).map((c: any) => ({ ...c, status: c.status ?? "ok" })))}</div>
                            )}
                            <div className="flex flex-col gap-1.5 font-mono text-xs">
                              {(diagnosticReport.healthSummary?.checks ?? []).map((check: any) => (
                                <div key={check.id} className="flex items-center gap-3 py-1.5 px-3 rounded bg-white/5">
                                  <span className="w-8 font-bold text-muted-foreground">{check.id}</span>
                                  <span className="flex-1">{check.description}</span>
                                  <span className="text-muted-foreground italic text-[10px]">{check.detail}</span>
                                  {check.status === "ok" ? <span className="text-green-500">✓</span> : check.status === "warning" ? <span className="text-orange-500">⚠</span> : <span className="text-red-500">✗</span>}
                                </div>
                              ))}
                            </div>
                          </CardContent>
                        </Card>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s9" className="border border-border/30 rounded-md px-4">
                      <AccordionTrigger className="text-xs font-mono py-3">9. Failure Map</AccordionTrigger>
                      <AccordionContent>
                        <div className="flex flex-col gap-3">
                          {diagnosticReport.failureMap?.branchFailures?.length ? (
                            <Table><TableHeader><TableRow><TableHead className="text-xs">Branch</TableHead><TableHead className="text-xs">Status</TableHead><TableHead className="text-xs">Error</TableHead><TableHead className="text-xs text-right">Duration</TableHead></TableRow></TableHeader>
                            <TableBody>{diagnosticReport.failureMap.branchFailures.map((row: any) => <TableRow key={row.branchId}><TableCell className="font-mono text-xs">{row.branchId}</TableCell><TableCell><Badge variant="destructive" className="h-5 text-[10px]">{row.status}</Badge></TableCell><TableCell className="text-xs text-red-400/80">{row.error ?? "—"}</TableCell><TableCell className="text-right font-mono text-xs">{row.durationMs}ms</TableCell></TableRow>)}</TableBody></Table>
                          ) : <p className="text-sm text-muted-foreground text-center py-4">No branch failures.</p>}
                          {diagnosticReport.failureMap?.terminationInfo && (
                            <Card className="border-border/30 bg-black/20"><CardContent className="p-4 text-xs font-mono"><span className="text-muted-foreground">Termination: </span>{diagnosticReport.failureMap.terminationInfo.condition ?? "Run completed normally"}</CardContent></Card>
                          )}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                    <AccordionItem value="s10" className="border border-border/30 rounded-md px-4">
                      <AccordionTrigger className="text-xs font-mono py-3">10. Emergence Map</AccordionTrigger>
                      <AccordionContent>
                        <div className="overflow-x-auto">
                          <table className="text-xs font-mono w-full" data-testid="table-emergence-map">
                            <thead>
                              <tr>
                                <th className="text-left p-2 text-muted-foreground">Branch \ EF</th>
                                {(diagnosticReport.emergenceMap?.efIds ?? []).map((efId: string) => <th key={efId} className="p-2 text-muted-foreground">{efId.replace("EF-","")}</th>)}
                              </tr>
                            </thead>
                            <tbody>
                              {(diagnosticReport.emergenceMap?.rows ?? []).map((row: any) => (
                                <tr key={row.branchId} className="border-t border-border/20">
                                  <td className="p-2 text-muted-foreground">{row.branchId}</td>
                                  {(row.cells ?? []).map((cell: string, ci: number) => (
                                    <td key={ci} className={`p-2 text-center ${cell === "First" ? "text-green-400" : cell === "Also" ? "text-blue-400" : "text-muted-foreground/30"}`}>{cell || "—"}</td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                  </Accordion>
                </CardContent>
              </Card>
            )}

            {/* Config Form — shown when no active/recent run */}
            {!isRunning && !hasRun && (
              <Card className="border-border/50">
                <CardHeader className="p-4 border-b border-border/20">
                  <CardTitle className="text-sm font-mono">Launch Stress Test</CardTitle>
                  <CardDescription className="text-xs">Configure and run the EFDL stress test across all 8 interpretation branches</CardDescription>
                </CardHeader>
                <CardContent className="p-4 flex flex-col gap-5">
                  <div className="flex flex-col gap-2">
                    <Label className="text-xs font-mono uppercase">Symbolic Object Input</Label>
                    <Textarea
                      value={stressInput}
                      onChange={e => setStressInput(e.target.value)}
                      placeholder="Enter the symbolic object to analyze across all 8 interpretation branches..."
                      className="min-h-[80px] font-mono text-sm"
                      data-testid="input-stress-subject"
                    />
                  </div>
                  <details>
                    <summary className="text-xs font-mono text-muted-foreground cursor-pointer select-none hover:text-foreground transition-colors">▶ Execution Safety Limits (Advanced)</summary>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-3">
                      {([["Max Runtime (s)", "maxRuntimeSeconds"], ["Max Phase Cycles", "maxPhaseCycles"], ["Max Recursion Depth", "maxRecursionDepth"], ["Max EF Per Run", "maxEfPerRun"]] as [string, keyof typeof stressLimits][]).map(([label, key]) => (
                        <div key={key} className="flex flex-col gap-1">
                          <Label className="text-[10px] font-mono text-muted-foreground uppercase">{label}</Label>
                          <Input type="number" value={stressLimits[key]} onChange={e => setStressLimits(prev => ({ ...prev, [key]: Number(e.target.value) }))} className="h-8 text-sm font-mono" data-testid={`input-limit-${key.replace(/([A-Z])/g, "-$1").toLowerCase()}`} />
                        </div>
                      ))}
                    </div>
                  </details>
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <Label className="text-xs font-mono uppercase">Interpretation Branches</Label>
                      <button type="button" className="text-xs text-primary hover:underline font-mono" data-testid="link-branch-select-all" onClick={() => setSelectedBranches(selectedBranches.length === BRANCH_DEFS.length ? [] : BRANCH_DEFS.map(b => b.id))}>
                        {selectedBranches.length === BRANCH_DEFS.length ? "Deselect All" : "Select All"}
                      </button>
                    </div>
                    <Card className="border-border/30 bg-black/10">
                      <CardContent className="p-4 grid grid-cols-1 md:grid-cols-2 gap-2">
                        {BRANCH_DEFS.map(branch => (
                          <div key={branch.id} className="flex items-center gap-2">
                            <Checkbox id={branch.id} checked={selectedBranches.includes(branch.id)} onCheckedChange={checked => setSelectedBranches(checked ? [...selectedBranches, branch.id] : selectedBranches.filter(id => id !== branch.id))} data-testid={`checkbox-branch-${branch.id.slice(-2)}`} />
                            <label htmlFor={branch.id} className="text-xs cursor-pointer select-none">{branch.name}</label>
                          </div>
                        ))}
                      </CardContent>
                    </Card>
                  </div>
                  <Button
                    className="bg-amber-600 hover:bg-amber-700 text-white gap-2 font-bold"
                    size="lg"
                    disabled={!stressInput.trim() || startStressMutation.isPending}
                    onClick={() => startStressMutation.mutate()}
                    data-testid="button-launch-stress-test"
                  >
                    <Zap className="w-4 h-4" /> Launch Stress Test
                  </Button>
                </CardContent>
              </Card>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
