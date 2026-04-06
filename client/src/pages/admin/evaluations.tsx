import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { adminFetch, queryClient } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Loader2, Plus, Trash2, Copy, ExternalLink, BarChart3, Users, FileText, Trophy, ChevronDown, ChevronRight } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useToast } from "@/hooks/use-toast";

interface EvalSet {
  id: number;
  inputText: string;
  outputA: string;
  outputB: string;
  outputASource: string;
  outputBSource: string;
  category: string | null;
  evaluationToken: string;
  responseCount: number;
  createdAt: string;
}

interface AggregateData {
  totalSets: number;
  totalResponses: number;
  uniqueEvaluators: number;
  winRates: { outputA: number; outputB: number; tie: number };
  unblindedWinRates: { pipeline: number; singlePass: number; tie: number };
  metricAverages: Record<string, number>;
  pipelineMetrics: { depth: number; accuracy: number; specificity: number; actionability: number } | null;
  singlePassMetrics: { depth: number; accuracy: number; specificity: number; actionability: number } | null;
  categoryBreakdown: Record<string, { pipelineWins: number; singlePassWins: number; ties: number; total: number }>;
}

const CYAN = "rgba(207,164,92,";

export default function AdminEvaluations({ embedded }: { embedded?: boolean } = {}) {
  const { toast } = useToast();
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({
    inputText: "", outputA: "", outputB: "",
    outputASource: "single_pass", outputBSource: "pipeline", category: "",
  });
  const [setsOpen, setSetsOpen] = useState(true);

  const { data: sets, isLoading: setsLoading } = useQuery<EvalSet[]>({
    queryKey: ["/api/admin/evaluations"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/evaluations");
      if (!res.ok) throw new Error("Failed to load evaluations");
      return res.json();
    },
  });

  const { data: aggregate, isLoading: aggLoading } = useQuery<AggregateData>({
    queryKey: ["/api/admin/evaluations/aggregate"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/evaluations/aggregate");
      if (!res.ok) throw new Error("Failed to load aggregate");
      return res.json();
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const res = await adminFetch("/api/admin/evaluations/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(createForm),
      });
      if (!res.ok) throw new Error("Failed to create");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/evaluations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/evaluations/aggregate"] });
      setShowCreate(false);
      setCreateForm({ inputText: "", outputA: "", outputB: "", outputASource: "single_pass", outputBSource: "pipeline", category: "" });
      toast({ title: "Evaluation set created" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await adminFetch(`/api/admin/evaluations/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/evaluations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/evaluations/aggregate"] });
      toast({ title: "Evaluation set deleted" });
    },
  });

  function copyLink(token: string) {
    const url = `${window.location.origin}/evaluate/${token}`;
    navigator.clipboard.writeText(url);
    toast({ title: "Link copied to clipboard" });
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {!embedded && (
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white/90">Human Evaluations</h2>
            <p className="text-xs text-white/50 font-mono">Blind A/B comparison interface for human reviewers</p>
          </div>
          <Button
            onClick={() => setShowCreate(!showCreate)}
            data-testid="button-create-evaluation"
            size="sm"
            className="gap-1.5"
            style={{ background: `${CYAN}0.15)`, color: "#00e5ff", border: `1px solid ${CYAN}0.25)` }}
          >
            <Plus className="w-3.5 h-3.5" />
            New Evaluation
          </Button>
        </div>
      )}

      {embedded && (
        <div className="flex items-center justify-between">
          <p className="text-xs text-white/50 font-mono">Blind A/B comparison: human reviewers rate outputs without knowing which system produced them</p>
          <Button
            onClick={() => setShowCreate(!showCreate)}
            data-testid="button-create-evaluation"
            size="sm"
            className="gap-1.5"
            style={{ background: `${CYAN}0.15)`, color: "#00e5ff", border: `1px solid ${CYAN}0.25)` }}
          >
            <Plus className="w-3.5 h-3.5" />
            New Evaluation
          </Button>
        </div>
      )}

      {showCreate && (
        <Card className="glass-panel" data-testid="form-create-evaluation">
          <CardContent className="p-4 space-y-4">
            <div className="grid grid-cols-1 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-mono text-white/55 uppercase">Input Text</label>
                <textarea
                  value={createForm.inputText}
                  onChange={(e) => setCreateForm(f => ({ ...f, inputText: e.target.value }))}
                  data-testid="input-eval-input-text"
                  rows={3}
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-black/30 border border-white/10 text-white/80 resize-none focus:outline-none focus:ring-1 focus:ring-cyan-500/30"
                  placeholder="The original input/prompt to evaluate..."
                />
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-mono text-white/55 uppercase">Single-Pass Output</label>
                    <select
                      value={createForm.outputASource}
                      onChange={(e) => setCreateForm(f => ({ ...f, outputASource: e.target.value }))}
                      data-testid="select-output-a-source"
                      className="text-xs font-mono bg-black/30 border border-white/10 rounded px-2 py-0.5 text-white/60"
                    >
                      <option value="single_pass">single_pass</option>
                      <option value="pipeline">pipeline</option>
                    </select>
                  </div>
                  <textarea
                    value={createForm.outputA}
                    onChange={(e) => setCreateForm(f => ({ ...f, outputA: e.target.value }))}
                    data-testid="input-eval-output-a"
                    rows={4}
                    className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-black/30 border border-white/10 text-white/80 resize-none focus:outline-none focus:ring-1 focus:ring-cyan-500/30"
                    placeholder="First output..."
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-mono text-white/55 uppercase">Pipeline Output</label>
                    <select
                      value={createForm.outputBSource}
                      onChange={(e) => setCreateForm(f => ({ ...f, outputBSource: e.target.value }))}
                      data-testid="select-output-b-source"
                      className="text-xs font-mono bg-black/30 border border-white/10 rounded px-2 py-0.5 text-white/60"
                    >
                      <option value="pipeline">pipeline</option>
                      <option value="single_pass">single_pass</option>
                    </select>
                  </div>
                  <textarea
                    value={createForm.outputB}
                    onChange={(e) => setCreateForm(f => ({ ...f, outputB: e.target.value }))}
                    data-testid="input-eval-output-b"
                    rows={4}
                    className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-black/30 border border-white/10 text-white/80 resize-none focus:outline-none focus:ring-1 focus:ring-cyan-500/30"
                    placeholder="Second output..."
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-mono text-white/55 uppercase">Category (optional)</label>
                <input
                  type="text"
                  value={createForm.category}
                  onChange={(e) => setCreateForm(f => ({ ...f, category: e.target.value }))}
                  data-testid="input-eval-category"
                  className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-black/30 border border-white/10 text-white/80 focus:outline-none focus:ring-1 focus:ring-cyan-500/30"
                  placeholder="e.g., technical, creative, analytical..."
                />
              </div>
            </div>
            <div className="flex items-center gap-2 pt-2">
              <Button
                onClick={() => createMutation.mutate()}
                disabled={!createForm.inputText || !createForm.outputA || !createForm.outputB || createMutation.isPending}
                data-testid="button-submit-create-evaluation"
                size="sm"
                className="gap-1.5"
              >
                {createMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Create (A/B order randomized)
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setShowCreate(false)} data-testid="button-cancel-create">Cancel</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {aggLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-xl border border-border/30 p-4 space-y-3">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-8 w-16" />
            </div>
          ))}
        </div>
      ) : aggregate && aggregate.totalResponses > 0 ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard icon={FileText} label="Evaluation Sets" value={aggregate.totalSets} />
            <StatCard icon={BarChart3} label="Responses" value={aggregate.totalResponses} />
            <StatCard icon={Users} label="Evaluators" value={aggregate.uniqueEvaluators} />
            <StatCard icon={Trophy} label="Pipeline Win Rate" value={`${aggregate.unblindedWinRates.pipeline}%`} highlight />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card className="glass-panel" data-testid="card-win-rates">
              <CardContent className="p-4 space-y-3">
                <h4 className="text-xs font-mono text-white/55 uppercase tracking-wider">Unblinded Win Rates</h4>
                <div className="space-y-2">
                  <WinBar label="Pipeline (RESONANCE)" pct={aggregate.unblindedWinRates.pipeline} color="#00e5ff" />
                  <WinBar label="Single Pass" pct={aggregate.unblindedWinRates.singlePass} color="#6b7280" />
                  <WinBar label="Tie" pct={aggregate.unblindedWinRates.tie} color="#eab308" />
                </div>
              </CardContent>
            </Card>

            <Card className="glass-panel" data-testid="card-metric-comparison">
              <CardContent className="p-4 space-y-3">
                <h4 className="text-xs font-mono text-white/55 uppercase tracking-wider">Per-Metric Averages (unblinded)</h4>
                {aggregate.pipelineMetrics && aggregate.singlePassMetrics ? (
                  <div className="space-y-2">
                    {(["depth", "accuracy", "specificity", "actionability"] as const).map((metric) => (
                      <div key={metric} className="flex items-center justify-between text-xs font-mono">
                        <span className="text-white/55 capitalize w-24">{metric}</span>
                        <div className="flex items-center gap-3">
                          <span className="text-[rgba(207,164,92,0.85)]" data-testid={`text-pipeline-${metric}`}>
                            Pipeline: {aggregate.pipelineMetrics![metric].toFixed(1)}
                          </span>
                          <span className="text-white/40">vs</span>
                          <span className="text-white/60" data-testid={`text-singlepass-${metric}`}>
                            Single: {aggregate.singlePassMetrics![metric].toFixed(1)}
                          </span>
                          {aggregate.pipelineMetrics![metric] > aggregate.singlePassMetrics![metric] && (
                            <Badge variant="outline" className="h-4 px-1 text-[10px] text-[rgba(207,164,92,0.85)] border-[rgba(207,164,92,0.25)] bg-[rgba(207,164,92,0.08)]">+</Badge>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-white/40 font-mono">No metric data yet</p>
                )}
              </CardContent>
            </Card>
          </div>

          {Object.keys(aggregate.categoryBreakdown).length > 0 && (
            <Card className="glass-panel" data-testid="card-category-breakdown">
              <CardContent className="p-4 space-y-3">
                <h4 className="text-xs font-mono text-white/55 uppercase tracking-wider">Per-Category Breakdown</h4>
                <div className="space-y-1.5">
                  {Object.entries(aggregate.categoryBreakdown).map(([cat, data]) => (
                    <div key={cat} className="flex items-center justify-between px-2 py-1.5 rounded-lg text-xs font-mono"
                      style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.04)" }}
                      data-testid={`row-category-${cat}`}
                    >
                      <span className="text-white/70 capitalize">{cat}</span>
                      <div className="flex items-center gap-4 text-white/55">
                        <span>Pipeline: <strong className="text-[rgba(207,164,92,0.85)]">{data.pipelineWins}</strong></span>
                        <span>Single: <strong className="text-white/70">{data.singlePassWins}</strong></span>
                        <span>Ties: <strong className="text-yellow-400/70">{data.ties}</strong></span>
                        <span>Total: {data.total}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </>
      ) : aggregate ? (
        <Card className="glass-panel">
          <CardContent className="p-6 text-center text-sm text-white/50 font-mono" data-testid="text-no-responses">
            No evaluation responses yet. Create evaluation sets and share the links with reviewers.
          </CardContent>
        </Card>
      ) : null}

      <Collapsible open={setsOpen} onOpenChange={setSetsOpen}>
        <CollapsibleTrigger className="w-full flex items-center justify-between px-1 py-2 mb-2">
          <span className="text-xs font-mono text-white/55 uppercase tracking-widest">
            Evaluation Sets ({sets?.length ?? 0})
          </span>
          {setsOpen ? <ChevronDown className="w-4 h-4 text-white/50" /> : <ChevronRight className="w-4 h-4 text-white/50" />}
        </CollapsibleTrigger>
        <CollapsibleContent>
          {setsLoading ? (
            <div className="space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-20 rounded-xl" />
              ))}
            </div>
          ) : sets && sets.length > 0 ? (
            <div className="space-y-3">
              {sets.map((s) => (
                <Card key={s.id} className="glass-panel" data-testid={`card-eval-set-${s.id}`}>
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono text-white/55">#{s.id}</span>
                          {s.category && (
                            <Badge variant="outline" className="h-4 px-1.5 text-[10px] text-[rgba(207,164,92,0.85)]/70 border-[rgba(207,164,92,0.25)] bg-[rgba(207,164,92,0.08)]">
                              {s.category}
                            </Badge>
                          )}
                          <Badge variant="outline" className={`h-4 px-1.5 text-[10px] ${s.responseCount > 0 ? "text-green-400/70 border-green-500/20 bg-green-500/5" : "text-white/40 border-white/10"}`}>
                            {s.responseCount} response{s.responseCount !== 1 ? "s" : ""}
                          </Badge>
                          <span className="text-[10px] text-white/30 font-mono">
                            {new Date(s.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                        <p className="text-xs text-white/60 font-mono truncate max-w-lg" data-testid={`text-eval-input-${s.id}`}>
                          {s.inputText.slice(0, 120)}{s.inputText.length > 120 ? "..." : ""}
                        </p>
                        <div className="flex items-center gap-2 text-[10px] font-mono text-white/40">
                          <span>A={s.outputASource}</span>
                          <span>B={s.outputBSource}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          variant="ghost" size="sm"
                          onClick={() => copyLink(s.evaluationToken)}
                          data-testid={`button-copy-link-${s.id}`}
                          className="h-7 px-2 text-xs gap-1"
                        >
                          <Copy className="w-3 h-3" />
                          Copy Link
                        </Button>
                        <Button
                          variant="ghost" size="sm"
                          onClick={() => window.open(`/evaluate/${s.evaluationToken}`, "_blank")}
                          data-testid={`button-open-eval-${s.id}`}
                          className="h-7 px-2 text-xs"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </Button>
                        <Button
                          variant="ghost" size="sm"
                          onClick={() => { if (confirm("Delete this evaluation set and all responses?")) deleteMutation.mutate(s.id); }}
                          data-testid={`button-delete-eval-${s.id}`}
                          className="h-7 px-2 text-xs text-red-400/60 hover:text-red-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          ) : (
            <Card className="glass-panel">
              <CardContent className="p-6 text-center text-sm text-white/50 font-mono" data-testid="text-no-eval-sets">
                No evaluation sets created yet.
              </CardContent>
            </Card>
          )}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

function StatCard({ icon: Icon, label, value, highlight }: { icon: any; label: string; value: string | number; highlight?: boolean }) {
  return (
    <Card className="glass-panel" data-testid={`stat-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <CardContent className="p-4 space-y-1">
        <div className="flex items-center gap-1.5">
          <Icon className="w-3.5 h-3.5" style={{ color: highlight ? "#00e5ff" : "rgba(255,255,255,0.35)" }} />
          <span className="text-[10px] font-mono text-white/45 uppercase tracking-wider">{label}</span>
        </div>
        <div className={`text-2xl font-bold font-mono ${highlight ? "text-[rgba(207,164,92,0.85)]" : "text-white/80"}`}>
          {value}
        </div>
      </CardContent>
    </Card>
  );
}

function WinBar({ label, pct, color }: { label: string; pct: number; color: string }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs font-mono">
        <span className="text-white/55">{label}</span>
        <span style={{ color }} className="font-bold">{pct}%</span>
      </div>
      <div className="h-2 rounded-full bg-white/5 overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, background: color }}
        />
      </div>
    </div>
  );
}
