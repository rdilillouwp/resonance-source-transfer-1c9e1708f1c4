// Task #933: Master coherence resolver — invariant + 17-category coverage.

import { describe, it, expect } from "vitest";
import {
  resolveCoherenceDecision,
  buildCoherenceTelemetry,
} from "../../server/lib/runtime/coherence-resolver";
import {
  COHERENCE_CONTRACT_VERSION,
  PUBLICATION_TRUST_COPY,
  assertCoherenceInvariant,
  assertNoOperatorLanguage,
} from "../../shared/coherence-contract";

const SUBSTANTIVE =
  "Decision: walk away from this deal. The DSCR drops below 1.10x in the first three years and the lender's reset is unforgiving on a soft rent year. ".repeat(4);

const FULL_FIELDS = {
  decision: "walk_away",
  primary_risk: "DSCR < 1.10x",
  why: "Capital stack stress fails",
  reversal_condition: "Seller cuts price 8%+",
  next_action: "Send pass note today",
  confidence: 0.78,
};

describe("Task #933: coherence resolver — invariants", () => {
  it("[1] certifies a clean run with all signals green", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: FULL_FIELDS,
    });
    expect(d.publicationState).toBe("certified");
    expect(d.advisoryReason).toBeNull();
    expect(d.withholdReason).toBeNull();
    expect(d.r6OutcomeReason).toBe("passed");
    expect(d.contractVersion).toBe(COHERENCE_CONTRACT_VERSION);
  });

  it("[2] withholds on infrastructure failure (highest precedence)", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: true,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: FULL_FIELDS,
    });
    expect(d.publicationState).toBe("withheld");
    expect(d.withholdReason).toBe("other");
  });

  it("[3] withholds on safety / decision-enforcement block", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: [],
      adesBlocked: true,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: FULL_FIELDS,
    });
    expect(d.publicationState).toBe("withheld");
    expect(d.withholdReason).toBe("safety");
  });

  it("[4] withholds on cross-phase contradiction (non-R6 blocker)", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: ["R3_TONE_DRIFT"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: FULL_FIELDS,
    });
    expect(d.publicationState).toBe("withheld");
    expect(d.withholdReason).toBe("contradiction");
  });

  it("[5] withholds on missing core output (no substantive synthesis)", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: "",
      certificateFields: FULL_FIELDS,
    });
    expect(d.publicationState).toBe("withheld");
    expect(d.withholdReason).toBe("missing_core_content");
  });

  it("[6] withholds when output is malformed (sanitization gate)", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: FULL_FIELDS,
      malformedOutput: true,
    });
    expect(d.publicationState).toBe("withheld");
    expect(d.withholdReason).toBe("malformed_output");
  });

  it("[7] withholds on structural failure", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: true,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: FULL_FIELDS,
    });
    expect(d.publicationState).toBe("withheld");
    expect(d.withholdReason).toBe("contradiction");
  });

  it("[8] advisory iff R6 is the SOLE blocker AND core fields present", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: { ...FULL_FIELDS, confidence: undefined },
    });
    expect(d.publicationState).toBe("advisory");
    expect(d.advisoryReason).toBe("structural_validation_only");
    expect(d.withholdReason).toBeNull();
    expect(d.r6OutcomeReason).toBe("missing_field");
  });

  it("[9] withholds on R6 + missing core fields (advisory NOT eligible)", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: { ...FULL_FIELDS, decision: "" },
    });
    expect(d.publicationState).toBe("withheld");
    expect(d.withholdReason).toBe("missing_core_content");
  });

  it("[10] hard-locked: degraded run cannot certify", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: FULL_FIELDS,
      degraded: true,
    });
    expect(d.publicationState).not.toBe("certified");
  });

  it("[11] safety block beats R6 (precedence)", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: true,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: FULL_FIELDS,
    });
    expect(d.withholdReason).toBe("safety");
  });

  it("[12] infrastructure failure beats every other signal", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: ["R3_TONE_DRIFT", "R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: true,
      structuralFailure: true,
      infrastructureFailed: true,
      synthesizedOutput: "",
      certificateFields: null,
    });
    expect(d.withholdReason).toBe("other");
  });

  it("[13] R6 outcome distinguishes missing vs malformed fields", () => {
    const dMissing = resolveCoherenceDecision({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: { ...FULL_FIELDS, confidence: undefined },
    });
    expect(dMissing.r6OutcomeReason).toBe("missing_field");

    const dMalformed = resolveCoherenceDecision({
      refereeBlockingRules: ["R6_CERTIFICATE_PRECONDITION_VIOLATION"],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: { ...FULL_FIELDS, confidence: NaN },
    });
    expect(dMalformed.r6OutcomeReason).toBe("malformed_field");
  });

  it("[14] mutual exclusivity: certified ⇒ both reasons null", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: FULL_FIELDS,
    });
    expect(() => assertCoherenceInvariant(d)).not.toThrow();
    expect(d.advisoryReason).toBeNull();
    expect(d.withholdReason).toBeNull();
  });

  it("[15] invariant guard rejects incoherent tuples", () => {
    expect(() =>
      assertCoherenceInvariant({
        publicationState: "certified",
        advisoryReason: "structural_validation_only",
        withholdReason: null,
      }),
    ).toThrow(/certified state cannot carry advisoryReason/);

    expect(() =>
      assertCoherenceInvariant({
        publicationState: "withheld",
        advisoryReason: null,
        withholdReason: null,
      }),
    ).toThrow(/withheld state requires withholdReason/);

    expect(() =>
      assertCoherenceInvariant({
        publicationState: "advisory",
        advisoryReason: "structural_validation_only",
        withholdReason: "safety",
      }),
    ).toThrow(/advisory state cannot carry withholdReason/);
  });

  it("[16] telemetry buckets emitted for every decision", () => {
    const d = resolveCoherenceDecision({
      refereeBlockingRules: [],
      adesBlocked: false,
      structuralFailure: false,
      infrastructureFailed: false,
      synthesizedOutput: SUBSTANTIVE,
      certificateFields: FULL_FIELDS,
    });
    const events = buildCoherenceTelemetry(d);
    const buckets = events.map((e) => e.bucket).sort();
    expect(buckets).toEqual(["R6_outcome", "publication_outcome"]);
    expect(events.find((e) => e.bucket === "publication_outcome")?.value).toBe("certified");
  });

  it("[17] withheld user-facing copy contains no operator words", () => {
    expect(() =>
      assertNoOperatorLanguage(PUBLICATION_TRUST_COPY.withheld.line, "withheld.line"),
    ).not.toThrow();
    expect(() =>
      assertNoOperatorLanguage(PUBLICATION_TRUST_COPY.advisory.line, "advisory.line"),
    ).not.toThrow();
    expect(() =>
      assertNoOperatorLanguage(PUBLICATION_TRUST_COPY.certified.line, "certified.line"),
    ).not.toThrow();
  });
});
