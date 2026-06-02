import { useQuery } from "@tanstack/react-query";
import { ANALYSIS_CATEGORIES, type RouteTier } from "@/lib/analysis-types";

interface TierRuntimeStat {
  tier: string;
  min: number;
  median: number;
  max: number;
  sampleCount: number;
}

interface CategoryRuntimeStat {
  categoryId: string;
  p25: number;
  p75: number;
  sampleCount: number;
}

interface RuntimeStatsResponse {
  tiers: TierRuntimeStat[];
  categories: CategoryRuntimeStat[];
}

const MIN_SAMPLE_COUNT = 5;

const DEFAULT_TIMES: Record<RouteTier, { min: number; max: number }> = {
  express: { min: 1, max: 5 },
  analysis: { min: 8, max: 45 },
  creative: { min: 10, max: 60 },
  full: { min: 15, max: 90 },
  psych: { min: 8, max: 45 },
};

export function useRuntimeStats() {
  const { data: stats, isLoading, isError } = useQuery<RuntimeStatsResponse>({
    queryKey: ["/api/runtime-stats"],
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const tierTimes: Record<RouteTier, { min: number; max: number }> = { ...DEFAULT_TIMES };

  if (stats?.tiers && stats.tiers.length > 0) {
    for (const s of stats.tiers) {
      if (s.tier in tierTimes) {
        tierTimes[s.tier as RouteTier] = { min: s.min, max: s.max };
      }
    }
  }

  const categoryStatsMap = new Map<string, CategoryRuntimeStat>();
  if (stats?.categories) {
    for (const c of stats.categories) {
      categoryStatsMap.set(c.categoryId, c);
    }
  }

  const categories = ANALYSIS_CATEGORIES.map((cat) => {
    const catStat = categoryStatsMap.get(cat.id);
    if (catStat && catStat.sampleCount >= MIN_SAMPLE_COUNT) {
      return {
        ...cat,
        minTime: catStat.p25,
        maxTime: catStat.p75,
      };
    }
    return {
      ...cat,
    };
  });

  return { categories, tierTimes, isLoading, isError };
}
