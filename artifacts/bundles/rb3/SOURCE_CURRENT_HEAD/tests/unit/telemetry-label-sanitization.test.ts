/**
 * Unit tests for telemetry label sanitization.
 *
 * Verifies the PUBLIC_EVENT_LABELS map and the sanitizeEventLabel/
 * sanitizePhaseName helpers enforce the role-based display contract:
 *   - Admin users see raw internal event types
 *   - Public users see plain-language labels
 *   - Unknown events produce "Analysis update" for public
 */

import { describe, it, expect } from "vitest";
import {
  PUBLIC_EVENT_LABELS,
  sanitizeEventLabel,
  sanitizePhaseName,
} from "../../client/src/lib/telemetry-labels";

const REQUIRED_EVENT_TYPES: Array<[string, string]> = [
  ["retry_scheduled",       "Retrying a step that needs more work"],
  ["module_started",        "Starting the next analysis step"],
  ["module_completed",      "Completed an analysis step"],
  ["phase_started",         "Analyzing this part of the question"],
  ["phase_completed",       "Finished part of the analysis"],
  ["synthesis_started",     "Building the final answer"],
  ["synthesis_completed",   "Final answer prepared"],
  ["finalization_started",  "Checking whether the answer can be released"],
  ["finalization_completed","Analysis complete"],
];

describe("PUBLIC_EVENT_LABELS — required event types", () => {
  it.each(REQUIRED_EVENT_TYPES)(
    "maps '%s' to '%s'",
    (eventType, expectedLabel) => {
      expect(PUBLIC_EVENT_LABELS[eventType]).toBe(expectedLabel);
    }
  );
});

describe("sanitizeEventLabel", () => {
  it("returns raw event type for admin users", () => {
    for (const [eventType] of REQUIRED_EVENT_TYPES) {
      expect(sanitizeEventLabel(eventType, true)).toBe(eventType);
    }
  });

  it("returns plain-language label for public users", () => {
    for (const [eventType, expectedLabel] of REQUIRED_EVENT_TYPES) {
      expect(sanitizeEventLabel(eventType, false)).toBe(expectedLabel);
    }
  });

  it("returns 'Analysis update' for unknown event types when public", () => {
    expect(sanitizeEventLabel("unknown_internal_event", false)).toBe("Analysis update");
    expect(sanitizeEventLabel("phase_router_resolved", false)).toBe("Analysis update");
    expect(sanitizeEventLabel("", false)).toBe("Analysis update");
  });

  it("returns raw label for unknown event types when admin", () => {
    expect(sanitizeEventLabel("unknown_internal_event", true)).toBe("unknown_internal_event");
  });
});

describe("sanitizePhaseName", () => {
  it("returns phase name for admin users", () => {
    expect(sanitizePhaseName("Epistemic Calibration", true)).toBe("Epistemic Calibration");
    expect(sanitizePhaseName("Grounding Pass", true)).toBe("Grounding Pass");
  });

  it("returns null for public users (phase names suppressed)", () => {
    expect(sanitizePhaseName("Epistemic Calibration", false)).toBeNull();
    expect(sanitizePhaseName("Grounding Pass", false)).toBeNull();
  });

  it("returns null when phaseName is undefined regardless of role", () => {
    expect(sanitizePhaseName(undefined, true)).toBeNull();
    expect(sanitizePhaseName(undefined, false)).toBeNull();
  });
});
