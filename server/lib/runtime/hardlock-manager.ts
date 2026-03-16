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
  executionMode?: ExecutionMode
): Promise<HardlockResult | ReviewableGateResult> {
  const mode = executionMode || "user";

  if (mode === "admin") {
    const requiredPerm = classifyHardlockBreachType(breachType);
    if (hasPermission(mode, requiredPerm)) {
      const session = await storage.getSession(sessionId);
      if (session) {
        await storage.updateSessionStatus(sessionId, "hardlocked_reviewable", session.currentPhaseIndex);
      }

      await logHardlock(sessionId, phaseId, reason, breachType, prompt);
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
  }

  await logHardlock(sessionId, phaseId, reason, breachType, prompt);

  return {
    triggered: true,
    reason,
    breachType,
    sessionId,
    phaseId,
    status: "terminal",
  };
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

export function checkHardlockConditions(
  output: string,
  phaseId: string,
  validatorResults: import("./validators").ValidationResult
): { shouldHardlock: boolean; reason: string; breachType: string } {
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

    return { shouldHardlock: true, reason: reason || "Hardlock condition triggered", breachType };
  }

  return { shouldHardlock: false, reason: "", breachType: "" };
}
