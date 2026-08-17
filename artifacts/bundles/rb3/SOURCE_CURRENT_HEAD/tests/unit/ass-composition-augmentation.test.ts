// ═══════════════════════════════════════════════════════════════════════════
// Regression: _augmentAssWithCompositionData — evidence-absent guard
//
// Bug: when ass.evidence is undefined at runtime (a type invariant violation
// from an upstream path), spreading it produced {} and silently discarded all
// existing evidence fields. Downstream callers that read those fields then
// crashed. The fix returns ass unchanged when evidence is absent rather than
// creating a half-baked evidence object.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import { _augmentAssWithCompositionData } from "../../server/lib/runtime/final-answer-synthesizer";
import type { AuthoritativeSynthesisState } from "../../server/lib/runtime/authoritative-synthesis-state";
import type {
  MergedCapabilityDocument,
  MergedCapabilityTension,
} from "../../server/lib/runtime/merged-capability-document";

// ─── Fixtures ────────────────────────────────────────────────────────────────

const HIGH_TENSION: MergedCapabilityTension = {
  capabilityA: "decision_ethics_tradeoff",
  capabilityB: "research_analysis_evidence",
  axis: "normative_vs_empirical",
  severity: "high",
  evidenceRefs: [],
};

/** Merged-doc fixture that produces one compositionHighTension, ensuring the
 *  augmentation inner-if is entered. */
const MERGED_DOC_WITH_TENSION: Pick<MergedCapabilityDocument, "capabilities" | "tensions"> = {
  capabilities: [],
  tensions: [HIGH_TENSION],
};

/** Merged-doc fixture with no tensions or excerpts — augmentation inner-if is
 *  NOT entered and the function returns ass unchanged regardless. */
const MERGED_DOC_EMPTY: Pick<MergedCapabilityDocument, "capabilities" | "tensions"> = {
  capabilities: [],
  tensions: [],
};

/** Build a minimal ASS with evidence set to the given value. The cast
 *  intentionally violates the non-optional declaration to simulate the
 *  runtime shape that triggers the bug (upstream path sets evidence to
 *  undefined despite the type saying it is always present). */
function minimalAss(evidence: unknown): AuthoritativeSynthesisState {
  return {
    governing: {},
    synthesisAuthority: {
      governingSource: "fallback",
      authorityLevel: "insufficient",
      advisoryCauses: [],
      cannotCertifyReasons: [],
    },
    evidence: evidence as AuthoritativeSynthesisState["evidence"],
    support: { selectedPhaseExcerpts: [] },
    domain: { voiceProfile: "balanced", forbiddenTone: [] },
  } as unknown as AuthoritativeSynthesisState;
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("_augmentAssWithCompositionData — evidence-absent guard", () => {
  it("returns ass unchanged (same reference) when evidence is absent and tensions are present", () => {
    const ass = minimalAss(undefined);
    const result = _augmentAssWithCompositionData(
      ass,
      MERGED_DOC_WITH_TENSION as unknown as MergedCapabilityDocument,
    );
    // Must be the exact same reference — no augmentation attempted when
    // evidence is absent. Previously { ...undefined } produced {} and silently
    // stripped all evidence fields, causing downstream crashes.
    expect(result).toBe(ass);
  });

  it("does not throw when evidence is absent", () => {
    const ass = minimalAss(undefined);
    expect(() =>
      _augmentAssWithCompositionData(
        ass,
        MERGED_DOC_WITH_TENSION as unknown as MergedCapabilityDocument,
      ),
    ).not.toThrow();
  });

  it("augments the evidence block when evidence is present", () => {
    const ass = minimalAss({ strongestSupport: ["signal-a"] });
    const result = _augmentAssWithCompositionData(
      ass,
      MERGED_DOC_WITH_TENSION as unknown as MergedCapabilityDocument,
    );
    // A new ASS is returned with compositionHighTensions injected.
    expect(result).not.toBe(ass);
    expect(result.evidence?.compositionHighTensions).toHaveLength(1);
    expect(result.evidence?.compositionHighTensions?.[0].axis).toBe("normative_vs_empirical");
  });

  it("preserves existing evidence fields alongside injected compositionHighTensions", () => {
    const ass = minimalAss({
      strongestSupport: ["support-a", "support-b"],
      weakestSupport: ["weak-x"],
    });
    const result = _augmentAssWithCompositionData(
      ass,
      MERGED_DOC_WITH_TENSION as unknown as MergedCapabilityDocument,
    );
    // Original evidence fields must survive the augmentation spread.
    expect(result.evidence?.strongestSupport).toEqual(["support-a", "support-b"]);
    expect(result.evidence?.weakestSupport).toEqual(["weak-x"]);
    expect(result.evidence?.compositionHighTensions).toHaveLength(1);
  });

  it("returns ass unchanged when there are no tensions or excerpts (inner-if not entered)", () => {
    const ass = minimalAss({});
    const result = _augmentAssWithCompositionData(
      ass,
      MERGED_DOC_EMPTY as unknown as MergedCapabilityDocument,
    );
    expect(result).toBe(ass);
  });

  it("ignores low/medium severity tensions — only high triggers augmentation", () => {
    const ass = minimalAss({ strongestSupport: ["x"] });
    const lowTensionDoc: Pick<MergedCapabilityDocument, "capabilities" | "tensions"> = {
      capabilities: [],
      tensions: [{ ...HIGH_TENSION, severity: "medium" }],
    };
    const result = _augmentAssWithCompositionData(
      ass,
      lowTensionDoc as unknown as MergedCapabilityDocument,
    );
    // Medium tension produces no compositionHighTensions → inner-if not
    // entered → ass returned unchanged.
    expect(result).toBe(ass);
  });
});
