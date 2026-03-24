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
import {
  Loader2, Play, Download, Database, Trophy, BarChart3,
  ChevronDown, ChevronRight, CheckCircle, XCircle, Minus, AlertTriangle,
} from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";

interface BenchmarkResult {
  id: number;
  benchmarkId: number;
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
  createdAt: string;
}

interface BenchmarkWithResults {
  id: number;
  inputText: string;
  category: string;
  createdAt: string;
  results: BenchmarkResult[];
}

interface AggregateData {
  totalBenchmarks: number;
  totalResults: number;
  totalCompleted: number;
  protocolWins: number;
  baselineWins: number;
  ties: number;
  winRate: number;
  winRateByCategory: Record<string, { total: number; wins: number; rate: number }>;
  metricAverages: Record<string, number>;
}

const CYAN = "rgba(0,229,255,";
const CATEGORY_COLORS: Record<string, string> = {
  personal: "#a78bfa",
  legal: "#f59e0b",
  creative: "#34d399",
  corporate: "#60a5fa",
  social: "#f472b6",
};

function VerdictBadge({ verdict }: { verdict: string | null }) {
  if (!verdict) return <Badge variant="outline" className="text-white/40 border-white/10">Pending</Badge>;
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
      <span className="text-xs font-mono text-white/55">{label}</span>
      <div className="flex items-center gap-3 text-xs font-mono">
        <span className="text-white/50">{s}</span>
        <span className="text-white/25">vs</span>
        <span className={diff > 0 ? "text-green-400" : diff < 0 ? "text-red-400" : "text-white/50"}>{p}</span>
        {diff !== 0 && (
          <span className={`text-xs ${diff > 0 ? "text-green-400/60" : "text-red-400/60"}`}>
            ({diff > 0 ? "+" : ""}{diff})
          </span>
        )}
      </div>
    </div>
  );
}

export default function AdminBenchmarks() {
  const { toast } = useToast();
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [showOutputId, setShowOutputId] = useState<number | null>(null);
  const [statsOpen, setStatsOpen] = useState(true);

  const { data: benchmarks, isLoading } = useQuery<BenchmarkWithResults[]>({
    queryKey: ["/api/admin/benchmarks"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/benchmarks");
      if (!res.ok) throw new Error("Failed to load benchmarks");
      return res.json();
    },
    refetchInterval: 10000,
  });

  const { data: aggregate } = useQuery<AggregateData>({
    queryKey: ["/api/admin/benchmarks/aggregate"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/benchmarks/aggregate");
      if (!res.ok) throw new Error("Failed to load aggregate data");
      return res.json();
    },
    refetchInterval: 15000,
  });

  const seedMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/admin/benchmarks/seed", { method: "POST" });
      if (!res.ok) throw new Error("Failed to seed benchmarks");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmarks"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmarks/aggregate"] });
      toast({ title: "Seed data loaded", description: "20 curated benchmark inputs are ready" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to seed", description: err.message, variant: "destructive" });
    },
  });

  const runMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await adminFetch(`/api/admin/benchmarks/${id}/run`, { method: "POST" });
      if (!res.ok) throw new Error("Failed to run benchmark");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmarks"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/benchmarks/aggregate"] });
      toast({ title: "Benchmark run started", description: "Results will appear when scoring completes" });
    },
    onError: (err: Error) => {
      toast({ title: "Failed to run benchmark", description: err.message, variant: "destructive" });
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

  const hasData = benchmarks && benchmarks.length > 0;
  const hasResults = benchmarks?.some(b => b.results.length > 0);

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex items-center justify-between">
        <div>
          <WolfPageHeader title="Benchmarks" subtitle="Curated inputs, automated comparison scoring" icon={Trophy} />
          <SectionHelper text="Run curated inputs through single-pass GPT-4 and the RESONANCE pipeline, then compare scored results" />
        </div>
        <div className="flex items-center gap-2">
          {!hasData && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => seedMutation.mutate()}
              disabled={seedMutation.isPending}
              data-testid="button-seed-benchmarks"
              className="font-mono text-xs"
            >
              {seedMutation.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Database className="w-3 h-3 mr-1" />}
              Load Seed Data
            </Button>
          )}
          {hasResults && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleExport}
              data-testid="button-export-benchmarks"
              className="font-mono text-xs"
            >
              <Download className="w-3 h-3 mr-1" />
              Export JSON
            </Button>
          )}
        </div>
      </div>

      {aggregate && aggregate.totalCompleted > 0 && (
        <Collapsible open={statsOpen} onOpenChange={setStatsOpen}>
          <CollapsibleTrigger className="w-full flex items-center justify-between px-1 py-2 mb-2">
            <span className="text-xs font-mono text-white/55 uppercase tracking-widest">Aggregate Statistics</span>
            {statsOpen ? <ChevronDown className="w-4 h-4 text-white/50" /> : <ChevronRight className="w-4 h-4 text-white/50" />}
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <StatCard label="Win Rate" value={`${aggregate.winRate}%`} sub={`${aggregate.protocolWins} of ${aggregate.totalCompleted} runs`} color="green" />
              <StatCard label="Protocol Wins" value={aggregate.protocolWins} color="green" />
              <StatCard label="Baseline Wins" value={aggregate.baselineWins} color="red" />
              <StatCard label="Ties / Inconclusive" value={aggregate.ties} color="amber" />
              <StatCard label="Total Completed" value={aggregate.totalCompleted} sub={`of ${aggregate.totalResults} runs`} color="cyan" />
            </div>

            {Object.keys(aggregate.winRateByCategory).length > 0 && (
              <Card className="glass-panel" data-testid="card-category-win-rates">
                <CardContent className="p-4">
                  <div className="flex items-center gap-2 mb-3">
                    <BarChart3 className="w-4 h-4" style={{ color: `${CYAN}0.5)` }} />
                    <span className="text-xs font-mono uppercase tracking-wider" style={{ color: `${CYAN}0.5)` }}>Win Rate by Category</span>
                  </div>
                  <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
                    {Object.entries(aggregate.winRateByCategory).map(([cat, data]) => (
                      <div key={cat} className="rounded-lg p-3" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.04)" }}>
                        <div className="flex items-center gap-1.5 mb-1">
                          <div className="w-2 h-2 rounded-full" style={{ background: CATEGORY_COLORS[cat] || "#888" }} />
                          <span className="text-xs font-mono text-white/70 capitalize">{cat}</span>
                        </div>
                        <div className="text-lg font-bold font-mono" style={{ color: CATEGORY_COLORS[cat] || "#888" }}>{data.rate}%</div>
                        <div className="text-xs font-mono text-white/40">{data.wins}/{data.total} wins</div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            <Card className="glass-panel" data-testid="card-metric-averages">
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

      {isLoading ? (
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
        <Card className="glass-panel">
          <CardContent className="p-8 text-center">
            <Database className="w-8 h-8 mx-auto mb-3 text-white/30" />
            <p className="text-sm text-white/55 font-mono mb-4">No benchmark data loaded yet</p>
            <Button
              variant="outline"
              onClick={() => seedMutation.mutate()}
              disabled={seedMutation.isPending}
              data-testid="button-seed-benchmarks-empty"
              className="font-mono text-xs"
            >
              {seedMutation.isPending ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Database className="w-3 h-3 mr-1" />}
              Load 20 Curated Seed Inputs
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="glass-panel overflow-hidden" data-testid="table-benchmarks">
          <CardContent className="p-0">
            <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center gap-2">
              <Trophy className="w-4 h-4 text-white/50" />
              <span className="text-sm font-mono text-white/75">Benchmark Inputs</span>
              <span className="text-xs font-mono text-white/40 ml-auto">{benchmarks.length} inputs</span>
            </div>

            <div className="overflow-x-auto">
              <div className="min-w-[700px]">
                <div className="grid grid-cols-[1fr_100px_120px_120px_100px] px-4 py-2 bg-black/30 border-b border-white/5">
                  <span className="text-xs font-mono text-white/55 uppercase">Input</span>
                  <span className="text-xs font-mono text-white/55 uppercase">Category</span>
                  <span className="text-xs font-mono text-white/55 uppercase text-center">Status</span>
                  <span className="text-xs font-mono text-white/55 uppercase text-center">Verdict</span>
                  <span className="text-xs font-mono text-white/55 uppercase text-right">Action</span>
                </div>
                {benchmarks.map((b, i) => {
                  const latestResult = b.results[0];
                  const isRunning = latestResult?.status === "running";
                  const isExpanded = expandedId === b.id;

                  return (
                    <div key={b.id}>
                      <div
                        className={`grid grid-cols-[1fr_100px_120px_120px_100px] px-4 py-2.5 border-b border-white/5 text-xs font-mono transition-colors cursor-pointer ${
                          i % 2 === 0 ? "bg-transparent" : "bg-white/[0.015]"
                        } hover:bg-white/[0.04]`}
                        data-testid={`row-benchmark-${b.id}`}
                        onClick={() => setExpandedId(isExpanded ? null : b.id)}
                      >
                        <span className="text-white/75 truncate pr-2" title={b.inputText}>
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
                            <Badge variant="outline" className="text-xs font-mono text-white/40 border-white/10">Not run</Badge>
                          )}
                        </span>
                        <span className="text-center">
                          <VerdictBadge verdict={latestResult?.verdict || null} />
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
                        <div className="px-4 py-3 border-b border-white/5 bg-black/20 space-y-3" data-testid={`detail-benchmark-${b.id}`}>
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
                              className="h-6 px-2 text-xs font-mono text-white/50"
                            >
                              {showOutputId === latestResult.id ? "Hide Outputs" : "Show Outputs Side-by-Side"}
                            </Button>
                          </div>

                          {showOutputId === latestResult.id && (
                            <div className="grid grid-cols-2 gap-3 mt-2">
                              <div className="rounded-lg p-3 overflow-auto max-h-[400px]" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}>
                                <div className="text-xs font-mono text-red-400/70 mb-2 uppercase tracking-wider">Single-Pass GPT-4</div>
                                <pre className="text-xs text-white/60 whitespace-pre-wrap font-mono" data-testid={`output-single-${b.id}`}>
                                  {latestResult.singlePassOutput || "[No output]"}
                                </pre>
                              </div>
                              <div className="rounded-lg p-3 overflow-auto max-h-[400px]" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(0,229,255,0.1)" }}>
                                <div className="text-xs font-mono text-green-400/70 mb-2 uppercase tracking-wider">RESONANCE Pipeline</div>
                                <pre className="text-xs text-white/60 whitespace-pre-wrap font-mono" data-testid={`output-pipeline-${b.id}`}>
                                  {latestResult.pipelineOutput || "[No output]"}
                                </pre>
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {isExpanded && latestResult && latestResult.status === "failed" && (
                        <div className="px-4 py-3 border-b border-white/5 bg-black/20">
                          <div className="text-xs font-mono text-red-400/70">
                            Error: {latestResult.errorMessage || "Unknown error"}
                          </div>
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
  );
}

function StatCard({ label, value, sub, color }: { label: string; value: string | number; sub?: string; color: string }) {
  const colors: Record<string, string> = {
    green: "rgba(34,197,94,0.15)",
    red: "rgba(239,68,68,0.15)",
    amber: "rgba(245,158,11,0.15)",
    cyan: "rgba(0,229,255,0.15)",
    blue: "rgba(96,165,250,0.15)",
  };
  const textColors: Record<string, string> = {
    green: "#22c55e",
    red: "#ef4444",
    amber: "#f59e0b",
    cyan: "#00e5ff",
    blue: "#60a5fa",
  };
  return (
    <div className="rounded-xl p-3" style={{ background: colors[color] || colors.cyan, border: `1px solid ${textColors[color] || textColors.cyan}20` }}>
      <div className="text-xs font-mono text-white/55 uppercase tracking-wider mb-1">{label}</div>
      <div className="text-xl font-bold font-mono" style={{ color: textColors[color] || textColors.cyan }}>{value}</div>
      {sub && <div className="text-xs font-mono text-white/40 mt-0.5">{sub}</div>}
    </div>
  );
}
