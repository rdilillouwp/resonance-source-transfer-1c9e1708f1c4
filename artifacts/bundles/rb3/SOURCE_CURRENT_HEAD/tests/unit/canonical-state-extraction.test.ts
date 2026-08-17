/**
 * Task #1140 — code-review fix: integration-flavored unit tests for the
 * canonical-publication-state extraction helper used by
 * `buildPublicResponseForSession`.
 *
 * Architect found that the assembler-level mapping was tested but the
 * extraction from a persisted session row was not. These tests close
 * that gap by exercising the small pure helper that walks
 * `session.finalStatus` then `session.terminalAssessment.delivery_tier`,
 * and feeds the result into the assembler's `canonicalPublicationState`
 * option.
 */

import { describe, test, expect } from "vitest";
import { extractCanonicalPublicationState } from "../../server/lib/runtime/output/public-response-for-session";

describe("extractCanonicalPublicationState (Task #1140)", () => {
  test("reads canonical certified from finalStatus column", () => {
    expect(extractCanonicalPublicationState({ finalStatus: "certified" })).toBe("certified");
  });

  test("reads canonical advisory from finalStatus column", () => {
    expect(extractCanonicalPublicationState({ finalStatus: "advisory" })).toBe("advisory");
  });

  test("reads canonical withheld from finalStatus column", () => {
    expect(extractCanonicalPublicationState({ finalStatus: "withheld" })).toBe("withheld");
  });

  test("coerces legacy upper-case CERTIFIED -> certified", () => {
    expect(extractCanonicalPublicationState({ finalStatus: "CERTIFIED" })).toBe("certified");
  });

  test("coerces legacy PROVISIONAL -> advisory", () => {
    expect(extractCanonicalPublicationState({ finalStatus: "PROVISIONAL" })).toBe("advisory");
  });

  test("coerces legacy FAILED -> withheld", () => {
    expect(extractCanonicalPublicationState({ finalStatus: "FAILED" })).toBe("withheld");
  });

  test("falls back to terminalAssessment.delivery_tier when finalStatus is null", () => {
    expect(
      extractCanonicalPublicationState({
        finalStatus: null,
        terminalAssessment: { delivery_tier: "certified" },
      }),
    ).toBe("certified");
  });

  test("falls back to terminalAssessment.delivery_tier when finalStatus is non-canonical", () => {
    // "in_progress", "knowledge_gap", and "degraded" are not terminal
    // states — they are diagnostic markers. The extractor must skip
    // past them and fall through to the assessment payload.
    expect(
      extractCanonicalPublicationState({
        finalStatus: "in_progress",
        terminalAssessment: { delivery_tier: "advisory" },
      }),
    ).toBe("advisory");

    expect(
      extractCanonicalPublicationState({
        finalStatus: "degraded",
        terminalAssessment: { delivery_tier: "withheld" },
      }),
    ).toBe("withheld");

    expect(
      extractCanonicalPublicationState({
        finalStatus: "knowledge_gap",
        terminalAssessment: { delivery_tier: "certified" },
      }),
    ).toBe("certified");
  });

  test("returns null when neither source carries a recognizable canonical state", () => {
    expect(extractCanonicalPublicationState({})).toBeNull();
    expect(extractCanonicalPublicationState({ finalStatus: null })).toBeNull();
    expect(extractCanonicalPublicationState({ finalStatus: "in_progress" })).toBeNull();
    expect(
      extractCanonicalPublicationState({
        finalStatus: "in_progress",
        terminalAssessment: null,
      }),
    ).toBeNull();
    expect(
      extractCanonicalPublicationState({
        finalStatus: "in_progress",
        terminalAssessment: { delivery_tier: "in_progress" },
      }),
    ).toBeNull();
  });

  test("finalStatus wins over terminalAssessment when both are canonical", () => {
    // The column is the durable source of truth. The embedded
    // assessment payload is only a fallback for legacy rows.
    expect(
      extractCanonicalPublicationState({
        finalStatus: "certified",
        terminalAssessment: { delivery_tier: "withheld" },
      }),
    ).toBe("certified");
  });

  test("ignores unrecognized terminalAssessment shapes safely", () => {
    expect(
      extractCanonicalPublicationState({
        finalStatus: null,
        terminalAssessment: { wrong_key: "certified" } as unknown as { delivery_tier?: unknown },
      }),
    ).toBeNull();
    expect(
      extractCanonicalPublicationState({
        finalStatus: null,
        terminalAssessment: 42 as unknown as { delivery_tier?: unknown },
      }),
    ).toBeNull();
  });
});
