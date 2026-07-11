import { useQuery } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";

interface BaselineComparison {
  hasBaseline: boolean;
  hasResonance: boolean;
  baseline: {
    wordCount: number;
    charCount: number;
    sourceType: string | null;
    opener: string | null;
  } | null;
  resonance: {
    wordCount: number;
    charCount: number;
    stale: boolean;
    opener: string | null;
  } | null;
  signals: {
    lengthRatioPercent: number | null;
    qualificationsBaseline: number;
    qualificationsResonance: number;
    unknownsBaseline: number;
    unknownsResonance: number;
    contradictionMarkersBaseline: number;
    contradictionMarkersResonance: number;
    structureSectionsBaseline: number;
    structureSectionsResonance: number;
    hedgesAddedByResonance: number;
    unknownsAddedByResonance: number;
    contradictionsAddedByResonance: number;
    structureAddedByResonance: number;
  } | null;
}

function CompareRow({
  label,
  baselineValue,
  resonanceValue,
  higherIsBetter,
}: {
  label: string;
  baselineValue: string | number | null;
  resonanceValue: string | number | null;
  higherIsBetter?: boolean;
}) {
  const bv = typeof baselineValue === "number" ? baselineValue : null;
  const rv = typeof resonanceValue === "number" ? resonanceValue : null;
  const diff = bv !== null && rv !== null ? rv - bv : null;

  const diffStyle =
    diff === null
      ? ""
      : diff === 0
      ? "text-muted-foreground/60"
      : (higherIsBetter ? diff > 0 : diff < 0)
      ? "text-green-300"
      : "text-amber-300";

  const diffLabel =
    diff === null
      ? null
      : diff === 0
      ? "="
      : diff > 0
      ? `+${diff}`
      : `${diff}`;

  return (
    <div
      className="grid grid-cols-[1fr_auto_auto_auto] items-baseline gap-x-3 py-1 border-b border-border/10 last:border-0"
      data-testid={`comparison-row-${label.toLowerCase().replace(/\s+/g, "-")}`}
    >
      <span className="text-xs text-muted-foreground truncate">{label}</span>
      <span className="text-xs font-mono font-semibold tabular-nums text-sky-300/80 text-right" data-testid={`comparison-baseline-${label.toLowerCase().replace(/\s+/g, "-")}`}>
        {baselineValue ?? "—"}
      </span>
      <span className="text-xs font-mono font-semibold tabular-nums text-violet-300 text-right" data-testid={`comparison-resonance-${label.toLowerCase().replace(/\s+/g, "-")}`}>
        {resonanceValue ?? "—"}
      </span>
      {diffLabel !== null ? (
        <span className={`text-[10px] font-mono tabular-nums ${diffStyle} text-right w-8`} data-testid={`comparison-diff-${label.toLowerCase().replace(/\s+/g, "-")}`}>
          {diffLabel}
        </span>
      ) : (
        <span className="w-8" />
      )}
    </div>
  );
}

function SectionBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div
      className="rounded border border-border/20 bg-black/20 p-3 space-y-0.5"
      data-testid={`comparison-block-${title.toLowerCase().replace(/\s+/g, "-")}`}
    >
      <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-muted-foreground/60 mb-2">
        {title}
      </div>
      {children}
    </div>
  );
}

function ColumnHeader() {
  return (
    <div className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-3 pb-1 mb-1 border-b border-border/20">
      <span className="text-[10px] text-muted-foreground/40 font-mono uppercase tracking-wider">Signal</span>
      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-sky-400/60 text-right">Baseline</span>
      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-violet-400/60 text-right">RESONANCE</span>
      <span className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground/30 text-right w-8">Δ</span>
    </div>
  );
}

function OpenerBlock({ label, text, color }: { label: string; text: string | null; color: "sky" | "violet" }) {
  if (!text) return null;
  const borderCls = color === "sky" ? "border-sky-500/20" : "border-violet-500/20";
  const labelCls = color === "sky" ? "text-sky-400/70" : "text-violet-400/70";
  return (
    <div className={`rounded border ${borderCls} bg-black/20 p-3`} data-testid={`comparison-opener-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <div className={`text-[10px] font-mono font-bold uppercase tracking-widest ${labelCls} mb-1.5`}>{label}</div>
      <p className="text-xs text-foreground/70 leading-relaxed whitespace-pre-wrap">{text}</p>
    </div>
  );
}

function DeltaBadge({ value, label, higherIsBetter = true }: { value: number; label: string; higherIsBetter?: boolean }) {
  const positive = higherIsBetter ? value > 0 : value < 0;
  const cls = value === 0
    ? "border-border/30 text-muted-foreground/50"
    : positive
    ? "border-green-500/40 text-green-300 bg-green-950/30"
    : "border-amber-500/40 text-amber-300 bg-amber-950/30";
  const sign = value > 0 ? "+" : "";
  return (
    <div className="flex items-center justify-between py-1 border-b border-border/10 last:border-0" data-testid={`comparison-delta-${label.toLowerCase().replace(/\s+/g, "-")}`}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <Badge variant="outline" className={`text-[10px] px-1.5 py-0 h-4 font-mono ${cls}`}>
        {sign}{value}
      </Badge>
    </div>
  );
}

export function BaselineComparisonPanel({ sessionId }: { sessionId: number }) {
  const { data, isLoading, isError } = useQuery<BaselineComparison>({
    queryKey: ["/api/sessions", sessionId, "comparison"],
    queryFn: async () => {
      const res = await fetch(`/api/sessions/${sessionId}/comparison`, {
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
      <div className="space-y-3" data-testid="comparison-loading">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="text-xs text-muted-foreground/60 italic py-4 text-center" data-testid="comparison-unavailable">
        Comparison not available — session is still in progress or baseline has not been captured.
      </div>
    );
  }

  if (!data.hasBaseline && !data.hasResonance) {
    return (
      <div className="text-xs text-muted-foreground/60 italic py-4 text-center" data-testid="comparison-empty">
        Neither a baseline nor a RESONANCE output is available for this session yet.
      </div>
    );
  }

  const { baseline, resonance, signals } = data;

  const lengthRatioLabel =
    signals?.lengthRatioPercent !== null && signals?.lengthRatioPercent !== undefined
      ? `${signals.lengthRatioPercent}%`
      : null;

  return (
    <div className="space-y-3" data-testid="comparison-panel-content">
      {/* Legend */}
      <div className="flex items-center gap-4 text-[10px] font-mono font-bold uppercase tracking-wider pb-1">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-sm bg-sky-500/40 border border-sky-500/60" />
          <span className="text-sky-400/80">Baseline (raw AI)</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-2.5 h-2.5 rounded-sm bg-violet-500/40 border border-violet-500/60" />
          <span className="text-violet-400/80">RESONANCE output</span>
        </span>
        <span className="flex items-center gap-1.5 ml-auto">
          <span className="text-muted-foreground/40">Δ = difference</span>
        </span>
      </div>

      {/* Size comparison */}
      <SectionBlock title="Size">
        <ColumnHeader />
        <CompareRow
          label="Word count"
          baselineValue={baseline?.wordCount ?? null}
          resonanceValue={resonance?.wordCount ?? null}
          higherIsBetter={true}
        />
        <CompareRow
          label="Character count"
          baselineValue={baseline?.charCount ?? null}
          resonanceValue={resonance?.charCount ?? null}
          higherIsBetter={true}
        />
        {signals?.lengthRatioPercent !== undefined && signals?.lengthRatioPercent !== null && (
          <div className="pt-1.5 flex items-center justify-between" data-testid="comparison-length-ratio">
            <span className="text-xs text-muted-foreground">RESONANCE length vs. baseline</span>
            <Badge
              variant="outline"
              className={`text-[10px] px-1.5 py-0 h-4 font-mono ${
                signals.lengthRatioPercent >= 100
                  ? "border-green-500/40 text-green-300 bg-green-950/30"
                  : "border-amber-500/40 text-amber-300 bg-amber-950/30"
              }`}
              data-testid="comparison-length-ratio-badge"
            >
              {lengthRatioLabel} of baseline
            </Badge>
          </div>
        )}
        {resonance?.stale && (
          <div className="pt-1.5 flex items-center gap-1.5" data-testid="comparison-stale-warning">
            <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-4 font-mono border-amber-500/40 text-amber-300 bg-amber-950/30">
              STALE
            </Badge>
            <span className="text-[10px] text-muted-foreground/60">RESONANCE output was marked stale — a fallback may have been served</span>
          </div>
        )}
      </SectionBlock>

      {/* Structural signals */}
      {signals && (
        <SectionBlock title="Structural Signals">
          <ColumnHeader />
          <CompareRow
            label="Qualifications & hedges"
            baselineValue={signals.qualificationsBaseline}
            resonanceValue={signals.qualificationsResonance}
            higherIsBetter={true}
          />
          <CompareRow
            label="Unknowns acknowledged"
            baselineValue={signals.unknownsBaseline}
            resonanceValue={signals.unknownsResonance}
            higherIsBetter={true}
          />
          <CompareRow
            label="Contradiction markers"
            baselineValue={signals.contradictionMarkersBaseline}
            resonanceValue={signals.contradictionMarkersResonance}
            higherIsBetter={true}
          />
          <CompareRow
            label="Markdown sections"
            baselineValue={signals.structureSectionsBaseline}
            resonanceValue={signals.structureSectionsResonance}
            higherIsBetter={true}
          />
        </SectionBlock>
      )}

      {/* What RESONANCE added */}
      {signals && (
        <SectionBlock title="What RESONANCE Added">
          <DeltaBadge value={signals.hedgesAddedByResonance} label="Additional hedges & qualifications" higherIsBetter={true} />
          <DeltaBadge value={signals.unknownsAddedByResonance} label="Additional unknowns surfaced" higherIsBetter={true} />
          <DeltaBadge value={signals.contradictionsAddedByResonance} label="Additional contradictions noted" higherIsBetter={true} />
          <DeltaBadge value={signals.structureAddedByResonance} label="Additional structured sections" higherIsBetter={true} />
        </SectionBlock>
      )}

      {/* Opening excerpts side by side */}
      {(baseline?.opener || resonance?.opener) && (
        <div className="space-y-2">
          <div className="text-[10px] font-mono font-bold uppercase tracking-widest text-muted-foreground/60">Opening Excerpts</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <OpenerBlock label="Baseline — raw AI" text={baseline?.opener ?? null} color="sky" />
            <OpenerBlock label="RESONANCE output" text={resonance?.opener ?? null} color="violet" />
          </div>
        </div>
      )}

      {/* Source type note */}
      {baseline?.sourceType && (
        <div className="flex items-center gap-2 text-[10px] text-muted-foreground/50" data-testid="comparison-source-type">
          <span className="font-mono uppercase tracking-wider">Baseline source type:</span>
          <span className="font-mono text-sky-400/60">{baseline.sourceType}</span>
        </div>
      )}
    </div>
  );
}
