import { storage } from "../../storage";

/**
 * Fallback timeouts in milliseconds for different phase families if no historical data is available.
 */
const CONSERVATIVE_LIMITS: Record<string, number> = {
  cognition: 180_000, // 3 minutes
  integrity: 120_000, // 2 minutes
  grounding: 150_000, // 2.5 minutes
  credibility: 120_000,
  default: 180_000,
};

/**
 * Retrieves the p90 duration for a specific phaseId from parse_phase_events.
 * Requires at least 10 samples.
 */
export async function getPhaseTimingBudget(phaseId: string, moduleType: string = "default"): Promise<number> {
  try {
    // Query p90 duration for passed phases
    const result = await storage.getPhaseP90(phaseId);
    
    if (result && result.sampleCount >= 10 && result.p90) {
      // Add a 20% buffer to p90, but cap it at a reasonable max (e.g. 5 mins)
      const budget = Math.ceil(result.p90 * 1.2);
      return Math.min(Math.max(budget, 30_000), 300_000); 
    }
  } catch (error) {
    console.warn(`[TIMING-BUDGET] Failed to fetch p90 for ${phaseId}:`, error);
  }

  // Fallback to conservative limits
  return CONSERVATIVE_LIMITS[moduleType] || CONSERVATIVE_LIMITS.default;
}
