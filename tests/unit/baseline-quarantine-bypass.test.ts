// ═══════════════════════════════════════════════════════════════════════════
// Task #1066 — UNIT tests for the baseline-quarantine V2 bypass helper.
//
// These tests pin the strict-AND precondition spelled out in the helper's
// module docblock: canonical authority + V2 lock marker + publicationState.
//
// Anything weaker (publicationState alone, lock-marker alone, etc.) MUST
// return false. This guards against regressions where a future contributor
// "softens" the helper to accept publicationState by itself, which would
// silently re-open the original Task #754 quarantine bug.
// ═══════════════════════════════════════════════════════════════════════════

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { hasPersistedV2TerminalOutcome } from "../../server/lib/runtime/baseline-quarantine-bypass";
import {
  __resetTerminalOutcomeV2FlagForTests,
  __setTerminalOutcomeV2FlagForTests,
} from "../../server/lib/runtime/terminal-outcome/feature-flag";

beforeEach(() => {
  __setTerminalOutcomeV2FlagForTests(true);
});
afterEach(() => {
  __resetTerminalOutcomeV2FlagForTests();
});

const validV2Marker = { terminalStateLocked: true };

describe("hasPersistedV2TerminalOutcome — strict-AND precondition", () => {
  describe("the bypass MUST fire (returns true)", () => {
    it.each(["certified", "advisory", "withheld", "failed"] as const)(
      "publicationState=%s + V2 lock + V2 flag on → true",
      (publicationState) => {
        expect(
          hasPersistedV2TerminalOutcome({
            publicationState,
            adaptiveIntelligence: validV2Marker,
          }),
        ).toBe(true);
      },
    );

    it("ignores other AI-envelope keys around the lock marker", () => {
      expect(
        hasPersistedV2TerminalOutcome({
          publicationState: "certified",
          adaptiveIntelligence: {
            ...validV2Marker,
            confidenceLevel: "HIGH",
            terminalClass: "FAILED_PHASE_GATE", // unrelated noise
            arbitraryNested: { a: 1 },
          },
        }),
      ).toBe(true);
    });

    it("ignores a stale flag-off request because canonical delivery cannot be disabled", () => {
      __setTerminalOutcomeV2FlagForTests(false);
      expect(
        hasPersistedV2TerminalOutcome({
          publicationState: "certified",
          adaptiveIntelligence: validV2Marker,
        }),
      ).toBe(true);
    });
  });

  describe("the bypass MUST NOT fire (returns false)", () => {
    it("publicationState alone (no lock marker) does NOT bypass", () => {
      // This is the central non-regression: a legacy row may have
      // publication_state set without ever having gone through the V2
      // writer. It must remain quarantined under the original Task #754
      // rules.
      expect(
        hasPersistedV2TerminalOutcome({
          publicationState: "certified",
          adaptiveIntelligence: { someOtherKey: 1 },
        }),
      ).toBe(false);
    });

    it("lock marker alone (no publicationState) does NOT bypass", () => {
      expect(
        hasPersistedV2TerminalOutcome({
          publicationState: null,
          adaptiveIntelligence: validV2Marker,
        }),
      ).toBe(false);
    });

    it("publicationState='in_progress' (not a V2 value) does NOT bypass", () => {
      expect(
        hasPersistedV2TerminalOutcome({
          publicationState: "in_progress",
          adaptiveIntelligence: validV2Marker,
        }),
      ).toBe(false);
    });

    it("terminalStateLocked=false does NOT bypass", () => {
      expect(
        hasPersistedV2TerminalOutcome({
          publicationState: "certified",
          adaptiveIntelligence: { terminalStateLocked: false },
        }),
      ).toBe(false);
    });

    it("terminalStateLocked='true' (string, not boolean) does NOT bypass", () => {
      // Strict equality with the boolean `true` — defends against accidental
      // serialization of the marker as a string from any future code path.
      expect(
        hasPersistedV2TerminalOutcome({
          publicationState: "certified",
          adaptiveIntelligence: { terminalStateLocked: "true" as unknown as boolean },
        }),
      ).toBe(false);
    });

    it("null adaptiveIntelligence does NOT bypass", () => {
      expect(
        hasPersistedV2TerminalOutcome({
          publicationState: "certified",
          adaptiveIntelligence: null,
        }),
      ).toBe(false);
    });

    it("undefined adaptiveIntelligence does NOT bypass", () => {
      expect(
        hasPersistedV2TerminalOutcome({
          publicationState: "certified",
          adaptiveIntelligence: undefined,
        }),
      ).toBe(false);
    });

    it("non-string publicationState does NOT bypass", () => {
      expect(
        hasPersistedV2TerminalOutcome({
          publicationState: 42 as unknown as string,
          adaptiveIntelligence: validV2Marker,
        }),
      ).toBe(false);
    });
  });
});
