import { Router } from "express";
import { z } from "zod";
import { logRoute } from "../lib/logging/route-logger";
import { storage } from "../storage";
import { requireAdminToken, logApiError, getClientIp } from "../lib/http/helpers";
import { computeValidationBypassToken, utcDay } from "../lib/validation-bypass";
import { callModel } from "../lib/runtime/providers";
import type { InviteCode } from "@shared/schema";

const router = Router();

// --- ADMIN BAN MANAGEMENT ---
router.get("/api/admin/bans", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const bans = await storage.listIpBans();
    res.json(bans);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.delete("/api/admin/bans/:ip", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const ip = decodeURIComponent(req.params.ip);
    await storage.removeIpBan(ip);
    await storage.createAuditLog({ sessionId: null, action: "admin_ip_unbanned", details: { ip, timestamp: new Date().toISOString() } });
    res.json({ success: true });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// --- ADMIN QA TOOLING ---
// Task #1280 wiring fix — provides the QA harness with a dynamically-minted bypass
// token for the caller's current egress IP so the harness never depends on a static
// pre-minted token that becomes stale when the workspace container is recycled (new IP).
// Requires admin auth. VALIDATION_BYPASS_SECRET must be set; returns 503 if unset.
// The computation is identical to `scripts/qa/mint-validation-token.ts` — this endpoint
// is just the server-side counterpart that spares the harness from needing the secret.
router.get("/api/admin/qa/bypass-token", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const secret = process.env.VALIDATION_BYPASS_SECRET;
    if (!secret) {
      return res.status(503).json({
        message: "VALIDATION_BYPASS_SECRET is not configured on this server. Set it to enable the QA bypass lane.",
      });
    }
    const ip = getClientIp(req);
    const day = utcDay();
    const token = computeValidationBypassToken(secret, ip, day);
    logRoute("info", 
      `[validation-bypass:mint] route=/api/admin/qa/bypass-token ip=${ip} day=${day} tokenIdPrefix=${token.slice(0, 8)} timestamp=${new Date().toISOString()}`,
    );
    res.json({ token, ip, day });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// --- ADMIN INVITE CODE MANAGEMENT ---
router.get("/api/admin/invites", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const codes = await storage.listInviteCodes();
    const now = Date.now();
    const enriched = codes.map((code) => {
      const isExpired = code.expiresAt ? new Date(code.expiresAt).getTime() < now : false;
      const isFullyUsed = code.useCount >= code.maxUses;
      return { ...code, isExpired, isFullyUsed };
    });
    res.json(enriched);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/invites", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { label, maxUses, customCode, adaptiveCalibrationEnabled, creditGrant } = req.body;

    // BUG D - L2 Fix: Add validation for label, maxUses, and creditGrant
    const inviteSchema = z.object({
      label: z.string().max(200).optional().nullable(),
      maxUses: z.number().int().min(1).max(10000).optional(),
      creditGrant: z.number().int().min(0).max(100000).optional(),
      customCode: z.string().optional().nullable(),
      adaptiveCalibrationEnabled: z.boolean().optional()
    });

    const validatedData = inviteSchema.parse({
      label,
      maxUses,
      creditGrant,
      customCode,
      adaptiveCalibrationEnabled
    });

    const uses = validatedData.maxUses ?? 1;
    const calibrationEnabled = validatedData.adaptiveCalibrationEnabled ?? true;
    const trimmedCustom = typeof customCode === "string" ? customCode.trim().toUpperCase() : undefined;
    const resolvedCreditGrant: number = typeof creditGrant === "number" && creditGrant >= 0 ? creditGrant : 0;
    if (trimmedCustom !== undefined) {
      if (trimmedCustom.length === 0) {
        return res.status(400).json({ message: "Custom code cannot be empty." });
      }
      if (trimmedCustom.length > 64) {
        return res.status(400).json({ message: "Custom code must be 64 characters or fewer." });
      }
      if (!/^[A-Z0-9\-_]+$/.test(trimmedCustom)) {
        return res.status(400).json({ message: "Custom code can only contain letters, numbers, hyphens, and underscores." });
      }
    }
    const code = await storage.createInviteCode(label || undefined, uses, trimmedCustom || undefined, calibrationEnabled, null, resolvedCreditGrant);
    await storage.createAuditLog({ sessionId: null, action: "admin_invite_created", details: { code: code.code, label: code.label, maxUses: code.maxUses, custom: !!trimmedCustom, adaptiveCalibrationEnabled: calibrationEnabled, creditGrant: resolvedCreditGrant, timestamp: new Date().toISOString() } });
    res.status(201).json(code);
  } catch (err: unknown) {
    if ((err instanceof Error && (err.message.includes("duplicate key") || err.message.includes("unique constraint"))) || (err as any).code === "23505") {
      return res.status(409).json({ message: "That code already exists. Please choose a different one." });
    }
    logRoute("error", "[admin/invites] Error creating invite code:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Failed to create invite code." });
  }
});

router.patch("/api/admin/invites/:id", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = Number(req.params.id);
    const { maxUses, creditGrant } = req.body;

    let updated: InviteCode | null = null;

    if (creditGrant !== undefined) {
      const resolvedCreditGrant: number = typeof creditGrant === "number" && creditGrant >= 0 ? Math.floor(creditGrant) : 0;
      updated = await storage.updateInviteCodeRunMode(id, null, resolvedCreditGrant);
      if (!updated) return res.status(404).json({ message: "Invite code not found" });
      await storage.createAuditLog({ sessionId: null, action: "admin_invite_updated", details: { inviteId: id, creditGrant: resolvedCreditGrant, timestamp: new Date().toISOString() } });
    }

    if (maxUses !== undefined) {
      if (typeof maxUses !== "number" || !Number.isInteger(maxUses) || maxUses < 1) {
        return res.status(400).json({ message: "maxUses must be an integer >= 1" });
      }
      const codes = await storage.listInviteCodes();
      const existing = codes.find(c => c.id === id);
      if (existing && maxUses < existing.useCount) {
        return res.status(400).json({ message: `Cannot set max uses below current use count (${existing.useCount})` });
      }
      updated = await storage.updateInviteCodeMaxUses(id, maxUses);
      if (!updated) return res.status(404).json({ message: "Invite code not found" });
      await storage.createAuditLog({ sessionId: null, action: "admin_invite_updated", details: { inviteId: id, maxUses, timestamp: new Date().toISOString() } });
    }

    if (!updated) return res.status(400).json({ message: "No valid fields to update." });
    res.json(updated);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/invites/:id/sessions", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: "Invalid invite code ID" });
    }
    const rows = await storage.getSessionsByInviteCode(id);
    const result = await Promise.all(rows.map(async (s) => {
      let subject: string | null = null;
      try {
        const logs = await storage.getAuditLogs(s.id, 5);
        const inputLog = logs.find(l => l.action === "session_input");
        if (inputLog?.prompt) {
          subject = inputLog.prompt.length > 120
            ? inputLog.prompt.slice(0, 120) + "..."
            : inputLog.prompt;
        }
      } catch (err) { logRoute("error", `Failed to fetch audit logs for session subject: ${err instanceof Error ? err.message : String(err)}`); }
      return {
        id: s.id,
        status: s.status,
        provider: s.provider,
        routeProfile: s.routeProfile,
        subject,
        createdAt: s.createdAt,
      };
    }));
    res.json(result);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.delete("/api/admin/invites/:id", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = Number(req.params.id);
    await storage.deleteInviteCode(id);
    await storage.createAuditLog({ sessionId: null, action: "admin_invite_deleted", details: { inviteId: id, timestamp: new Date().toISOString() } });
    res.json({ success: true });
  } catch (err: unknown) {
    logApiError(req, err);
    if ((err as { code?: string })?.code === "INVITE_FINANCIAL_DELETE_FORBIDDEN") {
      return res.status(409).json({
        code: "INVITE_FINANCIAL_DELETE_FORBIDDEN",
        message: "This invite has immutable run-credit records and cannot be deleted.",
      });
    }
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/invites/generate-pitch", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const { recipientName, age, profession, industry, painPoints, situationDescription } = req.body;
    if (!recipientName || typeof recipientName !== "string" || recipientName.trim().length === 0) {
      return res.status(400).json({ message: "Recipient name is required." });
    }
    if (recipientName.trim().length > 200) {
      return res.status(400).json({ message: "Recipient name must be 200 characters or fewer." });
    }
    if (age !== undefined && age !== null && (typeof age !== "number" || age < 1 || age > 150)) {
      return res.status(400).json({ message: "Age must be between 1 and 150." });
    }
    if (profession && (typeof profession !== "string" || profession.length > 200)) {
      return res.status(400).json({ message: "Profession must be 200 characters or fewer." });
    }
    if (industry && (typeof industry !== "string" || industry.length > 200)) {
      return res.status(400).json({ message: "Industry must be 200 characters or fewer." });
    }
    if (painPoints && (!Array.isArray(painPoints) || painPoints.length > 20 || painPoints.some((p: unknown) => typeof p !== "string" || (p as string).length > 100))) {
      return res.status(400).json({ message: "Pain points must be an array of up to 20 strings, each 100 characters or fewer." });
    }
    if (situationDescription && (typeof situationDescription !== "string" || situationDescription.length > 2000)) {
      return res.status(400).json({ message: "Situation description must be 2000 characters or fewer." });
    }
    const profileParts: string[] = [];
    profileParts.push(`Name: ${recipientName.trim()}`);
    if (age) profileParts.push(`Age: ${age}`);
    if (profession) profileParts.push(`Profession: ${profession}`);
    if (industry) profileParts.push(`Industry: ${industry}`);
    if (painPoints && Array.isArray(painPoints) && painPoints.length > 0) {
      profileParts.push(`Pain Points: ${painPoints.join(", ")}`);
    }
    if (situationDescription) profileParts.push(`Situation: ${situationDescription}`);

    const systemPrompt = `You are a persuasive copywriter for "Urban Wolf Protocol: Resonance", an AI-powered intelligence and analysis engine that uses a 21-phase analytical process to help people gain deep insights into their challenges, decisions, and situations. The protocol helps users by providing verified multi-model AI analysis, behavioral intelligence, and evidence-based reasoning.

Write a personalized pitch (2-3 paragraphs) explaining how the protocol can specifically benefit this person in their daily work and life. Address them by first name. Be warm, specific, and compelling. Reference their profession, industry, pain points, and situation directly. Show how the 21-phase analysis can transform their approach to the challenges they face. Do not use markdown formatting. Write in plain text with natural paragraph breaks.`;

    const userPrompt = `Generate a personalized pitch for this person:\n\n${profileParts.join("\n")}`;

    const result = await callModel({
      provider: "openai",
      role: "invite_personalization",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      maxTokens: 1024,
      skipInspection: true,
    });

    res.json({ pitch: result.output });
  } catch (err: unknown) {
    logRoute("error", "[admin/invites] Error generating pitch:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Failed to generate personalized pitch." });
  }
});

router.post("/api/admin/invites/:id/personalization", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const inviteCodeId = Number(req.params.id);
    if (!Number.isInteger(inviteCodeId) || inviteCodeId <= 0) {
      return res.status(400).json({ message: "Invalid invite code ID." });
    }
    const invite = await storage.getInviteCodeById(inviteCodeId);
    if (!invite) {
      return res.status(404).json({ message: "Invite code not found." });
    }
    const existing = await storage.getPersonalizedInviteByCodeId(inviteCodeId);
    if (existing) {
      return res.status(409).json({ message: "Personalization already exists for this invite code." });
    }
    const { recipientName, age, profession, industry, painPoints, situationDescription, generatedPitch } = req.body;
    if (!recipientName || typeof recipientName !== "string" || recipientName.trim().length === 0) {
      return res.status(400).json({ message: "Recipient name is required." });
    }
    if (recipientName.trim().length > 200) {
      return res.status(400).json({ message: "Recipient name must be 200 characters or fewer." });
    }
    if (!generatedPitch || typeof generatedPitch !== "string" || generatedPitch.trim().length === 0) {
      return res.status(400).json({ message: "Generated pitch is required." });
    }
    if (generatedPitch.trim().length > 5000) {
      return res.status(400).json({ message: "Pitch must be 5000 characters or fewer." });
    }
    if (age !== undefined && age !== null && (typeof age !== "number" || age < 1 || age > 150)) {
      return res.status(400).json({ message: "Age must be between 1 and 150." });
    }
    if (painPoints && (!Array.isArray(painPoints) || painPoints.length > 20)) {
      return res.status(400).json({ message: "Pain points must be an array of up to 20 items." });
    }
    const personalization = await storage.createPersonalizedInvite({
      inviteCodeId,
      recipientName: recipientName.trim(),
      age: typeof age === "number" ? age : null,
      profession: profession || null,
      industry: industry || null,
      painPoints: Array.isArray(painPoints) ? painPoints : null,
      situationDescription: situationDescription || null,
      generatedPitch: generatedPitch.trim(),
    });
    await storage.createAuditLog({ sessionId: null, action: "admin_personalized_invite_created", details: { inviteCodeId, recipientName: recipientName.trim(), timestamp: new Date().toISOString() } });
    res.status(201).json(personalization);
  } catch (err: unknown) {
    logRoute("error", "[admin/invites] Error saving personalization:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Failed to save personalization." });
  }
});

router.get("/api/admin/invites/:id/personalization", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const inviteCodeId = Number(req.params.id);
    const personalization = await storage.getPersonalizedInviteByCodeId(inviteCodeId);
    if (!personalization) {
      return res.status(404).json({ message: "No personalization found." });
    }
    res.json(personalization);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

// --- ADMIN ACCESS REQUESTS (public invite requests, separate from API access) ---
router.get("/api/admin/access-requests", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const status = req.query.status as string | undefined;
    const requests = await storage.getAccessRequests(status || undefined);
    res.json(requests);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.get("/api/admin/access-requests/:id", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const request = await storage.getAccessRequest(Number(req.params.id));
    if (!request) return res.status(404).json({ message: "Request not found" });
    res.json(request);
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/access-requests/:id/approve", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = Number(req.params.id);
    const request = await storage.getAccessRequest(id);
    if (!request) return res.status(404).json({ message: "Request not found" });
    if (request.status !== "pending") return res.status(400).json({ message: "Request is not pending" });

    const { note } = req.body || {};
    const inviteCode = await storage.createInviteCode(
      `Access request #${id}: ${request.fullName}`,
      1
    );

    const updated = await storage.updateAccessRequest(id, {
      status: "approved",
      adminNote: note || null,
      inviteCodeId: inviteCode.id,
      reviewedAt: new Date(),
    });

    await storage.createAuditLog({
      sessionId: null,
      action: "access_request_approved",
      details: { requestId: id, inviteCodeId: inviteCode.id, inviteCode: inviteCode.code },
    });

    if (request.referredBy) {
      try {
        const referral = await storage.getReferralByAccessRequest(id);
        if (referral) {
          await storage.updateReferral(referral.id, { referredInviteCodeId: inviteCode.id });
        }
      } catch (refErr) {
        logRoute("error", "[REFERRAL] Failed to link invite code to referral:" + " " + (refErr instanceof Error ? refErr.message : String(refErr)));
      }
    }

    res.json({ request: updated, inviteCode: inviteCode.code });
  } catch (err: unknown) {
    logRoute("error", "POST /api/admin/access-requests/:id/approve error:" + " " + (err instanceof Error ? err.message : String(err)));
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/admin/access-requests/:id/reject", async (req, res) => {
  try {
    if (!(await requireAdminToken(req, res))) return;
    const id = Number(req.params.id);
    const request = await storage.getAccessRequest(id);
    if (!request) return res.status(404).json({ message: "Request not found" });
    if (request.status !== "pending") return res.status(400).json({ message: "Request is not pending" });

    const { note } = req.body || {};
    const updated = await storage.updateAccessRequest(id, {
      status: "rejected",
      adminNote: note || null,
      reviewedAt: new Date(),
    });

    await storage.createAuditLog({
      sessionId: null,
      action: "access_request_rejected",
      details: { requestId: id },
    });

    res.json({ request: updated });
  } catch (err: unknown) {
    logApiError(req, err);
    res.status(500).json({ message: "Internal server error." });
  }
});


export default router;
