import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { adminFetch } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Layers, TrendingUp, Sparkles, ChevronDown, ChevronRight, Brain, Zap, BarChart2, Activity } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";

interface BehaviorSignature {
  hover_time?: string;
  scroll_pause?: string;
  view_duration?: string;
  save_rate?: string;
  share_rate?: string;
  click_through?: string;
  repeat_views?: string;
  abandonment_rate?: string;
}

interface ResonancePattern {
  id: number;
  symbolCluster: string[];
  toneCluster: string[];
  archetypeCluster: string[];
  behaviorSignature: BehaviorSignature | null;
  averageResonanceScore: string;
  confidence: string;
  occurrenceCount: number;
  status: string;
  sessionIds: number[];
  firstSeen: string;
  lastSeen: string;
  createdAt: string;
  updatedAt: string;
}

interface EvolutionEntry {
  id: number;
  patternId: number;
  sessionId: number | null;
  eventType: string;
  previousValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  details: Record<string, unknown> | null;
  createdAt: string;
}

interface PatternSummary {
  totalPatterns: number;
  activePatterns: number;
  emergentStructures: number;
  avgConfidence: number;
  topEngagementClusters: { symbols: string[]; score: number }[];
  topConversionClusters: { symbols: string[]; score: number }[];
  patternGrowth: { date: string; count: number }[];
}

const STATUS_COLORS: Record<string, string> = {
  active: "text-blue-400 border-blue-500/30 bg-blue-500/10",
  emergent: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10",
  inactive: "text-zinc-400 border-zinc-500/30 bg-zinc-500/10",
};

const EVENT_COLORS: Record<string, string> = {
  pattern_created: "text-blue-400",
  pattern_reinforced: "text-amber-400",
  emergent_threshold_reached: "text-emerald-400",
};

const BEHAVIOR_LEVEL_COLORS: Record<string, string> = {
  high: "text-emerald-400",
  medium: "text-amber-400",
  low: "text-red-400",
};

function PatternRow({ pattern }: { pattern: ResonancePattern }) {
  const [expanded, setExpanded] = useState(false);
  const [showEvolution, setShowEvolution] = useState(false);

  const { data: evolution } = useQuery<EvolutionEntry[]>({
    queryKey: ["/api/admin/resonance-patterns", pattern.id, "evolution"],
    queryFn: () => adminFetch(`/api/admin/resonance-patterns/${pattern.id}/evolution`).then(r => r.json()),
    enabled: showEvolution,
  });

  const confidence = parseFloat(pattern.confidence);
  const resonance = parseFloat(pattern.averageResonanceScore);
  const statusColor = STATUS_COLORS[pattern.status] || STATUS_COLORS.active;
  const behavior = pattern.behaviorSignature || {};

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded}>
      <div className="border border-white/5 rounded-lg overflow-hidden" data-testid={`card-resonance-pattern-${pattern.id}`}>
        <CollapsibleTrigger className="w-full">
          <div className="flex items-center gap-3 px-4 py-3 hover:bg-white/[0.02] transition-colors">
            {expanded ? <ChevronDown className="w-3.5 h-3.5 text-white/45 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 text-white/45 shrink-0" />}
            <div className="flex-1 flex items-center gap-3 min-w-0">
              <Badge variant="outline" className={`text-[9px] font-mono font-bold ${statusColor} shrink-0`} data-testid={`badge-status-${pattern.id}`}>
                {pattern.status === "emergent" ? "Emergent" : pattern.status === "active" ? "Active" : "Inactive"}
              </Badge>
              <span className="text-xs font-mono text-white/65 shrink-0">
                {pattern.symbolCluster.slice(0, 3).join(", ")}
                {pattern.symbolCluster.length > 3 && ` +${pattern.symbolCluster.length - 3}`}
              </span>
              <span className="text-[10px] font-mono text-white/45 ml-auto shrink-0" data-testid={`text-occurrences-${pattern.id}`}>
                {pattern.occurrenceCount} run{pattern.occurrenceCount !== 1 ? "s" : ""}
              </span>
              <span className="text-[10px] font-mono text-white/45 shrink-0">
                conf: {(confidence * 100).toFixed(1)}%
              </span>
              <span className="text-[10px] font-mono text-white/45 shrink-0">
                res: {(resonance * 100).toFixed(0)}%
              </span>
              {pattern.status === "emergent" && (
                <Sparkles className="w-3.5 h-3.5 text-emerald-400/70 shrink-0" />
              )}
            </div>
          </div>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-4 pb-4 pt-1 space-y-3 border-t border-white/5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <span className="text-[9px] font-mono text-white/45 uppercase tracking-widest">Symbol Cluster</span>
                <div className="flex flex-wrap gap-1 mt-1">
                  {pattern.symbolCluster.slice(0, 15).map((s, i) => (
                    <Badge key={i} variant="outline" className="text-[9px] font-mono border-white/10 text-white/65">{s}</Badge>
                  ))}
                  {pattern.symbolCluster.length > 15 && <span className="text-[9px] text-white/35">+{pattern.symbolCluster.length - 15}</span>}
                </div>
              </div>
              <div>
                <span className="text-[9px] font-mono text-white/45 uppercase tracking-widest">Tone Cluster</span>
                <div className="flex flex-wrap gap-1 mt-1">
                  {pattern.toneCluster.map((t, i) => (
                    <Badge key={i} variant="outline" className="text-[9px] font-mono border-purple-500/20 text-purple-400/60">{t}</Badge>
                  ))}
                  {pattern.toneCluster.length === 0 && <span className="text-[10px] text-white/35 italic">none</span>}
                </div>
              </div>
              <div>
                <span className="text-[9px] font-mono text-white/45 uppercase tracking-widest">Archetype Cluster</span>
                <div className="flex flex-wrap gap-1 mt-1">
                  {pattern.archetypeCluster.map((a, i) => (
                    <Badge key={i} variant="outline" className="text-[9px] font-mono border-amber-500/20 text-amber-400/60">{a}</Badge>
                  ))}
                  {pattern.archetypeCluster.length === 0 && <span className="text-[10px] text-white/35 italic">none</span>}
                </div>
              </div>
            </div>

            <div>
              <span className="text-[9px] font-mono text-white/45 uppercase tracking-widest">Behavior Signature</span>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mt-1">
                {Object.entries(behavior).map(([key, value]) => (
                  <div key={key} className="text-[10px] font-mono">
                    <span className="text-white/45">{key.replace(/_/g, " ")}: </span>
                    <span className={BEHAVIOR_LEVEL_COLORS[value as string] || "text-white/65"}>{value as string}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-4 text-[10px] font-mono text-white/45">
              <span>Sessions: {pattern.sessionIds.length}</span>
              <span>First: {new Date(pattern.firstSeen).toLocaleDateString()}</span>
              <span>Last: {new Date(pattern.lastSeen).toLocaleDateString()}</span>
            </div>

            <div className="pt-2 border-t border-white/5">
              <button
                onClick={() => setShowEvolution(!showEvolution)}
                className="text-[10px] font-mono text-blue-400/60 hover:text-blue-400 transition-colors"
                data-testid={`button-evolution-${pattern.id}`}
              >
                {showEvolution ? "Hide" : "Show"} Evolution History
              </button>
              {showEvolution && evolution && (
                <div className="mt-2 space-y-1">
                  {evolution.length === 0 ? (
                    <span className="text-[10px] text-white/35 italic">No evolution logs yet</span>
                  ) : (
                    evolution.map((entry) => (
                      <div key={entry.id} className="text-[10px] font-mono bg-black/20 border border-white/5 rounded px-2 py-1" data-testid={`text-evolution-${entry.id}`}>
                        <span className={EVENT_COLORS[entry.eventType] || "text-white/55"}>
                          {entry.eventType.replace(/_/g, " ")}
                        </span>
                        <span className="text-white/35 ml-2">
                          {new Date(entry.createdAt).toLocaleString()}
                        </span>
                        {entry.sessionId && (
                          <span className="text-white/35 ml-2">session #{entry.sessionId}</span>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

export default function ResonancePatterns() {
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const queryParams = new URLSearchParams();
  if (statusFilter !== "all") queryParams.set("status", statusFilter);
  const qs = queryParams.toString();

  const { data: patterns, isLoading } = useQuery<ResonancePattern[]>({
    queryKey: ["/api/admin/resonance-patterns", qs],
    queryFn: () => adminFetch(`/api/admin/resonance-patterns${qs ? `?${qs}` : ""}`).then(r => r.json()),
  });

  const { data: summary } = useQuery<PatternSummary>({
    queryKey: ["/api/admin/resonance-patterns/summary"],
    queryFn: () => adminFetch("/api/admin/resonance-patterns/summary").then(r => r.json()),
  });

  const { data: emergent } = useQuery<ResonancePattern[]>({
    queryKey: ["/api/admin/resonance-patterns/emergent"],
    queryFn: () => adminFetch("/api/admin/resonance-patterns/emergent").then(r => r.json()),
  });

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      <WolfPageHeader
        title="Learned Patterns"
        subtitle="How behavioral patterns change over time — track confidence, occurrence counts, and see when patterns strengthen or weaken"
        icon={Brain}
      />
      <SectionHelper text="Patterns that repeat across multiple runs are tracked here. Higher confidence means the pattern is more reliably observed." />

      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="view-rpr-summary">
          <Card className="glass-panel border-blue-500/10">
            <CardContent className="p-4">
              <div className="text-[9px] font-mono text-blue-400/50 uppercase tracking-widest flex items-center gap-1">
                <Layers className="w-3 h-3" /> Total Patterns
              </div>
              <div className="text-2xl font-bold font-mono text-blue-400/80 mt-1" data-testid="text-total-patterns">{summary.totalPatterns}</div>
              <div className="text-[10px] font-mono text-white/35 mt-0.5">{summary.activePatterns} active</div>
            </CardContent>
          </Card>
          <Card className="glass-panel border-emerald-500/10">
            <CardContent className="p-4">
              <div className="text-[9px] font-mono text-emerald-400/50 uppercase tracking-widest flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> Emergent Structures
              </div>
              <div className="text-2xl font-bold font-mono text-emerald-400/80 mt-1" data-testid="text-emergent-count">{summary.emergentStructures}</div>
              <div className="text-[10px] font-mono text-white/35 mt-0.5">≥10 runs, ≥80% conf</div>
            </CardContent>
          </Card>
          <Card className="glass-panel border-amber-500/10">
            <CardContent className="p-4">
              <div className="text-[9px] font-mono text-amber-400/50 uppercase tracking-widest flex items-center gap-1">
                <TrendingUp className="w-3 h-3" /> Avg Confidence
              </div>
              <div className="text-2xl font-bold font-mono text-amber-400/80 mt-1" data-testid="text-avg-confidence">
                {(summary.avgConfidence * 100).toFixed(1)}%
              </div>
            </CardContent>
          </Card>
          <Card className="glass-panel border-purple-500/10">
            <CardContent className="p-4">
              <div className="text-[9px] font-mono text-purple-400/50 uppercase tracking-widest flex items-center gap-1">
                <Activity className="w-3 h-3" /> Growth Events
              </div>
              <div className="text-2xl font-bold font-mono text-purple-400/80 mt-1" data-testid="text-growth-events">
                {summary.patternGrowth.reduce((sum, g) => sum + g.count, 0)}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {summary && (summary.topEngagementClusters.length > 0 || summary.topConversionClusters.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {summary.topEngagementClusters.length > 0 && (
            <Card className="glass-panel border-white/5">
              <CardContent className="p-4">
                <div className="text-[9px] font-mono text-white/45 uppercase tracking-widest flex items-center gap-1 mb-2">
                  <Zap className="w-3 h-3" /> Top Engagement Clusters
                </div>
                {summary.topEngagementClusters.map((c, i) => (
                  <div key={i} className="flex items-center gap-2 py-1" data-testid={`text-engagement-cluster-${i}`}>
                    <span className="text-[10px] font-mono text-white/55">{c.symbols.join(", ")}</span>
                    <span className="text-[10px] font-mono text-emerald-400/60 ml-auto">{(c.score * 100).toFixed(0)}%</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
          {summary.topConversionClusters.length > 0 && (
            <Card className="glass-panel border-white/5">
              <CardContent className="p-4">
                <div className="text-[9px] font-mono text-white/45 uppercase tracking-widest flex items-center gap-1 mb-2">
                  <BarChart2 className="w-3 h-3" /> Top Conversion Clusters
                </div>
                {summary.topConversionClusters.map((c, i) => (
                  <div key={i} className="flex items-center gap-2 py-1" data-testid={`text-conversion-cluster-${i}`}>
                    <span className="text-[10px] font-mono text-white/55">{c.symbols.join(", ")}</span>
                    <span className="text-[10px] font-mono text-amber-400/60 ml-auto">{(c.score * 100).toFixed(0)}%</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {emergent && emergent.length > 0 && (
        <Card className="glass-panel border-emerald-500/10">
          <CardContent className="p-4">
            <div className="text-[9px] font-mono text-emerald-400/50 uppercase tracking-widest flex items-center gap-1 mb-3">
              <Sparkles className="w-3 h-3" /> Emergent Resonance Structures
            </div>
            <div className="space-y-2">
              {emergent.map(p => (
                <div key={p.id} className="flex items-center gap-3 text-[10px] font-mono" data-testid={`text-emergent-pattern-${p.id}`}>
                  <Badge variant="outline" className="text-[9px] border-emerald-500/30 text-emerald-400/80">
                    #{p.id}
                  </Badge>
                  <span className="text-white/55">{p.symbolCluster.slice(0, 5).join(", ")}</span>
                  <span className="text-white/35 ml-auto">{p.occurrenceCount} runs</span>
                  <span className="text-emerald-400/60">{(parseFloat(p.confidence) * 100).toFixed(1)}% conf</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex items-center gap-3">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[180px] h-8 text-xs font-mono bg-black/30 border-white/10" data-testid="select-status-filter">
            <SelectValue placeholder="All Statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="emergent">Emergent</SelectItem>
            <SelectItem value="inactive">Inactive</SelectItem>
          </SelectContent>
        </Select>
        <span className="text-[10px] font-mono text-white/35 ml-auto">
          {patterns?.length ?? 0} pattern{(patterns?.length ?? 0) !== 1 ? "s" : ""}
        </span>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12 gap-3">
          <Loader2 className="w-4 h-4 animate-spin text-white/45" />
          <span className="text-sm font-mono text-white/45">Loading resonance patterns...</span>
        </div>
      ) : !patterns?.length ? (
        <Card className="glass-panel border-white/5">
          <CardContent className="py-12 flex flex-col items-center gap-3 text-center">
            <Brain className="w-8 h-8 text-white/25" />
            <p className="text-sm font-mono text-white/40" data-testid="text-empty-state">No resonance patterns detected yet.</p>
            <p className="text-xs font-mono text-white/30">Patterns emerge automatically after completed protocol runs.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-2">
          {patterns.map(p => (
            <PatternRow key={p.id} pattern={p} />
          ))}
        </div>
      )}
    </div>
  );
}
