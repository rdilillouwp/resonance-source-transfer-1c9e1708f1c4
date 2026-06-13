import { storage } from "../../storage";
import { legacyWriteSessionStatusColumns } from "./terminal-outcome/legacy-fallback";
import { logHardlock, logSessionEvent } from "./audit-logger";
import { createHash } from "crypto";
import {
  isTerminalOutcomeV2Enabled,
  persistTerminalOutcome,
  buildFailureEnvelopeOutcome,
} from "./terminal-outcome";

export interface HardlockResult {
  triggered: true;
  reason: string;
  breachType: string;
  sessionId: number;
  phaseId: string;
  status: "terminal";
}

export async function triggerHardlock(
  sessionId: number,
  phaseId: string,
  reason: string,
  breachType: string,
  prompt?: string,
  failingRules?: HardlockRuleDetail[]
): Promise<HardlockResult> {
  const session = await storage.getSession(sessionId);
  if (session) {
    // ─── V2 BYPASS (Task #1048) ───────────────────────────────────────
    // Under TERMINAL_OUTCOME_V2, hardlock terminal truth is written via
    // the single V2 chokepoint with a public-safe failure envelope. The
    // legacy direct status write is skipped to prevent dual writers.
    if (isTerminalOutcomeV2Enabled()) {
      // V2: chokepoint is sole writer; do not fall back to legacy updateSessionStatus on failure — throw.
      const envelope = buildFailureEnvelopeOutcome({
        sessionId,
        errorMessage: reason || "hardlock_triggered",
        errorClass: `Hardlock:${breachType}`,
      });
      await persistTerminalOutcome(storage, envelope);
    } else {
      // persistTerminalOutcome call above and never reaches here.
      await legacyWriteSessionStatusColumns(sessionId, "hardlocked", session.currentPhaseIndex);
    }
    await restoreTokenUsage(session);
  }

  await logHardlock(sessionId, phaseId, reason, breachType, prompt, failingRules);

  return {
    triggered: true,
    reason,
    breachType,
    sessionId,
    phaseId,
    status: "terminal",
  };
}

async function restoreTokenUsage(session: { id: number; inviteCodeId: number | null; userSessionId: number | null }): Promise<void> {
  try {
    const existingLogs = await storage.getAuditLogs(session.id);
    const alreadyRestored = existingLogs.some(l => l.action === "token_restored");
    if (alreadyRestored) return;

    let inviteDecremented = false;
    let tokenUnmarked = false;

    if (session.userSessionId) {
      const userSession = await storage.getUserSessionById(session.userSessionId);
      if (userSession && userSession.hasRun) {
        tokenUnmarked = await storage.tryUnmarkSessionTokenUsed(userSession.sessionToken);
        if (tokenUnmarked && session.inviteCodeId) {
          inviteDecremented = await storage.decrementInviteCodeUseCount(session.inviteCodeId);
        }
      }
    }

    if (inviteDecremented || tokenUnmarked) {
      await logSessionEvent(session.id, "token_restored", {
        inviteCodeId: session.inviteCodeId,
        userSessionId: session.userSessionId,
        inviteDecremented,
        tokenUnmarked,
        reason: "hardlock_triggered",
        timestamp: new Date().toISOString(),
      });
    } else {
      await logSessionEvent(session.id, "token_restore_skipped", {
        inviteCodeId: session.inviteCodeId,
        userSessionId: session.userSessionId,
        reason: "token_not_marked_used",
        timestamp: new Date().toISOString(),
      });
    }
  } catch (err) {
    console.error(`[hardlock-manager] Failed to restore token usage for session ${session.id}:`, err);
  }
}

export async function overrideHardlock(
  sessionId: number,
  justification: string,
  overrideBy: string
): Promise<{ success: boolean; message: string }> {
  const session = await storage.getSession(sessionId);
  if (!session) {
    return { success: false, message: "Session not found" };
  }

  if (session.status !== "hardlocked" && session.status !== "hardlocked_reviewable") {
    return { success: false, message: `Session is not in a hardlocked state (current: ${session.status})` };
  }

  const overrideHash = createHash("sha256")
    .update(`${sessionId}:${justification}:${overrideBy}:${Date.now()}`)
    .digest("hex");

  // Audit log must succeed before the status update — ensures the override is
  // always traceable even if the process crashes between the two writes.
  try {
    await logSessionEvent(sessionId, "hardlock_override", {
      sessionId,
      justification,
      overrideBy,
      overrideHash,
      previousStatus: session.status,
      timestamp: new Date().toISOString(),
      severity: "AUDIT_CRITICAL",
    });
  } catch (auditErr) {
    console.error(`[HARDLOCK] Audit log failed for override of session ${sessionId}:`, auditErr);
    return { success: false, message: `Override aborted: audit log write failed — session remains hardlocked` };
  }

  await storage.updateSessionStatus(sessionId, "in_progress", session.currentPhaseIndex);

  return {
    success: true,
    message: `Hardlock override authorized. Session ${sessionId} resumed from phase ${session.currentPhaseIndex}. Override hash: ${overrideHash}`,
  };
}

export interface HardlockRuleDetail {
  ruleId: string;
  ruleName: string;
  evidence?: string;
  severity: string;
  message?: string;
}

export function checkHardlockConditions(
  output: string,
  phaseId: string,
  validatorResults: import("./validators").ValidationResult
): { shouldHardlock: boolean; reason: string; breachType: string; failingRules: HardlockRuleDetail[] } {
  if (validatorResults.hardlocked) {
    const hardlockedRules = validatorResults.rules.filter(r => !r.passed && r.severity === "hardlock");
    const reason = hardlockedRules.map(r => r.message).join("; ");
    const breachType = hardlockedRules[0]?.ruleId === "no_symbolic_validator"
      ? "SYMBOLIC_CONTAMINATION"
      : hardlockedRules[0]?.ruleId === "forbidden_pattern_validator"
        ? "SECTION_0_VIOLATION"
        : hardlockedRules[0]?.ruleId === "legal_safety_validator"
          ? "LEGAL_SAFETY_FAILURE"
          : "HARDLOCK_CONDITION_MET";

    const failingRules: HardlockRuleDetail[] = hardlockedRules.map(r => ({
      ruleId: r.ruleId,
      ruleName: r.ruleName,
      evidence: r.evidence,
      severity: r.severity,
      message: r.message,
    }));

    return { shouldHardlock: true, reason: reason || "Hardlock condition triggered", breachType, failingRules };
  }

  return { shouldHardlock: false, reason: "", breachType: "", failingRules: [] };
}
