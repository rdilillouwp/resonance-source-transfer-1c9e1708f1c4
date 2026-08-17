// Task #908 — Inter-phase context packer.
// Locks down the deterministic packing contract: structured handoff
// emission, bounded reasoning points, present/missing field reporting,
// kill-switch parity (verified via the cache-key wiring), and the prompt
// formatter shape downstream phases consume.

import { describe, expect, it } from "vitest";
import {
  HANDOFF_VERSION,
  packPhaseHandoff,
  formatHandoffForPrompt,
  summarizePackedFields,
  estimatePromptTokens,
} from "../../server/lib/runtime/inter-phase-packer";
import type { RuntimeSpine } from "../../server/lib/runtime/spine-generator";
import { computePhaseCacheKey } from "../../server/lib/runtime/phase-reuse-cache";

const SPINE: RuntimeSpine = {
  phaseId: "phase_2",
  phaseName: "Phase II — Symbolic Decoding",
  locks: { tonePrimary: "G3", identityTier: "T2", legalTier: "Yellow" },
  keyFindings: [
    "- Decision context favors decisive guidance.",
    "- Tone register stable across user input.",
    "- Identity tier resolves to T2 with one borderline signal.",
  ].join("\n"),
  reloadTriggers: ["validation_failure", "low_confidence"],
  mustConsult: ["phase_1"],
  groundingScore: 0.82,
  groundingFallbackUsed: false,
};

describe("inter-phase-packer: deterministic packing", () => {
  it("packs a RuntimeSpine into a canonical handoff with the schema version", () => {
    const h = packPhaseHandoff(SPINE);
    expect(h.handoff_version).toBe(HANDOFF_VERSION);
    expect(h.phaseId).toBe("phase_2");
    expect(h.decisions).toEqual({ tonePrimary: "G3", identityTier: "T2", legalTier: "Yellow" });
    expect(h.references).toEqual(["phase_1"]);
    expect(h.keyReasoningPoints.length).toBe(3);
    expect(h.risksCaveats).toContain("validation_failure");
    expect(h.openQuestions).toContain("low_confidence");
  });

  it("is byte-identical across repeated calls (no LLM, no nondeterminism)", () => {
    const a = packPhaseHandoff(SPINE);
    const b = packPhaseHandoff(SPINE);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(formatHandoffForPrompt(a, 1)).toBe(formatHandoffForPrompt(b, 1));
  });

  it("caps reasoning points at the documented bound", () => {
    const noisy: RuntimeSpine = {
      ...SPINE,
      keyFindings: Array.from({ length: 50 }, (_, i) => `- point ${i + 1}`).join("\n"),
    };
    const h = packPhaseHandoff(noisy);
    expect(h.keyReasoningPoints.length).toBeLessThanOrEqual(8);
  });

  it("reports every populated schema field as present on a complete spine", () => {
    const report = summarizePackedFields(packPhaseHandoff(SPINE));
    // Required-content invariant is enforced by the packer (which throws
    // on missing required fields); after a successful pack `missing` is
    // therefore guaranteed empty.
    expect(report.missing).toEqual([]);
    expect(report.present).toEqual(
      expect.arrayContaining(["decisions", "keyReasoningPoints", "risksCaveats", "references", "openQuestions"]),
    );
  });

  it("fails loudly when the upstream spine omits required content", async () => {
    const empty: RuntimeSpine = {
      phaseId: "phase_x",
      phaseName: "Phase X",
      locks: {},
      keyFindings: "",
      reloadTriggers: [],
      mustConsult: [],
    };
    const { PhaseHandoffPackError } = await import("../../server/lib/runtime/inter-phase-packer");
    expect(() => packPhaseHandoff(empty)).toThrow(PhaseHandoffPackError);
    try {
      packPhaseHandoff(empty);
    } catch (err) {
      const e = err as InstanceType<typeof PhaseHandoffPackError>;
      expect(e.missingFields).toContain("keyReasoningPoints");
      expect(e.phaseId).toBe("phase_x");
    }
  });
});

describe("inter-phase-packer: prompt block format", () => {
  it("emits a HANDOFF header with the schema version visible", () => {
    const block = formatHandoffForPrompt(packPhaseHandoff(SPINE), 0);
    expect(block).toContain(`[HANDOFF ${HANDOFF_VERSION}]`);
    expect(block).toContain("DECISIONS:");
    expect(block).toContain("REFERENCES: phase_1");
    expect(block).toContain("KEY POINTS:");
  });

  it("strictly shrinks the prompt vs the raw narrative on a verbose upstream", () => {
    const verbose: RuntimeSpine = {
      ...SPINE,
      keyFindings: ("This is a verbose narrative paragraph repeating context. ".repeat(40)),
    };
    const packed = formatHandoffForPrompt(packPhaseHandoff(verbose), 0);
    const baselineTokens = estimatePromptTokens(verbose.keyFindings);
    const packedTokens = estimatePromptTokens(packed);
    expect(packedTokens).toBeLessThan(baselineTokens);
  });
});

describe("inter-phase-packer: cache-key integration", () => {
  it("phase-reuse cache key carries the canonical handoff_version", () => {
    const k = computePhaseCacheKey({
      sessionId: 1,
      phaseId: "phase_3",
      processedInput: "hello",
      priorOutputs: { phase_1: "P1", phase_2: "P2" },
      provider: "openai",
      routeProfile: "standard",
    });
    expect(k.handoff_version).toBe(HANDOFF_VERSION);
  });
});
