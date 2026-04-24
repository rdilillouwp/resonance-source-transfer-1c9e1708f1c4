// terminal-writer-uniqueness-allow-file: Task #1058 — verify router emits
// response-shape fields with `publicationState` / `publicationReasonCode` for
// the public verification endpoint; it does NOT persist terminal columns.
import { Router } from "express";
import { storage } from "../storage";
import { computeReportStateSnapshotFirst, deriveAnswerQuality } from "../lib/runtime/report-state";
import { logRouteError } from "../lib/logging/route-logger";
import { buildNarrationEntries } from "../lib/runtime/narration-builder";
import { sanitizeNarrationEntries } from "@shared/public-mappings";
import { z } from "zod";

export const verifyRouter: Router = Router();

const verificationIdSchema = z.string().min(10).max(128);

function getClientIp(req: { headers: Record<string, unknown>; ip?: string }): string {
  const forwarded = req.headers["x-forwarded-for"] as string | undefined;
  return forwarded?.split(",")[0]?.trim() || req.ip || "unknown";
}

verifyRouter.get("/verify/:verificationId", async (req, res) => {
  try {
    const vIp = getClientIp(req);
    const vRl = await storage.checkAndIncrementRateLimit(`pub-verify:${vIp}`, 15, 60_000);
    if (!vRl.allowed) {
      return res.status(429).json({ message: "Too many requests. Please wait before trying again." });
    }

    const parsed = verificationIdSchema.safeParse(req.params.verificationId);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid verification ID" });
    }
    const verificationId = parsed.data;

    const matchedSession = await storage.getSessionByVerificationId(verificationId);

    if (
      !matchedSession ||
      (matchedSession.status !== "completed" && matchedSession.status !== "completed_with_errors")
    ) {
      return res.status(404).json({ message: "Certificate not found" });
    }

    // Task #933: master coherence enforcement — withheld sessions must NOT
    // be served via the public verify endpoint. Plain-language body sourced
    // from PUBLICATION_TRUST_COPY (locked, sanitized).
    const matchedAiForGate =
      (matchedSession.adaptiveIntelligence as Record<string, unknown> | null) || {};
    const verifyPublicationState =
      (matchedSession as { publicationState?: string | null }).publicationState
      ?? (typeof matchedAiForGate.publicationState === "string"
        ? (matchedAiForGate.publicationState as string)
        : null);
    if (verifyPublicationState === "withheld") {
      // Task #933: public body carries ONLY plain-language user copy from
      // PUBLICATION_TRUST_COPY. Internal reason codes are emitted to the
      // audit log (operator-only) and never leak to the verify response.
      const { PUBLICATION_TRUST_COPY, withholdReasonLine } = await import("@shared/publication-contract");
      const withholdReason =
        (matchedSession as { withholdReason?: string | null }).withholdReason ?? null;
      try {
        await storage.createAuditLog({
          sessionId: matchedSession.id,
          action: "public_verify_withheld",
          details: {
            // terminal-write-allow: task-1058 /verify response builder — builds API response payload from existing column data
            publicationState: "withheld",
            // terminal-write-allow: task-1058 /verify response builder — builds API response payload from existing column data
            publicationReasonCode:
              (matchedSession as { publicationReasonCode?: string | null }).publicationReasonCode
              ?? null,
            withholdReason,
          },
        });
      } catch { /* non-fatal */ }
      // Task #940: emit the structured withhold reason and its sanitized
      // user-facing line so the public verify page can render the matching
      // "why we held this back" copy under the badge. The reason value is
      // the canonical WithholdReason enum (no operator words); the line is
      // pre-sanitized at module load via assertNoOperatorLanguage.
      return res.status(403).json({
        message: PUBLICATION_TRUST_COPY.withheld.line,
        badge: PUBLICATION_TRUST_COPY.withheld.badge,
        // terminal-write-allow: task-1058 /verify response builder — builds API response payload from existing column data
        publicationState: "withheld",
        withholdReason,
        reasonLine: withholdReasonLine(withholdReason),
        nextStep: "You can rephrase or add context and try again.",
      });
    }

    const sessionId = matchedSession.id;
    const phaseExecutions = await storage.getPhaseExecutions(sessionId);
    const passedPhases = phaseExecutions.filter((pe) => pe.status === "passed");
    const session = await storage.getSession(sessionId);
    const sessionPhaseRoute = session?.phaseRoute || [];
    const totalRetries = phaseExecutions.reduce((sum, pe) => sum + pe.retries, 0);
    const totalExternalConstraintRetries = phaseExecutions.reduce(
      (sum, pe) => sum + (pe.externalConstraintRetries ?? 0),
      0,
    );
    const totalInfrastructureRetries = phaseExecutions.reduce(
      (sum, pe) => sum + (pe.infrastructureRetries ?? 0),
      0,
    );
    const routePhaseCount = sessionPhaseRoute.length;
    const completedCount = passedPhases.length;

    const totalPhases = routePhaseCount > 0 ? routePhaseCount : 1;
    const completionRatio = totalPhases > 0 ? completedCount / totalPhases : 0;
    const baseScore = Math.round(completionRatio * 100);
    const penalizedRetries = Math.max(
      0,
      totalRetries - totalExternalConstraintRetries - totalInfrastructureRetries,
    );
    let retryPenalty = 0;
    if (penalizedRetries <= 0) retryPenalty = 0;
    else if (penalizedRetries === 1) retryPenalty = 6;
    else if (penalizedRetries === 2) retryPenalty = 12;
    else if (penalizedRetries <= 4) retryPenalty = 20;
    else retryPenalty = Math.min(30, penalizedRetries * 4);
    const integrityScore = Math.max(0, baseScore - retryPenalty);

    const matchedAi =
      (matchedSession.adaptiveIntelligence as Record<string, unknown> | null) || null;
    const certAnswerQuality = deriveAnswerQuality(matchedAi, integrityScore);
    const qualityGatePassed = certAnswerQuality === "pass";

    const certTerminalSnapshot = (await storage
      .getTerminalTruthSnapshot(matchedSession.id)
      .catch(() => null)) as Record<string, unknown> | null;
    const certReportState = computeReportStateSnapshotFirst(
      certTerminalSnapshot,
      matchedSession.status,
      matchedSession.finalStatus || null,
      matchedSession.outputStatus || null,
      integrityScore,
      matchedAi,
      (matchedSession.snapshotStatus as string | null) || null,
    );

    const proofSummary = {
      phasesVerified: completedCount,
      totalPhases: routePhaseCount,
      phases: sessionPhaseRoute.map((phaseId: string) => {
        const exec = phaseExecutions.find((pe) => pe.phaseId === phaseId);
        return {
          phaseId,
          status: exec ? (exec.status === "passed" ? "pass" : "fail") : "skip",
        };
      }),
    };

    // Public narration: prefer the certificate's hashed copy when available;
    // fall back to recomputing from session state.
    let verifyNarration: unknown[] = [];
    try {
      const verifyCert = await storage.getDecisionCertificateBySession(matchedSession.id);
      if (verifyCert?.publicNarration) {
        verifyNarration = verifyCert.publicNarration as unknown[];
      } else {
        const verifyLogs = await storage.getAuditLogs(matchedSession.id);
        verifyNarration = sanitizeNarrationEntries(
          buildNarrationEntries(matchedSession, verifyLogs, { admin: false }),
          matchedSession.routeProfile,
        );
      }
    } catch (narrErr) {
      console.warn(`[PUBLIC-VERIFY] Narration build failed for session ${matchedSession.id}:`, narrErr);
    }

    return res.json({
      verified: true,
      sessionId: matchedSession.id,
      status: matchedSession.status,
      // terminal-write-allow: task-1058 /verify response builder — builds API response payload from existing column data
      certificationStatus:
        certReportState.certificationStatus === "certified" ? "certified" : "needs_review",
      integrityScore,
      qualityGatePassed,
      provider: matchedSession.provider.toUpperCase(),
      routeProfile: matchedSession.routeProfile || "full",
      createdAt: matchedSession.createdAt.toISOString(),
      proofChainSummary: proofSummary,
      narration: verifyNarration,
    });
  } catch (err) {
    logRouteError(req, err, "PUBLIC-VERIFY");
    return res.status(500).json({ message: "Internal server error." });
  }
});
