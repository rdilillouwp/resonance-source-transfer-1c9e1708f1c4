import { useQuery } from "@tanstack/react-query";
import { WolfPageHeader } from "@/components/wolf-page-header";
import { SectionHelper } from "@/components/section-helper";
import { Loader2, Layers, Hash, User, BarChart2, Activity, Sparkles, ChevronDown, ChevronRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useState } from "react";
import { useSortableTable, sortIndicator } from "@/hooks/use-sortable-table";
import { api, type AdminSymbolIntelligenceResponse } from "@shared/routes";

type SymbolFrequencyItem = {
  symbol: string;
  count: number;
  sessions: number;
};

type LensBreakdownItem = {
  lens: string;
  count: string;
  sessions: string;
};

type CreatorInsight = {
  inviteCodeId: number;
  code: string;
  label: string | null;
  sessionCount: number;
  dominantSymbols: string[];
  lensProfile: Record<string, number>;
  lastActive: string | null;
};

type SymbolIntelligenceData = {
  symbolFrequency: SymbolFrequencyItem[];
  lensBreakdown: LensBreakdownItem[];
  creatorInsights: CreatorInsight[];
  totalSessions: number;
};

const LENS_LABELS: Record<string, string> = {
  irony: "Irony & Contradiction",
  nostalgia: "Nostalgia & Memory",
  identity: "Identity Subtext",
  protest: "Protest & Defiance",
  metaphor: "Metaphorical Content",
  projection: "Emotional Projection",
};

const LENS_COLORS: Record<string, { text: string; bg: string; border: string; gradient: string }> = {
  irony: { text: "text-yellow-400", bg: "bg-yellow-400/10", border: "border-yellow-400/20", gradient: "from-yellow-500/15 to-transparent" },
  nostalgia: { text: "text-blue-400", bg: "bg-blue-400/10", border: "border-blue-400/20", gradient: "from-blue-500/15 to-transparent" },
  identity: { text: "text-violet-400", bg: "bg-violet-400/10", border: "border-violet-400/20", gradient: "from-violet-500/15 to-transparent" },
  protest: { text: "text-red-400", bg: "bg-red-400/10", border: "border-red-400/20", gradient: "from-red-500/15 to-transparent" },
  metaphor: { text: "text-green-400", bg: "bg-green-400/10", border: "border-green-400/20", gradient: "from-green-500/15 to-transparent" },
  projection: { text: "text-orange-400", bg: "bg-orange-400/10", border: "border-orange-400/20", gradient: "from-orange-500/15 to-transparent" },
};

function FrequencyBar({ count, max }: { count: number; max: number }) {
  const pct = max > 0 ? Math.round((count / max) * 100) : 0;
  const color =
    pct >= 60 ? "bg-green-500/70" : pct >= 30 ? "bg-amber-500/50" : "bg-white/20";
  return (
    <div className="flex items-center gap-2 flex-1">
      <div className="flex-1 h-1.5 rounded-full bg-card/50">
        <div
          className={`h-full rounded-full transition-all ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-xs font-mono text-muted-foreground w-6 text-right tabular-nums">{count}</span>
    </div>
  );
}

type SymbolSortKey = "symbol" | "sessions" | "count";

const symbolComparators: Record<SymbolSortKey, (a: SymbolFrequencyItem, b: SymbolFrequencyItem) => number> = {
  symbol: (a, b) => a.symbol.localeCompare(b.symbol),
  sessions: (a, b) => a.sessions - b.sessions,
  count: (a, b) => a.count - b.count,
};

const sortHeaderClass = "text-xs font-mono text-muted-foreground uppercase tracking-widest cursor-pointer select-none hover:text-muted-foreground transition-colors whitespace-nowrap";

export default function SymbolIntelligence() {
  const [lensOpen, setLensOpen] = useState(false);
  const [symbolsOpen, setSymbolsOpen] = useState(false);
  const [creatorsOpen, setCreatorsOpen] = useState(false);
  const [showAllSymbols, setShowAllSymbols] = useState(false);
  const [showAllCreators, setShowAllCreators] = useState(false);
  const SYMBOL_ROW_LIMIT = 20;
  const CREATOR_LIMIT = 6;

  const { data, isLoading, error } = useQuery<AdminSymbolIntelligenceResponse>({
    queryKey: [api.admin.symbolIntelligence.get.path],
    staleTime: 60_000,
  });

  const { sortedData: sortedSymbols, sortConfig: symbolSort, toggleSort: toggleSymbolSort } = useSortableTable<SymbolFrequencyItem, SymbolSortKey>(
    data?.symbolFrequency, "count", "desc", symbolComparators
  );

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-3">
        <Loader2 className="w-6 h-6 animate-spin text-amber-400/50" />
        <span className="text-sm font-mono text-muted-foreground">Loading symbol data...</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-3">
        <Layers className="w-10 h-10 text-red-400/20" />
        <span className="text-sm font-mono text-red-400/50">Failed to load symbol intelligence data.</span>
      </div>
    );
  }

  const maxCount = data.symbolFrequency.length > 0 ? Math.max(...data.symbolFrequency.map(s => s.count)) : 1;
  const totalSymbols = data.symbolFrequency.reduce((s, item) => s + item.count, 0);
  const uniqueSymbols = data.symbolFrequency.length;

  return (
    <div className="flex flex-col gap-6" data-testid="page-symbol-intelligence">
      <WolfPageHeader title="Symbol Memory" subtitle="Which symbols appear most often, how they're interpreted through different lenses, and who creates the most content" icon={Layers} />
      <SectionHelper text="Tracks which symbols, artistic lenses, and creator profiles have been identified across all processed assets." />

      {/* Summary Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3" data-testid="section-symbol-summary">
        {[
          { label: "Total Sessions", value: data.totalSessions, icon: <Activity className="w-4 h-4 text-blue-400" />, gradient: "from-blue-500/10 to-transparent" },
          { label: "Unique Symbols", value: uniqueSymbols, icon: <Hash className="w-4 h-4 text-violet-400" />, gradient: "from-violet-500/10 to-transparent" },
          { label: "Total Extractions", value: totalSymbols, icon: <Sparkles className="w-4 h-4 text-amber-400" />, gradient: "from-amber-500/10 to-transparent" },
          { label: "Active Creators", value: data.creatorInsights.length, icon: <User className="w-4 h-4 text-green-400" />, gradient: "from-green-500/10 to-transparent" },
        ].map(stat => (
          <div key={stat.label} className={`rounded-xl p-3 bg-gradient-to-br ${stat.gradient} hover-elevate transition-all`} data-testid={`stat-${stat.label.toLowerCase().replace(/\s+/g, "-")}`}>
            <div className="flex items-center justify-between text-muted-foreground mb-1">
              {stat.icon}
              <span className="text-xs font-mono uppercase tracking-wider">{stat.label}</span>
            </div>
            <div className="text-xl font-bold font-mono">{stat.value}</div>
          </div>
        ))}
      </div>

      <Collapsible open={lensOpen} onOpenChange={setLensOpen}>
        <CollapsibleTrigger className="w-full flex items-center justify-between px-1 py-2">
          <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest flex items-center gap-2">
            <BarChart2 className="w-3.5 h-3.5" /> Lens Breakdown: How symbols are interpreted ({data.lensBreakdown.length} lenses)
          </span>
          {lensOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
        </CollapsibleTrigger>
        <CollapsibleContent>
      <div>
        {data.lensBreakdown.length === 0 ? (
          <div className="rounded-xl flex flex-col items-center justify-center py-12 gap-3">
            <BarChart2 className="w-10 h-10 text-white/8" />
            <p className="text-sm text-muted-foreground font-mono">No lens data yet.</p>
            <p className="text-xs text-muted-foreground">Run a session to populate symbol extractions.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.lensBreakdown.map((item) => {
              const colors = LENS_COLORS[item.lens] ?? { text: "text-muted-foreground", bg: "bg-card/50", border: "border", gradient: "from-white/5 to-transparent" };
              const label = LENS_LABELS[item.lens] ?? item.lens;
              const sessionCount = Number(item.sessions);
              const extractionCount = Number(item.count);
              return (
                <div
                  key={item.lens}
                  className={`rounded-xl bg-gradient-to-br ${colors.gradient} p-4 hover-elevate transition-all border ${colors.border}`}
                  data-testid={`card-lens-${item.lens}`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <span className={`text-xs font-mono font-bold ${colors.text}`}>{label}</span>
                    <Badge variant="outline" className={`h-4 px-1.5 text-xs font-mono ${colors.text} ${colors.border}`}>
                      {sessionCount} session{sessionCount !== 1 ? "s" : ""}
                    </Badge>
                  </div>
                  <div className="flex items-end gap-2">
                    <span className={`text-3xl font-black font-mono ${colors.text}`}>{extractionCount}</span>
                    <span className="text-xs font-mono text-muted-foreground mb-1.5">extractions</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
        </CollapsibleContent>
      </Collapsible>

      <Collapsible open={symbolsOpen} onOpenChange={setSymbolsOpen}>
        <CollapsibleTrigger className="w-full flex items-center justify-between px-1 py-2">
          <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest flex items-center gap-2">
            <Hash className="w-3.5 h-3.5" /> Symbol Frequency: Most-used symbols across all sessions ({data.symbolFrequency.length} symbols)
          </span>
          {symbolsOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
        </CollapsibleTrigger>
        <CollapsibleContent>
      <div>
        {data.symbolFrequency.length === 0 ? (
          <div className="rounded-xl flex flex-col items-center justify-center py-12 gap-3">
            <Hash className="w-10 h-10 text-white/8" />
            <p className="text-sm text-muted-foreground font-mono">No symbol data yet.</p>
            <p className="text-xs text-muted-foreground">Complete sessions to see symbol frequency.</p>
          </div>
        ) : (
          <div className="rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <div className="min-w-[400px]">
                <div className="grid grid-cols-[1fr_auto_160px] gap-x-4 px-4 py-2.5 border-b border bg-card/40 sticky top-0 z-10">
                  <button type="button" className={sortHeaderClass} onClick={() => toggleSymbolSort("symbol")} data-testid="sort-symbol-symbol" aria-label="Sort by symbol">
                    Symbol{sortIndicator("symbol", symbolSort)}
                  </button>
                  <button type="button" className={`${sortHeaderClass} text-right`} onClick={() => toggleSymbolSort("sessions")} data-testid="sort-symbol-sessions" aria-label="Sort by sessions">
                    Sessions{sortIndicator("sessions", symbolSort)}
                  </button>
                  <button type="button" className={sortHeaderClass} onClick={() => toggleSymbolSort("count")} data-testid="sort-symbol-count" aria-label="Sort by frequency">
                    Frequency{sortIndicator("count", symbolSort)}
                  </button>
                </div>
                <div className="divide-y divide-white/[0.03] max-h-[500px] overflow-y-auto">
                  {(showAllSymbols ? sortedSymbols : sortedSymbols.slice(0, SYMBOL_ROW_LIMIT)).map((item, i) => (
                    <div
                      key={`${item.symbol}-${i}`}
                      className={`grid grid-cols-[1fr_auto_160px] gap-x-4 px-4 py-2.5 items-center hover:bg-white/[0.02] transition-colors ${i % 2 === 1 ? 'bg-white/[0.01]' : ''}`}
                      data-testid={`row-symbol-${i}`}
                    >
                      <span className="text-xs font-mono truncate text-foreground/75">{item.symbol}</span>
                      <span className="text-xs font-mono text-muted-foreground text-right tabular-nums">{item.sessions}</span>
                      <FrequencyBar count={item.count} max={maxCount} />
                    </div>
                  ))}
                </div>
                {sortedSymbols.length > SYMBOL_ROW_LIMIT && (
                  <div className="px-4 py-2 text-center border-t border">
                    <button className="text-xs font-mono text-muted-foreground hover:text-foreground/75 transition-colors" onClick={() => setShowAllSymbols(!showAllSymbols)} data-testid="button-toggle-symbols">
                      {showAllSymbols ? "Show fewer" : `Show all ${sortedSymbols.length}`}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
        </CollapsibleContent>
      </Collapsible>

      <Collapsible open={creatorsOpen} onOpenChange={setCreatorsOpen}>
        <CollapsibleTrigger className="w-full flex items-center justify-between px-1 py-2">
          <span className="text-xs font-mono text-muted-foreground uppercase tracking-widest flex items-center gap-2">
            <User className="w-3.5 h-3.5" /> Creator Profiles: Users who generated the most content ({data.creatorInsights.length} creators)
          </span>
          {creatorsOpen ? <ChevronDown className="w-4 h-4 text-muted-foreground" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
        </CollapsibleTrigger>
        <CollapsibleContent>
      <div>
        {data.creatorInsights.length === 0 ? (
          <div className="rounded-xl flex flex-col items-center justify-center py-12 gap-3">
            <User className="w-10 h-10 text-white/8" />
            <p className="text-sm text-muted-foreground font-mono">No creator data yet.</p>
            <p className="text-xs text-muted-foreground">Invite code holders need to run sessions first.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(showAllCreators ? data.creatorInsights : data.creatorInsights.slice(0, CREATOR_LIMIT)).map((insight) => {
              const lensEntries = Object.entries(insight.lensProfile ?? {}).sort(
                ([, a], [, b]) => b - a
              );
              const totalLensActivity = lensEntries.reduce((s, [, v]) => s + v, 0);
              return (
                <div
                  key={insight.inviteCodeId}
                  className="rounded-xl overflow-hidden hover-elevate transition-all"
                  data-testid={`card-creator-${insight.inviteCodeId}`}
                >
                  <div className="px-4 pt-4 pb-2 border-b border">
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="text-sm font-mono font-bold text-foreground/80">
                          {insight.label ?? insight.code}
                        </h3>
                        <div className="text-xs font-mono text-muted-foreground mt-0.5 flex items-center gap-2">
                          <span>{insight.code}</span>
                          <span className="w-0.5 h-0.5 rounded-full bg-white/10" />
                          <span>{insight.sessionCount} session{insight.sessionCount !== 1 ? "s" : ""}</span>
                        </div>
                      </div>
                      {insight.lastActive && (
                        <span className="text-xs font-mono text-muted-foreground">
                          {new Date(insight.lastActive).toLocaleDateString()}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="px-4 py-3 space-y-3">
                    {insight.dominantSymbols.length > 0 && (
                      <div>
                        <div className="text-xs font-mono text-muted-foreground uppercase mb-1.5 tracking-wider">
                          Dominant Symbols
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {insight.dominantSymbols.map((sym) => (
                            <span
                              key={sym}
                              className="px-2 py-0.5 rounded-full text-xs font-mono bg-violet-500/10 border border-violet-500/15 text-violet-300/60"
                            >
                              {sym}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {lensEntries.length > 0 && (
                      <div>
                        <div className="text-xs font-mono text-muted-foreground uppercase mb-2 tracking-wider">
                          Lens Activity
                        </div>
                        <div className="space-y-1.5">
                          {lensEntries.slice(0, 6).map(([lens, val]) => {
                            const pct = totalLensActivity > 0 ? Math.round((val / totalLensActivity) * 100) : 0;
                            const colors = LENS_COLORS[lens];
                            const textColor = colors?.text ?? "text-muted-foreground";
                            const barColor = colors ? colors.text.replace("text-", "bg-").replace("-400", "-500") : "bg-white/20";
                            return (
                              <div
                                key={lens}
                                className="grid grid-cols-[90px_1fr_36px] gap-2 items-center"
                                data-testid={`lens-bar-${insight.inviteCodeId}-${lens}`}
                              >
                                <span className={`text-xs font-mono truncate ${textColor}`}>
                                  {LENS_LABELS[lens] ?? lens}
                                </span>
                                <div className="h-2 rounded-full bg-card/50 overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${barColor}/40 transition-all`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <span className="text-xs font-mono text-muted-foreground text-right font-bold">{pct}%</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
            {data.creatorInsights.length > CREATOR_LIMIT && (
              <div className="col-span-full text-center py-2">
                <button className="text-xs font-mono text-muted-foreground hover:text-foreground/75 transition-colors" onClick={() => setShowAllCreators(!showAllCreators)} data-testid="button-toggle-creators">
                  {showAllCreators ? "Show fewer" : `Show all ${data.creatorInsights.length}`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
