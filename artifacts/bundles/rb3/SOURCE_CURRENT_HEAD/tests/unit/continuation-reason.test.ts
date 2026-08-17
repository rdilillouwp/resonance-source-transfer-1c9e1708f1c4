// Task #902 — unit tests for the continuation reason classifier.

import { describe, expect, it } from "vitest";
import { classifyContinuationReason } from "../../server/lib/runtime/continuation-reason";

describe("classifyContinuationReason", () => {
  it("returns 'other' when finish reason is not a truncation signal", () => {
    expect(classifyContinuationReason("stop", "anything")).toBe("other");
    expect(classifyContinuationReason("tool_call", "{")).toBe("other");
  });

  it("flags partial JSON tails as 'partial_json'", () => {
    const tail = '{"phase": "phase_1", "items": [{"name": "x", "value": 1';
    expect(classifyContinuationReason("length", tail)).toBe("partial_json");
    // Unclosed array
    const arr = '{"items": [1, 2, 3, 4';
    expect(classifyContinuationReason("max_tokens", arr)).toBe("partial_json");
  });

  it("flags mid-section markdown as 'incomplete_section_marker'", () => {
    const out = "# Section A\n- item one\n- item two\n## Section B\n- item three (no newline at end)";
    // No trailing newline + has section markers in tail → incomplete marker
    expect(classifyContinuationReason("length", out)).toBe("incomplete_section_marker");
  });

  it("falls back to 'hit_max_tokens' when truncation has no other signal", () => {
    const out = "balanced text content ending cleanly with a newline\n";
    expect(classifyContinuationReason("length", out)).toBe("hit_max_tokens");
  });
});
