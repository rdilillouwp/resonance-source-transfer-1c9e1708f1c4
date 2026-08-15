import { WolfPageHeader } from "@/components/wolf-page-header";
import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { adminFetch } from "@/lib/queryClient";
import { api } from "@shared/routes";
import { Card, CardContent } from "@/components/ui/card";
import { Loader2, DollarSign, TrendingUp, Zap, Target, Layers } from "lucide-react";

type TierCost = {
  tier: string;
  sessionCount: number;
  phaseCount: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  avgPromptPerParse: number;
  avgCompletionPerParse: number;
  avgCostPerParse: number;
};

type ProtocolTier = {
  id: number;
  slug: string;
  name: string;
  phaseRange: string;
  creditCost: number;
  description?: string;
};

export default function BillingPricing() {
  const [markupPct, setMarkupPct] = useState(30);

  const { data: costData, isLoading: costsLoading, error: costsError } = useQuery<{ tierCosts: TierCost[]; inputRate: number; outputRate: number }>({
    queryKey: [api.admin.billing.tierCosts.get.path],
    queryFn: async () => {
      const res = await adminFetch(api.admin.billing.tierCosts.get.path);
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    staleTime: 30_000,
  });

  const { data: savedTiers = [], isLoading: tiersLoading } = useQuery<ProtocolTier[]>({
    queryKey: [api.admin.billing.tiers.list.path],
    queryFn: async () => {
      const res = await adminFetch(api.admin.billing.tiers.list.path);
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const tierCostMap = useMemo(() => {
    const map = new Map<string, TierCost>();
    costData?.tierCosts.forEach(tc => map.set(tc.tier, tc));
    return map;
  }, [costData]);

  const activeModes = useMemo(() => {
    return savedTiers.filter(t => t.slug === "focused" || t.slug === "full_protocol");
  }, [savedTiers]);

  const isLoading = costsLoading || tiersLoading;

  function getSuggestedPrice(avgCost: number): number {
    return Math.round(avgCost * (1 + markupPct / 100) * 10000) / 10000;
  }

  const modeConfig = [
    { slug: "focused", label: "Focused Mode", color: "green", icon: Target, creditCost: 2, phaseRange: "1-12", description: "Targeted, efficient analysis" },
    { slug: "full_protocol", label: "Full Protocol Mode", color: "cyan", icon: Layers, creditCost: 6, phaseRange: "1-24", description: "Comprehensive multi-layer examination" },
  ];

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <WolfPageHeader title="Pricing" subtitle="Cost analysis per run mode with configurable markup" icon={DollarSign} />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {modeConfig.map(mode => {
          const Icon = mode.icon;
          const savedTier = activeModes.find(t => t.slug === mode.slug);
          return (
            <Card key={mode.slug} className={`bg-gradient-to-br from-${mode.color}-500/10 to-transparent`} data-testid={`card-mode-${mode.slug}`}>
              <CardContent className="p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Icon className={`w-4 h-4 text-${mode.color}-400/70`} />
                  <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">{mode.label}</span>
                </div>
                <p className={`text-2xl font-mono font-bold text-${mode.color}-400`}>
                  {savedTier?.creditCost ?? mode.creditCost} <span className="text-base text-muted-foreground font-normal">credits</span>
                </p>
                <p className="text-xs font-mono text-muted-foreground/60 mt-1">{savedTier?.description ?? mode.description}</p>
                <p className="text-xs font-mono text-muted-foreground/60 mt-1">Phases {savedTier?.phaseRange ?? mode.phaseRange}</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {isLoading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-accent" data-testid="loader-pricing" /></div>
      ) : costsError ? (
        <Card className="border-red-900/30">
          <CardContent className="p-6 text-center text-sm text-red-400" data-testid="error-pricing">Failed to load pricing data.</CardContent>
        </Card>
      ) : (
        <>
          {costData && (
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
              <Card className="bg-card" data-testid="stat-input-rate">
                <CardContent className="p-4">
                  <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Input Rate</p>
                  <p className="text-xl font-mono font-bold mt-1 text-green-400">${costData.inputRate.toFixed(2)} <span className="text-xs text-muted-foreground font-normal">/1M</span></p>
                </CardContent>
              </Card>
              <Card className="bg-card" data-testid="stat-output-rate">
                <CardContent className="p-4">
                  <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Output Rate</p>
                  <p className="text-xl font-mono font-bold mt-1 text-blue-400">${costData.outputRate.toFixed(2)} <span className="text-xs text-muted-foreground font-normal">/1M</span></p>
                </CardContent>
              </Card>
              <Card className="bg-card" data-testid="stat-markup">
                <CardContent className="p-4">
                  <p className="text-xs font-mono text-muted-foreground uppercase tracking-wider mb-2">Markup %</p>
                  <div className="flex items-center gap-3">
                    <input
                      data-testid="input-markup-slider"
                      type="range"
                      min={0}
                      max={200}
                      value={markupPct}
                      onChange={e => setMarkupPct(Number(e.target.value))}
                      className="flex-1 accent-amber-500"
                    />
                    <span className="text-lg font-mono font-bold text-amber-400 w-16 text-right">{markupPct}%</span>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          <Card className="overflow-hidden" data-testid="table-mode-costs">
            <div className="px-4 py-3 border-b border bg-card/40 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-muted-foreground" />
              <span className="text-sm font-mono text-foreground/75">Cost Breakdown by Run Mode</span>
            </div>

            <div className="divide-y divide-white/5">
              {modeConfig.map(mode => {
                const cost = tierCostMap.get(mode.slug);
                const suggested = cost ? getSuggestedPrice(cost.avgCostPerParse) : 0;

                return (
                  <div key={mode.slug} className="p-4 hover:bg-white/[0.02] transition-colors" data-testid={`mode-row-${mode.slug}`}>
                    <div className="flex items-start justify-between gap-4 flex-wrap">
                      <div className="flex-1 min-w-[200px]">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-mono text-sm font-bold text-foreground/80 uppercase">{mode.label}</span>
                          <span className={`text-xs font-mono px-1.5 py-0.5 rounded border ${mode.color === "green" ? "text-green-400/60 border-green-500/20 bg-green-950/20" : "text-cyan-400/60 border-cyan-500/20 bg-cyan-950/20"}`}>
                            {mode.creditCost}cr
                          </span>
                        </div>
                        <p className="text-xs font-mono text-muted-foreground">{mode.description}</p>

                        {cost ? (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
                            <div>
                              <span className="text-xs font-mono text-muted-foreground uppercase">Sessions</span>
                              <p className="text-sm font-mono font-bold text-foreground/75">{cost.sessionCount}</p>
                            </div>
                            <div>
                              <span className="text-xs font-mono text-muted-foreground uppercase">Avg Prompt</span>
                              <p className="text-sm font-mono font-bold text-foreground/75">{cost.avgPromptPerParse.toLocaleString()}</p>
                            </div>
                            <div>
                              <span className="text-xs font-mono text-muted-foreground uppercase">Avg Completion</span>
                              <p className="text-sm font-mono font-bold text-foreground/75">{cost.avgCompletionPerParse.toLocaleString()}</p>
                            </div>
                            <div>
                              <span className="text-xs font-mono text-muted-foreground uppercase">Avg Cost</span>
                              <p className="text-sm font-mono font-bold text-green-400/80">${cost.avgCostPerParse.toFixed(4)}</p>
                            </div>
                          </div>
                        ) : (
                          <p className="text-xs font-mono text-muted-foreground mt-2">No execution data available yet for this mode.</p>
                        )}

                        {cost && suggested > 0 && (
                          <div className="mt-2 text-xs font-mono text-amber-400/50">
                            Suggested price at {markupPct}% markup: <span className="text-amber-400/80">${suggested.toFixed(4)}</span> per run
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {costData && costData.tierCosts.length > 0 && (
            <Card className="" data-testid="panel-total-summary">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Zap className="w-4 h-4 text-muted-foreground" />
                  <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Aggregate Execution Data</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <span className="text-xs font-mono text-muted-foreground uppercase">Total Prompt Tokens</span>
                    <p className="text-sm font-mono font-bold text-foreground/75">
                      {costData.tierCosts.reduce((s, t) => s + t.totalPromptTokens, 0).toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs font-mono text-muted-foreground uppercase">Total Completion Tokens</span>
                    <p className="text-sm font-mono font-bold text-foreground/75">
                      {costData.tierCosts.reduce((s, t) => s + t.totalCompletionTokens, 0).toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs font-mono text-muted-foreground uppercase">Total Phase Executions</span>
                    <p className="text-sm font-mono font-bold text-foreground/75">
                      {costData.tierCosts.reduce((s, t) => s + t.phaseCount, 0).toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs font-mono text-muted-foreground uppercase">Avg Cost All Modes</span>
                    <p className="text-sm font-mono font-bold text-green-400/80">
                      ${(costData.tierCosts.reduce((s, t) => s + t.avgCostPerParse, 0) / Math.max(costData.tierCosts.length, 1)).toFixed(4)}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          <p className="text-xs font-mono text-muted-foreground text-center pb-4">
            Cost data based on audit logs and configured model rates. Adjust markup slider to calculate suggested pricing per mode.
          </p>
        </>
      )}
    </div>
  );
}
