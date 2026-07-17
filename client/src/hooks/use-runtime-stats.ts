import { useQuery } from "@tanstack/react-query";

interface TierRuntimeStat {
  tier: string;
  p50: number;
  p90: number;
  sampleCount: number;
}

interface RuntimeStatsResponse {
  tiers: TierRuntimeStat[];
}

const DEFAULT_FOCUSED = { p50: 3, p90: 5 };
const DEFAULT_FULL = { p50: 12, p90: 45 };

export function useRuntimeStats() {
  const { data: stats, isLoading, isError } = useQuery<RuntimeStatsResponse>({
    queryKey: ["/api/runtime-stats"],
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const tierMap = new Map<string, TierRuntimeStat>();
  if (stats?.tiers) {
    for (const t of stats.tiers) {
      tierMap.set(t.tier, t);
    }
  }

  const focused = tierMap.get("focused");
  const fullProtocol = tierMap.get("full_protocol");

  return {
    focused: focused ?? null,
    fullProtocol: fullProtocol ?? null,
    focusedDisplay: focused
      ? { p50: focused.p50, p90: focused.p90, sampleCount: focused.sampleCount }
      : null,
    fullProtocolDisplay: fullProtocol
      ? { p50: fullProtocol.p50, p90: fullProtocol.p90, sampleCount: fullProtocol.sampleCount }
      : null,
    defaultFocused: DEFAULT_FOCUSED,
    defaultFull: DEFAULT_FULL,
    isLoading,
    isError,
    // Legacy shape kept for callers that still reference tierTimes.
    // Returns static defaults — callers should migrate to focused/fullProtocol.
    tierTimes: {
      express: { min: 1, max: focused?.p90 ?? 5 },
      analysis: { min: fullProtocol?.p50 ?? 8, max: fullProtocol?.p90 ?? 45 },
      creative: { min: fullProtocol?.p50 ?? 10, max: fullProtocol?.p90 ?? 60 },
      full: { min: fullProtocol?.p50 ?? 15, max: fullProtocol?.p90 ?? 90 },
      psych: { min: fullProtocol?.p50 ?? 8, max: fullProtocol?.p90 ?? 45 },
    },
  };
}
