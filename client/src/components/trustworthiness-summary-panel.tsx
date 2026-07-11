import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";

interface TrustworthinessSummary {
  claims: {
    evaluated: number;
    withSupportingEvidence: number;
    withoutSufficientSupport: number;
    eliminationEligible: number;
    eliminated: number;
  };
  evidence: {
    retrieved: number;
    accepted: number;
    rejected: number;
    injected: number | null;
  };
  process: {
    contradictionsDetected: number;
    contradictionsUnresolved: number;
    retriesPerformed: number;
    retriesByPhase: Record<string, number> | null;
    validatorFailures: number;
    validatorRepairs: number;
  };
  outcome: {
    confidenceLevel: string | null;
    confidenceMeasured: boolean;
    confidenceJustification: string | null;
    assumptionsSurfaced: number;
    materialUnknownsIdentified: number;
    publicationStatus: string | null;
    publicationReasonCode: string | null;
  };
  cost: {
    totalTokens: number | null;
    latencyMs: number | null;
  };
}

function StatRow({ label, value, highlight }: { label: string; value: string | number | null | undefined; highlight?: "warn" | "ok" | "neutral" }) {
  const cls =
    highlight === "warn" ? "text-amber-300" :
    highlight === "ok" ? "text-green-300" :
    "text-foreground/90";
  return (
    <div className="flex items-baseline justify-between gap-4 py-1 border-b border-border/10 last:border-0" data-testid={`trustworthiness-row-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <span className="text-xs text-muted-foreground shrink-0">{label}</span>
      <span className={`text-xs font-mono font-semibold tabular-nums ${cls}`}>
        {value ?? "—"}
      </span>
    </div>
  );
}

function SummaryBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded border border-border/20 bg-black/20 p-3 space-y-0.5" data-testid={`trustworthiness-block-${title.toLowerCase().replace(/\s+/g, "-")}`}>
      <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-muted-foreground/60 mb-2">{title}</div>
      {children}
    </div>
  );
}

function confidenceLevelStyle(level: string | null): "ok" | "warn" | "neutral" {
  if (!level) return "neutral";
  const l = level.toLowerCase();
  if (l === "high") return "ok";
  if (l === "low") return "warn";
  return "neutral";
}

function publicationStatusStyle(status: string | null): "ok" | "warn" | "neutral" {
  if (!status) return "neutral";
  if (status === "certified") return "ok";
  if (status === "withheld" || status === "failed") return "warn";
  return "neutral";
}

function formatMs(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  const m = Math.floor(s / 60);
  const rem = Math.round(s % 60);
  return `${m}m ${rem}s`;
}

function formatTokens(tokens: number): string {
  if (tokens < 1000) return String(tokens);
  return `${(tokens / 1000).toFixed(1)}k`;
}

export function TrustworthinessSummaryPanel({ sessionId }: { sessionId: number }) {
  const { data, isLoading, isError } = useQuery<TrustworthinessSummary>({
    queryKey: ["/api/sessions", sessionId, "trustworthiness"],
    queryFn: async () => {
      const res = await fetch(`/api/sessions/${sessionId}/trustworthiness`, {
        credentials: "include",
      });
      if (res.status === 404) throw new Error("not_available");
      if (!res.ok) throw new Error("fetch_error");
      return res.json();
    },
    retry: false,
    staleTime: 60_000,
  });

  if (isLoading) {
    return (
      <div className="space-y-3" data-testid="trustworthiness-loading">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="text-xs text-muted-foreground/60 italic py-4 text-center" data-testid="trustworthiness-unavailable">
        Summary not yet available — session is still in progress or has no completed terminal outcome.
      </div>
    );
  }

  const { claims, evidence, process: proc, outcome, cost } = data;

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" data-testid="trustworthiness-summary-content">
      <SummaryBlock title="Claims">
        <StatRow label="Claims evaluated" value={claims.evaluated} />
        <StatRow label="Claims with supporting evidence" value={claims.withSupportingEvidence} highlight="ok" />
        <StatRow label="Claims without sufficient support" value={claims.withoutSufficientSupport} highlight={claims.withoutSufficientSupport > 0 ? "warn" : "neutral"} />
        <StatRow label="Elimination-eligible claims" value={claims.eliminationEligible} />
        <StatRow label="Eliminated claims" value={claims.eliminated} />
      </SummaryBlock>

      <SummaryBlock title="Evidence">
        <StatRow label="Evidence objects retrieved" value={evidence.retrieved} />
        <StatRow label="Accepted (above relevance threshold)" value={evidence.accepted} highlight="ok" />
        <StatRow label="Rejected (below threshold)" value={evidence.rejected} highlight={evidence.rejected > 0 ? "warn" : "neutral"} />
        {evidence.injected !== null && (
          <StatRow label="Injected into reasoning" value={evidence.injected} />
        )}
      </SummaryBlock>

      <SummaryBlock title="Process">
        <StatRow label="Contradictions detected" value={proc.contradictionsDetected} />
        <StatRow label="Contradictions unresolved" value={proc.contradictionsUnresolved} highlight={proc.contradictionsUnresolved > 0 ? "warn" : "neutral"} />
        <StatRow label="Retries performed (total)" value={proc.retriesPerformed} highlight={proc.retriesPerformed > 0 ? "warn" : "neutral"} />
        {proc.retriesByPhase && Object.keys(proc.retriesByPhase).length > 0 && (
          <div className="mt-1 space-y-0.5" data-testid="trustworthiness-retries-by-phase">
            {Object.entries(proc.retriesByPhase).map(([phaseId, count]) => (
              <StatRow key={phaseId} label={`  Retries — ${phaseId}`} value={count} />
            ))}
          </div>
        )}
        <StatRow label="Validator failures" value={proc.validatorFailures} highlight={proc.validatorFailures > 0 ? "warn" : "neutral"} />
        <StatRow label="Validator repairs" value={proc.validatorRepairs} highlight={proc.validatorRepairs > 0 ? "ok" : "neutral"} />
      </SummaryBlock>

      <SummaryBlock title="Outcome">
        <div className="flex items-baseline justify-between gap-4 py-1 border-b border-border/10" data-testid="trustworthiness-row-confidence-level">
          <span className="text-xs text-muted-foreground shrink-0">Confidence level</span>
          <div className="flex items-center gap-1.5">
            {outcome.confidenceLevel ? (
              <Badge
                variant="outline"
                className={`text-[10px] px-1.5 py-0 h-4 font-mono ${outcome.confidenceLevel.toLowerCase() === "high" ? "border-green-500/40 text-green-300 bg-green-950/30" : outcome.confidenceLevel.toLowerCase() === "low" ? "border-amber-500/40 text-amber-300 bg-amber-950/30" : "border-border/40 text-muted-foreground"}`}
                data-testid="trustworthiness-confidence-badge"
              >
                {outcome.confidenceLevel.toUpperCase()}
              </Badge>
            ) : (
              <span className="text-xs font-mono text-muted-foreground/60">—</span>
            )}
            {!outcome.confidenceMeasured && outcome.confidenceLevel && (
              <Badge variant="outline" className="text-[10px] px-1 py-0 h-4 font-mono border-amber-500/30 text-amber-400/70 bg-amber-950/20" data-testid="trustworthiness-confidence-degraded">
                DEGRADED
              </Badge>
            )}
          </div>
        </div>
        {outcome.confidenceJustification && (
          <div className="py-1 border-b border-border/10" data-testid="trustworthiness-confidence-justification">
            <div className="text-[10px] text-muted-foreground/60 mb-0.5">Confidence justification</div>
            <div className="text-xs text-foreground/70 leading-relaxed">{outcome.confidenceJustification}</div>
          </div>
        )}
        <StatRow label="Assumptions surfaced" value={outcome.assumptionsSurfaced} />
        <StatRow label="Material unknowns identified" value={outcome.materialUnknownsIdentified} highlight={outcome.materialUnknownsIdentified > 0 ? "warn" : "neutral"} />
        <StatRow
          label="Publication status"
          value={outcome.publicationStatus ?? "—"}
          highlight={publicationStatusStyle(outcome.publicationStatus)}
        />
        {outcome.publicationReasonCode && (
          <StatRow label="Publication reason code" value={outcome.publicationReasonCode} />
        )}
        {cost.totalTokens !== null && (
          <StatRow label="Session cost (tokens)" value={formatTokens(cost.totalTokens)} />
        )}
        {cost.latencyMs !== null && (
          <StatRow label="Session latency (total)" value={formatMs(cost.latencyMs)} />
        )}
      </SummaryBlock>
    </div>
  );
}
