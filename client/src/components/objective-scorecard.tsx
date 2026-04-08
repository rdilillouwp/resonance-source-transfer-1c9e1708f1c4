import { useQuery } from "@tanstack/react-query";
import { BarChart3, Trophy, Minus, Loader2, AlertTriangle, Zap, Info, Download } from "lucide-react";
import { useState } from "react";
import { exportScorecardPdf } from "@/lib/exportScorecardPdf";
import { useToast } from "@/hooks/use-toast";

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

const VERDICT_CONFIG: Record<VerdictClass, { label: string; color: string; icon: "trophy" | "minus" | "zap" | "alert"; summary: string }> = {
  PROTOCOL_WIN: { label: "PROTOCOL WINS", color: "rgba(0,229,255,0.9)", icon: "trophy", summary: "The protocol produced more rigorous and structured reasoning than a standard AI response." },
  BASELINE_WIN: { label: "BASELINE WINS", color: "rgba(239,68,68,0.8)", icon: "trophy", summary: "The standard AI response scored higher overall on this input." },
  TIE_OUTCOME_PROTOCOL_WIN_PROCESS: { label: "TIE \u00b7 PROTOCOL PROCESS WIN", color: "rgba(139,92,246,0.9)", icon: "zap", summary: "Both reached similar conclusions, but the protocol showed stronger analytical process." },
  TRUE_TIE: { label: "TRUE TIE", color: "rgba(255,255,255,0.5)", icon: "minus", summary: "Both approaches performed equally across outcome and process quality." },
  INCONCLUSIVE: { label: "INCONCLUSIVE", color: "rgba(234,179,8,0.7)", icon: "alert", summary: "Not enough signal to determine a clear winner between the two approaches." },
};

const METRIC_DESCRIPTIONS: Record<string, string> = {
  reasoningDepth: "How deeply the analysis explores underlying logic rather than surface-level answers",
  causalChainCompleteness: "Whether each conclusion traces back through a clear chain of reasoning steps",
  formalization: "Use of structured frameworks, formal logic, or systematic analytical methods",
  assumptionExplicitness: "Whether hidden assumptions are surfaced and stated clearly",
  alternativeHypothesisHandling: "Whether competing interpretations are considered rather than just the obvious one",
  contradictionResolution: "How conflicts or ambiguities in the analysis are identified and resolved",
  selfCorrection: "Whether the analysis refines or adjusts its own claims as it progresses",
  structuralDiscipline: "Use of organized, labeled sections rather than unstructured prose",
  phaseCoherence: "Whether each part of the analysis builds logically on the previous parts",
  traceability: "Whether you can follow exactly how each conclusion was derived",
  promptIndependence: "Whether the analysis goes beyond simply echoing back the input",
  enforcement: "Whether analytical standards are consistently applied throughout",
};

const GAUGE_EXPLAINERS: Record<string, string> = {
  "Outcome": "Did the analysis reach a correct, relevant, and useful conclusion?",
  "Process": "How rigorous, structured, and traceable was the reasoning itself?",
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
  const explainer = sublabel ? GAUGE_EXPLAINERS[sublabel] : undefined;

  return (
    <div className="flex flex-col items-center gap-1" title={explainer}>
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
  const description = METRIC_DESCRIPTIONS[metric.key];

  return (
    <tr className="border-b border-white/5 last:border-0" data-testid={`metric-row-${metric.key}`}>
      <td className="py-1.5 pr-2">
        <span className="text-xs font-mono text-white/55 truncate block" title={description}>{metric.name}</span>
        {description && (
          <span className="text-[9px] font-mono text-white/20 leading-tight block mt-0.5 max-w-[200px]">{description}</span>
        )}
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
          {metric.winner === "tie" ? "\u2014" : metric.winner === "protocol" ? "\u25b8P" : "\u25b8B"}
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

function ScoringExplainer() {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="px-4 py-2.5 border-b border-white/5">
      <button
        className="flex items-center gap-1.5 w-full text-left group"
        onClick={() => setExpanded(!expanded)}
        data-testid="button-scoring-explainer"
      >
        <Info className="w-3 h-3 text-white/30 group-hover:text-white/50 transition-colors shrink-0" />
        <span className="text-[10px] font-mono text-white/30 group-hover:text-white/45 transition-colors">
          {expanded ? "Hide" : "What is this scoring?"}
        </span>
      </button>
      {expanded && (
        <div className="mt-2 space-y-2 text-[11px] font-mono leading-relaxed text-white/40" data-testid="section-scoring-explainer">
          <p>
            <span className="text-white/55 font-bold">How it works:</span>{" "}
            Every run is scored by comparing two responses to your input side by side.
          </p>
          <p>
            <span style={{ color: "rgba(0,229,255,0.7)" }}>Protocol</span>{" "}
            is the structured, multi-phase analysis produced by the RESONANCE engine. It applies formal reasoning frameworks, surfaces hidden assumptions, and traces every conclusion back to evidence.
          </p>
          <p>
            <span style={{ color: "rgba(239,68,68,0.7)" }}>Standard AI</span>{" "}
            is a conventional AI response to the same input with no protocol applied. It answers directly without structured analysis.
          </p>
          <p>
            <span className="text-white/55 font-bold">Two dimensions are measured:</span>
          </p>
          <ul className="space-y-1 pl-3">
            <li>
              <span className="text-white/50">Outcome</span> (40% weight): Was the final answer correct, relevant, clear, and useful?
            </li>
            <li>
              <span className="text-white/50">Process</span> (60% weight): How rigorous was the reasoning? Did it show its work, consider alternatives, and maintain structural discipline?
            </li>
          </ul>
          <p className="text-white/30">
            Process is weighted higher because how you arrive at an answer matters as much as the answer itself.
          </p>
        </div>
      )}
    </div>
  );
}

function VerdictSummary({ scores, vc }: { scores: ObjectiveScoreResult; vc: { summary: string; color: string } }) {
  const margin = scores.compositeMargin;
  const absMargin = Math.abs(margin);

  let strength = "marginally";
  if (absMargin >= 20) strength = "significantly";
  else if (absMargin >= 10) strength = "notably";
  else if (absMargin >= 5) strength = "moderately";

  const protocolWon = scores.verdict === "PROTOCOL_WIN" || scores.verdict === "TIE_OUTCOME_PROTOCOL_WIN_PROCESS";
  const outcomeClose = Math.abs(scores.outcomeMargin) <= 5;
  const processGap = scores.processMargin;

  let detail = "";
  if (protocolWon && outcomeClose && processGap > 10) {
    detail = `Both approaches reached similar conclusions, but the protocol's reasoning process was ${strength} stronger (+${processGap} process margin).`;
  } else if (protocolWon) {
    detail = `The protocol outperformed standard AI by ${absMargin} points overall, driven by ${strength} stronger analytical rigor.`;
  } else if (scores.verdict === "BASELINE_WIN") {
    detail = `The standard AI response scored ${absMargin} points higher overall on this input.`;
  } else {
    detail = vc.summary;
  }

  return (
    <div className="px-4 py-2.5 border-b border-white/5" data-testid="section-verdict-summary">
      <p className="text-[11px] font-mono leading-relaxed" style={{ color: `${vc.color}cc` }}>
        {detail}
      </p>
    </div>
  );
}

export function ObjectiveScorecard({ sessionId, isPublic }: { sessionId: number | null; isPublic?: boolean }) {
  const [exporting, setExporting] = useState(false);
  const { toast } = useToast();

  function handleExportPdf(scores: ObjectiveScoreResult) {
    setExporting(true);
    try {
      exportScorecardPdf(scores, sessionId);
    } catch {
      toast({ title: "Export failed", description: "Could not generate the PDF. Please try again.", variant: "destructive" });
    } finally {
      setExporting(false);
    }
  }
  const endpoint = isPublic
    ? `/api/public/session/${sessionId}/objective-scores`
    : `/api/sessions/${sessionId}/objective-scores`;
  const { data: scores, isLoading, isError } = useQuery<ObjectiveScoreResult>({
    queryKey: isPublic ? ["/api/public/session", sessionId, "objective-scores"] : ["/api/sessions", sessionId, "objective-scores"],
    queryFn: async () => {
      const res = await fetch(endpoint, {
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
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5 text-xs font-mono px-2 py-1 rounded"
              style={{ color: vc.color, background: `${vc.color}11`, border: `1px solid ${vc.color}33` }}
              data-testid="verdict-badge">
              <VerdictIcon type={vc.icon} />
              <span className="font-bold">{vc.label}</span>
            </div>
            <button
              onClick={() => handleExportPdf(scores)}
              disabled={exporting}
              className="flex items-center gap-1 text-[10px] font-mono px-2 py-1 rounded transition-colors"
              style={{
                color: "rgba(0,229,255,0.7)",
                background: "rgba(0,229,255,0.05)",
                border: "1px solid rgba(0,229,255,0.2)",
                cursor: exporting ? "wait" : "pointer",
              }}
              data-testid="button-export-scorecard-pdf"
            >
              <Download className="w-3 h-3" />
              <span>{exporting ? "Exporting…" : "Export PDF"}</span>
            </button>
          </div>
        </div>
      </div>

      <VerdictSummary scores={scores} vc={vc} />

      <ScoringExplainer />

      <div className="px-4 py-3 border-b border-white/5">
        <div className="flex items-center justify-center gap-3 flex-wrap">
          <CompositeGauge score={scores.baseline.outcome.composite} label="Standard AI" color="rgba(239,68,68,0.75)" sublabel="Outcome" />
          <CompositeGauge score={scores.baseline.process.composite} label="Standard AI" color="rgba(239,68,68,0.50)" sublabel="Process" />
          <div className="flex flex-col items-center gap-1 px-2">
            <span className="text-xs font-mono uppercase tracking-widest text-white/55">VS</span>
          </div>
          <CompositeGauge score={scores.protocol.outcome.composite} label="Protocol" color="rgba(0,229,255,0.85)" sublabel="Outcome" />
          <CompositeGauge score={scores.protocol.process.composite} label="Protocol" color="rgba(0,229,255,0.55)" sublabel="Process" />
        </div>

        <div className="grid grid-cols-3 gap-2 mt-3 text-center">
          <div>
            <span className="text-[10px] font-mono uppercase text-white/35" title="Difference in conclusion quality between Protocol and Standard AI">Outcome \u0394</span>
            <div className="text-xs font-mono font-bold" style={{ color: scores.outcomeMargin > 0 ? "rgba(0,229,255,0.8)" : scores.outcomeMargin < 0 ? "rgba(239,68,68,0.8)" : "rgba(255,255,255,0.4)" }}>
              {scores.outcomeMargin > 0 ? "+" : ""}{scores.outcomeMargin}
            </div>
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase text-white/35" title="Difference in reasoning rigor between Protocol and Standard AI">Process \u0394</span>
            <div className="text-xs font-mono font-bold" style={{ color: scores.processMargin > 0 ? "rgba(0,229,255,0.8)" : scores.processMargin < 0 ? "rgba(239,68,68,0.8)" : "rgba(255,255,255,0.4)" }}>
              {scores.processMargin > 0 ? "+" : ""}{scores.processMargin}
            </div>
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase text-white/35" title="Weighted overall difference (40% outcome + 60% process)">Overall \u0394</span>
            <div className="text-xs font-mono font-bold" style={{ color: scores.compositeMargin > 0 ? "rgba(0,229,255,0.8)" : scores.compositeMargin < 0 ? "rgba(239,68,68,0.8)" : "rgba(255,255,255,0.4)" }}>
              {scores.compositeMargin > 0 ? "+" : ""}{scores.compositeMargin}
            </div>
          </div>
        </div>
      </div>

      <div className="px-4 py-3 border-b border-white/5">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-[10px] font-mono uppercase tracking-widest text-white/40">Process Quality Breakdown</span>
          <span className="text-[10px] font-mono text-white/25">(60% of overall score)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full" data-testid="table-process-metrics">
            <thead>
              <tr className="border-b border-white/8">
                <th className="text-left text-[10px] font-mono uppercase text-white/35 py-1 pr-2">Metric</th>
                <th className="text-center text-[10px] font-mono uppercase text-red-400/40 py-1 px-2" title="Standard AI score">Std</th>
                <th className="text-center text-[10px] font-mono uppercase py-1 px-2" style={{ color: "rgba(0,229,255,0.40)" }} title="Protocol score">Proto</th>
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
            <span className="text-[10px] font-mono uppercase tracking-widest" style={{ color: "rgba(234,179,8,0.5)" }}>Why This Verdict</span>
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
