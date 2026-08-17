import { storage } from "../../storage";

/**
 * Fallback timeouts in milliseconds for different phase families if no historical data is available.
 */
const CONSERVATIVE_LIMITS: Record<string, number> = {
  cognition: 180_000,
  integrity: 120_000,
  grounding: 150_000,
  credibility: 120_000,
  default: 180_000,
};

const ABSOLUTE_FLOOR_MS = 90_000;
const ABSOLUTE_CEILING_MS = 300_000;

export async function getPhaseTimingBudget(phaseId: string, moduleType: string = "default"): Promise<number> {
  try {
    const result = await storage.getPhaseP90(phaseId);

    if (result && result.sampleCount >= 10) {
      const p99 = result.p99 ?? 0;
      const p90 = result.p90 ?? 0;
      const candidate = Math.ceil(Math.max(p99 * 1.5, p90 * 3));
      if (candidate > 0) {
        return Math.min(Math.max(candidate, ABSOLUTE_FLOOR_MS), ABSOLUTE_CEILING_MS);
      }
    }
  } catch (error) {
    console.warn(`[TIMING-BUDGET] Failed to fetch p90 for ${phaseId}:`, error);
  }

  return CONSERVATIVE_LIMITS[moduleType] || CONSERVATIVE_LIMITS.default;
}
