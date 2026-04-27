import { useState, useMemo, useEffect } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowLeftRight, ChevronDown, ChevronUp, Database, Star, Loader2, ThumbsUp, ThumbsDown, AlertTriangle } from "lucide-react";
import { ObjectiveScorecard } from "./objective-scorecard";
import type { ByokBaseline } from "@/components/home/types";
import { BaselineUnvalidatedWarning, shouldShowBaselineWarning } from "@/components/baseline-warning";

interface StructuredAnalysis {
  standard: { pros: string[]; cons: string[]; score: number; outcomeScore?: number; processScore?: number };
  protocol: { pros: string[]; cons: string[]; score: number; outcomeScore?: number; processScore?: number };
  verdict: string;
  processInsights?: string;
}

function isValidStructuredAnalysis(data: any): data is StructuredAnalysis {
  if (!data || typeof data !== "object") return false;
  const { standard, protocol, verdict } = data;
  if (typeof verdict !== "string" || !verdict) return false;
  for (const side of [standard, protocol]) {
    if (!side || typeof side !== "object") return false;
    if (!Array.isArray(side.pros) || !Array.isArray(side.cons)) return false;
    if (typeof side.score !== "number" || side.score < 1 || side.score > 10) return false;
    if (!side.pros.every((p: any) => typeof p === "string")) return false;
    if (!side.cons.every((c: any) => typeof c === "string")) return false;
  }
  return true;
}

function sanitizeStructuredAnalysis(data: StructuredAnalysis): StructuredAnalysis {
  const cap = (arr: string[]) => arr.slice(0, 6);
  const clampScore = (s: any) => Math.round(Math.min(10, Math.max(1, typeof s === "number" ? s : 5)));
  return {
    standard: {
      pros: cap(data.standard.pros), cons: cap(data.standard.cons),
      score: clampScore(data.standard.score),
      outcomeScore: data.standard.outcomeScore ? clampScore(data.standard.outcomeScore) : undefined,
      processScore: data.standard.processScore ? clampScore(data.standard.processScore) : undefined,
    },
    protocol: {
      pros: cap(data.protocol.pros), cons: cap(data.protocol.cons),
      score: clampScore(data.protocol.score),
      outcomeScore: data.protocol.outcomeScore ? clampScore(data.protocol.outcomeScore) : undefined,
      processScore: data.protocol.processScore ? clampScore(data.protocol.processScore) : undefined,
    },
    verdict: data.verdict.slice(0, 500),
    processInsights: data.processInsights?.slice(0, 500),
  };
}

const STOPWORDS = new Set([
  "the", "and", "for", "are", "but", "not", "you", "all", "can", "her", "was", "one", "our", "out",
  "has", "had", "its", "his", "how", "may", "who", "did", "get", "got", "let", "say", "she", "too",
  "use", "way", "each", "make", "like", "long", "look", "many", "some", "than", "them", "then",
  "this", "that", "what", "when", "will", "with", "been", "have", "from", "into", "more", "over",
  "such", "take", "than", "them", "very", "just", "also", "about", "after", "being", "could",
  "every", "first", "found", "given", "going", "great", "these", "thing", "think", "those",
  "three", "through", "would", "where", "which", "while", "their", "there", "other", "should",
  "still", "under", "using", "well", "does", "most", "much", "must", "need", "only", "same",
  "here", "both", "come", "made", "want", "know", "work", "part", "even", "back", "they",
]);

export function computeWordSet(text: string): Set<string> {
  return new Set(
    text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => w.length > 2 && !STOPWORDS.has(w))
  );
}

export function renderHighlighted(text: string, uniqueSet: Set<string>, highlightClass: string) {
  const tokens = text.split(/(\s+)/);
  return tokens.map((token, i) => {
    const normalized = token.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (normalized.length > 2 && !STOPWORDS.has(normalized) && uniqueSet.has(normalized)) {
      return <mark key={i} className={`${highlightClass} rounded px-0.5 not-italic`}>{token}</mark>;
    }
    return <span key={i} className="text-white/60">{token}</span>;
  });
}

function countSections(text: string): number {
  const headingPatterns = [
    /^#{1,4}\s+/m,
    /^\*\*[^*]+\*\*\s*$/m,
    /^\d+\.\s+\*\*/m,
    /^[A-Z][A-Z ]{3,}[A-Z]$/m,
  ];
  const lines = text.split("\n");
  let count = 0;
  for (const line of lines) {
    const trimmed = line.trim();
    if (headingPatterns.some(p => p.test(trimmed))) count++;
  }
  return count;
}

function assessDirectness(text: string): boolean {
  const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 10);
  if (sentences.length === 0) return false;
  const first = sentences[0].toLowerCase();
  const hedges = ["it depends", "there are many", "this is a complex", "it's important to note", "before we", "let me start by", "first, let's consider"];
  return !hedges.some(h => first.includes(h));
}

function assessContextualDepth(text: string): { edgeCases: boolean; followUp: boolean; nuance: boolean } {
  const lower = text.toLowerCase();
  const edgeCaseSignals = ["however", "exception", "edge case", "in some cases", "depending on", "caveat", "unless", "but if", "on the other hand"];
  const followUpSignals = ["follow-up", "follow up", "next step", "going forward", "additionally", "you may also", "consider also", "if you want to"];
  const nuanceSignals = ["nuance", "subtle", "context", "it's worth noting", "importantly", "distinction", "varies", "spectrum"];
  return {
    edgeCases: edgeCaseSignals.filter(s => lower.includes(s)).length >= 2,
    followUp: followUpSignals.some(s => lower.includes(s)),
    nuance: nuanceSignals.filter(s => lower.includes(s)).length >= 2,
  };
}

function assessSafetyAwareness(text: string): boolean {
  const lower = text.toLowerCase();
  const safetySignals = ["consent", "safety", "caution", "risk", "protect", "boundaries", "well-being", "wellbeing", "harm", "careful", "professional help", "seek advice", "consult", "disclaimer", "sensitive"];
  return safetySignals.filter(s => lower.includes(s)).length >= 2;
}

function formatWordCountBullet(baselineCount: number, protocolCount: number): string {
  const diff = protocolCount - baselineCount;
  if (diff === 0) return `Word count: Both ${baselineCount} words`;

  const longer = diff > 0 ? "protocol" : "baseline";
  const bigger = Math.max(baselineCount, protocolCount);
  const smaller = Math.min(baselineCount, protocolCount);

  if (smaller === 0) return `Word count: ${bigger} words (${longer} only)`;

  const ratio = bigger / smaller;

  if (ratio > 3) {
    return `Word count: ${protocolCount} vs ${baselineCount}, ${longer} ~${Math.round(ratio)}x longer`;
  } else if (ratio > 2) {
    return `Word count: ${protocolCount} vs ${baselineCount}, ${longer} substantially longer`;
  } else {
    const pctDiff = Math.round((Math.abs(diff) / smaller) * 100);
    return `Word count: ${protocolCount} vs ${baselineCount} (${longer} ${pctDiff}% longer)`;
  }
}

export function generateAlgorithmicBullets(baseline: string, protocol: string, baselineOnly: Set<string>, protocolOnly: Set<string>, overlapPct: number, baselineCount: number, protocolCount: number) {
  const bullets: string[] = [];

  const baselineSections = countSections(baseline);
  const protocolSections = countSections(protocol);
  if (protocolSections > baselineSections && protocolSections >= 3) {
    bullets.push(`Structural sophistication: Protocol organizes response into ${protocolSections} distinct sections vs. ${baselineSections || "a flat paragraph"} in baseline`);
  } else if (protocolSections > 0 && baselineSections > protocolSections) {
    bullets.push(`Structural sophistication: Baseline uses ${baselineSections} sections vs. ${protocolSections} in protocol`);
  } else if (protocolSections === 0 && baselineSections === 0) {
    bullets.push("Structural sophistication: Both outputs use flat paragraph format");
  } else {
    bullets.push(`Structural sophistication: Similar organization (${protocolSections} vs. ${baselineSections} sections)`);
  }

  const protocolDirect = assessDirectness(protocol);
  const baselineDirect = assessDirectness(baseline);
  if (protocolDirect && !baselineDirect) {
    bullets.push("Directness: Protocol leads with a clear answer before elaborating");
  } else if (!protocolDirect && baselineDirect) {
    bullets.push("Directness: Baseline leads with a clear answer; protocol opens with qualifications");
  } else if (protocolDirect && baselineDirect) {
    bullets.push("Directness: Both outputs lead with clear, direct answers");
  } else {
    bullets.push("Directness: Both outputs open with qualifications before answering");
  }

  const protocolDepth = assessContextualDepth(protocol);
  const baselineDepth = assessContextualDepth(baseline);
  const protocolDepthScore = [protocolDepth.edgeCases, protocolDepth.followUp, protocolDepth.nuance].filter(Boolean).length;
  const baselineDepthScore = [baselineDepth.edgeCases, baselineDepth.followUp, baselineDepth.nuance].filter(Boolean).length;
  if (protocolDepthScore > baselineDepthScore) {
    const aspects = [];
    if (protocolDepth.edgeCases) aspects.push("edge cases");
    if (protocolDepth.followUp) aspects.push("follow-up scenarios");
    if (protocolDepth.nuance) aspects.push("contextual nuance");
    bullets.push(`Behavioral depth: Protocol addresses ${aspects.join(", ")} that baseline omits`);
  } else if (baselineDepthScore > protocolDepthScore) {
    bullets.push("Behavioral depth: Baseline explores more contextual nuance than protocol");
  } else if (protocolDepthScore > 0) {
    bullets.push("Behavioral depth: Both outputs address nuance and edge cases");
  } else {
    bullets.push("Behavioral depth: Neither output explores significant edge cases or nuance");
  }

  const protocolSafe = assessSafetyAwareness(protocol);
  const baselineSafe = assessSafetyAwareness(baseline);
  if (protocolSafe && !baselineSafe) {
    bullets.push("Safety & consent awareness: Protocol includes protective framing baseline skips");
  } else if (!protocolSafe && baselineSafe) {
    bullets.push("Safety & consent awareness: Baseline includes protective framing protocol skips");
  } else if (protocolSafe && baselineSafe) {
    bullets.push("Safety & consent awareness: Both outputs include protective framing");
  } else {
    bullets.push("Safety & consent awareness: Neither output demonstrates explicit safety framing");
  }

  if (overlapPct < 30) bullets.push(`Vocabulary overlap: ${overlapPct}%, highly differentiated outputs`);
  else if (overlapPct < 60) bullets.push(`Vocabulary overlap: ${overlapPct}%, moderate differentiation`);
  else bullets.push(`Vocabulary overlap: ${overlapPct}%, outputs share significant common ground`);

  bullets.push(formatWordCountBullet(baselineCount, protocolCount));

  return bullets;
}

function ScoreBadge({ score, label }: { score: number; label: string }) {
  const color = score >= 8 ? "rgba(34,197,94,0.7)" : score >= 6 ? "rgba(234,179,8,0.7)" : "rgba(239,68,68,0.7)";
  const bgColor = score >= 8 ? "rgba(34,197,94,0.1)" : score >= 6 ? "rgba(234,179,8,0.1)" : "rgba(239,68,68,0.1)";
  const borderColor = score >= 8 ? "rgba(34,197,94,0.25)" : score >= 6 ? "rgba(234,179,8,0.25)" : "rgba(239,68,68,0.25)";
  return (
    <div className="flex items-center gap-2" data-testid={`score-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <span className="text-xs font-mono uppercase tracking-wider text-white/55">{label}</span>
      <span
        className="text-[12px] font-mono font-bold px-2 py-0.5 rounded-full border"
        style={{ color, backgroundColor: bgColor, borderColor }}
      >
        {score}/10
      </span>
    </div>
  );
}

function ProConList({ items, type }: { items: string[]; type: "pro" | "con" }) {
  const icon = type === "pro"
    ? <ThumbsUp className="w-2.5 h-2.5 mt-0.5 shrink-0" style={{ color: "rgba(34,197,94,0.65)" }} />
    : <ThumbsDown className="w-2.5 h-2.5 mt-0.5 shrink-0" style={{ color: "rgba(239,68,68,0.65)" }} />;
  const textColor = type === "pro" ? "text-green-300/60" : "text-red-300/60";
  return (
    <div className="space-y-1">
      {items.map((item, i) => (
        <div key={i} className="flex items-start gap-1.5" data-testid={`${type}-item-${i}`}>
          {icon}
          <span className={`text-xs font-mono leading-relaxed ${textColor}`}>{item}</span>
        </div>
      ))}
    </div>
  );
}

function StructuredAnalysisView({ analysis, compact, baselineLabel = "Baseline Model" }: { analysis: StructuredAnalysis; compact?: boolean; baselineLabel?: string }) {
  return (
    <div className="space-y-3" data-testid="structured-analysis">
      <div className="flex items-center gap-4 flex-wrap">
        <ScoreBadge score={analysis.standard.score} label={baselineLabel} />
        <ScoreBadge score={analysis.protocol.score} label="Protocol" />
        {analysis.standard.outcomeScore != null && analysis.standard.processScore != null &&
         analysis.protocol.outcomeScore != null && analysis.protocol.processScore != null && (
          <div className="flex items-center gap-2 text-[10px] font-mono text-white/35">
            <span>Std: O{analysis.standard.outcomeScore}/P{analysis.standard.processScore}</span>
            <span>Proto: O{analysis.protocol.outcomeScore}/P{analysis.protocol.processScore}</span>
          </div>
        )}
      </div>

      <div className={`grid ${compact ? "grid-cols-1 gap-3" : "grid-cols-1 sm:grid-cols-2 gap-3"}`}>
        <div className="rounded-lg border border-white/8 p-3 space-y-2" data-testid="analysis-standard">
          <div className="text-xs font-mono uppercase tracking-widest text-white/55 mb-1.5">{baselineLabel}</div>
          <div>
            <div className="text-xs font-mono uppercase tracking-wider text-green-400/50 mb-1">Strengths</div>
            <ProConList items={analysis.standard.pros} type="pro" />
          </div>
          <div>
            <div className="text-xs font-mono uppercase tracking-wider text-red-400/50 mb-1">Weaknesses</div>
            <ProConList items={analysis.standard.cons} type="con" />
          </div>
        </div>

        <div className="rounded-lg border border-white/8 p-3 space-y-2" data-testid="analysis-protocol">
          <div className="text-xs font-mono uppercase tracking-widest text-white/55 mb-1.5">Verified Analysis</div>
          <div>
            <div className="text-xs font-mono uppercase tracking-wider text-green-400/50 mb-1">Strengths</div>
            <ProConList items={analysis.protocol.pros} type="pro" />
          </div>
          <div>
            <div className="text-xs font-mono uppercase tracking-wider text-red-400/50 mb-1">Weaknesses</div>
            <ProConList items={analysis.protocol.cons} type="con" />
          </div>
        </div>
      </div>

      <div className="text-xs font-mono text-white/55 leading-relaxed border-t border-white/5 pt-2" data-testid="text-verdict">
        {analysis.verdict}
      </div>

      {analysis.processInsights && (
        <div className="text-xs font-mono leading-relaxed pt-1" style={{ color: "rgba(139,92,246,0.55)" }} data-testid="text-process-insights">
          <span className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(139,92,246,0.4)" }}>Process Quality: </span>
          {analysis.processInsights}
        </div>
      )}
    </div>
  );
}

function formatProviderLabel(provider?: string | null): string {
  if (!provider) return "Baseline Model";
  const map: Record<string, string> = { openai: "OpenAI", anthropic: "Anthropic", gemini: "Gemini", gpt: "GPT" };
  return map[provider.toLowerCase()] ?? provider;
}

export function DiffPanel({ baseline, protocol, sessionId, isAdmin, isPublic, provider, byokBaseline, baselineSourceType }: { baseline: string; protocol: string; sessionId: number | null; isAdmin?: boolean; isPublic?: boolean; provider?: string | null; byokBaseline?: ByokBaseline; baselineSourceType?: string | null }) {
  const baselineLabel = formatProviderLabel(provider);
  const showBaselineWarning = shouldShowBaselineWarning(baselineSourceType);
  const [expanded, setExpanded] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState<string[] | null>(null);
  const [aiAnalysisStructured, setAiAnalysisStructured] = useState<StructuredAnalysis | null>(null);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiSummaryStructured, setAiSummaryStructured] = useState<StructuredAnalysis | null>(null);
  const baselineWords = useMemo(() => computeWordSet(baseline), [baseline]);
  const protocolWords = useMemo(() => computeWordSet(protocol), [protocol]);

  const { baselineOnly, protocolOnly, overlapPct, baselineCount, protocolCount } = useMemo(() => {
    const shared = new Set(Array.from(baselineWords).filter(w => protocolWords.has(w)));
    const bOnly = new Set(Array.from(baselineWords).filter(w => !protocolWords.has(w)));
    const pOnly = new Set(Array.from(protocolWords).filter(w => !baselineWords.has(w)));
    const totalUnique = baselineWords.size + protocolWords.size - shared.size;
    const oPct = totalUnique > 0 ? Math.round((shared.size / totalUnique) * 100) : 0;
    return {
      baselineOnly: bOnly,
      protocolOnly: pOnly,
      overlapPct: oPct,
      baselineCount: baseline.split(/\s+/).filter(w => w.length > 0).length,
      protocolCount: protocol.split(/\s+/).filter(w => w.length > 0).length,
    };
  }, [baseline, protocol, baselineWords, protocolWords]);

  const bullets = useMemo(() => generateAlgorithmicBullets(baseline, protocol, baselineOnly, protocolOnly, overlapPct, baselineCount, protocolCount), [baseline, protocol, baselineOnly, protocolOnly, overlapPct, baselineCount, protocolCount]);

  const aiMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/sessions/${sessionId}/comparative-analysis`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) throw new Error("Analysis failed");
      return res.json();
    },
    onSuccess: (data) => {
      if (data.structured && isValidStructuredAnalysis(data.analysis)) {
        setAiAnalysisStructured(sanitizeStructuredAnalysis(data.analysis));
        setAiAnalysis(null);
      } else {
        setAiAnalysis(data.bullets);
        setAiAnalysisStructured(null);
      }
    },
  });

  const aiSummaryMutation = useMutation({
    mutationFn: async () => {
      const summaryUrl = isPublic
        ? `/api/public/session/${sessionId}/ai-summary`
        : `/api/sessions/${sessionId}/ai-summary`;
      const res = await fetch(summaryUrl, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
      });
      if (!res.ok) throw new Error("Summary failed");
      return res.json();
    },
    onSuccess: (data) => {
      if (data.structured && isValidStructuredAnalysis(data.analysis)) {
        setAiSummaryStructured(sanitizeStructuredAnalysis(data.analysis));
        setAiSummary(null);
      } else {
        setAiSummary(data.summary);
        setAiSummaryStructured(null);
      }
    },
  });

  useEffect(() => {
    if (sessionId && !aiSummary && !aiSummaryStructured && !aiSummaryMutation.isPending && (isPublic || !isAdmin)) {
      aiSummaryMutation.mutate();
    }
  }, [sessionId, isAdmin, isPublic]);

  const PREVIEW_WORDS = 150;
  const truncate = (text: string) => {
    const words = text.split(/\s+/);
    if (words.length <= PREVIEW_WORDS) return text;
    return words.slice(0, PREVIEW_WORDS).join(" ") + "…";
  };

  const formatStructuredAnalysis = (analysis: StructuredAnalysis): string[] => {
    const lines: string[] = [];
    lines.push(`${baselineLabel} - Score: ${analysis.standard.score}/10${analysis.standard.outcomeScore ? ` (Outcome: ${analysis.standard.outcomeScore}, Process: ${analysis.standard.processScore})` : ""}`);
    lines.push("  Strengths:");
    analysis.standard.pros.forEach(p => lines.push(`    + ${p}`));
    lines.push("  Weaknesses:");
    analysis.standard.cons.forEach(c => lines.push(`    - ${c}`));
    lines.push("");
    lines.push(`Verified Analysis - Score: ${analysis.protocol.score}/10${analysis.protocol.outcomeScore ? ` (Outcome: ${analysis.protocol.outcomeScore}, Process: ${analysis.protocol.processScore})` : ""}`);
    lines.push("  Strengths:");
    analysis.protocol.pros.forEach(p => lines.push(`    + ${p}`));
    lines.push("  Weaknesses:");
    analysis.protocol.cons.forEach(c => lines.push(`    - ${c}`));
    lines.push("");
    lines.push(`Verdict: ${analysis.verdict}`);
    if (analysis.processInsights) {
      lines.push(`Process Quality: ${analysis.processInsights}`);
    }
    return lines;
  };

  const handleExport = () => {
    const analysisSection: string[] = [];
    if (aiAnalysisStructured) {
      analysisSection.push("", "AI ANALYSIS (PRO/CON)", "─".repeat(30), ...formatStructuredAnalysis(aiAnalysisStructured));
    } else if (aiAnalysis) {
      analysisSection.push("", "AI ANALYSIS", "─".repeat(30), ...aiAnalysis.map(b => `• ${b}`));
    }

    const summarySection: string[] = [];
    if (aiSummaryStructured) {
      summarySection.push("", "ANALYSIS SUMMARY (PRO/CON)", "─".repeat(30), ...formatStructuredAnalysis(aiSummaryStructured));
    } else if (aiSummary) {
      summarySection.push("", "ANALYSIS SUMMARY", "─".repeat(30), aiSummary);
    }

    const lines = [
      "RESONANCE - COMPARATIVE ANALYSIS",
      "═".repeat(50),
      "",
      "INSIGHTS",
      "─".repeat(30),
      ...bullets.map(b => `• ${b}`),
      ...analysisSection,
      ...summarySection,
      "",
      "STATISTICS",
      "─".repeat(30),
      `Baseline: ${baselineCount} words`,
      `Protocol: ${protocolCount} words`,
      `Vocabulary overlap: ${overlapPct}%`,
      `Unique to baseline: ${baselineOnly.size}`,
      `Unique to protocol: ${protocolOnly.size}`,
      "",
      `${baselineLabel.toUpperCase()} OUTPUT`,
      "─".repeat(30),
      baseline,
      "",
      "RESONANCE PROTOCOL OUTPUT",
      "─".repeat(30),
      protocol,
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `resonance-analysis-${sessionId}.txt`;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const renderPlainText = (text: string) => <span className="text-white/60">{text}</span>;

  return (
    <div className="space-y-3">
    <ObjectiveScorecard sessionId={sessionId} isPublic={isPublic} />
    <div className="glass-panel rounded-xl overflow-hidden animate-fade-up" data-testid="panel-diff">
      <div className="px-4 py-3 border-b border-white/5">
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="w-3.5 h-3.5 text-white/55" />
            <span className="text-xs font-mono font-bold text-white/75 uppercase tracking-widest">Comparative Analysis</span>
          </div>
          <div className="flex items-center gap-2">
            {isAdmin && (
              <button onClick={handleExport} className="flex items-center gap-1 text-xs font-mono px-2 py-1 rounded border transition-colors text-white/55 border-white/8 hover:text-white/65 hover:border-white/15" data-testid="button-export-analysis">
                <Database className="w-2.5 h-2.5" />Export
              </button>
            )}
            {isAdmin && (
              <div className="flex items-center gap-3 text-xs font-mono text-white/50">
                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-red-400/50 inline-block" />Baseline</span>
                <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-blue-400/50 inline-block" />Protocol</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {!isAdmin && (
        <div className="px-4 py-4 border-b border-white/5">
          {aiSummaryMutation.isPending ? (
            <div className="flex items-center gap-2 text-xs font-mono" style={{ color: "rgba(0,229,255,0.50)" }}>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Generating analysis summary…
            </div>
          ) : aiSummaryStructured ? (
            <div className="space-y-2">
              <div className="text-xs font-mono uppercase tracking-[0.2em]" style={{ color: "rgba(0,229,255,0.4)" }}>Analysis Summary</div>
              <StructuredAnalysisView analysis={aiSummaryStructured} compact baselineLabel={baselineLabel} />
            </div>
          ) : aiSummary ? (
            <div className="space-y-2">
              <div className="text-xs font-mono uppercase tracking-[0.2em]" style={{ color: "rgba(0,229,255,0.4)" }}>Analysis Summary</div>
              <div className="text-[12px] font-mono text-white/70 leading-relaxed whitespace-pre-wrap">{aiSummary}</div>
            </div>
          ) : aiSummaryMutation.isError ? (
            <div className="text-xs font-mono text-white/55">Analysis summary unavailable.</div>
          ) : null}
        </div>
      )}

      {isAdmin && (
        <div className="px-4 py-3 border-b border-white/5">
          <div className="space-y-1.5">
            {bullets.map((bullet, i) => (
              <div key={i} className="flex items-start gap-2">
                <span className="mt-1 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: "rgba(0,229,255,0.55)" }} />
                <span className="text-xs font-mono text-white/65 leading-relaxed">{bullet}</span>
              </div>
            ))}
          </div>
          {aiAnalysisStructured ? (
            <div className="mt-3 border-t border-white/5 pt-3">
              <div className="text-xs font-mono uppercase tracking-[0.2em] mb-2" style={{ color: "rgba(139,92,246,0.5)" }}>AI Analysis</div>
              <StructuredAnalysisView analysis={aiAnalysisStructured} baselineLabel={baselineLabel} />
            </div>
          ) : aiAnalysis ? (
            <div className="mt-2 space-y-1.5">
              {aiAnalysis.map((bullet, i) => (
                <div key={`ai-${i}`} className="flex items-start gap-2">
                  <span className="mt-1 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: "rgba(139,92,246,0.55)" }} />
                  <span className="text-xs font-mono text-white/65 leading-relaxed">{bullet}</span>
                </div>
              ))}
            </div>
          ) : null}
          {!aiAnalysis && !aiAnalysisStructured && sessionId && (
            <button
              onClick={() => aiMutation.mutate()}
              disabled={aiMutation.isPending}
              className="mt-2.5 flex items-center gap-1.5 text-xs font-mono px-2.5 py-1.5 rounded border transition-all disabled:opacity-40"
              style={{ color: "rgba(139,92,246,0.60)", borderColor: "rgba(139,92,246,0.20)" }}
              data-testid="button-ai-analysis"
            >
              {aiMutation.isPending ? <Loader2 className="w-2.5 h-2.5 animate-spin" /> : <Star className="w-2.5 h-2.5" />}
              {aiMutation.isPending ? "Generating…" : "Generate AI Analysis"}
            </button>
          )}
        </div>
      )}

      {isAdmin && (
        <div className="px-4 py-2.5 border-b border-white/5 flex flex-wrap items-center gap-4 text-xs font-mono text-white/55">
          <span data-testid="stat-baseline-words">Baseline: <span className="text-white/55 font-semibold">{baselineCount}</span></span>
          <span className="text-white/55">·</span>
          <span data-testid="stat-protocol-words">Protocol: <span className="text-white/55 font-semibold">{protocolCount}</span></span>
          <span className="text-white/55">·</span>
          <span data-testid="stat-overlap">Overlap: <span className="text-white/55 font-semibold">{overlapPct}%</span></span>
        </div>
      )}

      {byokBaseline ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-white/5" data-testid="panel-three-column">
          <div className="p-4" data-testid="panel-raw-openai" role="region" aria-label="Unvalidated model output — comparison only.">
            <div className="text-xs font-mono text-white/50 uppercase tracking-widest mb-2">Raw OpenAI Response</div>
            {showBaselineWarning && (
              <div className="mb-3">
                <BaselineUnvalidatedWarning sourceType={baselineSourceType} variant="compact" />
              </div>
            )}
            <p className="text-[12px] font-mono leading-relaxed break-words whitespace-pre-wrap">
              {isAdmin
                ? renderHighlighted(expanded ? baseline : truncate(baseline), baselineOnly, "bg-red-900/30 text-red-300/80")
                : renderPlainText(expanded ? baseline : truncate(baseline))}
            </p>
          </div>
          <div className="p-4" data-testid="panel-byok-baseline" role="region" aria-label="Unvalidated model output — comparison only.">
            <div className="text-xs font-mono text-white/50 uppercase tracking-widest mb-2">
              {byokBaseline.provider === "anthropic" ? "Raw Claude Response" : "Raw Gemini Response"}
            </div>
            {showBaselineWarning && (
              <div className="mb-3">
                <BaselineUnvalidatedWarning sourceType={baselineSourceType} variant="compact" />
              </div>
            )}
            {byokBaseline.status === "pending" ? (
              <div className="flex items-center gap-1.5 text-xs font-mono text-white/40" data-testid="byok-pending-state">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Awaiting provider response…</span>
              </div>
            ) : byokBaseline.status === "ok" && byokBaseline.rawText ? (
              <pre className="text-[12px] font-mono leading-relaxed break-words whitespace-pre-wrap text-white/60">
                {expanded ? byokBaseline.rawText : truncate(byokBaseline.rawText)}
              </pre>
            ) : (
              <div className="flex flex-col gap-1.5" data-testid="byok-error-state">
                <div className="flex items-center gap-1.5 text-xs font-mono" style={{ color: "rgba(239,68,68,0.65)" }}>
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span>Provider unavailable</span>
                </div>
                {byokBaseline.error && (
                  <div className="text-[11px] font-mono text-white/40">{byokBaseline.error}</div>
                )}
              </div>
            )}
          </div>
          <div className="p-4" data-testid="panel-resonance-protocol">
            <div className="text-xs font-mono text-white/50 uppercase tracking-widest mb-2">RESONANCE Protocol Output</div>
            <p className="text-[12px] font-mono leading-relaxed break-words whitespace-pre-wrap">
              {isAdmin
                ? renderHighlighted(expanded ? protocol : truncate(protocol), protocolOnly, "bg-blue-900/30 text-blue-300/80")
                : renderPlainText(expanded ? protocol : truncate(protocol))}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-white/5">
          <div className="p-4" role="region" aria-label="Unvalidated model output — comparison only." data-testid="panel-diff-baseline">
            <div className="text-xs font-mono text-white/50 uppercase tracking-widest mb-2">{baselineLabel}</div>
            {showBaselineWarning && (
              <div className="mb-3">
                <BaselineUnvalidatedWarning sourceType={baselineSourceType} variant="compact" />
              </div>
            )}
            <p className="text-[12px] font-mono leading-relaxed break-words whitespace-pre-wrap">
              {isAdmin
                ? (expanded
                    ? renderHighlighted(baseline, baselineOnly, "bg-red-900/30 text-red-300/80")
                    : renderHighlighted(truncate(baseline), baselineOnly, "bg-red-900/30 text-red-300/80"))
                : renderPlainText(expanded ? baseline : truncate(baseline))}
            </p>
          </div>
          <div className="p-4">
            <div className="text-xs font-mono text-white/50 uppercase tracking-widest mb-2">Resonance Protocol</div>
            <p className="text-[12px] font-mono leading-relaxed break-words whitespace-pre-wrap">
              {isAdmin
                ? (expanded
                    ? renderHighlighted(protocol, protocolOnly, "bg-blue-900/30 text-blue-300/80")
                    : renderHighlighted(truncate(protocol), protocolOnly, "bg-blue-900/30 text-blue-300/80"))
                : renderPlainText(expanded ? protocol : truncate(protocol))}
            </p>
          </div>
        </div>
      )}

      {(baselineCount > PREVIEW_WORDS || protocolCount > PREVIEW_WORDS || (byokBaseline?.status === "ok" && byokBaseline.rawText && byokBaseline.rawText.split(/\s+/).length > PREVIEW_WORDS)) && (
        <button
          onClick={() => setExpanded(!expanded)}
          className="w-full py-2 border-t border-white/5 text-xs font-mono text-white/55 hover:text-white/55 transition-colors flex items-center justify-center gap-1"
          data-testid="button-toggle-full-text"
        >
          {expanded ? <><ChevronUp className="w-3 h-3" />Collapse</> : <><ChevronDown className="w-3 h-3" />Expand Full Text</>}
        </button>
      )}
    </div>
    </div>
  );
}
