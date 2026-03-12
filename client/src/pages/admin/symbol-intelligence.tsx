import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, Layers, Hash, User, BarChart2 } from "lucide-react";
import { useSortableTable, sortIndicator } from "@/hooks/use-sortable-table";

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

const LENS_COLORS: Record<string, string> = {
  irony: "text-yellow-400 bg-yellow-400/10 border-yellow-400/20",
  nostalgia: "text-blue-400 bg-blue-400/10 border-blue-400/20",
  identity: "text-violet-400 bg-violet-400/10 border-violet-400/20",
  protest: "text-red-400 bg-red-400/10 border-red-400/20",
  metaphor: "text-green-400 bg-green-400/10 border-green-400/20",
  projection: "text-orange-400 bg-orange-400/10 border-orange-400/20",
};

function FrequencyBar({ count, max }: { count: number; max: number }) {
  const pct = max > 0 ? Math.round((count / max) * 100) : 0;
  const color =
    pct >= 60 ? "bg-green-500/70" : pct >= 30 ? "bg-primary/70" : "bg-white/20";
  return (
    <div className="flex items-center gap-2 flex-1">
      <div className="flex-1 h-1.5 rounded-full bg-white/5">
        <div
          className={`h-full rounded-full transition-all ${color}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-[10px] font-mono text-white/30 w-6 text-right">{count}</span>
    </div>
  );
}

type SymbolSortKey = "symbol" | "sessions" | "count";

const symbolComparators: Record<SymbolSortKey, (a: SymbolFrequencyItem, b: SymbolFrequencyItem) => number> = {
  symbol: (a, b) => a.symbol.localeCompare(b.symbol),
  sessions: (a, b) => a.sessions - b.sessions,
  count: (a, b) => a.count - b.count,
};

const sortHeaderClass = "text-[9px] font-mono text-white/25 uppercase tracking-widest cursor-pointer select-none hover:text-white/50 transition-colors whitespace-nowrap";

export default function SymbolIntelligence() {
  const { data, isLoading, error } = useQuery<SymbolIntelligenceData>({
    queryKey: ["/api/admin/symbol-intelligence"],
    staleTime: 60_000,
  });

  const { sortedData: sortedSymbols, sortConfig: symbolSort, toggleSort: toggleSymbolSort } = useSortableTable<SymbolFrequencyItem, SymbolSortKey>(
    data?.symbolFrequency, "count", "desc", symbolComparators
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        <Loader2 className="w-5 h-5 animate-spin mr-2" />
        <span className="text-sm font-mono">Loading symbol data...</span>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="flex items-center justify-center h-64 text-red-400/70 text-sm font-mono">
        Failed to load symbol intelligence data.
      </div>
    );
  }

  const maxCount = data.symbolFrequency.length > 0 ? Math.max(...data.symbolFrequency.map(s => s.count)) : 1;

  return (
    <div className="space-y-8" data-testid="page-symbol-intelligence">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg bg-violet-500/10 border border-violet-500/30 flex items-center justify-center">
          <Layers className="w-4 h-4 text-violet-400" />
        </div>
        <div>
          <h1 className="text-lg font-bold tracking-wide">Symbol Intelligence</h1>
          <p className="text-xs text-muted-foreground font-mono">
            Asset Memory Graph · Lens Breakdown · Creator Profiles
          </p>
        </div>
      </div>

      {/* Lens Breakdown */}
      <div>
        <h2 className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-3 flex items-center gap-2">
          <BarChart2 className="w-3.5 h-3.5" /> Lens Breakdown
        </h2>
        {data.lensBreakdown.length === 0 ? (
          <div className="text-xs font-mono text-white/30 p-4 glass-panel rounded-xl text-center">
            No lens data yet. Run a session to populate symbol extractions.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.lensBreakdown.map((item) => {
              const colorClass =
                LENS_COLORS[item.lens] ?? "text-white/50 bg-white/5 border-white/10";
              const label = LENS_LABELS[item.lens] ?? item.lens;
              const sessionCount = Number(item.sessions);
              const extractionCount = Number(item.count);
              return (
                <Card
                  key={item.lens}
                  className={`border rounded-xl ${colorClass}`}
                  data-testid={`card-lens-${item.lens}`}
                >
                  <CardHeader className="pb-1 pt-3 px-4">
                    <CardTitle className="text-xs font-mono font-semibold">{label}</CardTitle>
                  </CardHeader>
                  <CardContent className="px-4 pb-3">
                    <div className="flex items-end gap-3">
                      <span className="text-2xl font-bold">{extractionCount}</span>
                      <span className="text-[10px] font-mono text-current/50 mb-1">
                        extractions · {sessionCount} session{sessionCount !== 1 ? "s" : ""}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Symbol Frequency Table */}
      <div>
        <h2 className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-3 flex items-center gap-2">
          <Hash className="w-3.5 h-3.5" /> Symbol Frequency — Top {Math.min(data.symbolFrequency.length, 100)}
        </h2>
        {data.symbolFrequency.length === 0 ? (
          <div className="text-xs font-mono text-white/30 p-4 glass-panel rounded-xl text-center">
            No symbol data yet. Complete sessions to see symbol frequency.
          </div>
        ) : (
          <div className="glass-panel rounded-xl overflow-hidden overflow-x-auto">
            <div className="min-w-[400px]">
              <div className="grid grid-cols-[1fr_auto_160px] gap-x-4 px-4 py-2 border-b border-white/5">
                <span className={sortHeaderClass} onClick={() => toggleSymbolSort("symbol")} data-testid="sort-symbol-symbol">
                  Symbol{sortIndicator("symbol", symbolSort)}
                </span>
                <span className={`${sortHeaderClass} text-right`} onClick={() => toggleSymbolSort("sessions")} data-testid="sort-symbol-sessions">
                  Sessions{sortIndicator("sessions", symbolSort)}
                </span>
                <span className={sortHeaderClass} onClick={() => toggleSymbolSort("count")} data-testid="sort-symbol-count">
                  Frequency{sortIndicator("count", symbolSort)}
                </span>
              </div>
              <div className="divide-y divide-white/5 max-h-[500px] overflow-y-auto">
                {sortedSymbols.map((item, i) => (
                  <div
                    key={`${item.symbol}-${i}`}
                    className="grid grid-cols-[1fr_auto_160px] gap-x-4 px-4 py-2.5 items-center hover:bg-white/[0.02] transition-colors"
                    data-testid={`row-symbol-${i}`}
                  >
                    <span className="text-xs font-mono truncate text-white/70">{item.symbol}</span>
                    <span className="text-[10px] font-mono text-white/30 text-right tabular-nums">{item.sessions}</span>
                    <FrequencyBar count={item.count} max={maxCount} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Creator Insights */}
      <div>
        <h2 className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-3 flex items-center gap-2">
          <User className="w-3.5 h-3.5" /> Creator Profiles
        </h2>
        {data.creatorInsights.length === 0 ? (
          <div className="text-xs font-mono text-white/30 p-4 glass-panel rounded-xl text-center">
            No creator data yet. Invite code holders need to run sessions first.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {data.creatorInsights.map((insight) => {
              const lensEntries = Object.entries(insight.lensProfile ?? {}).sort(
                ([, a], [, b]) => b - a
              );
              const totalLensActivity = lensEntries.reduce((s, [, v]) => s + v, 0);
              return (
                <Card
                  key={insight.inviteCodeId}
                  className="glass-panel border-white/5 rounded-xl"
                  data-testid={`card-creator-${insight.inviteCodeId}`}
                >
                  <CardHeader className="pb-2 pt-4 px-4">
                    <div className="flex items-start justify-between">
                      <div>
                        <CardTitle className="text-sm font-mono">
                          {insight.label ?? insight.code}
                        </CardTitle>
                        <div className="text-[9px] font-mono text-white/30 mt-0.5">
                          {insight.code} · {insight.sessionCount} session{insight.sessionCount !== 1 ? "s" : ""}
                        </div>
                      </div>
                      {insight.lastActive && (
                        <div className="text-[9px] font-mono text-white/20 text-right">
                          {new Date(insight.lastActive).toLocaleDateString()}
                        </div>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="px-4 pb-4 space-y-3">
                    {insight.dominantSymbols.length > 0 && (
                      <div>
                        <div className="text-[9px] font-mono text-white/25 uppercase mb-1.5">
                          Dominant Symbols
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {insight.dominantSymbols.map((sym) => (
                            <span
                              key={sym}
                              className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-violet-500/10 border border-violet-500/20 text-violet-300/70"
                            >
                              {sym}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {lensEntries.length > 0 && (
                      <div>
                        <div className="text-[9px] font-mono text-white/25 uppercase mb-1.5">
                          Lens Activity
                        </div>
                        <div className="space-y-1">
                          {lensEntries.slice(0, 6).map(([lens, val]) => {
                            const pct = totalLensActivity > 0 ? Math.round((val / totalLensActivity) * 100) : 0;
                            const colorClass = LENS_COLORS[lens] ?? "";
                            return (
                              <div
                                key={lens}
                                className="grid grid-cols-[90px_1fr_32px] gap-2 items-center"
                                data-testid={`lens-bar-${insight.inviteCodeId}-${lens}`}
                              >
                                <span className={`text-[9px] font-mono truncate ${colorClass.split(" ")[0]}`}>
                                  {LENS_LABELS[lens] ?? lens}
                                </span>
                                <div className="h-1 rounded-full bg-white/5">
                                  <div
                                    className={`h-full rounded-full ${colorClass.split(" ")[0].replace("text-", "bg-")}/50`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <span className="text-[9px] font-mono text-white/25 text-right">{pct}%</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
