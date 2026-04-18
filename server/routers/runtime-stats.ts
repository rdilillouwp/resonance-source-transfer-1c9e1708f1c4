import { Router } from "express";
import { storage } from "../storage";
import { logRouteError } from "../lib/logging/route-logger";

const RUNTIME_STATS_TTL_MS = 5 * 60 * 1000;

let runtimeStatsCache: { data: unknown; fetchedAt: number } | null = null;

export const runtimeStatsRouter: Router = Router();

runtimeStatsRouter.get("/api/runtime-stats", async (req, res) => {
  try {
    const now = Date.now();
    if (runtimeStatsCache && now - runtimeStatsCache.fetchedAt < RUNTIME_STATS_TTL_MS) {
      return res.json(runtimeStatsCache.data);
    }
    const stats = await storage.getRuntimeStats();
    runtimeStatsCache = { data: stats, fetchedAt: now };
    return res.json(stats);
  } catch (err) {
    logRouteError(req, err, "STATS");
    return res.status(500).json({ message: "Internal server error." });
  }
});
