import { Router, type Response } from "express";
import { z } from "zod";
import { storage } from "../storage";
import { getSessionToken, logApiError, type AuthedRequest } from "../lib/http/helpers";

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

export default router;
