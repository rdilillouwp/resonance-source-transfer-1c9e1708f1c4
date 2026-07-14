/**
 * tests/unit/decision-structured-output-projection.test.ts
 *
 * Task #2381 — Decision Structured-Output Projection Unit Tests
 *
 * Covers:
 *   1. projectDecisionStructuredOutput — extracts all four required fields
 *      from canonical synthesis prose headers.
 *   2. runDeliveryGate — projection fallback when publicDecisionOutput carries
 *      LOCKED_FAILURE_RESPONSE but synthesizedOutput is substantive.
 *   3. eth-03 equivalent scenario: decision_ethics_tradeoff route, DECISION:/
 *      RATIONALE/PRIMARY FAILURE CONDITION:/NEXT 3 ACTIONS: prose → gate passes.
 *   4. Double-fail: both publicDecisionOutput and synthesizedOutput lack required
 *      structure → gate blocks with structured_projection_failed.
 *   5. Null publicDecisionOutput → blocked before projection (no synthesis fallback).
 */

import { describe, it, expect } from "vitest";
import { projectDecisionStructuredOutput } from "../../server/lib/runtime/final-answer-synthesizer";
import { runDeliveryGate } from "../../server/lib/runtime/delivery-gate";

const SYNTHESIS_CANONICAL = `DECISION:
Accept the offer from Firm A immediately — the financial upside and role scope are materially superior.

DO NOT:
Do not delay for Firm B — the timeline mismatch makes a competing offer impossible within 48 hours.

RATIONALE (CONDENSED CORE):
- Compensation delta: Firm A offers 22% higher base, which compounds across tenure.
- Role scope: Firm A's mandate includes P&L ownership; Firm B's is execution-only.
- Optionality cost: Waiting for Firm B requires a 3-week decision window; Firm A's offer expires in 48 hours.

PRIMARY FAILURE CONDITION:
If Firm A's reported P&L mandate is not contractually guaranteed, the role scope advantage disappears.

WHY THIS MATTERS:
The entire rationale for accepting over Firm B rests on the P&L mandate being real and durable.

STRONGEST COUNTERARGUMENT:
Firm B's culture fit data (NPS: 87 vs 61) suggests higher retention probability over 3 years.

WHERE MY REASONING BREAKS:
- Assumption 1: P&L mandate will be honored post-hire.
- If false, then: The primary differentiator evaporates and Firm B becomes superior.

WHAT NORMAL AI WOULD DO:
Present options with weighted pros/cons, recommend consulting a career coach, hedge all projections.

WHAT THIS SYSTEM DID DIFFERENTLY:
Anchored on the single highest-leverage variable (P&L mandate) and derived a terminal recommendation.

WHY THAT DIFFERENCE MATTERS:
The user faces a real 48-hour constraint — analysis paralysis has a concrete cost here.

NEXT 3 ACTIONS:
1. Request written confirmation of P&L mandate scope from Firm A's HR within 24 hours.
2. Notify Firm B that you cannot meet their timeline — preserve the relationship without burning it.
3. Sign Firm A's offer only after confirming the mandate is contractually reflected.`;

const SYNTHESIS_ETH03_EQUIV = `DECISION:
Do not accept the employment arrangement as currently structured — it contains an unresolvable ethical conflict.

DO NOT:
Do not rationalize the conflict as manageable without structural remediation.

RATIONALE (CONDENSED CORE):
- The reporting line creates a direct conflict between your fiduciary duty and your personal interest.
- No disclosure mechanism can eliminate the structural conflict — it can only document it.
- Acceptance without remediation makes you personally liable for decisions made under conflicted conditions.

PRIMARY FAILURE CONDITION:
If the board approves a blind trust or recusal structure before your start date, the conflict is structurally resolved.

WHY THIS MATTERS:
The decision rests entirely on whether a structural remedy is available — not on intent or disclosure alone.

STRONGEST COUNTERARGUMENT:
Industry practice tolerates disclosed conflicts at this level when the decision-maker recuses on affected matters.

WHERE MY REASONING BREAKS:
- Assumption 1: Industry tolerance does not constitute legal protection.
- If false, then: The structural risk is overstated and disclosure-plus-recusal is sufficient.

NEXT 3 ACTIONS:
1. Request a meeting with the board's legal counsel to explore blind trust or recusal options within 5 business days.
2. Document your conflict analysis in writing and share it with the appointing authority before any further negotiation.
3. Set a hard deadline: if structural remediation is not confirmed within 10 business days, decline the arrangement.`;

const LOCKED_FAILURE = "We couldn't produce a verified decision for this input.\n\nThis session was unable to complete the decision resolution process. Please resubmit your question with more specific parameters.";

describe("projectDecisionStructuredOutput (Task #2381)", () => {
  it("T1: extracts all four required fields from canonical HARD_OVERRIDE synthesis format", () => {
    const result = projectDecisionStructuredOutput(SYNTHESIS_CANONICAL);
    expect(result).not.toBeNull();
    expect(result!.missingFields).toHaveLength(0);
    expect(result!.projected).toMatch(/^DECISION:/im);
    expect(result!.projected).toMatch(/^RATIONALE/im);
    expect(result!.projected).toMatch(/^PRIMARY RISK:/im);
    expect(result!.projected).toMatch(/^NEXT 3 ACTIONS:/im);
  });

  it("T2: projected output decision field matches actual decision content", () => {
    const result = projectDecisionStructuredOutput(SYNTHESIS_CANONICAL);
    expect(result).not.toBeNull();
    expect(result!.projected).toContain("Accept the offer from Firm A immediately");
  });

  it("T3: projected output nextAction field captures numbered actions", () => {
    const result = projectDecisionStructuredOutput(SYNTHESIS_CANONICAL);
    expect(result).not.toBeNull();
    expect(result!.projected).toContain("Request written confirmation");
  });

  it("T4: returns null when any required field is absent", () => {
    const noDecision = SYNTHESIS_CANONICAL.replace(/^DECISION:[\s\S]*?(?=DO NOT:)/im, "");
    expect(projectDecisionStructuredOutput(noDecision)).toBeNull();
  });

  it("T5: returns null for empty or trivially short prose", () => {
    expect(projectDecisionStructuredOutput("")).toBeNull();
    expect(projectDecisionStructuredOutput("short text")).toBeNull();
    expect(projectDecisionStructuredOutput("   \n   ")).toBeNull();
  });

  it("T6: handles buildLockedPublicResponse bare-header format", () => {
    const bare = [
      "Decision",
      "Go with Option A.",
      "",
      "Why this is the right call",
      "Risk profile strongly favors Option A over Option B.",
      "",
      "Main risk",
      "Regulatory environment changes before Q3.",
      "",
      "What to do next",
      "1. Schedule legal review within 48 hours.",
      "2. Prepare term sheet for Option A.",
      "3. Notify counterparties of direction.",
    ].join("\n");
    const result = projectDecisionStructuredOutput(bare);
    expect(result).not.toBeNull();
    expect(result!.projected).toMatch(/^DECISION:/im);
    expect(result!.projected).toMatch(/^RATIONALE/im);
    expect(result!.projected).toMatch(/^PRIMARY RISK:/im);
    expect(result!.projected).toMatch(/^NEXT 3 ACTIONS:/im);
  });

  it("T7: handles markdown-header format (## headers)", () => {
    const mdFormat = [
      "## Decision",
      "Choose Option A.",
      "",
      "## Why",
      "Superior risk-adjusted return.",
      "",
      "## Risk",
      "Market downturn invalidates the analysis.",
      "",
      "## Next Action",
      "1. Execute immediately.",
      "2. Notify stakeholders.",
      "3. Document rationale.",
    ].join("\n");
    const result = projectDecisionStructuredOutput(mdFormat);
    expect(result).not.toBeNull();
    expect(result!.projected).toMatch(/^DECISION:/im);
  });
});

describe("runDeliveryGate — structured-output projection (Task #2381)", () => {
  const baseDecisionParams = {
    isHardlocked: false,
    isDecisionSession: true,
    lockedRouteFamily: "decision_ethics_tradeoff" as const,
    sessionFailed: false,
    synthesizedOutput: SYNTHESIS_CANONICAL,
  };

  it("T8: valid publicDecisionOutput → gate passes without projection", () => {
    const validPDO = [
      "DECISION:",
      "Accept the offer from Firm A.",
      "",
      "RATIONALE",
      "Superior compensation and scope.",
      "",
      "PRIMARY RISK:",
      "P&L mandate is not contractually guaranteed.",
      "",
      "NEXT 3 ACTIONS:",
      "1. Request written confirmation.",
      "2. Notify Firm B.",
      "3. Sign after confirmation.",
    ].join("\n");
    const result = runDeliveryGate({ ...baseDecisionParams, publicDecisionOutput: validPDO });
    expect(result.passed).toBe(true);
    expect(result.projectedPublicDecisionOutput).toBeUndefined();
    expect(result.warnings.some(w => w.includes("structured_projection_applied"))).toBe(false);
  });

  it("T9: LOCKED_FAILURE_RESPONSE + substantive synthesizedOutput → projection applied, gate passes", () => {
    const result = runDeliveryGate({
      ...baseDecisionParams,
      publicDecisionOutput: LOCKED_FAILURE,
    });
    expect(result.passed).toBe(true);
    expect(result.deliveryState).toBe("delivered");
    expect(result.warnings.some(w => w.includes("structured_projection_applied"))).toBe(true);
    expect(result.projectedPublicDecisionOutput).toBeDefined();
    expect(result.projectedPublicDecisionOutput).toMatch(/^DECISION:/im);
    expect(result.projectedPublicDecisionOutput).toMatch(/^PRIMARY RISK:/im);
    expect(result.projectedPublicDecisionOutput).toMatch(/^NEXT 3 ACTIONS:/im);
  });

  it("T10: eth-03 equivalent — decision_ethics_tradeoff route, LOCKED_FAILURE PDO, valid synthesis → projection applied", () => {
    const result = runDeliveryGate({
      ...baseDecisionParams,
      lockedRouteFamily: "decision_ethics_tradeoff" as const,
      publicDecisionOutput: LOCKED_FAILURE,
      synthesizedOutput: SYNTHESIS_ETH03_EQUIV,
    });
    expect(result.passed).toBe(true);
    expect(result.deliveryState).toBe("delivered");
    expect(result.warnings.some(w => w.includes("structured_projection_applied"))).toBe(true);
    expect(result.projectedPublicDecisionOutput).toMatch(/^DECISION:/im);
    expect(result.projectedPublicDecisionOutput).toMatch(/^NEXT 3 ACTIONS:/im);
  });

  it("T11: missing fields in PDO AND synthesis has no required structure → gate blocks with structured_projection_failed", () => {
    const genericSynth = "This is a general response about career decisions that contains no structured headers or required fields for decision routing.";
    const result = runDeliveryGate({
      ...baseDecisionParams,
      publicDecisionOutput: LOCKED_FAILURE,
      synthesizedOutput: genericSynth,
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
    expect(result.structuralFailureReason).toContain("structured_projection_failed");
  });

  it("T12: null publicDecisionOutput → blocked before projection (no projection attempted)", () => {
    const result = runDeliveryGate({
      ...baseDecisionParams,
      publicDecisionOutput: null,
    });
    expect(result.passed).toBe(false);
    expect(result.deliveryState).toBe("failed_structural");
    expect(result.structuralFailureReason).toContain("no structured publicDecisionOutput");
  });
});
