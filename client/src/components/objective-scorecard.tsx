import { useQuery } from "@tanstack/react-query";
import { BarChart3, Trophy, Minus, Loader2, AlertTriangle, Zap } from "lucide-react";

type VerdictClass = "PROTOCOL_WIN" | "BASELINE_WIN" | "TIE_OUTCOME_PROTOCOL_WIN_PROCESS" | "TRUE_TIE" | "INCONCLUSIVE";

interface ProcessMetricScore {
  key: string;
  name: string;
  baselineScore: number;
  protocolScore: number;
  winner: "baseline" | "protocol" | "tie";
  justification: string;
}

interface OutcomeScore {
  conclusionQuality: number;
  relevance: number;
  clarity: number;
  usefulness: number;
  internalConsistency: number;
  composite: number;
}

interface ProcessScore {
  metrics: ProcessMetricScore[];
  composite: number;
}

interface ObjectiveScoreResult {
  baseline: { outcome: OutcomeScore; process: ProcessScore; composite: number };
  protocol: { outcome: OutcomeScore; process: ProcessScore; composite: number };
  verdict: VerdictClass;
  outcomeMargin: number;
  processMargin: number;
  compositeMargin: number;
  decisiveFactors: string[];
}

const VERDICT_CONFIG: Record<VerdictClass, { label: string; color: string; icon: "trophy" | "minus" | "zap" | "alert" }> = {
  PROTOCOL_WIN: { label: "PROTOCOL WINS", color: "rgba(0,229,255,0.9)", icon: "trophy" },
  BASELINE_WIN: { label: "BASELINE WINS", color: "rgba(239,68,68,0.8)", icon: "trophy" },
  TIE_OUTCOME_PROTOCOL_WIN_PROCESS: { label: "TIE · PROTOCOL PROCESS WIN", color: "rgba(139,92,246,0.9)", icon: "zap" },
  TRUE_TIE: { label: "TRUE TIE", color: "rgba(255,255,255,0.5)", icon: "minus" },
  INCONCLUSIVE: { label: "INCONCLUSIVE", color: "rgba(234,179,8,0.7)", icon: "alert" },
};

function VerdictIcon({ type }: { type: "trophy" | "minus" | "zap" | "alert" }) {
  switch (type) {
    case "trophy": return <Trophy className="w-3.5 h-3.5" />;
    case "minus": return <Minus className="w-3.5 h-3.5" />;
    case "zap": return <Zap className="w-3.5 h-3.5" />;
    case "alert": return <AlertTriangle className="w-3.5 h-3.5" />;
  }
}

function CompositeGauge({ score, label, color, sublabel }: { score: number; label: string; color: string; sublabel?: string }) {
  const r = 32;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - score / 100);

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative" style={{ width: 76, height: 76 }}>
        <svg width={76} height={76} viewBox="0 0 80 80" className="absolute inset-0">
          <circle cx="40" cy="40" r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="5" />
          <circle cx="40" cy="40" r={r} fill="none" stroke={color} strokeWidth="5"
            strokeDasharray={circ} strokeDashoffset={offset}
            strokeLinecap="round" transform="rotate(-90 40 40)"
            style={{ transition: "stroke-dashoffset 0.8s ease-out" }}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-sm font-mono font-bold" style={{ color }}>{score}</span>
        </div>
      </div>
      <span className="text-xs font-mono uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.50)" }}>{label}</span>
      {sublabel && <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.30)" }}>{sublabel}</span>}
    </div>
  );
}

function ProcessMetricRow({ metric }: { metric: ProcessMetricScore }) {
  const winnerColor = metric.winner === "protocol" ? "rgba(0,229,255,0.9)"
    : metric.winner === "baseline" ? "rgba(239,68,68,0.8)"
    : "rgba(255,255,255,0.35)";

  return (
    <tr className="border-b border-white/5 last:border-0" data-testid={`metric-row-${metric.key}`}>
      <td className="py-1.5 pr-2">
        <span className="text-xs font-mono text-white/55 truncate block">{metric.name}</span>
      </td>
      <td className="py-1.5 px-2 text-center">
        <span className="text-xs font-mono tabular-nums" style={{ color: metric.winner === "baseline" ? "rgba(239,68,68,0.9)" : "rgba(255,255,255,0.4)" }}>
          {metric.baselineScore}
        </span>
      </td>
      <td className="py-1.5 px-2 text-center">
        <span className="text-xs font-mono tabular-nums" style={{ color: metric.winner === "protocol" ? "rgba(0,229,255,0.9)" : "rgba(255,255,255,0.4)" }}>
          {metric.protocolScore}
        </span>
      </td>
      <td className="py-1.5 px-2 text-center">
        <span className="text-[10px] font-mono font-bold uppercase" style={{ color: winnerColor }}>
          {metric.winner === "tie" ? "—" : metric.winner === "protocol" ? "▸P" : "▸B"}
        </span>
      </td>
      <td className="py-1.5 pl-2">
        <span className="text-[10px] font-mono text-white/35 leading-tight block truncate" title={metric.justification}>
          {metric.justification}
        </span>
      </td>
    </tr>
  );
}

export function ObjectiveScorecard({ sessionId }: { sessionId: number | null }) {
  const { data: scores, isLoading, isError } = useQuery<ObjectiveScoreResult>({
    queryKey: ["/api/sessions", sessionId, "objective-scores"],
    queryFn: async () => {
      const res = await fetch(`/api/sessions/${sessionId}/objective-scores`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to fetch scores");
      return res.json();
    },
    enabled: !!sessionId,
    staleTime: Infinity,
    retry: 1,
  });

  if (!sessionId) return null;

  if (isLoading) {
    return (
      <div className="glass-panel rounded-xl overflow-hidden animate-fade-up" data-testid="panel-objective-scorecard">
        <div className="px-4 py-3 border-b border-white/5">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-3.5 h-3.5 text-white/55" />
            <span className="text-xs font-mono font-bold text-white/75 uppercase tracking-widest">Objective Scorecard</span>
          </div>
        </div>
        <div className="px-4 py-6 flex items-center justify-center gap-2 text-xs font-mono" style={{ color: "rgba(0,229,255,0.50)" }}>
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Evaluating reasoning quality…
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="glass-panel rounded-xl overflow-hidden animate-fade-up" data-testid="panel-objective-scorecard">
        <div className="px-4 py-3 border-b border-white/5">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-3.5 h-3.5 text-white/55" />
            <span className="text-xs font-mono font-bold text-white/75 uppercase tracking-widest">Objective Scorecard</span>
          </div>
        </div>
        <div className="px-4 py-4 text-xs font-mono text-white/55">
          Scoring unavailable for this session.
        </div>
      </div>
    );
  }

  if (!scores) return null;

  const vc = VERDICT_CONFIG[scores.verdict] || VERDICT_CONFIG.INCONCLUSIVE;

  return (
    <div className="glass-panel rounded-xl overflow-hidden animate-fade-up" data-testid="panel-objective-scorecard">
      <div className="px-4 py-3 border-b border-white/5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-3.5 h-3.5 text-white/55" />
            <span className="text-xs font-mono font-bold text-white/75 uppercase tracking-widest">Objective Scorecard</span>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-mono px-2 py-1 rounded"
            style={{ color: vc.color, background: `${vc.color}11`, border: `1px solid ${vc.color}33` }}
            data-testid="verdict-badge">
            <VerdictIcon type={vc.icon} />
            <span className="font-bold">{vc.label}</span>
          </div>
        </div>
      </div>

      <div className="px-4 py-3 border-b border-white/5">
        <div className="flex items-center justify-center gap-3 flex-wrap">
          <CompositeGauge score={scores.baseline.outcome.composite} label="Baseline" color="rgba(239,68,68,0.75)" sublabel="Outcome" />
          <CompositeGauge score={scores.baseline.process.composite} label="Baseline" color="rgba(239,68,68,0.50)" sublabel="Process" />
          <div className="flex flex-col items-center gap-1 px-2">
            <span className="text-xs font-mono uppercase tracking-widest text-white/55">VS</span>
          </div>
          <CompositeGauge score={scores.protocol.outcome.composite} label="Protocol" color="rgba(0,229,255,0.85)" sublabel="Outcome" />
          <CompositeGauge score={scores.protocol.process.composite} label="Protocol" color="rgba(0,229,255,0.55)" sublabel="Process" />
        </div>

        <div className="grid grid-cols-3 gap-2 mt-3 text-center">
          <div>
            <span className="text-[10px] font-mono uppercase text-white/35">Outcome Δ</span>
            <div className="text-xs font-mono font-bold" style={{ color: scores.outcomeMargin > 0 ? "rgba(0,229,255,0.8)" : scores.outcomeMargin < 0 ? "rgba(239,68,68,0.8)" : "rgba(255,255,255,0.4)" }}>
              {scores.outcomeMargin > 0 ? "+" : ""}{scores.outcomeMargin}
            </div>
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase text-white/35">Process Δ</span>
            <div className="text-xs font-mono font-bold" style={{ color: scores.processMargin > 0 ? "rgba(0,229,255,0.8)" : scores.processMargin < 0 ? "rgba(239,68,68,0.8)" : "rgba(255,255,255,0.4)" }}>
              {scores.processMargin > 0 ? "+" : ""}{scores.processMargin}
            </div>
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase text-white/35">Composite Δ</span>
            <div className="text-xs font-mono font-bold" style={{ color: scores.compositeMargin > 0 ? "rgba(0,229,255,0.8)" : scores.compositeMargin < 0 ? "rgba(239,68,68,0.8)" : "rgba(255,255,255,0.4)" }}>
              {scores.compositeMargin > 0 ? "+" : ""}{scores.compositeMargin}
            </div>
          </div>
        </div>
      </div>

      <div className="px-4 py-3 border-b border-white/5">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-[10px] font-mono uppercase tracking-widest text-white/40">Process Quality Breakdown</span>
          <span className="text-[10px] font-mono text-white/25">(60% weight)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full" data-testid="table-process-metrics">
            <thead>
              <tr className="border-b border-white/8">
                <th className="text-left text-[10px] font-mono uppercase text-white/35 py-1 pr-2">Metric</th>
                <th className="text-center text-[10px] font-mono uppercase text-red-400/40 py-1 px-2">Base</th>
                <th className="text-center text-[10px] font-mono uppercase py-1 px-2" style={{ color: "rgba(0,229,255,0.40)" }}>Proto</th>
                <th className="text-center text-[10px] font-mono uppercase text-white/35 py-1 px-2">Win</th>
                <th className="text-left text-[10px] font-mono uppercase text-white/25 py-1 pl-2">Reason</th>
              </tr>
            </thead>
            <tbody>
              {scores.protocol.process.metrics.map((metric) => (
                <ProcessMetricRow key={metric.key} metric={metric} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {scores.decisiveFactors.length > 0 && (
        <div className="px-4 py-3" data-testid="section-decisive-factors">
          <div className="flex items-center gap-2 mb-2">
            <Zap className="w-3 h-3" style={{ color: "rgba(234,179,8,0.6)" }} />
            <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "rgba(234,179,8,0.5)" }}>Decisive Factors</span>
          </div>
          <div className="space-y-1">
            {scores.decisiveFactors.map((factor, i) => (
              <div key={i} className="flex items-start gap-2" data-testid={`text-decisive-factor-${i}`}>
                <span className="mt-1 w-1 h-1 rounded-full shrink-0" style={{ background: "rgba(234,179,8,0.5)" }} />
                <span className="text-xs font-mono text-white/55 leading-relaxed">{factor}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
