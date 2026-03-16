import { useQuery } from "@tanstack/react-query";
import { BarChart3, Trophy, Minus, Loader2 } from "lucide-react";

interface MetricScore {
  name: string;
  key: string;
  value: number;
  weight: number;
}

interface OutputScore {
  metrics: MetricScore[];
  composite: number;
}

interface ObjectiveScoreResult {
  baseline: OutputScore;
  protocol: OutputScore;
  verdict: "baseline" | "protocol" | "tie";
  margin: number;
}

function MetricBar({ name, baselineValue, protocolValue, weight }: {
  name: string;
  baselineValue: number;
  protocolValue: number;
  weight: number;
}) {
  const winner = Math.abs(baselineValue - protocolValue) <= 2 ? "tie"
    : baselineValue > protocolValue ? "baseline" : "protocol";

  return (
    <div className="space-y-1" data-testid={`metric-${name.toLowerCase().replace(/\s+/g, "-")}`}>
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-mono text-white/55 truncate">{name}</span>
        <span className="text-[8px] font-mono text-white/25 shrink-0 ml-2">{Math.round(weight * 100)}%</span>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <div className="flex items-center gap-1.5">
          <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.05)" }}>
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{
                width: `${baselineValue}%`,
                background: winner === "baseline"
                  ? "rgba(239,68,68,0.7)"
                  : "rgba(239,68,68,0.35)",
              }}
            />
          </div>
          <span className="text-[10px] font-mono tabular-nums shrink-0 w-7 text-right"
            style={{ color: winner === "baseline" ? "rgba(239,68,68,0.9)" : "rgba(255,255,255,0.4)" }}>
            {baselineValue}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.05)" }}>
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{
                width: `${protocolValue}%`,
                background: winner === "protocol"
                  ? "rgba(0,229,255,0.7)"
                  : "rgba(0,229,255,0.30)",
              }}
            />
          </div>
          <span className="text-[10px] font-mono tabular-nums shrink-0 w-7 text-right"
            style={{ color: winner === "protocol" ? "rgba(0,229,255,0.9)" : "rgba(255,255,255,0.4)" }}>
            {protocolValue}
          </span>
        </div>
      </div>
    </div>
  );
}

function CompositeGauge({ score, label, color }: { score: number; label: string; color: string }) {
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
      <span className="text-[9px] font-mono uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.35)" }}>{label}</span>
    </div>
  );
}

export function ObjectiveScorecard({ sessionId }: { sessionId: number | null }) {
  const { data: scores, isLoading, isError } = useQuery<ObjectiveScoreResult>({
    queryKey: ["/api/sessions", sessionId, "objective-scores"],
    queryFn: async () => {
      const sessionToken = localStorage.getItem("resonance_access") ?? "";
      const res = await fetch(`/api/sessions/${sessionId}/objective-scores`, {
        credentials: "include",
        headers: { "X-Session-Token": sessionToken },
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
            <BarChart3 className="w-3.5 h-3.5 text-white/45" />
            <span className="text-xs font-mono font-bold text-white/75 uppercase tracking-widest">Objective Scorecard</span>
          </div>
        </div>
        <div className="px-4 py-6 flex items-center justify-center gap-2 text-xs font-mono" style={{ color: "rgba(0,229,255,0.50)" }}>
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Computing scores…
        </div>
      </div>
    );
  }

  if (isError) {
    return (
      <div className="glass-panel rounded-xl overflow-hidden animate-fade-up" data-testid="panel-objective-scorecard">
        <div className="px-4 py-3 border-b border-white/5">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-3.5 h-3.5 text-white/45" />
            <span className="text-xs font-mono font-bold text-white/75 uppercase tracking-widest">Objective Scorecard</span>
          </div>
        </div>
        <div className="px-4 py-4 text-[10px] font-mono text-white/30">
          Scoring unavailable for this session.
        </div>
      </div>
    );
  }

  if (!scores) return null;

  const verdictLabel = scores.verdict === "tie" ? "TIE"
    : scores.verdict === "protocol" ? "PROTOCOL WINS" : "BASELINE WINS";
  const verdictColor = scores.verdict === "tie" ? "rgba(255,255,255,0.5)"
    : scores.verdict === "protocol" ? "rgba(0,229,255,0.9)" : "rgba(239,68,68,0.8)";
  const verdictIcon = scores.verdict === "tie"
    ? <Minus className="w-3.5 h-3.5" />
    : <Trophy className="w-3.5 h-3.5" />;

  return (
    <div className="glass-panel rounded-xl overflow-hidden animate-fade-up" data-testid="panel-objective-scorecard">
      <div className="px-4 py-3 border-b border-white/5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-3.5 h-3.5 text-white/45" />
            <span className="text-xs font-mono font-bold text-white/75 uppercase tracking-widest">Objective Scorecard</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 text-[9px] font-mono px-2 py-1 rounded"
              style={{ color: verdictColor, background: `${verdictColor}11`, border: `1px solid ${verdictColor}33` }}
              data-testid="verdict-badge">
              {verdictIcon}
              <span className="font-bold">{verdictLabel}</span>
              {scores.verdict !== "tie" && (
                <span style={{ opacity: 0.6 }}>+{Math.abs(scores.margin)}</span>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="px-4 py-3 border-b border-white/5">
        <div className="flex items-center justify-center gap-8">
          <CompositeGauge score={scores.baseline.composite} label="Baseline" color="rgba(239,68,68,0.75)" />
          <div className="flex flex-col items-center gap-1">
            <span className="text-[8px] font-mono uppercase tracking-widest text-white/20">VS</span>
          </div>
          <CompositeGauge score={scores.protocol.composite} label="Protocol" color="rgba(0,229,255,0.85)" />
        </div>
      </div>

      <div className="px-4 py-3">
        <div className="grid grid-cols-2 gap-x-4 mb-2">
          <div className="text-[8px] font-mono uppercase tracking-widest text-red-400/40 text-center">Baseline</div>
          <div className="text-[8px] font-mono uppercase tracking-widest text-center" style={{ color: "rgba(0,229,255,0.40)" }}>Protocol</div>
        </div>
        <div className="space-y-2.5">
          {scores.baseline.metrics.map((metric, i) => (
            <MetricBar
              key={metric.key}
              name={metric.name}
              baselineValue={metric.value}
              protocolValue={scores.protocol.metrics[i].value}
              weight={metric.weight}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
