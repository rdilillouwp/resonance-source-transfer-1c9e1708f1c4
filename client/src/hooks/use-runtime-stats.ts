import { useQuery } from "@tanstack/react-query";
import { ANALYSIS_CATEGORIES, type RouteTier } from "@/lib/analysis-types";

interface TierRuntimeStat {
  tier: string;
  min: number;
  median: number;
  max: number;
  sampleCount: number;
}

const DEFAULT_TIMES: Record<RouteTier, { min: number; max: number }> = {
  analysis: { min: 15, max: 90 },
  creative: { min: 20, max: 120 },
  full: { min: 45, max: 200 },
  psych: { min: 20, max: 120 },
};

export function useRuntimeStats() {
  const { data: stats } = useQuery<TierRuntimeStat[]>({
    queryKey: ["/api/runtime-stats"],
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const tierTimes: Record<RouteTier, { min: number; max: number }> = { ...DEFAULT_TIMES };

  if (stats && stats.length > 0) {
    for (const s of stats) {
      if (s.tier in tierTimes) {
        tierTimes[s.tier as RouteTier] = { min: s.min, max: s.max };
      }
    }
  }

  const categories = ANALYSIS_CATEGORIES.map((cat) => ({
    ...cat,
    minTime: tierTimes[cat.routeTier].min,
    maxTime: tierTimes[cat.routeTier].max,
  }));

  return { categories, tierTimes };
}
