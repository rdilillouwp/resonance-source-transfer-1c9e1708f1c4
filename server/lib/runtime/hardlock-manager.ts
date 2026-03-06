import { storage } from "../../storage";
import { logHardlock } from "./audit-logger";

export interface HardlockResult {
  triggered: true;
  reason: string;
  breachType: string;
  sessionId: number;
  phaseId: string;
}

export async function triggerHardlock(
  sessionId: number,
  phaseId: string,
  reason: string,
  breachType: string,
  prompt?: string
): Promise<HardlockResult> {
  // Update session status to hardlocked
  const session = await storage.getSession(sessionId);
  if (session) {
    await storage.updateSessionStatus(sessionId, "hardlocked", session.currentPhaseIndex);
  }

  // Log hardlock event
  await logHardlock(sessionId, phaseId, reason, breachType, prompt);

  return {
    triggered: true,
    reason,
    breachType,
    sessionId,
    phaseId,
  };
}

export function checkHardlockConditions(
  output: string,
  phaseId: string,
  validatorResults: import("./validators").ValidationResult
): { shouldHardlock: boolean; reason: string; breachType: string } {
  // Check if validators detected a hardlock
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
