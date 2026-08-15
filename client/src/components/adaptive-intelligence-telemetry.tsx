import { useQuery } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Brain, Target, GitBranch, Shield, BarChart3, Layers, Zap } from "lucide-react";

interface ParallelGroupRecord {
  group: string[];
  durationMs: number;
  baseIndex: number;
}

interface AdaptiveIntelligenceData {
  telemetry: {
    goalClassification?: string;
    mutationTriggered?: boolean;
    mutationType?: string | null;
    divergenceScore?: number | null;
    outputDivergenceScore?: number | null;
    dualProbeOriginal?: string | null;
    dualProbeRefined?: string | null;
    dualProbeComplete?: boolean;
    memoryEntriesUsed?: number;
    memoryInfluenceScore?: number;
    memoryIntegrityPass?: boolean;
    compressionIntegrityPass?: boolean;
    parallelGroupsUsed?: ParallelGroupRecord[];
  };
  goalValidation: {
    id: number;
    sessionId: number;
    originalGoal: string;
    goalClassification: string;
    issuesDetected: string[] | null;
    refinedGoal: string | null;
    mutationType: string | null;
    mutationReasoning: string | null;
  } | null;
}

const CLASSIFICATION_COLORS: Record<string, string> = {
  VALID: "bg-green-500/20 text-green-400 border-green-500/30",
  INCOMPLETE: "bg-amber-500/20 text-amber-400 border-amber-500/30",
  AMBIGUOUS: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
  CONFLICTED: "bg-orange-500/20 text-orange-400 border-orange-500/30",
  MISALIGNED: "bg-red-500/20 text-red-400 border-red-500/30",
  FALSE_PREMISE: "bg-purple-500/20 text-purple-400 border-purple-500/30",
};

export function AdaptiveIntelligenceTelemetry({ sessionId }: { sessionId: number }) {
  const { data, isLoading } = useQuery<AdaptiveIntelligenceData>({
    queryKey: ["/api/admin/sessions", sessionId, "adaptive-intelligence"],
    queryFn: async () => {
      const res = await adminFetch(`/api/admin/sessions/${sessionId}/adaptive-intelligence`);
      if (!res.ok) throw new Error("Failed to fetch");
      return res.json();
    },
  });

  if (isLoading) return <Skeleton className="h-24 w-full" />;
  if (!data) return null;

  const { telemetry, goalValidation } = data;
  const hasData = goalValidation || Object.keys(telemetry).length > 0;
  if (!hasData) return null;

  const classification = telemetry.goalClassification || goalValidation?.goalClassification;
  const classColor = classification ? CLASSIFICATION_COLORS[classification] || "bg-gray-500/20 text-gray-400" : "";

  return (
    <div className="space-y-3" data-testid="adaptive-intelligence-telemetry">
      <div className="flex items-center gap-2 mb-2">
        <Brain className="w-4 h-4 text-[rgba(45,212,216,0.8)]" />
        <h4 className="text-sm font-medium text-[rgba(45,212,216,0.9)]">Adaptive Intelligence</h4>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
        {classification && (
          <div className="flex items-center gap-2 p-2 rounded bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)]" data-testid="goal-classification">
            <Target className="w-3.5 h-3.5 opacity-50" />
            <div>
              <p className="text-[10px] text-gray-500">Goal Classification</p>
              <Badge variant="outline" className={`text-[10px] mt-0.5 ${classColor}`}>
                {classification}
              </Badge>
            </div>
          </div>
        )}

        {telemetry.mutationTriggered !== undefined && (
          <div className="flex items-center gap-2 p-2 rounded bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)]" data-testid="mutation-indicator">
            <GitBranch className="w-3.5 h-3.5 opacity-50" />
            <div>
              <p className="text-[10px] text-gray-500">Mutation</p>
              <Badge variant="outline" className={`text-[10px] mt-0.5 ${telemetry.mutationTriggered ? "bg-amber-500/20 text-amber-400 border-amber-500/30" : "bg-green-500/20 text-green-400 border-green-500/30"}`}>
                {telemetry.mutationTriggered ? "Yes" : "No"}
              </Badge>
              {telemetry.mutationType && (
                <span className="text-[9px] text-gray-500 ml-1">{telemetry.mutationType}</span>
              )}
            </div>
          </div>
        )}

        {telemetry.divergenceScore !== undefined && telemetry.divergenceScore !== null && (
          <div className="flex items-center gap-2 p-2 rounded bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)]" data-testid="divergence-score">
            <BarChart3 className="w-3.5 h-3.5 opacity-50" />
            <div>
              <p className="text-[10px] text-gray-500">Lexical Divergence</p>
              <span className="text-xs font-mono text-gray-300">{telemetry.divergenceScore.toFixed(3)}</span>
            </div>
          </div>
        )}

        {telemetry.outputDivergenceScore !== undefined && telemetry.outputDivergenceScore !== null && (
          <div className="flex items-center gap-2 p-2 rounded bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)]" data-testid="output-divergence-score">
            <BarChart3 className="w-3.5 h-3.5 opacity-50" />
            <div>
              <p className="text-[10px] text-gray-500">Output Divergence</p>
              <span className="text-xs font-mono text-gray-300">{telemetry.outputDivergenceScore.toFixed(3)}</span>
              {telemetry.dualProbeComplete && <span className="text-[9px] text-green-500/60 ml-1">verified</span>}
            </div>
          </div>
        )}

        {telemetry.memoryEntriesUsed !== undefined && (
          <div className="flex items-center gap-2 p-2 rounded bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)]" data-testid="memory-entries-used">
            <Layers className="w-3.5 h-3.5 opacity-50" />
            <div>
              <p className="text-[10px] text-gray-500">Memory Used</p>
              <span className="text-xs font-mono text-gray-300">{telemetry.memoryEntriesUsed} entries</span>
            </div>
          </div>
        )}

        {telemetry.memoryInfluenceScore !== undefined && (
          <div className="flex items-center gap-2 p-2 rounded bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)]" data-testid="memory-influence-score">
            <Brain className="w-3.5 h-3.5 opacity-50" />
            <div>
              <p className="text-[10px] text-gray-500">Memory Influence</p>
              <span className="text-xs font-mono text-gray-300">{(telemetry.memoryInfluenceScore * 100).toFixed(1)}%</span>
            </div>
          </div>
        )}

        {telemetry.memoryIntegrityPass !== undefined && (
          <div className="flex items-center gap-2 p-2 rounded bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)]" data-testid="memory-integrity-pass">
            <Shield className="w-3.5 h-3.5 opacity-50" />
            <div>
              <p className="text-[10px] text-gray-500">Memory Integrity</p>
              <Badge variant="outline" className={`text-[10px] mt-0.5 ${telemetry.memoryIntegrityPass ? "bg-green-500/20 text-green-400 border-green-500/30" : "bg-red-500/20 text-red-400 border-red-500/30"}`}>
                {telemetry.memoryIntegrityPass ? "Pass" : "Fail"}
              </Badge>
            </div>
          </div>
        )}

        {telemetry.compressionIntegrityPass !== undefined && (
          <div className="flex items-center gap-2 p-2 rounded bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)]" data-testid="compression-integrity-pass">
            <Shield className="w-3.5 h-3.5 opacity-50" />
            <div>
              <p className="text-[10px] text-gray-500">Compression Integrity</p>
              <Badge variant="outline" className={`text-[10px] mt-0.5 ${telemetry.compressionIntegrityPass ? "bg-green-500/20 text-green-400 border-green-500/30" : "bg-red-500/20 text-red-400 border-red-500/30"}`}>
                {telemetry.compressionIntegrityPass ? "Pass" : "Fail"}
              </Badge>
            </div>
          </div>
        )}

        {telemetry.parallelGroupsUsed && telemetry.parallelGroupsUsed.length > 0 && (
          <div className="flex items-center gap-2 p-2 rounded bg-[rgba(45,212,216,0.04)] border border-[rgba(45,212,216,0.15)]" data-testid="parallel-groups-used">
            <Zap className="w-3.5 h-3.5 text-cyan-400/60" />
            <div>
              <p className="text-[10px] text-gray-500">Parallel Groups</p>
              <span className="text-xs font-mono text-cyan-300">{telemetry.parallelGroupsUsed.length} group{telemetry.parallelGroupsUsed.length !== 1 ? "s" : ""}</span>
            </div>
          </div>
        )}
      </div>

      {telemetry.parallelGroupsUsed && telemetry.parallelGroupsUsed.length > 0 && (() => {
        const groups = telemetry.parallelGroupsUsed!;
        const serialMs = groups.reduce((sum, g) => sum + g.durationMs, 0);
        const parallelMs = Math.max(...groups.map((g) => g.durationMs));
        const savedMs = serialMs - parallelMs;
        const savedPct = serialMs > 0 ? Math.round((savedMs / serialMs) * 100) : 0;
        return (
          <div className="p-2 rounded bg-[rgba(45,212,216,0.03)] border border-[rgba(45,212,216,0.12)]" data-testid="parallel-groups-detail">
            <div className="flex items-center gap-1.5 mb-1.5">
              <Zap className="w-3 h-3 text-cyan-400/70" />
              <p className="text-[10px] text-cyan-400/80 font-medium">Parallel Dispatch</p>
            </div>
            <div className="space-y-1 mb-2">
              {groups.map((g, idx) => (
                <div key={idx} className="flex items-center gap-2 text-[10px]" data-testid={`parallel-group-row-${idx}`}>
                  <span className="text-gray-500">G{idx + 1}:</span>
                  <span className="font-mono text-gray-300">[{g.group.join(", ")}]</span>
                  <span className="text-gray-600 ml-auto">{g.durationMs}ms</span>
                </div>
              ))}
            </div>
            {groups.length > 0 && (
              <div className="mt-1.5 pt-1.5 border-t border-[rgba(45,212,216,0.1)]" data-testid="parallel-dispatch-savings">
                <div className="flex items-center justify-between text-[10px] mb-0.5">
                  <span className="text-gray-500">Serial equivalent</span>
                  <span className="font-mono text-gray-500">{serialMs}ms</span>
                </div>
                <div className="flex items-center justify-between text-[10px] mb-0.5">
                  <span className="text-gray-500">Parallel wall time</span>
                  <span className="font-mono text-gray-500">{parallelMs}ms</span>
                </div>
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-cyan-400/80 font-medium">Dispatch saved</span>
                  <span className="font-mono text-cyan-300 font-semibold" data-testid="parallel-savings-value">
                    ~{savedMs}ms / {savedPct}%
                  </span>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {goalValidation?.mutationReasoning && (
        <div className="p-2 rounded bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)]" data-testid="mutation-reasoning">
          <p className="text-[10px] text-gray-500 mb-1">Mutation Reasoning</p>
          <p className="text-xs text-gray-400 leading-relaxed">{goalValidation.mutationReasoning}</p>
        </div>
      )}

      {goalValidation?.refinedGoal && (
        <div className="p-2 rounded bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)]" data-testid="refined-goal">
          <p className="text-[10px] text-gray-500 mb-1">Refined Goal</p>
          <p className="text-xs text-gray-400 leading-relaxed line-clamp-3">{goalValidation.refinedGoal}</p>
        </div>
      )}

      {telemetry.dualProbeComplete && telemetry.dualProbeOriginal && telemetry.dualProbeRefined && (
        <div className="p-2 rounded bg-[rgba(255,255,255,0.02)] border border-[rgba(255,255,255,0.06)] space-y-2" data-testid="dual-probe-comparison">
          <p className="text-[10px] text-gray-500 mb-1">Dual-Probe Comparison</p>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <p className="text-[9px] text-amber-500/60 mb-0.5">Original Intent</p>
              <p className="text-[11px] text-gray-400 leading-relaxed">{telemetry.dualProbeOriginal}</p>
            </div>
            <div>
              <p className="text-[9px] text-cyan-500/60 mb-0.5">Refined Intent</p>
              <p className="text-[11px] text-gray-400 leading-relaxed">{telemetry.dualProbeRefined}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
