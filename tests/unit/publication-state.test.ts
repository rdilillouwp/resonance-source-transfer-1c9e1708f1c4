// Task #854: Publication-state engine + locked trust copy tests.

import { describe, it, expect } from "vitest";
import {
  decidePublicationState,
  renderAdvisoryPayload,
} from "../../server/lib/runtime/publication-state";
import {
  PUBLICATION_TRUST_COPY,
  WITHHOLD_REASON_USER_LINES,
  withholdReasonLine,
  assertNoOperatorLanguage,
  CERTIFICATE_REQUIRED_FIELD_KEYS,
} from "../../shared/publication-contract";
import { WITHHOLD_REASONS } from "../../shared/coherence-contract";

const SUBSTANTIVE_OUTPUT =
  "Walk away from this deal. The capital stack tightens cash-flow coverage below 1.10x in years 1–3 and the lender's reset is unforgiving on a soft rent year. " +
  "Recommended action: send a polite pass note today, then revisit in Q3 if the seller resets pricing.".repeat(2);

const FULL_FIELDS = {
  decision: "walk_away",
  primary_risk: "DSCR < 1.10x in years 1-3",
  why: "Capital-stack stress test fails",
  reversal_condition: "Seller cuts price by 8%+",
  next_action: "Send pass note today",
  confidence: 0.78,
};

describe("decidePublicationState (Task #854)", () => {
  it("certifies a clean run with no blocking rules", () => {
    const d = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: FULL_FIELDS,
    });
    expect(d.state).toBe("certified");
    expect(d.advisoryEligible).toBe(false);
    expect(d.reasonCode).toBe("CERTIFIED");
    expect(d.synthValidationState).toBe("passed");
  });

  it("releases as advisory when ONLY R6 is blocking, core fields present, and output is intact", () => {
    // Advisory release requires core decision fields (decision/why/next_action)
    // present — only the optional projection fields may be missing.
    const d = decidePublicationState({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: {
        decision: "walk_away",
        why: "Capital-stack stress test fails",
        next_action: "Send pass note today",
      },
    });
    expect(d.state).toBe("advisory");
    expect(d.advisoryEligible).toBe(true);
    expect(d.reasonCode).toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
    expect(d.synthValidationState).toBe("field_projection_gap");
    expect(d.missingCertificateFields.length).toBeGreaterThan(0);
    expect(d.missingCertificateFields.length).toBeLessThan(
      CERTIFICATE_REQUIRED_FIELD_KEYS.length,
    );
  });

  it("withholds (not advisory) when R6-only but core decision fields are missing", () => {
    const d = decidePublicationState({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: { decision: "walk_away" },
    });
    expect(d.state).toBe("withheld");
    expect(d.advisoryEligible).toBe(false);
    expect(d.reasonCode).toBe("WITHHELD_MISSING_CORE_OUTPUT");
    expect(d.synthValidationState).toBe("core_fields_missing");
  });

  it("withholds when R6 is accompanied by another blocker", () => {
    const d = decidePublicationState({
      refereeBlockingRules: [
        "R6_CERTIFICATE_PRECONDITION_VIOLATION",
        "R2_DOMINANT_CONSTRAINT_INVERSION",
      ],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: FULL_FIELDS,
    });
    expect(d.state).toBe("withheld");
    expect(d.advisoryEligible).toBe(false);
    expect(d.reasonCode).toBe("WITHHELD_CROSS_PHASE_CONTRADICTION");
  });

  // Task #999: when a Task #995 ambiguity escape fires (decision-shaped prompt
  // with a non-R6 cross-phase blocker, no structural failure, no safety hold),
  // the dedicated ADVISORY_AMBIGUITY_ROUTED code MUST be emitted — not the R6
  // field-projection-gap code.
  it("emits ADVISORY_AMBIGUITY_ROUTED on Task #995 decision-recovery escape", () => {
    const d = decidePublicationState({
      refereeBlockingRules: ["R2_DOMINANT_CONSTRAINT_INVERSION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      safetyBlocked: false,
      promptText:
        "Should I buy this 12-unit building at the asking price, or walk away?",
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: FULL_FIELDS,
    });
    expect(d.state).toBe("advisory");
    expect(d.advisoryEligible).toBe(true);
    expect(d.reasonCode).toBe("ADVISORY_AMBIGUITY_ROUTED");
    // R6 advisory and ambiguity-routed advisory MUST remain distinguishable.
    expect(d.reasonCode).not.toBe("ADVISORY_R6_FIELD_PROJECTION_GAP");
  });

  it("withholds when ADES blocks even if only R6 is in referee list", () => {
    const d = decidePublicationState({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: true,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: FULL_FIELDS,
    });
    expect(d.state).toBe("withheld");
    expect(d.reasonCode).toBe("WITHHELD_DECISION_ENFORCEMENT");
  });

  it("withholds when synthesized output is missing/short", () => {
    const d = decidePublicationState({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: "too short",
      certificateFields: FULL_FIELDS,
    });
    expect(d.state).toBe("withheld");
    expect(d.reasonCode).toBe("WITHHELD_MISSING_CORE_OUTPUT");
  });

  it("withholds on infrastructure failure regardless of inputs", () => {
    const d = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: true,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: FULL_FIELDS,
    });
    expect(d.state).toBe("withheld");
    expect(d.reasonCode).toBe("WITHHELD_INFRASTRUCTURE");
  });

  it("renders an advisory payload with locked header and footer", () => {
    const payload = renderAdvisoryPayload(SUBSTANTIVE_OUTPUT);
    expect(payload).toContain(PUBLICATION_TRUST_COPY.advisory.header);
    expect(payload).toContain(PUBLICATION_TRUST_COPY.advisory.footer);
    expect(payload).toContain("Walk away from this deal");
  });
});

describe("locked user-facing trust copy (Task #854 §13)", () => {
  it("never contains banned operator language", () => {
    for (const [, copy] of Object.entries(PUBLICATION_TRUST_COPY)) {
      for (const [, text] of Object.entries(copy)) {
        expect(() => assertNoOperatorLanguage(text as string)).not.toThrow();
      }
    }
  });

  it("rejects banned words via the guard", () => {
    expect(() => assertNoOperatorLanguage("a system error occurred")).toThrow();
    expect(() => assertNoOperatorLanguage("invalid schema")).toThrow();
    expect(() => assertNoOperatorLanguage("everything passed")).not.toThrow();
  });
});

// Task #940: every WithholdReason — both the canonical persisted enum and the
// structured 403 reason codes emitted by the publication gate — must resolve
// to a non-empty, sanitized user-facing line.
describe("withhold-reason user lines (Task #940)", () => {
  const STRUCTURED_403_CODES = [
    "safety_block",
    "cross_phase_contradiction",
    "decision_enforcement",
    "missing_core_output",
    "malformed_output",
    "structural_failure",
    "infrastructure_failure",
  ] as const;

  it("provides a sanitized line for every canonical WithholdReason enum value", () => {
    for (const reason of WITHHOLD_REASONS) {
      const line = withholdReasonLine(reason);
      expect(line.length).toBeGreaterThan(0);
      // Canonical enum values must hit a real entry, not the `other` fallback,
      // unless the reason itself IS `other`.
      if (reason !== "other") {
        expect(line).not.toBe(WITHHOLD_REASON_USER_LINES.other);
      }
      expect(() => assertNoOperatorLanguage(line)).not.toThrow();
    }
  });

  it("provides a sanitized line for every structured 403 reason code", () => {
    for (const code of STRUCTURED_403_CODES) {
      expect(WITHHOLD_REASON_USER_LINES).toHaveProperty(code);
      const line = withholdReasonLine(code);
      expect(line.length).toBeGreaterThan(0);
      // Structured codes must always resolve to a code-specific line, never
      // the generic `other` fallback.
      expect(line).not.toBe(WITHHOLD_REASON_USER_LINES.other);
      expect(() => assertNoOperatorLanguage(line)).not.toThrow();
    }
  });

  it("falls back to the generic `other` line for null / unknown codes", () => {
    expect(withholdReasonLine(null)).toBe(WITHHOLD_REASON_USER_LINES.other);
    expect(withholdReasonLine(undefined)).toBe(WITHHOLD_REASON_USER_LINES.other);
    expect(withholdReasonLine("not_a_real_reason")).toBe(WITHHOLD_REASON_USER_LINES.other);
  });
});

// ─── Task #1016: trust-degradation demotion gate ──────────────────────────
describe("decidePublicationState — trust-degradation demotion (Task #1016)", () => {
  it("demotes a would-be certified run to advisory when certificationForbidden=true", () => {
    const d = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: FULL_FIELDS,
      certificationForbidden: true,
    });
    expect(d.state).toBe("advisory");
    expect(d.reasonCode).toBe("ADVISORY_TRUST_DEGRADED");
    expect(d.advisoryEligible).toBe(true);
  });

  it("demotes a would-be certified run to advisory when forceDegraded=true", () => {
    const d = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: FULL_FIELDS,
      forceDegraded: true,
    });
    expect(d.state).toBe("advisory");
    expect(d.reasonCode).toBe("ADVISORY_TRUST_DEGRADED");
  });

  it("demotes a would-be certified run to advisory when requiredPhaseDegradationPresent=true", () => {
    const d = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: FULL_FIELDS,
      requiredPhaseDegradationPresent: true,
    });
    expect(d.state).toBe("advisory");
    expect(d.reasonCode).toBe("ADVISORY_TRUST_DEGRADED");
  });

  it("demotes to withheld (not advisory) when no substantive output AND trust signals fire", () => {
    // Without substantive output, the engine returns WITHHELD_MISSING_CORE_OUTPUT
    // BEFORE the trust-demotion gate runs — this verifies trust signals
    // cannot promote a no-output run into an advisory release.
    const d = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: "tiny",
      certificateFields: FULL_FIELDS,
      certificationForbidden: true,
      forceDegraded: true,
    });
    expect(d.state).toBe("withheld");
    expect(d.reasonCode).toBe("WITHHELD_MISSING_CORE_OUTPUT");
  });

  it("preserves advisory-recovery (Task #995) over trust signals", () => {
    const d = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: FULL_FIELDS,
      advisoryRecoveryDelivered: true,
      // Trust signals also true — recovery contract takes precedence.
      certificationForbidden: true,
      forceDegraded: true,
      requiredPhaseDegradationPresent: true,
    });
    expect(d.state).toBe("advisory");
    expect(d.reasonCode).toBe("ADVISORY_AMBIGUITY_ROUTED");
  });

  it("leaves a clean run unchanged when no trust signals fire", () => {
    const d = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: FULL_FIELDS,
      certificationForbidden: false,
      forceDegraded: false,
      requiredPhaseDegradationPresent: false,
    });
    expect(d.state).toBe("certified");
    expect(d.reasonCode).toBe("CERTIFIED");
  });

  it("infrastructure failure outranks trust-degradation gate", () => {
    const d = decidePublicationState({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: true,
      synthesizedOutput: SUBSTANTIVE_OUTPUT,
      certificateFields: FULL_FIELDS,
      certificationForbidden: true,
    });
    expect(d.state).toBe("withheld");
    expect(d.reasonCode).toBe("WITHHELD_INFRASTRUCTURE");
  });
});
