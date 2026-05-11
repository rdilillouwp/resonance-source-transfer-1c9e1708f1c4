import { Router, type Response } from "express";
import { z } from "zod";
import { storage } from "../storage";
import { getSessionToken, requireSessionToken, requireAdminToken, logApiError, type AuthedRequest } from "../lib/http/helpers";
import { logRoute } from "../lib/logging/route-logger";

const router = Router();

async function loadMembership(userSessionId: number): Promise<boolean> {
  const { checkMembershipStatus } = await import("../lib/runtime/adaptive-memory-engine");
  return checkMembershipStatus(userSessionId);
}

async function authenticate(req: AuthedRequest, res: Response): Promise<{ userSessionId: number } | null> {
  const token = getSessionToken(req);
  if (!token) {
    res.status(401).json({ message: "Unauthorized" });
    return null;
  }
  const userSession = await storage.getUserSessionByToken(token);
  if (!userSession) {
    res.status(401).json({ message: "Invalid session" });
    return null;
  }
  return { userSessionId: userSession.id };
}

router.get("/api/memory/entries", async (req, res) => {
  try {
    const auth = await authenticate(req as AuthedRequest, res);
    if (!auth) return;
    const isMember = await loadMembership(auth.userSessionId);
    if (!isMember) return res.status(403).json({ message: "Memory features require an active membership" });
    const entries = await storage.getAdaptiveMemoryEntries(auth.userSessionId);
    res.json(entries);
  } catch (err) {
    logApiError(req, err, "MEMORY");
    res.status(500).json({ message: "Internal server error." });
  }
});

const entryIdSchema = z.object({ id: z.coerce.number().int().positive() });

router.delete("/api/memory/entries/:id", async (req, res) => {
  try {
    const auth = await authenticate(req as AuthedRequest, res);
    if (!auth) return;
    const isMember = await loadMembership(auth.userSessionId);
    if (!isMember) return res.status(403).json({ message: "Memory features require an active membership" });

    const parsed = entryIdSchema.safeParse(req.params);
    if (!parsed.success) return res.status(400).json({ message: "Invalid entry ID" });

    const entry = await storage.getAdaptiveMemoryEntry(parsed.data.id);
    if (!entry || entry.userSessionId !== auth.userSessionId) {
      return res.status(404).json({ message: "Memory entry not found" });
    }
    await storage.deleteAdaptiveMemoryEntry(parsed.data.id);
    res.json({ success: true });
  } catch (err) {
    logApiError(req, err, "MEMORY");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/memory/status", async (req, res) => {
  try {
    const auth = await authenticate(req as AuthedRequest, res);
    if (!auth) return;
    const isMember = await loadMembership(auth.userSessionId);
    const entries = isMember ? await storage.getAdaptiveMemoryEntries(auth.userSessionId) : [];
    res.json({
      isMember,
      memoryEnabled: isMember,
      entryCount: entries.length,
    });
  } catch (err) {
    logApiError(req, err, "MEMORY");
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── Public (session-token) memory routes ──────────────────────────────────

router.get("/api/public/memory", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    const token = getSessionToken(req as AuthedRequest) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) return res.status(401).json({ message: "Invalid session." });

    const isMember = await storage.checkMembershipByInviteCode(userSession.inviteCodeId);
    if (!isMember) return res.json({ isMember: false, entries: [], profile: null });

    const entries = await storage.getMemoryEntries(userSession.inviteCodeId, false);
    const profile = await storage.getMemoryProfile(userSession.inviteCodeId);

    return res.json({
      isMember: true,
      memoryEnabled: userSession.memoryEnabled,
      entries: entries.map(e => ({
        id: e.id,
        category: e.category,
        content: e.content,
        sourceSessionId: e.sourceSessionId,
        impactScore: e.impactScore,
        active: e.active,
        createdAt: e.createdAt,
      })),
      profile: profile ? {
        patternsDetected: profile.patternsDetected,
        recurringErrors: profile.recurringErrors,
        reasoningPreferences: profile.reasoningPreferences,
        pastCorrections: profile.pastCorrections,
        projectContinuityMarkers: profile.projectContinuityMarkers,
        updatedAt: profile.updatedAt,
      } : null,
    });
  } catch (err) {
    logApiError(req, err, "GET /api/public/memory");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/public/memory/toggle", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    const token = getSessionToken(req as AuthedRequest) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) return res.status(401).json({ message: "Invalid session." });

    const isMember = await storage.checkMembershipByInviteCode(userSession.inviteCodeId);
    if (!isMember) return res.status(403).json({ message: "Memory is available for members only." });

    const { enabled } = req.body;
    if (typeof enabled !== "boolean") return res.status(400).json({ message: "enabled must be a boolean" });

    await storage.updateUserSessionMemoryEnabled(userSession.id, enabled);
    return res.json({ memoryEnabled: enabled });
  } catch (err) {
    logApiError(req, err, "POST /api/public/memory/toggle");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.delete("/api/public/memory/entries/:id", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    const token = getSessionToken(req as AuthedRequest) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) return res.status(401).json({ message: "Invalid session." });

    const isMember = await storage.checkMembershipByInviteCode(userSession.inviteCodeId);
    if (!isMember) return res.status(403).json({ message: "Memory is available for members only." });

    const entryId = parseInt(req.params.id);
    if (isNaN(entryId)) return res.status(400).json({ message: "Invalid entry id" });

    const entry = await storage.getMemoryEntry(entryId);
    if (!entry || entry.inviteCodeId !== userSession.inviteCodeId) {
      return res.status(404).json({ message: "Memory entry not found" });
    }

    await storage.deleteMemoryEntry(entryId);
    return res.json({ deleted: true });
  } catch (err) {
    logApiError(req, err, "DELETE /api/public/memory/entries/:id");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.delete("/api/public/memory/all", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    const token = getSessionToken(req as AuthedRequest) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) return res.status(401).json({ message: "Invalid session." });

    const isMember = await storage.checkMembershipByInviteCode(userSession.inviteCodeId);
    if (!isMember) return res.status(403).json({ message: "Memory is available for members only." });

    const count = await storage.deleteAllMemoryEntries(userSession.inviteCodeId);
    return res.json({ deleted: count });
  } catch (err) {
    logApiError(req, err, "DELETE /api/public/memory/all");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/public/memory/session/:id", async (req, res) => {
  try {
    if (!(await requireSessionToken(req, res))) return;
    const token = getSessionToken(req as AuthedRequest) as string;
    const userSession = await storage.getUserSessionByToken(token);
    if (!userSession) return res.status(401).json({ message: "Invalid session." });

    const isMember = await storage.checkMembershipByInviteCode(userSession.inviteCodeId);
    if (!isMember) return res.json({ isMember: false, entries: [] });

    const sessionId = parseInt(req.params.id);
    if (isNaN(sessionId)) return res.status(400).json({ message: "Invalid session id" });

    const session = await storage.getSession(sessionId);
    if (!session || session.inviteCodeId !== userSession.inviteCodeId) {
      return res.status(404).json({ message: "Session not found" });
    }

    const entries = await storage.getMemoryEntriesBySession(sessionId);
    return res.json({
      isMember: true,
      memoryEnabled: userSession.memoryEnabled,
      entries: entries.map(e => ({
        id: e.id,
        category: e.category,
        content: e.content,
        impactScore: e.impactScore,
        active: e.active,
        createdAt: e.createdAt,
      })),
    });
  } catch (err) {
    logApiError(req, err, "GET /api/public/memory/session/:id");
    res.status(500).json({ message: "Internal server error." });
  }
});

// ── Admin memory routes ────────────────────────────────────────────────────

router.get("/api/admin/memory/stats", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const stats = await storage.getMemoryStats();
    return res.json(stats);
  } catch (err) {
    logApiError(req, err, "GET /api/admin/memory/stats");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/outcome-stats", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const stats = await storage.getAggregateOutcomeStats();
    return res.json(stats);
  } catch (err) {
    logApiError(req, err, "GET /api/admin/outcome-stats");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/memory/user/:inviteCodeId", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const inviteCodeId = parseInt(req.params.inviteCodeId);
    if (isNaN(inviteCodeId)) return res.status(400).json({ message: "Invalid invite code id" });

    const profile = await storage.getMemoryProfile(inviteCodeId);
    const entries = await storage.getMemoryEntries(inviteCodeId, false);
    const inviteCode = await storage.getInviteCodeById(inviteCodeId);

    return res.json({
      inviteCodeId,
      code: inviteCode?.code || "unknown",
      label: inviteCode?.label || null,
      profile: profile || null,
      entries: entries.map(e => ({
        id: e.id,
        category: e.category,
        content: e.content,
        sourceSessionId: e.sourceSessionId,
        impactScore: e.impactScore,
        active: e.active,
        createdAt: e.createdAt,
      })),
    });
  } catch (err) {
    logApiError(req, err, "GET /api/admin/memory/user/:inviteCodeId");
    res.status(500).json({ message: "Internal server error." });
  }
});

logRoute("info", "memory router loaded");

export default router;
