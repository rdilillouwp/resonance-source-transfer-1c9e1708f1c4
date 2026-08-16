import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  updateFieldIfGenerationMatches,
  updateAdaptiveIntelligence,
} = vi.hoisted(() => ({
  updateFieldIfGenerationMatches: vi.fn(),
  updateAdaptiveIntelligence: vi.fn(),
}));

vi.mock("../../../server/storage", () => ({
  ADAPTIVE_INTELLIGENCE_NARROW_FIELDS: new Set(["phaseOut_phase_1"]),
  storage: {
    getSession: vi.fn().mockResolvedValue(null),
    updateExecutionAdaptiveIntelligenceFieldIfGenerationMatches: updateFieldIfGenerationMatches,
    updateSessionAdaptiveIntelligence: updateAdaptiveIntelligence,
    updateSessionAdaptiveIntelligenceField: vi.fn(),
  },
}));

import {
  patchAdaptiveIntelligence,
  runWithPhaseContext,
} from "../../../server/lib/runtime/execution-context";
import { SessionExecutionFenceLostError } from "../../../server/lib/runtime/execution-generation-fence";

const session = {
  id: 43096,
  routeExecutionGeneration: 7,
  adaptiveIntelligence: {},
} as any;

describe("phase-context generation fencing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateFieldIfGenerationMatches.mockResolvedValue(true);
    updateAdaptiveIntelligence.mockResolvedValue(undefined);
  });

  it("fences narrow AI writes with the worker generation", async () => {
    await runWithPhaseContext(43096, session, async () => {
      await patchAdaptiveIntelligence(43096, {
        phaseOut_phase_1: { body: "candidate" },
      });
    });

    expect(updateFieldIfGenerationMatches).toHaveBeenCalledWith(
      43096,
      7,
      "phaseOut_phase_1",
      { body: "candidate" },
    );
  });

  it("throws a fence-lost error when a terminal commit rejects the write", async () => {
    updateFieldIfGenerationMatches.mockResolvedValue(false);

    await expect(runWithPhaseContext(43096, session, async () => {
      await patchAdaptiveIntelligence(43096, {
        phaseOut_phase_1: { body: "late candidate" },
      });
    })).rejects.toBeInstanceOf(SessionExecutionFenceLostError);
  });

  it("passes the worker generation into guarded multi-field AI writes", async () => {
    await runWithPhaseContext(43096, session, async () => {
      await patchAdaptiveIntelligence(43096, {
        semanticVerdict: "pass",
        semanticScore: 9,
      });
    });

    expect(updateAdaptiveIntelligence).toHaveBeenCalledWith(
      43096,
      { semanticVerdict: "pass", semanticScore: 9 },
      7,
    );
  });
});
