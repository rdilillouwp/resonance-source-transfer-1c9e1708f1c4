import { WolfPageHeader } from "@/components/wolf-page-header";
import { useState, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, adminFetch } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loader2, DollarSign, TrendingUp, Zap, Save } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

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
  tierName: string;
  phaseRange: string;
  creditCost: string;
  dollarPrice: string;
  description: string | null;
  isActive: boolean;
};

type TierOverride = {
  creditCost: string;
  dollarPrice: string;
};

const DEFAULT_TIERS: { tierName: string; phaseRange: string; description: string }[] = [
  { tierName: "intake", phaseRange: "1-5", description: "Initial content intake and preprocessing" },
  { tierName: "analysis", phaseRange: "6-10", description: "Deep analysis and pattern recognition" },
  { tierName: "synthesis", phaseRange: "11-16", description: "Synthesis and cross-referencing" },
  { tierName: "output", phaseRange: "17-21", description: "Final output generation and formatting" },
];

const inputCls = "bg-white/[0.04] border border-white/10 rounded-md px-3 py-2 text-sm font-mono text-white/70 placeholder:text-white/20 focus:outline-none focus:border-amber-500/30 transition-colors w-full";

export default function BillingPricing() {
  const { toast } = useToast();
  const [markupPct, setMarkupPct] = useState(30);
  const [overrides, setOverrides] = useState<Record<string, TierOverride>>({});

  const { data: costData, isLoading: costsLoading, error: costsError } = useQuery<{ tierCosts: TierCost[]; inputRate: number; outputRate: number }>({
    queryKey: ["/api/admin/billing/tier-costs"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/billing/tier-costs");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
    staleTime: 30_000,
  });

  const { data: savedTiers = [], isLoading: tiersLoading } = useQuery<ProtocolTier[]>({
    queryKey: ["/api/admin/billing/tiers"],
    queryFn: async () => {
      const res = await adminFetch("/api/admin/billing/tiers");
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const saveTierMutation = useMutation({
    mutationFn: async (data: { tierName: string; phaseRange: string; creditCost: string; dollarPrice: string; description?: string }) => {
      const res = await adminFetch("/api/admin/billing/tiers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error("Failed to save tier");
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/billing/tiers"] });
      toast({ title: "Tier pricing saved" });
    },
    onError: (err: Error) => toast({ title: "Error", description: err.message, variant: "destructive" }),
  });

  const tierCostMap = useMemo(() => {
    const map = new Map<string, TierCost>();
    costData?.tierCosts.forEach(tc => map.set(tc.tier, tc));
    return map;
  }, [costData]);

  const savedTierMap = useMemo(() => {
    const map = new Map<string, ProtocolTier>();
    savedTiers.forEach(t => map.set(t.tierName, t));
    return map;
  }, [savedTiers]);

  const isLoading = costsLoading || tiersLoading;

  function getSuggestedPrice(avgCost: number): number {
    return Math.round(avgCost * (1 + markupPct / 100) * 10000) / 10000;
  }

  function getOverride(tierName: string): TierOverride {
    if (overrides[tierName]) return overrides[tierName];
    const saved = savedTierMap.get(tierName);
    if (saved) return { creditCost: saved.creditCost, dollarPrice: saved.dollarPrice };
    const cost = tierCostMap.get(tierName);
    const suggested = cost ? getSuggestedPrice(cost.avgCostPerParse) : 0.10;
    return { creditCost: "1", dollarPrice: suggested.toFixed(4) };
  }

  function updateOverride(tierName: string, field: keyof TierOverride, value: string) {
    setOverrides(prev => ({
      ...prev,
      [tierName]: { ...getOverride(tierName), [field]: value },
    }));
  }

  function handleSaveTier(dt: typeof DEFAULT_TIERS[0]) {
    const ov = getOverride(dt.tierName);
    saveTierMutation.mutate({
      tierName: dt.tierName,
      phaseRange: dt.phaseRange,
      creditCost: ov.creditCost,
      dollarPrice: ov.dollarPrice,
      description: dt.description,
    });
  }

  function handleSaveAll() {
    DEFAULT_TIERS.forEach(dt => handleSaveTier(dt));
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <WolfPageHeader title="Pricing" subtitle="Cost analysis per protocol tier with configurable markup" icon={DollarSign} />

      {isLoading ? (
        <div className="flex justify-center py-20"><Loader2 className="w-8 h-8 animate-spin text-accent" data-testid="loader-pricing" /></div>
      ) : costsError ? (
        <Card className="glass-panel border-red-900/30">
          <CardContent className="p-6 text-center text-sm text-red-400" data-testid="error-pricing">Failed to load pricing data.</CardContent>
        </Card>
      ) : (
        <>
          {costData && (
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
              <Card className="glass-panel bg-gradient-to-br from-green-500/10 to-transparent" data-testid="stat-input-rate">
                <CardContent className="p-4">
                  <p className="text-[10px] font-mono text-white/30 uppercase tracking-wider">Input Rate</p>
                  <p className="text-xl font-mono font-bold mt-1 text-green-400">${costData.inputRate.toFixed(2)} <span className="text-[10px] text-white/20 font-normal">/1M</span></p>
                </CardContent>
              </Card>
              <Card className="glass-panel bg-gradient-to-br from-blue-500/10 to-transparent" data-testid="stat-output-rate">
                <CardContent className="p-4">
                  <p className="text-[10px] font-mono text-white/30 uppercase tracking-wider">Output Rate</p>
                  <p className="text-xl font-mono font-bold mt-1 text-blue-400">${costData.outputRate.toFixed(2)} <span className="text-[10px] text-white/20 font-normal">/1M</span></p>
                </CardContent>
              </Card>
              <Card className="glass-panel bg-gradient-to-br from-amber-500/10 to-transparent" data-testid="stat-markup">
                <CardContent className="p-4">
                  <p className="text-[10px] font-mono text-white/30 uppercase tracking-wider mb-2">Markup %</p>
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

          <Card className="glass-panel overflow-hidden" data-testid="table-tier-costs">
            <div className="px-4 py-3 border-b border-white/5 bg-black/20 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-white/20" />
                <span className="text-sm font-mono text-white/60">Cost Breakdown by Protocol Tier</span>
              </div>
              <Button
                size="sm"
                className="font-mono text-xs gap-1.5"
                onClick={handleSaveAll}
                disabled={saveTierMutation.isPending}
                data-testid="button-save-all-tiers"
              >
                {saveTierMutation.isPending ? <Loader2 className="w-3 h-3 animate-spin" /> : <Save className="w-3 h-3" />}
                Save All
              </Button>
            </div>

            <div className="divide-y divide-white/5">
              {DEFAULT_TIERS.map(dt => {
                const cost = tierCostMap.get(dt.tierName);
                const ov = getOverride(dt.tierName);
                const savedTier = savedTierMap.get(dt.tierName);
                const suggested = cost ? getSuggestedPrice(cost.avgCostPerParse) : 0;

                return (
                  <div key={dt.tierName} className="p-4 hover:bg-white/[0.02] transition-colors" data-testid={`tier-row-${dt.tierName}`}>
                    <div className="flex items-start justify-between gap-4 flex-wrap">
                      <div className="flex-1 min-w-[200px]">
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-mono text-sm font-bold text-white/80 uppercase">{dt.tierName}</span>
                          <Badge variant="outline" className="h-4 px-1.5 text-[8px] font-mono text-white/30 border-white/10">
                            Phases {dt.phaseRange}
                          </Badge>
                          {savedTier && (
                            <Badge variant="outline" className="h-4 px-1.5 text-[8px] font-mono text-green-400/60 border-green-500/20 bg-green-950/20">
                              SAVED
                            </Badge>
                          )}
                        </div>
                        <p className="text-[10px] font-mono text-white/25">{dt.description}</p>

                        {cost ? (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
                            <div>
                              <span className="text-[9px] font-mono text-white/20 uppercase">Sessions</span>
                              <p className="text-sm font-mono font-bold text-white/60">{cost.sessionCount}</p>
                            </div>
                            <div>
                              <span className="text-[9px] font-mono text-white/20 uppercase">Avg Prompt</span>
                              <p className="text-sm font-mono font-bold text-white/60">{cost.avgPromptPerParse.toLocaleString()}</p>
                            </div>
                            <div>
                              <span className="text-[9px] font-mono text-white/20 uppercase">Avg Completion</span>
                              <p className="text-sm font-mono font-bold text-white/60">{cost.avgCompletionPerParse.toLocaleString()}</p>
                            </div>
                            <div>
                              <span className="text-[9px] font-mono text-white/20 uppercase">Avg Cost</span>
                              <p className="text-sm font-mono font-bold text-green-400/80">${cost.avgCostPerParse.toFixed(4)}</p>
                            </div>
                          </div>
                        ) : (
                          <p className="text-[10px] font-mono text-white/15 mt-2">No execution data available yet.</p>
                        )}

                        {cost && suggested > 0 && (
                          <div className="mt-2 text-[10px] font-mono text-amber-400/50">
                            Suggested price at {markupPct}% markup: <span className="text-amber-400/80">${suggested.toFixed(4)}</span>
                          </div>
                        )}
                      </div>

                      <div className="flex items-end gap-3 shrink-0">
                        <div className="space-y-1">
                          <label className="text-[9px] font-mono text-white/25 uppercase">Credit Cost</label>
                          <input
                            data-testid={`input-tier-credits-${dt.tierName}`}
                            type="number"
                            step="0.01"
                            min="0"
                            value={ov.creditCost}
                            onChange={e => updateOverride(dt.tierName, "creditCost", e.target.value)}
                            className={`${inputCls} w-24`}
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[9px] font-mono text-white/25 uppercase">Dollar Price</label>
                          <input
                            data-testid={`input-tier-price-${dt.tierName}`}
                            type="number"
                            step="0.0001"
                            min="0"
                            value={ov.dollarPrice}
                            onChange={e => updateOverride(dt.tierName, "dollarPrice", e.target.value)}
                            className={`${inputCls} w-28`}
                          />
                        </div>
                        <Button
                          size="sm"
                          variant="outline"
                          className="font-mono text-[10px] h-9"
                          onClick={() => handleSaveTier(dt)}
                          disabled={saveTierMutation.isPending}
                          data-testid={`button-save-tier-${dt.tierName}`}
                        >
                          <Save className="w-3 h-3" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          {costData && costData.tierCosts.length > 0 && (
            <Card className="glass-panel" data-testid="panel-total-summary">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Zap className="w-4 h-4 text-white/20" />
                  <span className="text-[10px] font-mono text-white/30 uppercase tracking-wider">Aggregate Execution Data</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <span className="text-[9px] font-mono text-white/20 uppercase">Total Prompt Tokens</span>
                    <p className="text-sm font-mono font-bold text-white/60">
                      {costData.tierCosts.reduce((s, t) => s + t.totalPromptTokens, 0).toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <span className="text-[9px] font-mono text-white/20 uppercase">Total Completion Tokens</span>
                    <p className="text-sm font-mono font-bold text-white/60">
                      {costData.tierCosts.reduce((s, t) => s + t.totalCompletionTokens, 0).toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <span className="text-[9px] font-mono text-white/20 uppercase">Total Phase Executions</span>
                    <p className="text-sm font-mono font-bold text-white/60">
                      {costData.tierCosts.reduce((s, t) => s + t.phaseCount, 0).toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <span className="text-[9px] font-mono text-white/20 uppercase">Avg Cost All Tiers</span>
                    <p className="text-sm font-mono font-bold text-green-400/80">
                      ${(costData.tierCosts.reduce((s, t) => s + t.avgCostPerParse, 0) / Math.max(costData.tierCosts.length, 1)).toFixed(4)}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          <p className="text-[11px] font-mono text-white/15 text-center pb-4">
            Cost data based on audit logs and configured model rates. Adjust markup slider and override prices as needed.
          </p>
        </>
      )}
    </div>
  );
}
