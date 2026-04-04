/**
 * IDM SUBSYSTEM TEST — NOT A CORE PLATFORM TEST
 *
 * This file tests the decision-serializers module, which is part of the
 * Irreversible Decision Mode (IDM) execution branch. IDM is a specialized
 * internal feature path that produces a structured output format with named
 * sections (Decision, Why this is the right call, Main risk, etc.).
 *
 * These tests are NOT representative of the standard protocol output contract.
 * Standard protocol output is tested in tests/e2e/protocol.spec.ts (Tier 3C).
 * IDM-specific E2E assertions are isolated in Tier 3D of that file.
 */

import { validatePublicOutputClean, buildLockedPublicResponse, LOCKED_FAILURE_RESPONSE } from "../lib/runtime/decision-serializers";
import type { LockedResponseFields } from "../lib/runtime/decision-serializers";

describe("validatePublicOutputClean — phase keyword fix", () => {
  test("passes output containing common English word 'phase'", () => {
    const output = `Decision\nMove to the next phase of your career.\n\nWhy this is the right call\nThis decision aligns with your goals.\n\nMain risk\nThe transition phase may be challenging.\n\nWhat would change the answer\nIf the market changes.\n\nWhat to do next\nAccept the offer.`;
    const result = validatePublicOutputClean(output);
    expect(result.clean).toBe(true);
    expect(result.violations).toHaveLength(0);
  });

  test("blocks output containing internal system leak 'PHASE EXECUTOR'", () => {
    const output = `Decision\nAccept the offer.\n\nWhy this is the right call\nPHASE EXECUTOR ran successfully.\n\nMain risk\nNone.\n\nWhat would change the answer\nIf conditions change.\n\nWhat to do next\nSign the contract.`;
    const result = validatePublicOutputClean(output);
    expect(result.clean).toBe(false);
    expect(result.violations.some(v => v.includes("PHASE EXECUTOR"))).toBe(true);
  });

  test("blocks output containing internal system leak 'PHASE CONTROLLER'", () => {
    const output = "PHASE CONTROLLER triggered retry on output.";
    const result = validatePublicOutputClean(output);
    expect(result.clean).toBe(false);
  });

  test("blocks output containing internal system leak 'PHASE RUNNER'", () => {
    const output = "The PHASE RUNNER loop completed 3 iterations.";
    const result = validatePublicOutputClean(output);
    expect(result.clean).toBe(false);
  });

  test("passes output with 'phase' in various natural contexts", () => {
    const phrases = [
      "This is the initial phase of treatment.",
      "Phase one begins tomorrow.",
      "During the planning phase, you should consult an advisor.",
      "The next phase is implementation.",
      "Each phase of the project carries risk.",
    ];
    for (const phrase of phrases) {
      const result = validatePublicOutputClean(phrase);
      const phaseViolations = result.violations.filter(v => v.toLowerCase().includes("phase"));
      expect(phaseViolations).toHaveLength(0);
    }
  });
});

describe("validatePublicOutputClean — nextAction sentence enforcement", () => {
  test("cleanliness gate itself does not block multi-sentence nextAction content (builder handles it)", () => {
    const output = `Decision\nAccept the offer.\n\nWhy this is the right call\nThis is the right move for your career.\n\nMain risk\nThe transition may be difficult.\n\nWhat would change the answer\nIf salary drops significantly.\n\nWhat to do next\nSchedule a call with HR. Then review the contract terms.`;
    const result = validatePublicOutputClean(output);
    const actionErrors = result.violations.filter(v => v.toLowerCase().includes("sentence"));
    expect(actionErrors).toHaveLength(0);
  });
});

describe("buildLockedPublicResponse — nextAction 2-sentence auto-truncation (Task #509 regression)", () => {
  const baseFields: LockedResponseFields = {
    decision: "Accept the job offer",
    why: "The compensation increase resolves the core financial pressure that has been building for the past year. Delaying costs more than acting. The current role has a hard ceiling that won't change. Staying becomes increasingly irrational as the offer window closes.",
    primaryRisk: "The new role may have a steeper learning curve than expected",
    reversal: "If salary expectations change; If a better alternative emerges",
    nextAction: "Schedule a call with the hiring manager. Then review the contract terms carefully.",
    trustLine: "Clear financial signal supports this move.",
    confidence: "High",
    dominantConstraint: "financial pressure in the current role",
    monitorSignal: "Review decision if compensation gap narrows",
  };

  test("auto-truncates 2-sentence nextAction and returns non-null non-failure output", () => {
    const result = buildLockedPublicResponse(baseFields);
    expect(result).not.toBeNull();
    expect(result).not.toBe(LOCKED_FAILURE_RESPONSE);
  });

  test("truncated output contains only one sentence for What to do next", () => {
    const result = buildLockedPublicResponse(baseFields);
    expect(result).not.toBeNull();
    if (!result) return;
    const lines = result.split("\n");
    const actionTitleIdx = lines.findIndex(l => l.trim() === "What to do next");
    expect(actionTitleIdx).toBeGreaterThanOrEqual(0);
    const actionContentIdx = lines.findIndex((l, i) => i > actionTitleIdx && l.trim().length > 0);
    expect(actionContentIdx).toBeGreaterThanOrEqual(0);
    const actionContent = lines[actionContentIdx].trim();
    const sentenceMatches = actionContent.match(/[^.!?]+[.!?]+/g) || [];
    expect(sentenceMatches.length).toBeLessThanOrEqual(1);
  });
});
