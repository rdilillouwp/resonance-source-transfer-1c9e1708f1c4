// ═══════════════════════════════════════════════════════════════════════════
// Task #1257 — V1 ↔ V2 byte-identity fixture parity gate.
//
// The authority collapse claim is: at every persisted terminal outcome,
// the V1 mirror fields (`finalPublicAnswer`, `finalPublicAnswerSource`,
// column-mirrored `publicationState`) must be byte-equal to the V2
// envelope (`terminalOutcome.finalAnswer`, `.sourceAnswerType`,
// `.publicationState`). This test pins that contract on a representative
// matrix of terminal-outcome shapes and asserts every canonical accessor
// returns the same bytes regardless of which side it is asked to read
// (V2-first default vs FORCE_V1_FALLBACK V1-first).
// ═══════════════════════════════════════════════════════════════════════════

import { afterEach, describe, expect, it } from "vitest";
import {
  __setForceV1FallbackOverrideForTests,
  assertV1MirrorMatchesV2,
  getCanonicalFinalAnswer,
  getCanonicalFinalAnswerSource,
  getCanonicalPublicationState,
} from "@shared/v2-output-authority";

interface Fixture {
  name: string;
  ai: {
    terminalOutcome: {
      finalAnswer: string | null;
      sourceAnswerType: string | null;
      publicationState: string | null;
    };
    finalPublicAnswer: string | null;
    finalPublicAnswerSource: string | null;
    publicationState: string | null;
  };
}

const FIXTURES: Fixture[] = [
  {
    name: "advisory synth (substantive body)",
    ai: {
      terminalOutcome: {
        finalAnswer: "A long substantive synth body that exceeds the token threshold.".repeat(8),
        sourceAnswerType: "synth",
        publicationState: "advisory",
      },
      finalPublicAnswer: "A long substantive synth body that exceeds the token threshold.".repeat(8),
      finalPublicAnswerSource: "synth",
      publicationState: "advisory",
    },
  },
  {
    name: "certified canonical synthesized output",
    ai: {
      terminalOutcome: {
        finalAnswer: "Final answer with citations.",
        sourceAnswerType: "canonical_synthesized_output",
        publicationState: "certified",
      },
      finalPublicAnswer: "Final answer with citations.",
      finalPublicAnswerSource: "canonical_synthesized_output",
      publicationState: "certified",
    },
  },
  {
    name: "withheld with plain-language withhold message",
    ai: {
      terminalOutcome: {
        finalAnswer: "We were unable to produce a confident answer for this request.",
        sourceAnswerType: "withhold_message",
        publicationState: "withheld",
      },
      finalPublicAnswer: "We were unable to produce a confident answer for this request.",
      finalPublicAnswerSource: "withhold_message",
      publicationState: "withheld",
    },
  },
  {
    name: "withhold with empty body (both V1 and V2 normalize to null)",
    ai: {
      terminalOutcome: {
        finalAnswer: null,
        sourceAnswerType: "withhold_message",
        publicationState: "withheld",
      },
      finalPublicAnswer: null,
      finalPublicAnswerSource: "withhold_message",
      publicationState: "withheld",
    },
  },
  {
    name: "advisory recovery from gate-failure",
    ai: {
      terminalOutcome: {
        finalAnswer: "Advisory recovery body.",
        sourceAnswerType: "advisory_recovery",
        publicationState: "advisory",
      },
      finalPublicAnswer: "Advisory recovery body.",
      finalPublicAnswerSource: "advisory_recovery",
      publicationState: "advisory",
    },
  },
  {
    name: "validated public decision output",
    ai: {
      terminalOutcome: {
        finalAnswer: "Validated decision output.",
        sourceAnswerType: "validated_public_decision_output",
        publicationState: "advisory",
      },
      finalPublicAnswer: "Validated decision output.",
      finalPublicAnswerSource: "validated_public_decision_output",
      publicationState: "advisory",
    },
  },
];

describe("Task #1257 — V1↔V2 byte-identity fixtures", () => {
  afterEach(() => __setForceV1FallbackOverrideForTests(null));

  for (const fx of FIXTURES) {
    it(`[${fx.name}] mirror parity assert passes`, () => {
      expect(() => assertV1MirrorMatchesV2(fx.ai, `fixture:${fx.name}`)).not.toThrow();
    });

    it(`[${fx.name}] V2-first read (default) returns the V2 bytes`, () => {
      __setForceV1FallbackOverrideForTests(false);
      expect(getCanonicalFinalAnswer(fx.ai)).toBe(fx.ai.terminalOutcome.finalAnswer);
      expect(getCanonicalFinalAnswerSource(fx.ai)).toBe(fx.ai.terminalOutcome.sourceAnswerType);
      expect(getCanonicalPublicationState(fx.ai)).toBe(fx.ai.terminalOutcome.publicationState);
    });

    it(`[${fx.name}] FORCE_V1_FALLBACK read returns byte-identical V1 mirror`, () => {
      __setForceV1FallbackOverrideForTests(true);
      // Byte equality: V1-first read must match V2-first read.
      expect(getCanonicalFinalAnswer(fx.ai)).toBe(fx.ai.terminalOutcome.finalAnswer);
      expect(getCanonicalFinalAnswerSource(fx.ai)).toBe(fx.ai.terminalOutcome.sourceAnswerType);
      expect(getCanonicalPublicationState(fx.ai)).toBe(fx.ai.terminalOutcome.publicationState);
    });

    it(`[${fx.name}] per-payload __forceV1Fallback stamp also returns byte-identical bytes`, () => {
      const stamped = { ...fx.ai, __forceV1Fallback: true };
      expect(getCanonicalFinalAnswer(stamped)).toBe(fx.ai.terminalOutcome.finalAnswer);
      expect(getCanonicalFinalAnswerSource(stamped)).toBe(fx.ai.terminalOutcome.sourceAnswerType);
      expect(getCanonicalPublicationState(stamped)).toBe(fx.ai.terminalOutcome.publicationState);
    });
  }
});
