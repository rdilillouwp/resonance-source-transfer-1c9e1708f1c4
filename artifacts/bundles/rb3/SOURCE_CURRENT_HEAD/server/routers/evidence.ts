import { Router } from "express";
import { z } from "zod";
import { requireAdminToken, logApiError } from "../lib/http/helpers";

const router = Router();

const intakeSchema = z.object({
  sessionId: z.coerce.number().int().positive().optional(),
  runId: z.string().min(1),
  sourceType: z.string().min(1),
  evidenceType: z.string().min(1),
  rawContent: z.string().min(1),
  sourceMetadata: z.unknown().optional(),
  claims: z.unknown().optional(),
});

router.post("/api/evidence/intake", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const parsed = intakeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        message: "Missing required fields: runId, sourceType, evidenceType, rawContent",
        errors: parsed.error.flatten(),
      });
    }
    const { intakeEvidence } = await import("../lib/runtime/ecpe/credibility-engine");
    const evidence = await intakeEvidence(parsed.data as Parameters<typeof intakeEvidence>[0]);
    res.status(201).json(evidence);
  } catch (err) {
    logApiError(req, err, "EVIDENCE");
    res.status(500).json({ message: "Internal server error." });
  }
});

const evidenceIdSchema = z.object({
  evidenceId: z.coerce.number().int().positive(),
});

router.post("/api/evidence/score", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const parsed = evidenceIdSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Missing required field: evidenceId" });
    }
    const { scoreEvidence } = await import("../lib/runtime/ecpe/credibility-engine");
    const report = await scoreEvidence(parsed.data.evidenceId);
    if (!report) {
      return res.status(404).json({ message: "Evidence not found or has no claims" });
    }
    res.json(report);
  } catch (err) {
    logApiError(req, err, "EVIDENCE");
    res.status(500).json({ message: "Internal server error." });
  }
});

router.post("/api/evidence/evaluate", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  try {
    const parsed = evidenceIdSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Missing required field: evidenceId" });
    }
    const { evaluateEvidence } = await import("../lib/runtime/ecpe/credibility-engine");
    const result = await evaluateEvidence(parsed.data.evidenceId);
    res.json(result);
  } catch (err) {
    logApiError(req, err, "EVIDENCE");
    res.status(500).json({ message: "Internal server error." });
  }
});

export default router;
