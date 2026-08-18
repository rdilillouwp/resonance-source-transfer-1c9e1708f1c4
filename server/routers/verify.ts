import { Router, type RequestHandler } from "express";
import { storage } from "../storage";
import { recomputeAndVerifySessionProof } from "../lib/runtime/proof/verify-proof";
import { computeReportStateSnapshotFirst, deriveAnswerQuality } from "../lib/runtime/report-state";
import { logRouteError } from "../lib/logging/route-logger";
import { buildNarrationEntries } from "../lib/runtime/narration-builder";
import { sanitizeNarrationEntries } from "@shared/public-mappings";
import { z } from "zod";
import type { AdaptiveIntelligenceShape } from "@shared/adaptive-intelligence-shape";
import {
  resolveCanonicalPublicDelivery,
  type CanonicalPublicDeliveryResult,
} from "../lib/runtime/canonical-public-delivery";

export const verifyRouter: Router = Router();

const verificationIdSchema = z.string().min(10).max(128);

function getClientIp(req: { headers: Record<string, unknown>; ip?: string }): string {
  const forwarded = req.headers["x-forwarded-for"] as string | undefined;
  return forwarded?.split(",")[0]?.trim() || req.ip || "unknown";
}

export const handlePublicVerification: RequestHandler = async (req, res) => {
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

    if (!matchedSession || matchedSession.isPublic === false) {
      return res.status(404).json({ message: "Certificate not found" });
    }

    // A public verification is itself a delivery attestation. Authorize that
    // attestation through the same immutable publication row and terminal
    // receipt used by answer-bearing public surfaces. Session columns,
    // snapshots and adaptive-intelligence mirrors cannot independently create
    // a certified/advisory claim.
    const activePublication = await storage.getActivePublicationRecord(matchedSession.id);
    const publicDelivery: CanonicalPublicDeliveryResult = resolveCanonicalPublicDelivery(
      matchedSession,
      activePublication,
    );

    if (publicDelivery.kind === "integrity_error") {
      console.error(
        `[PUBLIC-VERIFY] Session ${matchedSession.id}: publication integrity failure (${publicDelivery.reason})`,
      );
      try {
        await storage.createAuditLog({
          sessionId: matchedSession.id,
          action: "public_verify_publication_integrity_error",
          details: {
            reason: publicDelivery.reason,
            publicationState: matchedSession.publicationState ?? null,
          },
        });
      } catch (err: unknown) {
        console.warn(
          "[PUBLIC-VERIFY] failed to persist integrity audit row:",
          err instanceof Error ? err.message : String(err),
        );
      }
      return res.status(409).json({
        verified: false,
        certificationStatus: "unavailable",
        publicationState: null,
        publicationId: null,
        publicationBodySha256: null,
        message: "Verification is unavailable because the publication record could not be validated.",
      });
    }

    // Task #933: master coherence enforcement — withheld sessions must NOT
    // be served via the public verify endpoint. Plain-language body sourced
    // from PUBLICATION_TRUST_COPY (locked, sanitized).
    if (
      publicDelivery.kind === "non_delivery"
      && publicDelivery.reason === "publication_withheld"
    ) {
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
            publicationState: "withheld",
            publicationReasonCode:
              (matchedSession as { publicationReasonCode?: string | null }).publicationReasonCode
              ?? null,
            withholdReason,
          },
        });
      } catch (err: unknown) { console.warn('[VERIFY] non-fatal operation failed:', err instanceof Error ? err.message : String(err)); }
      // Task #940: emit the structured withhold reason and its sanitized
      // user-facing line so the public verify page can render the matching
      // "why we held this back" copy under the badge. The reason value is
      // the canonical WithholdReason enum (no operator words); the line is
      // pre-sanitized at module load via assertNoOperatorLanguage.
      return res.status(403).json({
        message: PUBLICATION_TRUST_COPY.withheld.line,
        badge: PUBLICATION_TRUST_COPY.withheld.badge,
        publicationState: "withheld",
        withholdReason,
        reasonLine: withholdReasonLine(withholdReason),
        nextStep: "You can rephrase or add context and try again.",
      });
    }

    if (publicDelivery.kind !== "deliverable") {
      return res.status(404).json({
        verified: false,
        certificationStatus: "unavailable",
        publicationState: null,
        publicationId: null,
        publicationBodySha256: null,
        message: "Certificate not found",
      });
    }

    const sessionId = matchedSession.id;
    const phaseExecutions = await storage.getPhaseExecutions(sessionId);
    // "degraded" phases executed with a sub-process failure (e.g. ECRE timeout).
    // They count toward completion just like "passed" for coverage purposes.
    const passedPhases = phaseExecutions.filter((pe) => pe.status === "passed" || pe.status === "degraded");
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
      (matchedSession.adaptiveIntelligence as AdaptiveIntelligenceShape | null) || null;

    const certTerminalSnapshot = (await storage
      .getTerminalTruthSnapshot(matchedSession.id)
      .catch(() => null)) as Record<string, unknown> | null;
    // Task #2233: attest the locked snapshot's integrity score when present
    // instead of re-deriving live state on every public request. The live
    // recomputation remains only as a fallback for pre-snapshot sessions.
    const snapshotIntegrityScore =
      certTerminalSnapshot && typeof certTerminalSnapshot.integrityScore === "number"
        ? (certTerminalSnapshot.integrityScore as number)
        : null;
    const attestedIntegrityScore = snapshotIntegrityScore ?? integrityScore;

    const certAnswerQuality = deriveAnswerQuality(matchedAi as unknown as Record<string, unknown>, attestedIntegrityScore);
    const qualityGatePassed = certAnswerQuality === "pass";

    const certReportState = computeReportStateSnapshotFirst(
      certTerminalSnapshot,
      matchedSession.status,
      matchedSession.finalStatus || null,
      matchedSession.outputStatus || null,
      attestedIntegrityScore,
      matchedAi as unknown as Record<string, unknown>,
      (matchedSession.snapshotStatus as string | null) || null,
    );

    // Task #2233 (WS0 step 1): independent server-side proof re-check. The
    // certificate badge must be backed by an actual recomputation of the
    // stored proof chain — never by session.status alone. Fails closed:
    // missing hashes / versions / rows ⇒ valid=false (never fabricates).
    // Legacy sessions without stored step hashes still return 200 with
    // proofRecheck.valid=false and certificationStatus "needs_review" so
    // old shared links keep resolving.
    const proofRecheck = await recomputeAndVerifySessionProof(matchedSession.id).catch(
      (recheckErr: unknown) => {
        console.error(
          `[PUBLIC-VERIFY] Proof re-check failed for session ${matchedSession.id}:`,
          recheckErr instanceof Error ? recheckErr.message : String(recheckErr),
        );
        return null;
      },
    );
    const proofRecheckValid = proofRecheck?.valid === true;

    const proofSummary = {
      phasesVerified: completedCount,
      totalPhases: routePhaseCount,
      // BUG-09: Internal phase IDs (phase_1, phase_2, …) must not be exposed
      // on the public /verify endpoint. Map to generic "Step N" labels instead.
      phases: sessionPhaseRoute.map((phaseId: string, index: number) => {
        const exec = phaseExecutions.find((pe) => pe.phaseId === phaseId);
        return {
          step: `Step ${index + 1}`,
          status: exec ? (exec.status === "passed" ? "pass" : exec.status === "degraded" ? "partial" : "fail") : "skip",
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

    // Task #2233: the public payload deliberately omits the internal numeric
    // sessionId (round 25) and exposes only the minimal re-check fields —
    // valid / stepCount / failedAtStep. Root hashes and internal reason
    // strings stay off the public surface.
    return res.json({
      verified: true,
      status: matchedSession.status,
      certificationStatus:
        publicDelivery.publicationState === "certified"
          && certReportState.certificationStatus === "certified"
          && proofRecheckValid
          ? "certified"
          : "needs_review",
      publicationState: publicDelivery.publicationState,
      publicationId: publicDelivery.publicationId,
      publicationBodySha256: publicDelivery.bodySha256,
      proofRecheck: {
        valid: proofRecheckValid,
        stepCount: proofRecheck?.stepCount ?? 0,
        failedAtStep: proofRecheck?.failedAtStep ?? null,
      },
      integrityScore: attestedIntegrityScore,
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
};

verifyRouter.get("/verify/:verificationId", handlePublicVerification);
