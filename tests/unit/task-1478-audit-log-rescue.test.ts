import { describe, expect, it } from "vitest";
import { sanitizePublicOutput, containsBlockMarkers } from "../../shared/sanitize-public-output";
import {
  evaluateAuditLogRescueCandidate,
  computeV2PubWithRescue,
} from "../../server/lib/runtime/finalization-gate";

function blockedSection(stepName: string, reason: string): string {
  return (
    "\n\n════════════════════════════════════════\n" +
    stepName + "\n" +
    "════════════════════════════════════════\n\n" +
    "PHASE STATUS: BLOCKED\n" +
    "REASON: " + reason + "\n"
  );
}

function substantivePhase1Output(): string {
  const core =
    "DECISION: Prioritize defining clear project alignment with personal values " +
    "and establish external accountability systems immediately.\n" +
    "PRIMARY RISK: Lack of authentic project alignment causing rapid disengagement. " +
    "— compounding consequences from unresolved inaction\n\n" +
    "This recurring pattern of abandoning projects stems from a mix of persistent " +
    "lack of discipline and unclear alignment between chosen projects and deeper " +
    "personal values. The critical solution is to ensure projects resonate strongly " +
    "with a defined purpose, paired with systems of accountability that reinforce " +
    "consistent action. Confidence in this conclusion is high, rooted in the direct " +
    "acknowledgment of cyclical behavior and the expressed desire for meaningful completion.\n\n" +
    "BOTTOM LINE You must focus on how projects align with your intrinsic goals, " +
    "combined with establishing structured accountability systems to maintain " +
    "commitment. Without clarity on purpose or external mechanisms to prevent " +
    "disengagement, the pattern of early abandonment will persist.\n\n" +
    "WHAT MATTERS MOST\n" +
    "- Clarity of Meaning: Projects need a defined 'why' to emotionally and " +
    "intellectually justify sustained effort.\n" +
    "- Accountability Systems: External markers such as deadlines, social " +
    "commitments, or feedback loops hold you accountable when motivation dips.\n" +
    "- Incremental Goals: Smaller, trackable milestones prevent overwhelm and " +
    "build momentum toward completion.\n" +
    "- Pattern Recognition: Address cycles of excitement followed by discouragement " +
    "to anticipate and counteract abandonment tendencies.\n\n" +
    "WHERE THIS GETS UNSTABLE\n" +
    "This depends on accurately identifying which projects feel meaningful. If the " +
    "sense of purpose is forced or unclear, external accountability may fail, and " +
    "the cycle may repeat.\n\n" +
    "WHEN THE ANSWER CHANGES\n" +
    "Should a more pressing intrinsic factor surface — such as major life constraints " +
    "or revelations about your actual values — projects might need realignment or " +
    "reprioritization. If external accountability mechanisms are misaligned with your " +
    "patterns, their efficacy could diminish.\n";
  return core.repeat(2).slice(0, 3900);
}

describe("sanitizePublicOutput — PHASE STATUS: BLOCKED suppression (Task #1478)", () => {
  it("strips a single BLOCKED section from the tail of an output", () => {
    const good = substantivePhase1Output();
    const blocked = blockedSection(
      "DECISION STABILITY REPORT (Phase 2)",
      "Phase 2 execution failed — Anthropic rejected the request.",
    );
    const raw = good + blocked;
    const result = sanitizePublicOutput(raw);

    expect(result).not.toContain("PHASE STATUS: BLOCKED");
    expect(result).not.toContain("════════════════════════════════════════");
    expect(result.length).toBeGreaterThan(500);
    expect(result).toContain("DECISION: Prioritize");
  });

  it("strips all four cascaded BLOCKED sections matching P14 sid=1307 pattern", () => {
    const good = substantivePhase1Output();
    const blocked =
      blockedSection(
        "DECISION STABILITY REPORT (Phase 2)",
        "Phase 2 execution failed — Anthropic rejected the request.",
      ) +
      blockedSection(
        "ADVERSARIAL PRESSURE SIMULATION (Phase 3)",
        "Phase 2 did not produce required confidenceScore and stabilityVerdict",
      ) +
      blockedSection(
        "DECISION COMMITMENT & ACTION BINDING (Phase 4)",
        "Phase 2 dependency not met",
      ) +
      blockedSection(
        "DECISION MONITORING DASHBOARD (Phase 5)",
        "Phase 4 did not complete successfully",
      );
    const raw = good + blocked;
    const result = sanitizePublicOutput(raw);

    expect(result).not.toContain("PHASE STATUS: BLOCKED");
    expect(result).not.toContain("DECISION STABILITY REPORT");
    expect(result).not.toContain("ADVERSARIAL PRESSURE SIMULATION");
    expect(result).not.toContain("DECISION COMMITMENT");
    expect(result).not.toContain("DECISION MONITORING DASHBOARD");
    expect(result).toContain("DECISION: Prioritize");
    expect(result.length).toBeGreaterThan(500);
  });

  it("is idempotent — running twice produces the same result", () => {
    const raw =
      substantivePhase1Output() +
      blockedSection("DECISION STABILITY REPORT (Phase 2)", "provider error");
    const once = sanitizePublicOutput(raw);
    const twice = sanitizePublicOutput(once);
    expect(twice).toBe(once);
  });

  it("leaves clean output unmodified", () => {
    const clean = substantivePhase1Output();
    const result = sanitizePublicOutput(clean);
    expect(result).toBe(clean.trim());
    expect(result).not.toContain("PHASE STATUS");
  });

  it("still strips BLOCK_* HTML markers alongside BLOCKED sections", () => {
    const raw =
      "<!-- BLOCK_EXECUTIVE_BRIEF -->" +
      substantivePhase1Output() +
      blockedSection("DECISION STABILITY REPORT (Phase 2)", "provider error") +
      "<!-- /BLOCK_EXECUTIVE_BRIEF -->";
    const result = sanitizePublicOutput(raw);

    expect(result).not.toContain("BLOCK_EXECUTIVE_BRIEF");
    expect(result).not.toContain("PHASE STATUS: BLOCKED");
    expect(result).toContain("DECISION: Prioritize");
    expect(containsBlockMarkers(result)).toBe(false);
  });

  it("handles BLOCKED section with indented continuation REASON line", () => {
    const raw =
      substantivePhase1Output() +
      "\n\n════════════════════════════════════════\n" +
      "DECISION STABILITY REPORT (Phase 2)\n" +
      "════════════════════════════════════════\n\n" +
      "PHASE STATUS: BLOCKED\n" +
      "REASON: Phase 2 execution failed — Anthropic rejected the request.\n" +
      "        Check your key and model selection.\n";
    const result = sanitizePublicOutput(raw);
    expect(result).not.toContain("PHASE STATUS: BLOCKED");
    expect(result).not.toContain("Check your key and model selection.");
    expect(result).toContain("DECISION: Prioritize");
  });

  it("returns empty string for null/undefined/empty input", () => {
    expect(sanitizePublicOutput("")).toBe("");
    expect(sanitizePublicOutput(null)).toBe("");
    expect(sanitizePublicOutput(undefined)).toBe("");
  });
});

describe("evaluateAuditLogRescueCandidate — production rescue gate (Task #1478)", () => {
  it("marks a substantive body (≥ 500 chars) as isSubstantive and returns cleaned text", () => {
    const phaseBody = substantivePhase1Output();
    expect(phaseBody.length).toBeGreaterThanOrEqual(500);

    const { rescued, isSubstantive } = evaluateAuditLogRescueCandidate(phaseBody);
    expect(isSubstantive).toBe(true);
    expect(rescued.length).toBeGreaterThanOrEqual(500);
    expect(rescued).toContain("DECISION: Prioritize");
  });

  it("returns isSubstantive=false for a short body below the 500-char threshold", () => {
    const { rescued, isSubstantive } = evaluateAuditLogRescueCandidate("Short body.");
    expect(isSubstantive).toBe(false);
    expect(rescued).toBe("Short body.");
  });

  it("returns isSubstantive=false for null input (no phase_passed logs present)", () => {
    const { rescued, isSubstantive } = evaluateAuditLogRescueCandidate(null);
    expect(isSubstantive).toBe(false);
    expect(rescued).toBe("");
  });

  it("strips BLOCKED sections from body before applying the threshold check", () => {
    const shortWithBlocked =
      "Short." +
      blockedSection("DECISION STABILITY REPORT (Phase 2)", "provider error");
    const { rescued, isSubstantive } = evaluateAuditLogRescueCandidate(shortWithBlocked);
    expect(isSubstantive).toBe(false);
    expect(rescued).not.toContain("PHASE STATUS: BLOCKED");
  });

  it("P14 scenario: 3,900-char Phase 1 body with four cascaded BLOCKED sections is rescued", () => {
    const phase1Body =
      substantivePhase1Output() +
      blockedSection(
        "DECISION STABILITY REPORT (Phase 2)",
        "Phase 2 execution failed — Anthropic rejected the request.",
      ) +
      blockedSection(
        "ADVERSARIAL PRESSURE SIMULATION (Phase 3)",
        "Phase 2 did not produce required confidenceScore and stabilityVerdict",
      ) +
      blockedSection(
        "DECISION COMMITMENT & ACTION BINDING (Phase 4)",
        "Phase 2 dependency not met",
      ) +
      blockedSection(
        "DECISION MONITORING DASHBOARD (Phase 5)",
        "Phase 4 did not complete successfully",
      );

    const { rescued, isSubstantive } = evaluateAuditLogRescueCandidate(phase1Body);
    expect(isSubstantive).toBe(true);
    expect(rescued).not.toContain("PHASE STATUS: BLOCKED");
    expect(rescued.length).toBeGreaterThanOrEqual(500);
    expect(rescued).toContain("DECISION: Prioritize");
  });
});

describe("computeV2PubWithRescue — terminal-classification promotion gate (Task #1478)", () => {
  it("P14 regression: null synth + substantive audit-log body → advisory (not failed)", () => {
    const p14Body =
      substantivePhase1Output() +
      blockedSection(
        "DECISION STABILITY REPORT (Phase 2)",
        "Phase 2 execution failed — Anthropic rejected the request.",
      ) +
      blockedSection("ADVERSARIAL PRESSURE SIMULATION (Phase 3)", "Phase 2 dependency not met") +
      blockedSection("DECISION COMMITMENT & ACTION BINDING (Phase 4)", "Phase 2 dependency not met") +
      blockedSection("DECISION MONITORING DASHBOARD (Phase 5)", "Phase 4 did not complete successfully");

    const { isSubstantive: auditLogRescueIsSubstantive } = evaluateAuditLogRescueCandidate(p14Body);
    expect(auditLogRescueIsSubstantive).toBe(true);

    const result = computeV2PubWithRescue("failed", {
      synthIsSubstantive: false,
      stdIsSubstantive: false,
      pdoOnlySubstantive: false,
      auditLogRescueIsSubstantive,
    });
    expect(result).toBe("advisory");
    expect(result).not.toBe("failed");
  });

  it("null/short audit body (no rescue): stays failed", () => {
    const { isSubstantive } = evaluateAuditLogRescueCandidate(null);
    const result = computeV2PubWithRescue("failed", {
      synthIsSubstantive: false,
      stdIsSubstantive: false,
      pdoOnlySubstantive: false,
      auditLogRescueIsSubstantive: isSubstantive,
    });
    expect(result).toBe("failed");
  });

  it("substantive synth channel (normal path): failed → advisory via synth, not rescue", () => {
    const result = computeV2PubWithRescue("failed", {
      synthIsSubstantive: true,
      stdIsSubstantive: false,
      pdoOnlySubstantive: false,
      auditLogRescueIsSubstantive: false,
    });
    expect(result).toBe("advisory");
  });

  it("certified base state is not affected by rescue logic", () => {
    const result = computeV2PubWithRescue("certified", {
      synthIsSubstantive: false,
      stdIsSubstantive: false,
      pdoOnlySubstantive: false,
      auditLogRescueIsSubstantive: true,
    });
    expect(result).toBe("certified");
  });

  it("withheld base state passes through unchanged", () => {
    const result = computeV2PubWithRescue("withheld", {
      synthIsSubstantive: false,
      stdIsSubstantive: false,
      pdoOnlySubstantive: false,
      auditLogRescueIsSubstantive: true,
    });
    expect(result).toBe("withheld");
  });
});
