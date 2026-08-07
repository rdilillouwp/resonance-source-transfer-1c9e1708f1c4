// ═══════════════════════════════════════════════════════════════════════════
// Task #1059 — Lock in V2 protection for the two terminal-write spots that
// just got patched in Task #1058 (post-architect rev16).
//
// During Task #1058 the architect found two phase-controller terminal-column
// writes that were not gated for V2:
//
//   1. `finalizeSession` — post-canonical-decision tuple write
//      (server/lib/runtime/phase-controller.ts ~line 3897):
//        // V1-only column+mirror pair (Task #1031: receipt-sourced); ...
//        if (!legacyTerminalWriteShouldBypass()) {
//          const certifiedPathReceipt = await legacyWritePublicationStateColumns(...);
//          await storage.updateSessionAdaptiveIntelligence(...);
//        }
//
//   2. `advanceSessionInner` — mid-phase hardlock tuple write
//      (server/lib/runtime/phase-controller.ts ~line 8071):
//        // V1-only hardlock tuple; V2 routes via the chokepoint.
//        if (!legacyTerminalWriteShouldBypass()) {
//          await legacyWriteFinalizationStatusColumns(...);
//        }
//
// They are now wrapped in `if (!legacyTerminalWriteShouldBypass())`. This
// file pins those two patches with two complementary regression nets:
//
//   • Source-level lock — read phase-controller.ts and assert that the two
//     anchor comments are followed (within a short window) by the exact
//     gate pattern wrapping the matching legacy writer call. A regression
//     that silently removes either gate, or replaces the helper with a
//     direct `storage.*` write, fails this check.
//
//   • Runtime semantics — exercise the gate pattern using the same helper
//     functions that phase-controller.ts uses. With TERMINAL_OUTCOME_V2 ON,
//     `storage.updateSessionFinalizationStatus`,
//     `storage.updateSessionPublicationState`, and
//     `storage.updateSessionAdaptiveIntelligence` are NOT called for the
//     gated writes. With TERMINAL_OUTCOME_V2 OFF, the writes DO fire
//     (V1 behaviour preserved).
//
// The two runtime tests cannot drive the real `finalizeSession` /
// `advanceSessionInner` end-to-end (those functions require a live DB,
// providers, sessions, etc.), so we mirror the exact gating shape from
// the source. The source-level lock is what guarantees the test mirror
// stays faithful to the real callsites — if either gate is removed in
// phase-controller.ts, the source check fails immediately.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

vi.mock("../../server/storage", () => ({
  storage: {
    updateSessionPublicationState: vi.fn().mockResolvedValue({
      publicationState: "certified",
      publicationReasonCode: "OK",
      synthValidationState: "valid",
    }),
    updateSessionAdaptiveIntelligence: vi.fn().mockResolvedValue(undefined),
    updateSessionFinalizationStatus: vi.fn().mockResolvedValue(undefined),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    updateSessionRuntimeLayers: vi.fn().mockResolvedValue(undefined),
    updateSessionDisplayMode: vi.fn().mockResolvedValue(undefined),
    writeOutputFinalizationLedger: vi.fn().mockResolvedValue(undefined),
  },
}));
vi.mock("../../server/db", () => ({ db: {} }));

import {
  legacyTerminalWriteShouldBypass,
  __setTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";
import {
  legacyWriteFinalizationStatusColumns,
  legacyWritePublicationStateColumns,
} from "../../server/lib/runtime/terminal-outcome/legacy-fallback";
import { storage } from "../../server/storage";

// ─── Source-level lock ──────────────────────────────────────────────────────

const PHASE_CONTROLLER_PATH = resolve(
  __dirname,
  "..",
  "..",
  "server",
  "lib",
  "runtime",
  "phase-controller.ts",
);

interface AnchoredGateSpec {
  label: string;
  anchorComment: string;
  expectedWriterCall: string;
}

const ANCHORED_GATES: AnchoredGateSpec[] = [
  {
    label: "post-canonical-decision tuple write (finalizeSession ~L3897)",
    anchorComment:
      "// V1-only column+mirror pair (Task #1031: receipt-sourced); V2 dispatches via the chokepoint.",
    expectedWriterCall: "legacyWritePublicationStateColumns(",
  },
  {
    label: "mid-phase hardlock tuple write (advanceSessionInner ~L8071)",
    anchorComment: "// V1-only hardlock tuple; V2 routes via the chokepoint.",
    expectedWriterCall: "legacyWriteFinalizationStatusColumns(",
  },
];

const GATE_LINE_PATTERN = /^\s*if\s*\(\s*!\s*legacyTerminalWriteShouldBypass\s*\(\s*\)\s*\)\s*\{\s*$/;

describe("Task #1059 — phase-controller V2 gate, source-level lock", () => {
  const phaseControllerSource = readFileSync(PHASE_CONTROLLER_PATH, "utf8");
  const lines = phaseControllerSource.split("\n");

  for (const spec of ANCHORED_GATES) {
    it(`${spec.label} is wrapped in 'if (!legacyTerminalWriteShouldBypass())' with the expected writer call`, () => {
      const anchorMatches: number[] = [];
      lines.forEach((ln, idx) => {
        if (ln.trim() === spec.anchorComment) anchorMatches.push(idx);
      });
      expect(
        anchorMatches.length,
        `Expected exactly one occurrence of anchor comment for "${spec.label}". ` +
          `If you changed the comment, update ANCHORED_GATES in this test. ` +
          `Found ${anchorMatches.length} occurrences.`,
      ).toBe(1);

      const anchorIdx = anchorMatches[0];

      // Find the next non-blank, non-comment line after the anchor.
      let gateIdx = -1;
      for (let i = anchorIdx + 1; i < Math.min(anchorIdx + 6, lines.length); i++) {
        const t = lines[i].trim();
        if (t === "" || t.startsWith("//")) continue;
        gateIdx = i;
        break;
      }
      expect(
        gateIdx,
        `Could not find a non-blank line within 5 lines of the anchor for "${spec.label}".`,
      ).toBeGreaterThan(-1);

      expect(
        GATE_LINE_PATTERN.test(lines[gateIdx]),
        `Expected the line after the anchor for "${spec.label}" to be ` +
          `'if (!legacyTerminalWriteShouldBypass()) {' but got: "${lines[gateIdx]}"`,
      ).toBe(true);

      // Within the next ~25 lines (the body of the gate), the expected
      // legacy writer call must appear.
      const bodyEnd = Math.min(gateIdx + 25, lines.length);
      const bodySlice = lines.slice(gateIdx + 1, bodyEnd).join("\n");
      expect(
        bodySlice.includes(spec.expectedWriterCall),
        `Expected the gated body for "${spec.label}" to call ` +
          `"${spec.expectedWriterCall}" within 25 lines of the gate.`,
      ).toBe(true);
    });
  }
});

// ─── Runtime semantics of the gate ──────────────────────────────────────────
//
// The runtime block exercises the EXACT gating pattern used at both
// callsites by re-using the same helpers that phase-controller.ts imports.
// The source-level lock above guarantees that the real callsites stay in
// lock-step with these mirrors.

const updateSessionPublicationStateMock = storage.updateSessionPublicationState as ReturnType<
  typeof vi.fn
>;
const updateSessionAdaptiveIntelligenceMock = storage.updateSessionAdaptiveIntelligence as ReturnType<
  typeof vi.fn
>;
const updateSessionFinalizationStatusMock = storage.updateSessionFinalizationStatus as ReturnType<
  typeof vi.fn
>;

async function simulatePostCanonicalDecisionTupleWrite(sessionId: number): Promise<void> {
  // Mirrors phase-controller.ts ~L3895-L3911 (finalizeSession).
  if (!legacyTerminalWriteShouldBypass()) {
    const receipt = await legacyWritePublicationStateColumns(
      sessionId,
      "certified",
      "OK",
      "valid",
      null,
      null,
      null,
    );
    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      publicationState: receipt.publicationState,
      publicationReasonCode: receipt.publicationReasonCode,
      synthValidationState: receipt.synthValidationState,
    });
  }
}

async function simulateMidPhaseHardlockTupleWrite(sessionId: number): Promise<void> {
  // Mirrors phase-controller.ts ~L8069-L8079 (advanceSessionInner).
  const isHardlocked = true;
  if (isHardlocked) {
    if (!legacyTerminalWriteShouldBypass()) {
      await legacyWriteFinalizationStatusColumns(
        sessionId,
        "hardlocked",
        "hardlocked",
        "Session hardlocked due to integrity violation",
      );
    }
  }
}

describe("Task #1059 — phase-controller V2 gate, runtime semantics", () => {
  beforeEach(() => {
    updateSessionPublicationStateMock.mockClear();
    updateSessionAdaptiveIntelligenceMock.mockClear();
    updateSessionFinalizationStatusMock.mockClear();
  });
  afterEach(() => {
    __setTerminalOutcomeV2FlagForTests(null);
  });

  describe("post-canonical-decision tuple write (finalizeSession ~L3897)", () => {
    it("does NOT fire when TERMINAL_OUTCOME_V2 is ON — V2 owns publication state", async () => {
      __setTerminalOutcomeV2FlagForTests(true);
      expect(legacyTerminalWriteShouldBypass()).toBe(true);

      await simulatePostCanonicalDecisionTupleWrite(101);

      expect(updateSessionPublicationStateMock).not.toHaveBeenCalled();
      expect(updateSessionAdaptiveIntelligenceMock).not.toHaveBeenCalled();
    });

    it("DOES fire when TERMINAL_OUTCOME_V2 is OFF — V1 behaviour preserved", async () => {
      __setTerminalOutcomeV2FlagForTests(false);
      expect(legacyTerminalWriteShouldBypass()).toBe(false);

      await simulatePostCanonicalDecisionTupleWrite(102);

      expect(updateSessionPublicationStateMock).toHaveBeenCalledTimes(1);
      expect(updateSessionPublicationStateMock).toHaveBeenCalledWith(102, {
        publicationState: "certified",
        publicationReasonCode: "OK",
        r6OutcomeReason: null,
        synthValidationState: "valid",
        advisoryReason: null,
        withholdReason: null,
      });
      expect(updateSessionAdaptiveIntelligenceMock).toHaveBeenCalledTimes(1);
      expect(updateSessionAdaptiveIntelligenceMock).toHaveBeenCalledWith(102, {
        publicationState: "certified",
        publicationReasonCode: "OK",
        synthValidationState: "valid",
      });
    });
  });

  describe("mid-phase hardlock tuple write (advanceSessionInner ~L8071)", () => {
    it("does NOT fire when TERMINAL_OUTCOME_V2 is ON — V2 owns the hardlock tuple", async () => {
      __setTerminalOutcomeV2FlagForTests(true);
      expect(legacyTerminalWriteShouldBypass()).toBe(true);

      await simulateMidPhaseHardlockTupleWrite(201);

      expect(updateSessionFinalizationStatusMock).not.toHaveBeenCalled();
    });

    it("DOES fire when TERMINAL_OUTCOME_V2 is OFF — V1 behaviour preserved", async () => {
      __setTerminalOutcomeV2FlagForTests(false);
      expect(legacyTerminalWriteShouldBypass()).toBe(false);

      await simulateMidPhaseHardlockTupleWrite(202);

      expect(updateSessionFinalizationStatusMock).toHaveBeenCalledTimes(1);
      expect(updateSessionFinalizationStatusMock).toHaveBeenCalledWith(
        202,
        "hardlocked",
        "hardlocked",
        "Session hardlocked due to integrity violation",
      );
    });
  });
});
