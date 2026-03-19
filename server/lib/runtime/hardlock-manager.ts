import { storage } from "../../storage";
import { logHardlock, logSessionEvent } from "./audit-logger";
import { hasPermission, classifyHardlockBreachType, type ExecutionMode } from "./permission-matrix";
import { createHash } from "crypto";

export interface HardlockResult {
  triggered: true;
  reason: string;
  breachType: string;
  sessionId: number;
  phaseId: string;
  status: "terminal" | "reviewable_gate";
}

export interface ReviewableGateResult {
  triggered: true;
  reason: string;
  breachType: string;
  sessionId: number;
  phaseId: string;
  status: "reviewable_gate";
  requiredPermission: string;
}

export async function triggerHardlock(
  sessionId: number,
  phaseId: string,
  reason: string,
  breachType: string,
  prompt?: string,
  executionMode?: ExecutionMode,
  failingRules?: HardlockRuleDetail[]
): Promise<HardlockResult | ReviewableGateResult> {
  const mode = executionMode || "user";

  if (mode === "admin") {
    const requiredPerm = classifyHardlockBreachType(breachType);
    if (hasPermission(mode, requiredPerm)) {
      const session = await storage.getSession(sessionId);
      if (session) {
        await storage.updateSessionStatus(sessionId, "hardlocked_reviewable", session.currentPhaseIndex);
        await restoreTokenUsage(session);
      }

      await logHardlock(sessionId, phaseId, reason, breachType, prompt, failingRules);
      await logSessionEvent(sessionId, "reviewable_gate_triggered", {
        phaseId,
        breachType,
        reason,
        executionMode: mode,
        requiredPermission: requiredPerm,
        timestamp: new Date().toISOString(),
      });

      return {
        triggered: true,
        reason,
        breachType,
        sessionId,
        phaseId,
        status: "reviewable_gate",
        requiredPermission: requiredPerm,
      };
    }
  }

  const session = await storage.getSession(sessionId);
  if (session) {
    await storage.updateSessionStatus(sessionId, "hardlocked", session.currentPhaseIndex);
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

  if (session.status !== "hardlocked_reviewable") {
    return { success: false, message: session.status === "hardlocked" 
      ? "Session is terminally hardlocked (user mode). Override is not permitted for terminal hardlocks."
      : `Session is not in a reviewable gate state (current: ${session.status})` };
  }

  const overrideHash = createHash("sha256")
    .update(`${sessionId}:${justification}:${overrideBy}:${Date.now()}`)
    .digest("hex");

  await logSessionEvent(sessionId, "hardlock_override", {
    sessionId,
    justification,
    overrideBy,
    overrideHash,
    previousStatus: session.status,
    timestamp: new Date().toISOString(),
    severity: "AUDIT_CRITICAL",
  });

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
