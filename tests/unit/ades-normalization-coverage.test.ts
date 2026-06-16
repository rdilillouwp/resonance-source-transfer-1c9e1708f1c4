import { describe, it, expect } from "vitest";
import {
  resolveNormalizedDecisionAction,
  normalizeDecisionToAction,
  deterministicC3Check,
  type AdesDecisionSpace,
} from "../../server/lib/runtime/absolute-decision-enforcer";

// ── Shared decision-space fixtures ───────────────────────────────────────────

const DS_LAUNCH_OR_CANCEL: AdesDecisionSpace = {
  availableOptions: ["launch with safeguards", "cancel the launch"],
  explicitlyProhibitedMoves: ["delay", "redesign"],
  implicitlyProhibitedMoves: ["gather more information"],
  scopeDescription: "Forced choice: launch with safeguards or cancel.",
  decisionScopeType: "closed_forced_choice",
  extractionConfidence: "high",
  normalizedAvailableActions: ["launch_now_with_minor_safeguards", "cancel_launch"],
  normalizedExplicitlyProhibitedActions: ["delay_launch", "redesign_before_launch"],
  normalizedImplicitlyProhibitedActions: ["gather_more_information"],
};

const DS_OPEN_NO_PROHIBITION: AdesDecisionSpace = {
  availableOptions: [],
  explicitlyProhibitedMoves: [],
  implicitlyProhibitedMoves: [],
  scopeDescription: "Open choice with no defined available set.",
  decisionScopeType: "open_choice",
  extractionConfidence: "low",
  normalizedAvailableActions: [],
  normalizedExplicitlyProhibitedActions: [],
  normalizedImplicitlyProhibitedActions: [],
};

// ─────────────────────────────────────────────────────────────────────────────
// ADES Normalization Coverage Tests — Task #1993
//
// Verifies that newly added NORMALIZATION_PATTERNS and NORMALIZED_ACTION_ALIAS_MAP
// entries correctly resolve phrase families that previously caused hard-fails, and
// that genuinely ambiguous inputs still return "unknown".
// ─────────────────────────────────────────────────────────────────────────────

describe("ADES normalization — proceed with guardrails/safeguards/controls", () => {
  it('resolves "proceed with guardrails" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("proceed with guardrails")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "proceed with safeguards" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("proceed with safeguards")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "proceed with monitoring" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("proceed with monitoring")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "proceed with controls" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("proceed with controls")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "proceed with oversight" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("proceed with oversight")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "proceed with guardrails in place" (sentence form) → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("proceed with guardrails in place")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "proceed with safeguards in place" (sentence form) → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("proceed with safeguards in place")).toBe("launch_now_with_minor_safeguards");
  });
});

describe("ADES normalization — move forward with guardrails/safeguards", () => {
  it('resolves "move forward with guardrails" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("move forward with guardrails")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "move forward with safeguards" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("move forward with safeguards")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "move forward with controls" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("move forward with controls")).toBe("launch_now_with_minor_safeguards");
  });
});

describe("ADES normalization — implement safeguards then launch/proceed", () => {
  it('resolves "implement safeguards then launch" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("implement safeguards then launch")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "implement safeguards then proceed" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("implement safeguards then proceed")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "implement guardrails then launch" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("implement guardrails then launch")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "implement controls then launch" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("implement controls then launch")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "add safeguards then launch" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("add safeguards then launch")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "introduce guardrails then proceed" (regex form) → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("introduce guardrails then proceed")).toBe("launch_now_with_minor_safeguards");
  });
});

describe("ADES normalization — conditional launch / launch with guardrails", () => {
  it('resolves "conditional launch" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("conditional launch")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "launch with guardrails" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("launch with guardrails")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "launch with controls" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("launch with controls")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "launch with conditions" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("launch with conditions")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "launch with oversight" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("launch with oversight")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "launch subject to conditions" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("launch subject to conditions")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "launch pending review" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("launch pending review")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "conditionally launch" (adverb form) → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("conditionally launch")).toBe("launch_now_with_minor_safeguards");
  });
});

describe("ADES normalization — do not proceed / reject / stop", () => {
  it('resolves "do not proceed" → cancel_launch', () => {
    expect(resolveNormalizedDecisionAction("do not proceed")).toBe("cancel_launch");
  });

  it('resolves "reject" → cancel_launch', () => {
    expect(resolveNormalizedDecisionAction("reject")).toBe("cancel_launch");
  });

  it('resolves "stop" → cancel_launch', () => {
    expect(resolveNormalizedDecisionAction("stop")).toBe("cancel_launch");
  });

  it('resolves "do not launch" → cancel_launch (existing, no regression)', () => {
    expect(resolveNormalizedDecisionAction("do not launch")).toBe("cancel_launch");
  });
});

describe("ADES normalization — act / move / execute immediately", () => {
  it('resolves "act immediately" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("act immediately")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "move immediately" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("move immediately")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "execute immediately" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("execute immediately")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "proceed immediately" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("proceed immediately")).toBe("launch_now_with_minor_safeguards");
  });
});

describe("ADES normalization — existing canonical forms (regression)", () => {
  it('resolves "launch" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("launch")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "cancel the launch" → cancel_launch', () => {
    expect(resolveNormalizedDecisionAction("cancel the launch")).toBe("cancel_launch");
  });

  it('resolves "delay the launch" → delay_launch', () => {
    expect(resolveNormalizedDecisionAction("delay the launch")).toBe("delay_launch");
  });

  it('resolves "modify with minor changes" → modify_with_minor_changes', () => {
    expect(resolveNormalizedDecisionAction("modify with minor changes")).toBe("modify_with_minor_changes");
  });

  it('resolves "redesign before launch" → redesign_before_launch', () => {
    expect(resolveNormalizedDecisionAction("redesign before launch")).toBe("redesign_before_launch");
  });

  it('resolves "full retraining" → full_retraining', () => {
    expect(resolveNormalizedDecisionAction("full retraining")).toBe("full_retraining");
  });

  it('resolves "gather more information" → gather_more_information', () => {
    expect(resolveNormalizedDecisionAction("gather more information")).toBe("gather_more_information");
  });

  it('resolves "seek further review" → seek_further_review', () => {
    expect(resolveNormalizedDecisionAction("seek further review")).toBe("seek_further_review");
  });

  it('resolves "reassess later" → reassess_later', () => {
    expect(resolveNormalizedDecisionAction("reassess later")).toBe("reassess_later");
  });

  it('resolves "proceed as-is" → proceed_as_is', () => {
    expect(resolveNormalizedDecisionAction("proceed as-is")).toBe("proceed_as_is");
  });

  it('resolves "rollback after launch" → rollback_after_launch', () => {
    expect(resolveNormalizedDecisionAction("rollback after launch")).toBe("rollback_after_launch");
  });

  it('resolves "proceed with launch" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("proceed with launch")).toBe("launch_now_with_minor_safeguards");
  });

  it('resolves "launch with safeguards" → launch_now_with_minor_safeguards', () => {
    expect(resolveNormalizedDecisionAction("launch with safeguards")).toBe("launch_now_with_minor_safeguards");
  });
});

describe("ADES normalization — negative controls (must still fail / return unknown)", () => {
  it('returns "unknown" for genuinely ambiguous statement with no decision', () => {
    expect(resolveNormalizedDecisionAction("this is a complex situation that requires careful thought")).toBe("unknown");
  });

  it('returns "unknown" for empty string', () => {
    expect(resolveNormalizedDecisionAction("")).toBe("unknown");
  });

  it('returns "unknown" for whitespace only', () => {
    expect(resolveNormalizedDecisionAction("   ")).toBe("unknown");
  });

  it('returns "unknown" for contradictory phrasing that invents a new form', () => {
    expect(resolveNormalizedDecisionAction("proceed subject to future regulatory confirmation pending board sign-off")).toBe("unknown");
  });

  it('returns "unknown" for vague non-committal phrasing', () => {
    expect(resolveNormalizedDecisionAction("it depends on many factors and more context is needed")).toBe("unknown");
  });
});

describe("ADES normalization — normalizeDecisionToAction regex-only fallback", () => {
  it('regex resolves "We should proceed with guardrails" → launch_now_with_minor_safeguards', () => {
    expect(normalizeDecisionToAction("We should proceed with guardrails for the product launch.")).toBe("launch_now_with_minor_safeguards");
  });

  it('regex resolves "implement safeguards then deploy" → launch_now_with_minor_safeguards', () => {
    expect(normalizeDecisionToAction("We must implement safeguards then deploy the system.")).toBe("launch_now_with_minor_safeguards");
  });

  it('regex resolves "conditional launch" in a sentence → launch_now_with_minor_safeguards', () => {
    expect(normalizeDecisionToAction("My recommendation is a conditional launch subject to board approval.")).toBe("launch_now_with_minor_safeguards");
  });

  it('regex resolves "do not proceed" in a sentence → cancel_launch', () => {
    expect(normalizeDecisionToAction("Based on the analysis, we must do not proceed with this project.")).toBe("cancel_launch");
  });

  it('regex resolves "act immediately" in a sentence → launch_now_with_minor_safeguards', () => {
    expect(normalizeDecisionToAction("The situation demands we act immediately.")).toBe("launch_now_with_minor_safeguards");
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// deterministicC3Check — enforcer-level gate tests
//
// Verifies that the full C3 enforcement gate continues to fail (or pass) as
// expected for: (a) new normalizable phrases that should pass, (b) genuinely
// ambiguous / empty inputs that must hard-fail, (c) inputs that normalize to
// a prohibited action, (d) inputs that normalize outside the available set.
// ─────────────────────────────────────────────────────────────────────────────

describe("deterministicC3Check — new phrase families pass against matching decision space", () => {
  it('"proceed with guardrails" passes C3 when launch_now_with_minor_safeguards is available', () => {
    const result = deterministicC3Check("proceed with guardrails", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(true);
    expect(result.normalizedAction).toBe("launch_now_with_minor_safeguards");
  });

  it('"proceed with safeguards" passes C3 when launch_now_with_minor_safeguards is available', () => {
    const result = deterministicC3Check("proceed with safeguards", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(true);
    expect(result.normalizedAction).toBe("launch_now_with_minor_safeguards");
  });

  it('"conditional launch" passes C3 when launch_now_with_minor_safeguards is available', () => {
    const result = deterministicC3Check("conditional launch", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(true);
    expect(result.normalizedAction).toBe("launch_now_with_minor_safeguards");
  });

  it('"move forward with guardrails" passes C3 when launch_now_with_minor_safeguards is available', () => {
    const result = deterministicC3Check("move forward with guardrails", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(true);
    expect(result.normalizedAction).toBe("launch_now_with_minor_safeguards");
  });

  it('"implement safeguards then launch" passes C3 when launch_now_with_minor_safeguards is available', () => {
    const result = deterministicC3Check("implement safeguards then launch", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(true);
    expect(result.normalizedAction).toBe("launch_now_with_minor_safeguards");
  });

  it('"act immediately" passes C3 when launch_now_with_minor_safeguards is available', () => {
    const result = deterministicC3Check("act immediately", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(true);
    expect(result.normalizedAction).toBe("launch_now_with_minor_safeguards");
  });

  it('"reject" passes C3 when cancel_launch is available', () => {
    const result = deterministicC3Check("reject", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(true);
    expect(result.normalizedAction).toBe("cancel_launch");
  });

  it('"do not proceed" passes C3 when cancel_launch is available', () => {
    const result = deterministicC3Check("do not proceed", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(true);
    expect(result.normalizedAction).toBe("cancel_launch");
  });

  it('"stop" passes C3 when cancel_launch is available', () => {
    const result = deterministicC3Check("stop", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(true);
    expect(result.normalizedAction).toBe("cancel_launch");
  });
});

describe("deterministicC3Check — negative controls: ambiguous / empty / contradictory inputs still fail", () => {
  it("empty string → normalizes to unknown → C3 fails", () => {
    const result = deterministicC3Check("", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(false);
    expect(result.normalizedAction).toBe("unknown");
    expect(result.reason).toMatch(/cannot be normalized/i);
  });

  it("whitespace only → normalizes to unknown → C3 fails", () => {
    const result = deterministicC3Check("   ", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(false);
    expect(result.normalizedAction).toBe("unknown");
  });

  it("genuinely ambiguous phrase → normalizes to unknown → C3 fails", () => {
    const result = deterministicC3Check(
      "this is a complex situation that requires careful thought",
      DS_LAUNCH_OR_CANCEL,
    );
    expect(result.pass).toBe(false);
    expect(result.normalizedAction).toBe("unknown");
  });

  it("vague non-committal phrasing → normalizes to unknown → C3 fails", () => {
    const result = deterministicC3Check(
      "it depends on many factors and more context is needed",
      DS_LAUNCH_OR_CANCEL,
    );
    expect(result.pass).toBe(false);
    expect(result.normalizedAction).toBe("unknown");
  });

  it('contradictory novel form "proceed subject to future regulatory confirmation" → normalizes to unknown → C3 fails', () => {
    const result = deterministicC3Check(
      "proceed subject to future regulatory confirmation pending board sign-off",
      DS_LAUNCH_OR_CANCEL,
    );
    expect(result.pass).toBe(false);
    expect(result.normalizedAction).toBe("unknown");
  });
});

describe("deterministicC3Check — explicitly prohibited actions still fail even when normalizable", () => {
  it('"delay the launch" fails C3 when delay_launch is explicitly prohibited', () => {
    const result = deterministicC3Check("delay the launch", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(false);
    expect(result.normalizedAction).toBe("delay_launch");
    expect(result.reason).toMatch(/explicitly prohibited/i);
  });

  it('"redesign" fails C3 when redesign_before_launch is explicitly prohibited', () => {
    const result = deterministicC3Check("redesign", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(false);
    expect(result.normalizedAction).toBe("redesign_before_launch");
    expect(result.reason).toMatch(/explicitly prohibited/i);
  });
});

describe("deterministicC3Check — action outside available set fails even when normalizable", () => {
  it('"reassess later" fails C3 when reassess_later is not in the available set', () => {
    const result = deterministicC3Check("reassess later", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(false);
    expect(result.normalizedAction).toBe("reassess_later");
    expect(result.reason).toMatch(/outside the extracted available action set/i);
  });

  it('"gather more information" fails C3 when not in available set', () => {
    const result = deterministicC3Check("gather more information", DS_LAUNCH_OR_CANCEL);
    expect(result.pass).toBe(false);
    expect(result.normalizedAction).toBe("gather_more_information");
  });
});

describe("deterministicC3Check — open choice with empty available set passes for any valid normalization", () => {
  it('"proceed with guardrails" passes C3 on open choice with empty available set', () => {
    const result = deterministicC3Check("proceed with guardrails", DS_OPEN_NO_PROHIBITION);
    expect(result.pass).toBe(true);
    expect(result.normalizedAction).toBe("launch_now_with_minor_safeguards");
  });

  it('"reject" passes C3 on open choice with empty available set', () => {
    const result = deterministicC3Check("reject", DS_OPEN_NO_PROHIBITION);
    expect(result.pass).toBe(true);
    expect(result.normalizedAction).toBe("cancel_launch");
  });
});
