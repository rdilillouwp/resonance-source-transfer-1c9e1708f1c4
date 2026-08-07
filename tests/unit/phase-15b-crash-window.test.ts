/**
 * Task #2259 — regression coverage for the phase-15b pre-arbitration
 * crash-window claim (Task #2250 audit, Gap #4).
 *
 * The audit flagged `phase-15b-executor.ts`'s raw `db.update(sessions)`
 * write as a possible path for an unarbitrated candidate body to survive a
 * mid-session crash: if the write happened to touch `synthesizedOutput`
 * (the field `truthIntegrityGate` / `pickFinalAnswerCandidate` arbitrate
 * over), a crash between that write and finalization would leave a body on
 * the session row that never went through arbitration.
 *
 * These tests lock in the invariant that phase-15b's own raw write:
 *   1. Never includes `synthesizedOutput` or `standardOutput` in its
 *      payload (the two publishable-body columns the gate reads).
 *   2. Only ever writes its own diagnostic/behavioral fields.
 *   3. Simulates the crash-window scenario itself: phase-15b's write
 *      completes, then the "process" is treated as crashed (no
 *      finalization runs) — confirming there is no synthesized/standard
 *      body left on the row for a later read to serve without arbitration.
 *
 * A `Phase15BSessionUpdate` type (added in this task) makes reintroducing
 * either forbidden field a compile-time (`npx tsc --noEmit`) failure, not
 * just a runtime assertion — this test suite is the runtime-behavior half
 * of that guarantee.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

const auditLogMock = vi.fn().mockResolvedValue(undefined);
const behavioralEventsMock = vi.fn().mockResolvedValue([]);
const behavioralScoreMock = vi.fn().mockResolvedValue(undefined);
const createBehavioralScoreMock = vi.fn().mockResolvedValue({});
const updateBehavioralScoreMock = vi.fn().mockResolvedValue({});
const queryAcademicResearchMock = vi.fn().mockResolvedValue([]);
const callModelMock = vi.fn().mockResolvedValue({ output: "synthesis text" });

// Captures every payload passed to `.set(...)` on the raw `db.update(sessions)`
// call inside the executor, so we can assert on its shape directly.
const capturedSetPayloads: Record<string, unknown>[] = [];

vi.mock("../../server/storage", () => ({
  storage: {
    getBehavioralEventsBySession: (...args: unknown[]) => behavioralEventsMock(...args),
    getBehavioralResonanceScore: (...args: unknown[]) => behavioralScoreMock(...args),
    createBehavioralResonanceScore: (...args: unknown[]) => createBehavioralScoreMock(...args),
    updateBehavioralResonanceScore: (...args: unknown[]) => updateBehavioralScoreMock(...args),
    touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
    updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("../../server/lib/intelligence/research-data-service", () => ({
  queryAcademicResearch: (...args: unknown[]) => queryAcademicResearchMock(...args),
  extractSymbolicTermsFromSession: () => ["term1", "term2"],
}));

vi.mock("../../server/lib/intelligence/signal-psychology-mapper", () => ({
  mapSignalsToPsychology: () => ({
    totalViewDuration: 0,
    avgHoverTime: 0,
    scrollPauseCount: 0,
    clickThroughCount: 0,
    saveCount: 1,
    shareCount: 0,
    repeatViewCount: 0,
    abandonmentDetected: false,
    engagementScore: 5,
    conversionScore: 3,
    psychologicalSignals: [],
  }),
}));

vi.mock("../../server/lib/intelligence/symbol-behavior-correlator", () => ({
  correlateSymbolsWithBehavior: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../../server/lib/runtime/audit-logger", () => ({
  logSessionEvent: (...args: unknown[]) => auditLogMock(...args),
}));

vi.mock("../../server/lib/runtime/providers", () => ({
  callModel: (...args: unknown[]) => callModelMock(...args),
}));

vi.mock("../../server/db", () => ({
  db: {
    update: () => ({
      set: (payload: Record<string, unknown>) => {
        capturedSetPayloads.push(payload);
        return { where: vi.fn().mockResolvedValue(undefined) };
      },
    }),
  },
}));

import { executePhase15B } from "../../server/lib/runtime/executors/phase-15b-executor";

describe("Task #2259 — phase-15b pre-arbitration crash window", () => {
  beforeEach(() => {
    capturedSetPayloads.length = 0;
    vi.clearAllMocks();
    behavioralEventsMock.mockResolvedValue([]);
    behavioralScoreMock.mockResolvedValue(undefined);
    queryAcademicResearchMock.mockResolvedValue([]);
    callModelMock.mockResolvedValue({ output: "synthesis text" });
  });

  it("never writes synthesizedOutput or standardOutput in its raw session update", async () => {
    await executePhase15B({
      sessionId: 42,
      symbolStack: ["mirror", "threshold"],
      toneCodes: ["nostalgic"],
      archetypes: ["Sage"],
    });

    expect(capturedSetPayloads.length).toBe(1);
    const payload = capturedSetPayloads[0];
    expect(payload).not.toHaveProperty("synthesizedOutput");
    expect(payload).not.toHaveProperty("standardOutput");
  });

  it("only writes phase-15b's own diagnostic/behavioral fields", async () => {
    await executePhase15B({
      sessionId: 42,
      symbolStack: ["mirror"],
      toneCodes: [],
      archetypes: [],
    });

    const payload = capturedSetPayloads[0];
    const allowedKeys = new Set([
      "symbolStack",
      "toneCode",
      "archetypePrediction",
      "behavioralSignals",
      "researchCitations",
      "engagementScore",
      "conversionScore",
      "resonanceRating",
      "updatedAt",
    ]);
    for (const key of Object.keys(payload)) {
      expect(allowedKeys.has(key)).toBe(true);
    }
  });

  it("simulated crash-window: after phase-15b's write completes and the process 'crashes' before finalization, no candidate body exists on the write it made", async () => {
    // Phase-15b runs to completion (its own write succeeds)...
    await executePhase15B({
      sessionId: 99,
      symbolStack: ["flame"],
      toneCodes: ["defiant"],
      archetypes: ["Warrior"],
    });

    // ...then the "process" crashes here — finalization/arbitration never
    // runs. Simulate a reader picking up the session row exactly as
    // phase-15b left it (only its own captured write applied, nothing else).
    const rowAfterCrash: Record<string, unknown> = {
      synthesizedOutput: null,
      standardOutput: null,
      ...capturedSetPayloads[0],
    };

    // The truth-integrity gate's candidate picker requires a non-empty
    // synthesizedOutput or protocolOutput/standardOutput. Since phase-15b's
    // write never touches either, the row left behind after the simulated
    // crash carries no candidate body at all — there is nothing for a
    // reader to serve without arbitration having run.
    expect(rowAfterCrash.synthesizedOutput).toBeFalsy();
    expect(rowAfterCrash.standardOutput).toBeFalsy();
  });

  it("swallows session-update failures via the dedicated error log without throwing", async () => {
    // Even if the raw update call site throws, the executor must not let a
    // phase-15b storage failure propagate in a way that could bypass the
    // main finalization/arbitration path for the session.
    const throwingDb = await import("../../server/db");
    const originalUpdate = throwingDb.db.update;
    (throwingDb.db as unknown as { update: () => unknown }).update = () => ({
      set: () => ({
        where: vi.fn().mockRejectedValue(new Error("simulated write failure")),
      }),
    });

    await expect(
      executePhase15B({
        sessionId: 7,
        symbolStack: ["veil"],
        toneCodes: [],
        archetypes: [],
      }),
    ).resolves.toBeDefined();

    expect(auditLogMock).toHaveBeenCalledWith(
      7,
      "phase_15b_session_update_error",
      expect.objectContaining({ error: expect.any(String) }),
    );

    (throwingDb.db as unknown as { update: () => unknown }).update = originalUpdate;
  });
});
