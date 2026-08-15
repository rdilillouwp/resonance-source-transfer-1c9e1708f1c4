import { WolfPageHeader } from "@/components/wolf-page-header";
import { useQuery, useMutation } from "@tanstack/react-query";
import { adminFetch, queryClient } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { SectionHelper } from "@/components/section-helper";
import { useToast } from "@/hooks/use-toast";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Loader2, Play, Download, Database, Trophy, BarChart3, Plus, Edit2, Trash2,
  CheckCircle, XCircle, Star, StarOff, Archive, ArchiveRestore,
  Copy, Eye, EyeOff, ChevronDown, ChevronRight, ShieldCheck, ShieldX, Minus,
  ShieldAlert, AlertTriangle, Search, GitBranch, ExternalLink, Upload,
  Zap, Clock, Settings2,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

interface BenchmarkResult {
  id: number;
  benchmarkId: number;
  runId: number | null;
  baselineModel: string | null;
  pipelineModel: string | null;
  singlePassOutput: string | null;
  pipelineOutput: string | null;
  singlePassScore: number | null;
  pipelineScore: number | null;
  contradictionCountSingle: number | null;
  contradictionCountPipeline: number | null;
  citationCountSingle: number | null;
  citationCountPipeline: number | null;
  structuralScoreSingle: number | null;
  structuralScorePipeline: number | null;
  clarityScoreSingle: number | null;
  clarityScorePipeline: number | null;
  findingSpecificitySingle: number | null;
  findingSpecificityPipeline: number | null;
  verdict: string | null;
  status: string;
  errorMessage: string | null;
  scoredAt: string | null;
  pipelineSessionId: number | null;
  deliveryTier?: string | null;
  createdAt: string;
}

interface BenchmarkWithResults {
  id: number;
  inputText: string;
  category: string;
  createdAt: string;
  results: BenchmarkResult[];
}

interface BenchmarkCase {
  id: number;
  slug: string;
  title: string;
  category: string;
  prompt: string;
  baselineOutput: string;
  protocolOutput: string;
  protocolStatus: string;
  whatBaselineMissed: string;
  whatProtocolAdded: string;
  verdict: string;
  confidence: string;
  evaluatorRationale: string;
  sourceType: string;
  sessionId: number | null;
  baselineIssues: string[];
  protocolAdvantages: string[];
  methodologyLabel: string | null;
  approved: boolean;
  featured: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

interface BenchmarkRun {
  id: number;
  name: string | null;
  status: string;
  baselineModel: string;
  pipelineModel: string;
  totalScenarios: number;
  completedScenarios: number;
  failedScenarios: number;
  protocolWins: number;
  baselineWins: number;
  ties: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

interface AggregateData {
  totalBenchmarks: number;
  totalResults: number;
  totalCompleted: number;
  protocolWins: number;
  baselineWins: number;
  ties: number;
  winRate: number;
  avgScoreDelta: number;
  winRateByCategory: Record<string, { total: number; wins: number; rate: number }>;
  metricAverages: Record<string, number>;
  totalResultsUnfiltered?: number;
  deliveryTierCounts?: Record<string, number>;
  deliveryTiersEnabled?: boolean;
  appliedTierFilter?: string | null;
}

type DeliveryTierFilter = "ALL" | "certified" | "advisory" | "withheld" | "UNRATED";

const CYAN = "rgba(45,212,216,";
const CATEGORY_COLORS: Record<string, string> = {
  personal: "#a78bfa",
  legal: "#f59e0b",
  creative: "#34d399",
  corporate: "#60a5fa",
  social: "#f472b6",
  financial: "#22c55e",
  career: "#06b6d4",
  ethical: "#ef4444",
  medical: "#8b5cf6",
};

const CATEGORY_LABELS: Record<string, string> = {
  hardlock: "Failure Prevention",
  contradiction_detection: "Contradiction Detection",
  unsupported_certainty: "Unsupported Certainty",
  ambiguous_decision_quality: "Decision Quality",
  crux_detection: "Crux Detection",
};

const CATEGORY_ICONS: Record<string, typeof ShieldAlert> = {
  hardlock: ShieldAlert,
  contradiction_detection: AlertTriangle,
  unsupported_certainty: Search,
  ambiguous_decision_quality: GitBranch,
  crux_detection: Eye,
};

const VERDICT_COLORS: Record<string, string> = {
  protocol_win: "text-green-400 border-green-500/25 bg-green-500/10",
  baseline_win: "text-red-400 border-red-500/25 bg-red-500/10",
  mixed: "text-amber-400 border-amber-500/25 bg-amber-500/10",
};

function CaseVerdictBadge({ verdict }: { verdict: string }) {
  const Icon = verdict === "protocol_win" ? ShieldCheck : verdict === "baseline_win" ? ShieldX : Minus;
  return (
    <Badge variant="outline" data-testid={`badge-verdict-${verdict}`} className={`text-xs font-mono ${VERDICT_COLORS[verdict] || VERDICT_COLORS.mixed}`}>
      <Icon className="w-3 h-3 mr-1" />
      {verdict.replace(/_/g, " ").toUpperCase()}
    </Badge>
  );
}

function RunnerVerdictBadge({ verdict }: { verdict: string | null }) {
  if (!verdict) return <Badge variant="outline" className="text-muted-foreground/60 border">Pending</Badge>;
  const isWin = verdict === "PROTOCOL_WIN" || verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS";
  const isLoss = verdict === "BASELINE_WIN";
  const label = verdict.replace(/_/g, " ");
  return (
    <Badge
      variant="outline"
      data-testid={`badge-verdict-${verdict}`}
      className={`text-xs font-mono ${
        isWin ? "text-green-400 border-green-500/25 bg-green-500/10" :
        isLoss ? "text-red-400 border-red-500/25 bg-red-500/10" :
        "text-amber-400 border-amber-500/25 bg-amber-500/10"
      }`}
    >
      {isWin ? <CheckCircle className="w-3 h-3 mr-1" /> : isLoss ? <XCircle className="w-3 h-3 mr-1" /> : <Minus className="w-3 h-3 mr-1" />}
      {label}
    </Badge>
  );
}

function MetricCompare({ label, single, pipeline }: { label: string; single: number | null; pipeline: number | null }) {
  const s = single ?? 0;
  const p = pipeline ?? 0;
  const diff = p - s;
  return (
    <div className="flex items-center justify-between py-1.5 px-2 rounded" style={{ background: "rgba(255,255,255,0.02)" }}>
      <span className="text-xs font-mono text-muted-foreground">{label}</span>
      <div className="flex items-center gap-3 text-xs font-mono">
        <span className="text-muted-foreground">{s}</span>
        <span className="text-muted-foreground/40">vs</span>
        <span className={diff > 0 ? "text-green-400" : diff < 0 ? "text-red-400" : "text-muted-foreground"}>{p}</span>
        {diff !== 0 && (
          <span className={`text-xs ${diff > 0 ? "text-green-400/60" : "text-red-400/60"}`}>
            ({diff > 0 ? "+" : ""}{diff})
          </span>
        )}
      </div>
    </div>
  );
}

function ProgressBar({ completed, total, failed }: { completed: number; total: number; failed: number }) {
  const pct = total > 0 ? Math.round(((completed + failed) / total) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs font-mono text-muted-foreground">
        <span>{completed + failed} / {total}</span>
        <span>{pct}%</span>
      </div>
      <div className="w-full h-1.5 bg-card/50 rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${pct}%`,
            background: `linear-gradient(90deg, rgba(45,212,216,0.6), rgba(34,197,94,0.6))`,
          }}
        />
      </div>
    </div>
  );
}

const EMPTY_FORM: Partial<BenchmarkCase> = {
  slug: "",
  title: "",
  category: "hardlock",
  prompt: "",
  baselineOutput: "",
  protocolOutput: "",
  protocolStatus: "completed",
  whatBaselineMissed: "",
  whatProtocolAdded: "",
  verdict: "protocol_win",
  confidence: "high",
  evaluatorRationale: "",
  sourceType: "controlled_case",
  baselineIssues: [],
  protocolAdvantages: [],
  methodologyLabel: "",
  approved: false,
  featured: false,
};

function CaseFormDialog({
  open,
  onClose,
  initialData,
  mode,
}: {
  open: boolean;
  onClose: () => void;
  initialData: Partial<BenchmarkCase>;
  mode: "create" | "edit";
}) {
  const { toast } = useToast();
  const [form, setForm] = useState<Partial<BenchmarkCase>>(initialData);
  const [baselineIssuesText, setBaselineIssuesText] = useState((initialData.baselineIssues || []).join("\n"));
  const [protocolAdvantagesText, setProtocolAdvantagesText] = useState((initialData.protocolAdvantages || []).join("\n"));

  const mutation = useMutation({
    mutationFn: async (data: Partial<BenchmarkCase>) => {
      const body = {
        ...data,
        baselineIssues: baselineIssuesText.split("\n").filter(Boolean),
        protocolAdvantages: protocolAdvantagesText.split("\n").filter(Boolean),
      };
      const url = mode === "create" ? "/api/admin/benchmark-cases" : `/api/admin/benchmark-cases/${initialData.id}`;
      const method = mode === "create" ? "POST" : "PUT";
      const res = await adminFetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Failed to save");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmark-cases"] });
      toast({ title: mode === "create" ? "Case created" : "Case updated" });
      onClose();
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const setField = (key: string, value: any) => setForm(prev => ({ ...prev, [key]: value }));

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto bg-[#0a0f18] border">
        <DialogHeader>
          <DialogTitle className="font-mono text-foreground/80">{mode === "create" ? "Create Benchmark Case" : "Edit Benchmark Case"}</DialogTitle>
          <DialogDescription className="sr-only">Form to {mode === "create" ? "create a new" : "edit the"} benchmark case definition.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1">Slug</label>
              <Input data-testid="input-slug" value={form.slug || ""} onChange={e => setField("slug", e.target.value)} className="font-mono text-xs bg-card/60 border" />
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1">Title</label>
              <Input data-testid="input-title" value={form.title || ""} onChange={e => setField("title", e.target.value)} className="font-mono text-xs bg-card/60 border" />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1">Category</label>
              <Select value={form.category || "hardlock"} onValueChange={v => setField("category", v)}>
                <SelectTrigger data-testid="select-category" className="font-mono text-xs bg-card/60 border"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="hardlock">Hardlock</SelectItem>
                  <SelectItem value="contradiction_detection">Contradiction Detection</SelectItem>
                  <SelectItem value="unsupported_certainty">Unsupported Certainty</SelectItem>
                  <SelectItem value="ambiguous_decision_quality">Decision Quality</SelectItem>
                  <SelectItem value="crux_detection">Crux Detection</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1">Verdict</label>
              <Select value={form.verdict || "protocol_win"} onValueChange={v => setField("verdict", v)}>
                <SelectTrigger data-testid="select-verdict" className="font-mono text-xs bg-card/60 border"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="protocol_win">Protocol Win</SelectItem>
                  <SelectItem value="baseline_win">Baseline Win</SelectItem>
                  <SelectItem value="mixed">Mixed</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1">Confidence</label>
              <Select value={form.confidence || "high"} onValueChange={v => setField("confidence", v)}>
                <SelectTrigger data-testid="select-confidence" className="font-mono text-xs bg-card/60 border"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1">Source Type</label>
              <Select value={form.sourceType || "controlled_case"} onValueChange={v => setField("sourceType", v)}>
                <SelectTrigger data-testid="select-source-type" className="font-mono text-xs bg-card/60 border"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="live_session">Live Session</SelectItem>
                  <SelectItem value="curated_real_case">Curated Real Case</SelectItem>
                  <SelectItem value="controlled_case">Controlled Case</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1">Protocol Status</label>
              <Select value={form.protocolStatus || "completed"} onValueChange={v => setField("protocolStatus", v)}>
                <SelectTrigger data-testid="select-protocol-status" className="font-mono text-xs bg-card/60 border"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="completed">Completed</SelectItem>
                  <SelectItem value="flagged">Flagged</SelectItem>
                  <SelectItem value="hardlocked">Hardlocked</SelectItem>
                  <SelectItem value="failed_safely">Failed Safely</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1">Methodology Label</label>
              <Input data-testid="input-methodology" value={form.methodologyLabel || ""} onChange={e => setField("methodologyLabel", e.target.value)} className="font-mono text-xs bg-card/60 border" />
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1">Session ID (optional)</label>
              <Input data-testid="input-session-id" type="number" value={form.sessionId ?? ""} onChange={e => setField("sessionId", e.target.value ? parseInt(e.target.value) : null)} className="font-mono text-xs bg-card/60 border" placeholder="Link to session" />
            </div>
          </div>

          <div>
            <label className="text-xs font-mono text-muted-foreground block mb-1">Prompt</label>
            <Textarea data-testid="input-prompt" value={form.prompt || ""} onChange={e => setField("prompt", e.target.value)} rows={3} className="font-mono text-xs bg-card/60 border" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1">Baseline Output</label>
              <Textarea data-testid="input-baseline-output" value={form.baselineOutput || ""} onChange={e => setField("baselineOutput", e.target.value)} rows={6} className="font-mono text-xs bg-card/60 border" />
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1">Protocol Output</label>
              <Textarea data-testid="input-protocol-output" value={form.protocolOutput || ""} onChange={e => setField("protocolOutput", e.target.value)} rows={6} className="font-mono text-xs bg-card/60 border" />
            </div>
          </div>

          <div>
            <label className="text-xs font-mono text-muted-foreground block mb-1">What Baseline Missed</label>
            <Textarea data-testid="input-what-missed" value={form.whatBaselineMissed || ""} onChange={e => setField("whatBaselineMissed", e.target.value)} rows={2} className="font-mono text-xs bg-card/60 border" />
          </div>

          <div>
            <label className="text-xs font-mono text-muted-foreground block mb-1">What Protocol Added</label>
            <Textarea data-testid="input-what-added" value={form.whatProtocolAdded || ""} onChange={e => setField("whatProtocolAdded", e.target.value)} rows={2} className="font-mono text-xs bg-card/60 border" />
          </div>

          <div>
            <label className="text-xs font-mono text-muted-foreground block mb-1">Evaluator Rationale</label>
            <Textarea data-testid="input-rationale" value={form.evaluatorRationale || ""} onChange={e => setField("evaluatorRationale", e.target.value)} rows={3} className="font-mono text-xs bg-card/60 border" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1">Baseline Issues (one per line)</label>
              <Textarea data-testid="input-baseline-issues" value={baselineIssuesText} onChange={e => setBaselineIssuesText(e.target.value)} rows={3} className="font-mono text-xs bg-card/60 border" />
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1">Protocol Advantages (one per line)</label>
              <Textarea data-testid="input-protocol-advantages" value={protocolAdvantagesText} onChange={e => setProtocolAdvantagesText(e.target.value)} rows={3} className="font-mono text-xs bg-card/60 border" />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button variant="ghost" size="sm" onClick={onClose} data-testid="button-cancel" className="font-mono text-xs">Cancel</Button>
            <Button
              size="sm"
              onClick={() => mutation.mutate(form)}
              disabled={mutation.isPending}
              data-testid="button-save-case"
              className="font-mono text-xs"
            >
              {mutation.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : null}
              {mode === "create" ? "Create Case" : "Save Changes"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function AdminBenchmarks() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<"runner" | "cases">("runner");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editCase, setEditCase] = useState<BenchmarkCase | null>(null);
  const [filter, setFilter] = useState<"all" | "approved" | "draft" | "archived">("all");
  const [convertSessionId, setConvertSessionId] = useState("");
  const [showOutputId, setShowOutputId] = useState<number | null>(null);
  const [statsOpen, setStatsOpen] = useState(true);
  const [runsOpen, setRunsOpen] = useState(true);
  const [configOpen, setConfigOpen] = useState(false);
  const [baselineModel, setBaselineModel] = useState("gpt-4o");
  const [pipelineModel, setPipelineModel] = useState("gpt-4o");
  const [selectedRunId, setSelectedRunId] = useState<number | null>(null);
  const [tierFilter, setTierFilter] = useState<DeliveryTierFilter>("ALL");

  const { data: availableModels } = useQuery<{ id: string; label: string; tier: string }[]>({
    queryKey: ["/api/admin/benchmarks/models"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/benchmarks/models");
      if (!res.ok) return [];
      return res.json();
    },
    staleTime: 60000,
  });

  const { data: cases, isLoading: casesLoading } = useQuery<BenchmarkCase[]>({
    queryKey: ["/api/admin/benchmark-cases"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/benchmark-cases");
      if (!res.ok) throw new Error("Failed to load benchmark cases");
      return res.json();
    },
    refetchInterval: 10000,
  });

  const { data: benchmarks, isLoading: benchmarksLoading } = useQuery<BenchmarkWithResults[]>({
    queryKey: ["/api/admin/benchmarks", selectedRunId, tierFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (selectedRunId) params.set("runId", String(selectedRunId));
      if (tierFilter !== "ALL") params.set("tier", tierFilter);
      const qs = params.toString();
      const url = qs ? `/api/admin/benchmarks?${qs}` : "/api/admin/benchmarks";
      const res = await adminFetch(url);
      if (!res.ok) throw new Error("Failed to load benchmarks");
      return res.json();
    },
    refetchInterval: 10000,
  });

  const { data: aggregate } = useQuery<AggregateData>({
    queryKey: ["/api/admin/benchmarks/aggregate", selectedRunId, tierFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (selectedRunId) params.set("runId", String(selectedRunId));
      if (tierFilter !== "ALL") params.set("tier", tierFilter);
      const qs = params.toString();
      const url = qs ? `/api/admin/benchmarks/aggregate?${qs}` : "/api/admin/benchmarks/aggregate";
      const res = await adminFetch(url);
      if (!res.ok) throw new Error("Failed to load aggregate data");
      return res.json();
    },
    refetchInterval: 15000,
  });

  const { data: runs } = useQuery<BenchmarkRun[]>({
    queryKey: ["/api/admin/benchmarks/runs"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/benchmarks/runs");
      if (!res.ok) throw new Error("Failed to load runs");
      return res.json();
    },
    refetchInterval: 8000,
  });

  const caseSeedMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/admin/benchmark-cases/seed", { method: "POST" });
      if (!res.ok) throw new Error("Failed to seed benchmark cases");
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmark-cases"] });
      toast({ title: "Seed data loaded", description: `${data.count} benchmark cases created` });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to seed", description: err.message, variant: "destructive" });
    },
  });

  const runnerSeedMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/admin/benchmarks/seed", { method: "POST" });
      if (!res.ok) throw new Error("Failed to seed benchmarks");
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmarks"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmarks/aggregate"] });
      toast({ title: "Seed data loaded", description: `${data.count} curated benchmark scenarios are ready` });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to seed", description: err.message, variant: "destructive" });
    },
  });

  const actionMutation = useMutation({
    mutationFn: async ({ id, action }: { id: number; action: string }) => {
      const res = await adminFetch(`/api/admin/benchmark-cases/${id}/${action}`, { method: "POST" });
      if (!res.ok) throw new Error(`Failed to ${action}`);
      return res.json();
    },
    onSuccess: (_, { action }) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmark-cases"] });
      toast({ title: `Case ${action}d` });
    },
    onError: (err: Error) => {
      toast({ title: "Action failed", description: err.message, variant: "destructive" });
    },
  });

  const convertMutation = useMutation({
    mutationFn: async (sessionId: string) => {
      const res = await adminFetch("/api/admin/benchmark-cases/convert-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: parseInt(sessionId) }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.message || "Failed to convert session");
      }
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmark-cases"] });
      toast({ title: "Session converted to benchmark case (draft)" });
      setConvertSessionId("");
    },
    onError: (err: Error) => {
      toast({ title: "Convert failed", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await adminFetch(`/api/admin/benchmark-cases/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmark-cases"] });
      toast({ title: "Case deleted" });
    },
    onError: (err: Error) => {
      toast({ title: "Delete failed", description: err.message, variant: "destructive" });
    },
  });

  const runMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await adminFetch(`/api/admin/benchmarks/${id}/run`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baselineModel, pipelineModel }),
      });
      if (!res.ok) throw new Error("Failed to run benchmark");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmarks"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmarks/aggregate"] });
      toast({ title: "Benchmark run started" });
    },
    onError: (err: Error) => {
      toast({ title: "Run failed", description: err.message, variant: "destructive" });
    },
  });

  const batchMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/admin/benchmarks/run-batch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          baselineModel,
          pipelineModel,
          limit: 25,
          name: `${baselineModel} (raw) vs Pipeline(${pipelineModel})`,
        }),
      });
      if (!res.ok) throw new Error("Failed to start batch run");
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmarks"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmarks/aggregate"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmarks/runs"] });
      toast({ title: "Batch run started", description: `${data.started} scenarios queued` });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to start batch", description: err.message, variant: "destructive" });
    },
  });

  const handleExport = async () => {
    const res = await adminFetch("/api/admin/benchmarks/export");
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `benchmark-results-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredCases = (cases || []).filter(c => {
    if (filter === "approved") return c.approved && !c.archived;
    if (filter === "draft") return !c.approved && !c.archived;
    if (filter === "archived") return c.archived;
    return true;
  });

  const caseStats = {
    total: (cases || []).length,
    approved: (cases || []).filter(c => c.approved && !c.archived).length,
    drafts: (cases || []).filter(c => !c.approved && !c.archived).length,
    archived: (cases || []).filter(c => c.archived).length,
    featured: (cases || []).filter(c => c.featured).length,
    protocolWins: (cases || []).filter(c => c.verdict === "protocol_win").length,
    baselineWins: (cases || []).filter(c => c.verdict === "baseline_win").length,
    mixed: (cases || []).filter(c => c.verdict === "mixed").length,
  };

  const hasData = benchmarks && benchmarks.length > 0;
  const activeRun = runs?.find(r => r.status === "running");

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex items-center justify-between">
        <div>
          <WolfPageHeader title="Benchmark Proving Ground" subtitle="Evidence-based performance validation" icon={Trophy} />
          <SectionHelper text="Run automated benchmarks and curate evidence cases proving RESONANCE delivers measurably better answers" />
        </div>
      </div>

      <div className="flex items-center gap-2 border-b border pb-2">
        <Button
          variant={activeTab === "runner" ? "secondary" : "ghost"}
          size="sm"
          onClick={() => setActiveTab("runner")}
          data-testid="tab-runner"
          className="font-mono text-xs"
        >
          <Zap className="w-3 h-3 mr-1" />
          Automated Runner
        </Button>
        <Button
          variant={activeTab === "cases" ? "secondary" : "ghost"}
          size="sm"
          onClick={() => setActiveTab("cases")}
          data-testid="tab-cases"
          className="font-mono text-xs"
        >
          <Edit2 className="w-3 h-3 mr-1" />
          Curated Cases
        </Button>
      </div>

      {activeTab === "runner" && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {(!benchmarks || benchmarks.length === 0) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => runnerSeedMutation.mutate()}
                disabled={runnerSeedMutation.isPending}
                data-testid="button-seed-benchmarks"
                className="font-mono text-xs"
              >
                {runnerSeedMutation.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Database className="w-3 h-3 mr-1" />}
                Load Seed Scenarios
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={handleExport}
              data-testid="button-export"
              className="font-mono text-xs ml-auto"
            >
              <Download className="w-3 h-3 mr-1" />
              Export
            </Button>
          </div>

          {hasData && (
            <Card className="" data-testid="card-run-config">
              <CardContent className="p-4">
                <Collapsible open={configOpen} onOpenChange={setConfigOpen}>
                  <CollapsibleTrigger className="w-full flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Settings2 className="w-4 h-4" style={{ color: `${CYAN}0.6)` }} />
                      <span className="text-xs font-mono uppercase tracking-wider" style={{ color: `${CYAN}0.6)` }}>Run Configuration</span>
                    </div>
                    {configOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
                  </CollapsibleTrigger>
                  <CollapsibleContent className="mt-4 space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Baseline Model (raw single-pass)</label>
                        <Select value={baselineModel} onValueChange={setBaselineModel}>
                          <SelectTrigger className="font-mono text-xs" data-testid="select-baseline-model">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(availableModels || []).map((m) => (
                              <SelectItem key={m.id} value={m.id}>{m.label} ({m.tier})</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <label className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Pipeline Model (RESONANCE)</label>
                        <Select value={pipelineModel} onValueChange={setPipelineModel}>
                          <SelectTrigger className="font-mono text-xs" data-testid="select-pipeline-model">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(availableModels || []).map((m) => (
                              <SelectItem key={m.id} value={m.id}>{m.label} ({m.tier})</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 pt-2">
                      <Button
                        onClick={() => batchMutation.mutate()}
                        disabled={batchMutation.isPending || !!activeRun}
                        data-testid="button-run-batch"
                        className="font-mono text-xs"
                        size="sm"
                      >
                        {batchMutation.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Zap className="w-3 h-3 mr-1" />}
                        Run Full Benchmark Suite
                      </Button>
                      {activeRun && (
                        <span className="text-xs font-mono text-amber-400/70 flex items-center gap-1">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Run in progress...
                        </span>
                      )}
                      <span className="text-xs font-mono text-muted-foreground/60 ml-auto">
                        {baselineModel} (raw) vs Pipeline({pipelineModel})
                      </span>
                    </div>
                  </CollapsibleContent>
                </Collapsible>
              </CardContent>
            </Card>
          )}

          {activeRun && (
            <Card className="border-amber-500/20" data-testid="card-active-run">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                    <span className="text-sm font-mono text-foreground/80">Active Run: {activeRun.name || `Run #${activeRun.id}`}</span>
                  </div>
                  <Badge variant="outline" className="text-xs font-mono text-amber-400 border-amber-500/25 bg-amber-500/10">
                    {activeRun.completedScenarios + activeRun.failedScenarios} / {activeRun.totalScenarios}
                  </Badge>
                </div>
                <ProgressBar
                  completed={activeRun.completedScenarios}
                  total={activeRun.totalScenarios}
                  failed={activeRun.failedScenarios}
                />
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                  <div className="rounded p-2" style={{ background: "rgba(34,197,94,0.1)" }}>
                    <span className="text-green-400">{activeRun.protocolWins}</span>
                    <span className="text-muted-foreground/60 ml-1">wins</span>
                  </div>
                  <div className="rounded p-2" style={{ background: "rgba(239,68,68,0.1)" }}>
                    <span className="text-red-400">{activeRun.baselineWins}</span>
                    <span className="text-muted-foreground/60 ml-1">losses</span>
                  </div>
                  <div className="rounded p-2" style={{ background: "rgba(245,158,11,0.1)" }}>
                    <span className="text-amber-400">{activeRun.ties}</span>
                    <span className="text-muted-foreground/60 ml-1">ties</span>
                  </div>
                  <div className="rounded p-2" style={{ background: "rgba(239,68,68,0.05)" }}>
                    <span className="text-red-400/60">{activeRun.failedScenarios}</span>
                    <span className="text-muted-foreground/60 ml-1">failed</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {aggregate?.deliveryTiersEnabled && (
            <Card className="mb-2" data-testid="card-delivery-tier-buckets">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4" style={{ color: `${CYAN}0.5)` }} />
                    <span className="text-xs font-mono uppercase tracking-wider" style={{ color: `${CYAN}0.5)` }}>
                      Delivery Tier (canonical)
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono text-muted-foreground">Filter:</span>
                    <select
                      data-testid="select-benchmark-tier-filter"
                      value={tierFilter}
                      onChange={(e) => setTierFilter(e.target.value as DeliveryTierFilter)}
                      className="bg-black/40 border border rounded px-2 py-1 text-xs font-mono text-white"
                    >
                      <option value="ALL">All tiers</option>
                      <option value="certified">Certified only</option>
                      <option value="advisory">Provisional only</option>
                      <option value="withheld">Failed only</option>
                      <option value="UNRATED">Unrated only</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {(["certified", "advisory", "withheld", "UNRATED"] as const).map((t) => {
                    const count = aggregate.deliveryTierCounts?.[t] ?? 0;
                    const total = aggregate.totalResultsUnfiltered ?? 0;
                    const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                    const color = t === "certified" ? "green" : t === "advisory" ? "amber" : t === "withheld" ? "red" : "cyan";
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTierFilter(t === tierFilter ? "ALL" : t)}
                        data-testid={`button-tier-bucket-${t.toLowerCase()}`}
                        className={`text-left rounded-lg p-3 transition border ${tierFilter === t ? "border-white/40" : "border"}`}
                        style={{ background: "rgba(255,255,255,0.02)" }}
                      >
                        <div className="text-xs font-mono uppercase tracking-wider text-muted-foreground">{t}</div>
                        <div className={`text-2xl font-bold font-mono mt-1 text-${color}-400`}>{count}</div>
                        <div className="text-xs font-mono text-muted-foreground/60">{pct}% of {total}</div>
                      </button>
                    );
                  })}
                </div>
                {aggregate.appliedTierFilter && (
                  <div className="text-xs font-mono text-muted-foreground" data-testid="text-applied-tier-filter">
                    Showing only <span className="text-white">{aggregate.appliedTierFilter}</span> runs.{" "}
                    <button type="button" onClick={() => setTierFilter("ALL")} className="underline" data-testid="button-clear-tier-filter">
                      Clear filter
                    </button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {aggregate && aggregate.totalCompleted > 0 && (
            <Collapsible open={statsOpen} onOpenChange={setStatsOpen}>
              <CollapsibleTrigger className="w-full flex items-center justify-between px-1 py-2 mb-2">
                <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest">Aggregate Statistics</span>
                {statsOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
                  <StatCard label="Win Rate" value={`${aggregate.winRate}%`} sub={`${aggregate.protocolWins} of ${aggregate.totalCompleted} runs`} color="green" />
                  <StatCard label="Avg Score Delta" value={aggregate.avgScoreDelta > 0 ? `+${aggregate.avgScoreDelta}` : `${aggregate.avgScoreDelta}`} sub="pipeline - baseline" color={aggregate.avgScoreDelta > 0 ? "green" : "red"} />
                  <StatCard label="Protocol Wins" value={aggregate.protocolWins} color="green" />
                  <StatCard label="Baseline Wins" value={aggregate.baselineWins} color="red" />
                  <StatCard label="Ties / Inconclusive" value={aggregate.ties} color="amber" />
                  <StatCard label="Total Completed" value={aggregate.totalCompleted} sub={`of ${aggregate.totalResults} runs`} color="cyan" />
                </div>

                {Object.keys(aggregate.winRateByCategory).length > 0 && (
                  <Card className="" data-testid="card-category-win-rates">
                    <CardContent className="p-4">
                      <div className="flex items-center gap-2 mb-3">
                        <BarChart3 className="w-4 h-4" style={{ color: `${CYAN}0.5)` }} />
                        <span className="text-xs font-mono uppercase tracking-wider" style={{ color: `${CYAN}0.5)` }}>Win Rate by Category</span>
                      </div>
                      <div className="grid grid-cols-3 lg:grid-cols-5 gap-2">
                        {Object.entries(aggregate.winRateByCategory)
                          .filter(([, data]) => data.total > 0)
                          .map(([cat, data]) => (
                          <div key={cat} className="rounded-lg p-3" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.04)" }}>
                            <div className="flex items-center gap-1.5 mb-1">
                              <div className="w-2 h-2 rounded-full" style={{ background: CATEGORY_COLORS[cat] || "#888" }} />
                              <span className="text-xs font-mono text-foreground/70 capitalize">{cat}</span>
                            </div>
                            <div className="text-lg font-bold font-mono" style={{ color: CATEGORY_COLORS[cat] || "#888" }}>{data.rate}%</div>
                            <div className="text-xs font-mono text-muted-foreground/60">{data.wins}/{data.total} wins</div>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )}

                <Card className="" data-testid="card-metric-averages">
                  <CardContent className="p-4">
                    <div className="flex items-center gap-2 mb-3">
                      <BarChart3 className="w-4 h-4" style={{ color: `${CYAN}0.5)` }} />
                      <span className="text-xs font-mono uppercase tracking-wider" style={{ color: `${CYAN}0.5)` }}>Average Metrics (Single-Pass vs Pipeline)</span>
                    </div>
                    <div className="space-y-1">
                      <MetricCompare label="Overall Score" single={aggregate.metricAverages.singlePassScore} pipeline={aggregate.metricAverages.pipelineScore} />
                      <MetricCompare label="Structural Score" single={aggregate.metricAverages.structuralScoreSingle} pipeline={aggregate.metricAverages.structuralScorePipeline} />
                      <MetricCompare label="Clarity Score" single={aggregate.metricAverages.clarityScoreSingle} pipeline={aggregate.metricAverages.clarityScorePipeline} />
                      <MetricCompare label="Finding Specificity" single={aggregate.metricAverages.findingSpecificitySingle} pipeline={aggregate.metricAverages.findingSpecificityPipeline} />
                      <MetricCompare label="Citation Count" single={aggregate.metricAverages.citationCountSingle} pipeline={aggregate.metricAverages.citationCountPipeline} />
                      <MetricCompare label="Contradiction Count" single={aggregate.metricAverages.contradictionCountSingle} pipeline={aggregate.metricAverages.contradictionCountPipeline} />
                    </div>
                  </CardContent>
                </Card>
              </CollapsibleContent>
            </Collapsible>
          )}

          {runs && runs.length > 0 && (
            <Collapsible open={runsOpen} onOpenChange={setRunsOpen}>
              <CollapsibleTrigger className="w-full flex items-center justify-between px-1 py-2 mb-2">
                <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest">Run History ({runs.length})</span>
                {runsOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="space-y-2">
                  {runs.map(run => {
                    const isActive = run.status === "running";
                    const totalDone = run.completedScenarios + run.failedScenarios;
                    const winRate = run.completedScenarios > 0
                      ? Math.round((run.protocolWins / run.completedScenarios) * 100)
                      : 0;
                    const isSelected = selectedRunId === run.id;
                    return (
                      <Card
                        key={run.id}
                        className={`cursor-pointer transition-colors ${isSelected ? "ring-1 ring-cyan-500/30" : ""}`}
                        data-testid={`card-run-${run.id}`}
                        onClick={() => setSelectedRunId(isSelected ? null : run.id)}
                      >
                        <CardContent className="p-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              {isActive ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                              ) : run.status === "completed" ? (
                                <CheckCircle className="w-3.5 h-3.5 text-green-400" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-red-400" />
                              )}
                              <span className="text-xs font-mono text-foreground/75">{run.name || `Run #${run.id}`}</span>
                            </div>
                            <div className="flex items-center gap-3 text-xs font-mono">
                              <span className="text-muted-foreground/60">{run.baselineModel} vs Pipeline({run.pipelineModel})</span>
                              <span className="text-green-400">{run.protocolWins}W</span>
                              <span className="text-red-400">{run.baselineWins}L</span>
                              <span className="text-amber-400">{run.ties}T</span>
                              {run.completedScenarios > 0 && (
                                <Badge variant="outline" className={`text-xs font-mono ${winRate >= 50 ? "text-green-400 border-green-500/25" : "text-red-400 border-red-500/25"}`}>
                                  {winRate}%
                                </Badge>
                              )}
                              <span className="text-muted-foreground/60">{totalDone}/{run.totalScenarios}</span>
                              {run.startedAt && (
                                <span className="text-muted-foreground/40 flex items-center gap-1">
                                  <Clock className="w-3 h-3" />
                                  {new Date(run.startedAt).toLocaleDateString()}
                                </span>
                              )}
                            </div>
                          </div>
                          {isActive && (
                            <div className="mt-2">
                              <ProgressBar completed={run.completedScenarios} total={run.totalScenarios} failed={run.failedScenarios} />
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </CollapsibleContent>
            </Collapsible>
          )}

          {benchmarksLoading ? (
            <div className="space-y-3" data-testid="skeleton-benchmarks">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="rounded-xl border border-border/30 p-4 space-y-3">
                  <Skeleton className="h-3 w-32" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-3 w-24" />
                </div>
              ))}
            </div>
          ) : !hasData ? (
            <Card className="">
              <CardContent className="p-8 text-center">
                <Database className="w-8 h-8 mx-auto mb-3 text-muted-foreground/60" />
                <p className="text-sm text-muted-foreground font-mono mb-4">No benchmark data loaded yet</p>
                <Button
                  variant="outline"
                  onClick={() => runnerSeedMutation.mutate()}
                  disabled={runnerSeedMutation.isPending}
                  data-testid="button-seed-benchmarks-empty"
                  className="font-mono text-xs"
                >
                  {runnerSeedMutation.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Database className="w-3 h-3 mr-1" />}
                  Load 25 Curated Seed Scenarios
                </Button>
              </CardContent>
            </Card>
          ) : (
            <Card className="overflow-hidden" data-testid="table-benchmarks">
              <CardContent className="p-0">
                <div className="px-4 py-3 border-b border bg-card/40 flex items-center gap-2">
                  <Trophy className="w-4 h-4 text-muted-foreground" />
                  <span className="text-sm font-mono text-foreground/75">Benchmark Scenarios</span>
                  <span className="text-xs font-mono text-muted-foreground/60 ml-auto">{benchmarks.length} scenarios</span>
                </div>

                <div className="overflow-x-auto">
                  <div className="min-w-[800px]">
                    <div className="grid grid-cols-[1fr_100px_120px_120px_100px] px-4 py-2 bg-card/60 border-b border">
                      <span className="text-xs font-mono text-muted-foreground uppercase">Input</span>
                      <span className="text-xs font-mono text-muted-foreground uppercase">Category</span>
                      <span className="text-xs font-mono text-muted-foreground uppercase text-center">Status</span>
                      <span className="text-xs font-mono text-muted-foreground uppercase text-center">Verdict</span>
                      <span className="text-xs font-mono text-muted-foreground uppercase text-right">Action</span>
                    </div>
                    {benchmarks.map((b, i) => {
                      const latestResult = b.results[0];
                      const isRunning = latestResult?.status === "running";
                      const isExpanded = expandedId === b.id;

                      return (
                        <div key={b.id}>
                          <div
                            className={`grid grid-cols-[1fr_100px_120px_120px_100px] px-4 py-2.5 border-b border text-xs font-mono transition-colors cursor-pointer ${
                              i % 2 === 0 ? "bg-transparent" : "bg-white/[0.015]"
                            } hover:bg-white/[0.04]`}
                            data-testid={`row-benchmark-${b.id}`}
                            onClick={() => setExpandedId(isExpanded ? null : b.id)}
                          >
                            <span className="text-foreground/75 truncate pr-2" title={b.inputText}>
                              {b.inputText.slice(0, 100)}{b.inputText.length > 100 ? "..." : ""}
                            </span>
                            <span>
                              <Badge variant="outline" className="text-xs font-mono capitalize" style={{ color: CATEGORY_COLORS[b.category], borderColor: `${CATEGORY_COLORS[b.category]}40` }}>
                                {b.category}
                              </Badge>
                            </span>
                            <span className="text-center">
                              {isRunning ? (
                                <Badge variant="outline" className="text-xs font-mono text-amber-400 border-amber-500/25 bg-amber-500/10">
                                  <Loader2 className="w-3 h-3 mr-1 animate-spin" />Running
                                </Badge>
                              ) : latestResult?.status === "completed" ? (
                                <Badge variant="outline" className="text-xs font-mono text-green-400 border-green-500/25 bg-green-500/10">Done</Badge>
                              ) : latestResult?.status === "failed" ? (
                                <Badge variant="outline" className="text-xs font-mono text-red-400 border-red-500/25 bg-red-500/10">
                                  <AlertTriangle className="w-3 h-3 mr-1" />Failed
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-xs font-mono text-muted-foreground/60 border">Not run</Badge>
                              )}
                            </span>
                            <span className="text-center">
                              <RunnerVerdictBadge verdict={latestResult?.verdict || null} />
                            </span>
                            <span className="text-right">
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={(e) => { e.stopPropagation(); runMutation.mutate(b.id); }}
                                disabled={isRunning || runMutation.isPending}
                                data-testid={`button-run-benchmark-${b.id}`}
                                className="h-6 px-2 text-xs font-mono"
                              >
                                {isRunning ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
                              </Button>
                            </span>
                          </div>

                          {isExpanded && latestResult && latestResult.status === "completed" && (
                            <div className="px-4 py-3 border-b border bg-card/40 space-y-3" data-testid={`detail-benchmark-${b.id}`}>
                              {latestResult.baselineModel && (
                                <div className="text-xs font-mono text-muted-foreground/60">
                                  Models: {latestResult.baselineModel} (raw) vs Pipeline({latestResult.pipelineModel || "gpt-4o"})
                                </div>
                              )}
                              <div className="grid grid-cols-2 gap-3">
                                <div className="space-y-1">
                                  <MetricCompare label="Overall Score" single={latestResult.singlePassScore} pipeline={latestResult.pipelineScore} />
                                  <MetricCompare label="Structural" single={latestResult.structuralScoreSingle} pipeline={latestResult.structuralScorePipeline} />
                                  <MetricCompare label="Clarity" single={latestResult.clarityScoreSingle} pipeline={latestResult.clarityScorePipeline} />
                                </div>
                                <div className="space-y-1">
                                  <MetricCompare label="Specificity" single={latestResult.findingSpecificitySingle} pipeline={latestResult.findingSpecificityPipeline} />
                                  <MetricCompare label="Citations" single={latestResult.citationCountSingle} pipeline={latestResult.citationCountPipeline} />
                                  <MetricCompare label="Contradictions" single={latestResult.contradictionCountSingle} pipeline={latestResult.contradictionCountPipeline} />
                                </div>
                              </div>

                              <div className="flex items-center gap-2">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setShowOutputId(showOutputId === latestResult.id ? null : latestResult.id)}
                                  data-testid={`button-toggle-output-${b.id}`}
                                  className="h-6 px-2 text-xs font-mono text-muted-foreground"
                                >
                                  {showOutputId === latestResult.id ? "Hide Outputs" : "Show Outputs Side-by-Side"}
                                </Button>
                              </div>

                              {showOutputId === latestResult.id && (
                                <div className="grid grid-cols-2 gap-3 mt-2">
                                  <div className="rounded-lg p-3 overflow-auto max-h-[400px]" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}>
                                    <div className="text-xs font-mono text-red-400/70 mb-2 uppercase tracking-wider">
                                      Single-Pass {latestResult.baselineModel || "GPT-4.1"}
                                    </div>
                                    <pre className="text-xs text-muted-foreground whitespace-pre-wrap font-mono" data-testid={`output-single-${b.id}`}>
                                      {latestResult.singlePassOutput || "[No output]"}
                                    </pre>
                                  </div>
                                  <div className="rounded-lg p-3 overflow-auto max-h-[400px]" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(45,212,216,0.1)" }}>
                                    <div className="text-xs font-mono text-green-400/70 mb-2 uppercase tracking-wider">
                                      RESONANCE Pipeline ({latestResult.pipelineModel || "GPT-4.1"})
                                    </div>
                                    <pre className="text-xs text-muted-foreground whitespace-pre-wrap font-mono" data-testid={`output-pipeline-${b.id}`}>
                                      {latestResult.pipelineOutput || "[No output]"}
                                    </pre>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {activeTab === "cases" && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            {(!cases || cases.length === 0) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => caseSeedMutation.mutate()}
                disabled={caseSeedMutation.isPending}
                data-testid="button-seed-cases"
                className="font-mono text-xs"
              >
                {caseSeedMutation.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Database className="w-3 h-3 mr-1" />}
                Load Seed Cases
              </Button>
            )}
            <div className="flex items-center gap-1">
              <Input
                data-testid="input-convert-session"
                type="number"
                placeholder="Session ID"
                value={convertSessionId}
                onChange={e => setConvertSessionId(e.target.value)}
                className="w-24 h-8 font-mono text-xs bg-card/60 border"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => convertSessionId && convertMutation.mutate(convertSessionId)}
                disabled={!convertSessionId || convertMutation.isPending}
                data-testid="button-convert-session"
                className="font-mono text-xs"
              >
                {convertMutation.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Upload className="w-3 h-3 mr-1" />}
                Convert
              </Button>
            </div>
            <Button
              size="sm"
              onClick={() => { setEditCase(null); setFormOpen(true); }}
              data-testid="button-create-case"
              className="font-mono text-xs ml-auto"
            >
              <Plus className="w-3 h-3 mr-1" />
              New Case
            </Button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard label="Total Cases" value={caseStats.total} color="cyan" />
            <StatCard label="Approved / Published" value={caseStats.approved} sub={`${caseStats.featured} featured`} color="green" />
            <StatCard label="Drafts" value={caseStats.drafts} color="amber" />
            <StatCard label="Verdicts" value={`${caseStats.protocolWins}W / ${caseStats.baselineWins}L / ${caseStats.mixed}M`} color="blue" />
          </div>

          <div className="flex items-center gap-2">
            {(["all", "approved", "draft", "archived"] as const).map(f => (
              <Button
                key={f}
                variant={filter === f ? "secondary" : "ghost"}
                size="sm"
                onClick={() => setFilter(f)}
                data-testid={`button-filter-${f}`}
                className="font-mono text-xs capitalize"
              >
                {f}
                {f === "all" && ` (${caseStats.total})`}
                {f === "approved" && ` (${caseStats.approved})`}
                {f === "draft" && ` (${caseStats.drafts})`}
                {f === "archived" && ` (${caseStats.archived})`}
              </Button>
            ))}
          </div>

          {casesLoading ? (
            <div className="space-y-3" data-testid="skeleton-cases">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="rounded-xl border border-border/30 p-4 space-y-3">
                  <Skeleton className="h-3 w-32" />
                  <Skeleton className="h-4 w-full" />
                  <Skeleton className="h-3 w-24" />
                </div>
              ))}
            </div>
          ) : filteredCases.length === 0 ? (
            <Card className="">
              <CardContent className="p-8 text-center">
                <Database className="w-8 h-8 mx-auto mb-3 text-muted-foreground/60" />
                <p className="text-sm text-muted-foreground font-mono mb-4">
                  {filter === "all" ? "No benchmark cases yet" : `No ${filter} cases`}
                </p>
                {filter === "all" && (
                  <Button
                    variant="outline"
                    onClick={() => caseSeedMutation.mutate()}
                    disabled={caseSeedMutation.isPending}
                    data-testid="button-seed-cases-empty"
                    className="font-mono text-xs"
                  >
                    {caseSeedMutation.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Database className="w-3 h-3 mr-1" />}
                    Load 10 Curated Seed Cases
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {filteredCases.map(c => {
                const isExpanded = expandedId === c.id;
                const CatIcon = CATEGORY_ICONS[c.category] || BarChart3;
                return (
                  <Card key={c.id} className="overflow-hidden" data-testid={`case-row-${c.id}`}>
                    <CardContent className="p-0">
                      <div
                        className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-white/[0.02] transition-colors"
                        onClick={() => setExpandedId(isExpanded ? null : c.id)}
                      >
                        {isExpanded ? <ChevronDown className="w-4 h-4 text-muted-foreground/60 shrink-0" /> : <ChevronRight className="w-4 h-4 text-muted-foreground/60 shrink-0" />}
                        <CatIcon className="w-4 h-4 shrink-0" style={{ color: "rgba(45,212,216,0.5)" }} />
                        <span className="text-xs font-mono text-foreground/75 truncate flex-1">{c.title}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <Badge variant="outline" className="text-xs font-mono text-cyan-400/60 border-cyan-500/20">
                            {CATEGORY_LABELS[c.category] || c.category}
                          </Badge>
                          <CaseVerdictBadge verdict={c.verdict} />
                          {c.approved && (
                            <Badge variant="outline" className="text-xs font-mono text-green-400 border-green-500/25 bg-green-500/10">
                              <CheckCircle className="w-3 h-3 mr-1" />Published
                            </Badge>
                          )}
                          {c.featured && (
                            <Badge variant="outline" className="text-xs font-mono text-amber-400 border-amber-500/25 bg-amber-500/10">
                              <Star className="w-3 h-3 mr-1" />Featured
                            </Badge>
                          )}
                          {c.archived && (
                            <Badge variant="outline" className="text-xs font-mono text-muted-foreground/60 border">
                              <Archive className="w-3 h-3 mr-1" />Archived
                            </Badge>
                          )}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="px-4 py-3 border-t border bg-card/40 space-y-3">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                            <div>
                              <span className="text-muted-foreground/60 block mb-0.5">Source Type</span>
                              <span className="text-foreground/70 capitalize">{c.sourceType.replace(/_/g, " ")}</span>
                            </div>
                            <div>
                              <span className="text-muted-foreground/60 block mb-0.5">Confidence</span>
                              <span className="text-foreground/70 uppercase">{c.confidence}</span>
                            </div>
                            <div>
                              <span className="text-muted-foreground/60 block mb-0.5">Protocol Status</span>
                              <span className="text-foreground/70 capitalize">{c.protocolStatus.replace(/_/g, " ")}</span>
                            </div>
                            <div>
                              <span className="text-muted-foreground/60 block mb-0.5">Scoring Provenance</span>
                              <Badge variant="outline" data-testid={`badge-provenance-${c.id}`} className={`text-[10px] font-mono ${c.sourceType === "live_session" ? "text-blue-400 border-blue-500/20" : c.sourceType === "curated_real_case" ? "text-purple-400 border-purple-500/20" : "text-muted-foreground border"}`}>
                                {c.sourceType === "live_session" ? "Automated" : c.sourceType === "curated_real_case" ? "Human-Reviewed" : "Rule-Assisted"}
                              </Badge>
                            </div>
                          </div>
                          {c.sessionId && (
                            <div className="text-xs font-mono text-cyan-400/50">
                              Linked Session: #{c.sessionId}
                            </div>
                          )}

                          <div className="rounded p-2" style={{ background: "rgba(255,255,255,0.02)" }}>
                            <span className="text-[10px] font-mono text-muted-foreground/60 uppercase tracking-wider">Prompt</span>
                            <p className="text-xs font-mono text-muted-foreground mt-1">{c.prompt}</p>
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <div className="rounded p-2" style={{ background: "rgba(239,68,68,0.03)", border: "1px solid rgba(239,68,68,0.08)" }}>
                              <span className="text-[10px] font-mono text-red-400/60 uppercase tracking-wider">Baseline Output</span>
                              <p className="text-xs font-mono text-muted-foreground mt-1 max-h-[200px] overflow-auto">{c.baselineOutput}</p>
                            </div>
                            <div className="rounded p-2" style={{ background: "rgba(34,197,94,0.03)", border: "1px solid rgba(34,197,94,0.08)" }}>
                              <span className="text-[10px] font-mono text-green-400/60 uppercase tracking-wider">Protocol Output</span>
                              <p className="text-xs font-mono text-muted-foreground mt-1 max-h-[200px] overflow-auto">{c.protocolOutput}</p>
                            </div>
                          </div>

                          <div className="rounded p-2" style={{ background: "rgba(245,158,11,0.03)" }}>
                            <span className="text-[10px] font-mono text-amber-400/60 uppercase tracking-wider">What Baseline Missed</span>
                            <p className="text-xs font-mono text-muted-foreground mt-1">{c.whatBaselineMissed}</p>
                          </div>

                          <div className="rounded p-2" style={{ background: "rgba(255,255,255,0.02)" }}>
                            <span className="text-[10px] font-mono text-muted-foreground/60 uppercase tracking-wider">Evaluator Rationale</span>
                            <p className="text-xs font-mono text-muted-foreground mt-1">{c.evaluatorRationale}</p>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap pt-1">
                            <Button
                              variant="ghost" size="sm"
                              onClick={() => { setEditCase(c); setFormOpen(true); }}
                              data-testid={`button-edit-${c.id}`}
                              className="h-7 px-2 text-xs font-mono text-muted-foreground hover:text-foreground/80"
                            >
                              <Edit2 className="w-3 h-3 mr-1" />Edit
                            </Button>
                            {!c.approved ? (
                              <Button
                                variant="ghost" size="sm"
                                onClick={() => actionMutation.mutate({ id: c.id, action: "approve" })}
                                data-testid={`button-approve-${c.id}`}
                                className="h-7 px-2 text-xs font-mono text-green-400/60 hover:text-green-400"
                              >
                                <CheckCircle className="w-3 h-3 mr-1" />Approve
                              </Button>
                            ) : (
                              <Button
                                variant="ghost" size="sm"
                                onClick={() => actionMutation.mutate({ id: c.id, action: "reject" })}
                                data-testid={`button-reject-${c.id}`}
                                className="h-7 px-2 text-xs font-mono text-red-400/60 hover:text-red-400"
                              >
                                <XCircle className="w-3 h-3 mr-1" />Unpublish
                              </Button>
                            )}
                            {!c.featured ? (
                              <Button
                                variant="ghost" size="sm"
                                onClick={() => actionMutation.mutate({ id: c.id, action: "feature" })}
                                data-testid={`button-feature-${c.id}`}
                                className="h-7 px-2 text-xs font-mono text-amber-400/60 hover:text-amber-400"
                              >
                                <Star className="w-3 h-3 mr-1" />Feature
                              </Button>
                            ) : (
                              <Button
                                variant="ghost" size="sm"
                                onClick={() => actionMutation.mutate({ id: c.id, action: "unfeature" })}
                                data-testid={`button-unfeature-${c.id}`}
                                className="h-7 px-2 text-xs font-mono text-amber-400/60 hover:text-amber-400"
                              >
                                <StarOff className="w-3 h-3 mr-1" />Unfeature
                              </Button>
                            )}
                            {!c.archived ? (
                              <Button
                                variant="ghost" size="sm"
                                onClick={() => actionMutation.mutate({ id: c.id, action: "archive" })}
                                data-testid={`button-archive-${c.id}`}
                                className="h-7 px-2 text-xs font-mono text-muted-foreground/60 hover:text-muted-foreground"
                              >
                                <Archive className="w-3 h-3 mr-1" />Archive
                              </Button>
                            ) : (
                              <Button
                                variant="ghost" size="sm"
                                onClick={() => actionMutation.mutate({ id: c.id, action: "unarchive" })}
                                data-testid={`button-unarchive-${c.id}`}
                                className="h-7 px-2 text-xs font-mono text-muted-foreground/60 hover:text-muted-foreground"
                              >
                                <ArchiveRestore className="w-3 h-3 mr-1" />Unarchive
                              </Button>
                            )}
                            {c.approved && !c.archived && (
                              <Button
                                variant="ghost" size="sm"
                                onClick={() => actionMutation.mutate({ id: c.id, action: "hide" })}
                                data-testid={`button-hide-${c.id}`}
                                className="h-7 px-2 text-xs font-mono text-muted-foreground/60 hover:text-muted-foreground"
                              >
                                <EyeOff className="w-3 h-3 mr-1" />Hide
                              </Button>
                            )}
                            <Button
                              variant="ghost" size="sm"
                              onClick={() => {
                                window.open(`/benchmarks?preview=${c.slug}`, "_blank");
                              }}
                              data-testid={`button-preview-${c.id}`}
                              className="h-7 px-2 text-xs font-mono text-cyan-400/50 hover:text-cyan-400"
                            >
                              <ExternalLink className="w-3 h-3 mr-1" />Preview
                            </Button>
                            <Button
                              variant="ghost" size="sm"
                              onClick={() => actionMutation.mutate({ id: c.id, action: "duplicate" })}
                              data-testid={`button-duplicate-${c.id}`}
                              className="h-7 px-2 text-xs font-mono text-muted-foreground/60 hover:text-muted-foreground"
                            >
                              <Copy className="w-3 h-3 mr-1" />Duplicate
                            </Button>
                            <Button
                              variant="ghost" size="sm"
                              onClick={() => {
                                if (confirm("Delete this benchmark case permanently?")) {
                                  deleteMutation.mutate(c.id);
                                }
                              }}
                              data-testid={`button-delete-${c.id}`}
                              className="h-7 px-2 text-xs font-mono text-red-400/40 hover:text-red-400"
                            >
                              <Trash2 className="w-3 h-3 mr-1" />Delete
                            </Button>
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}

          {formOpen && (
            <CaseFormDialog
              open={formOpen}
              onClose={() => { setFormOpen(false); setEditCase(null); }}
              initialData={editCase || EMPTY_FORM}
              mode={editCase ? "edit" : "create"}
            />
          )}
        </div>
      )}
    </div>
  );
}

function StatCard({ label, value, sub, color }: { label: string; value: string | number; sub?: string; color: string }) {
  const colors: Record<string, string> = {
    green: "rgba(34,197,94,0.15)",
    red: "rgba(239,68,68,0.15)",
    amber: "rgba(245,158,11,0.15)",
    cyan: "rgba(45,212,216,0.15)",
    blue: "rgba(96,165,250,0.15)",
  };
  const textColors: Record<string, string> = {
    green: "#22c55e",
    red: "#ef4444",
    amber: "#f59e0b",
    cyan: "#2DD4D8",
    blue: "#60a5fa",
  };
  return (
    <div className="rounded-xl p-3" style={{ background: colors[color] || colors.cyan, border: `1px solid ${textColors[color] || textColors.cyan}20` }}>
      <div className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-1">{label}</div>
      <div className="text-xl font-bold font-mono" style={{ color: textColors[color] || textColors.cyan }}>{value}</div>
      {sub && <div className="text-xs font-mono text-muted-foreground/60 mt-0.5">{sub}</div>}
    </div>
  );
}
