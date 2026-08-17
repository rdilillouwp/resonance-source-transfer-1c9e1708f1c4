/**
 * Task #905 — Streaming progress + warm-start unit tests.
 *
 * Verifies:
 *  1. Progress events are recorded in arrival order with monotonic timing
 *  2. Terminal-event latch fires only once but later terminals are still recorded
 *  3. Per-phase timing (entered → completed) is captured automatically
 *  4. Warm-start refuses ineligible phases (validator-fail, unstable, deps unresolved)
 *  5. Warm-start prepares an artefact for an eligible phase and tags attemptVersion
 *  6. invalidateForPhase tears down the artefact and recursively any dependents
 *  7. Draft synthesis state is *separate* from any final synthesis structure
 *  8. mapAuditActionToProgressEvent ignores internal actions
 */

import { describe, test, expect, beforeEach } from "vitest";
import { progressStream, mapAuditActionToProgressEvent } from "../../server/lib/runtime/progress-stream";
import {
  prepareFromPhase,
  invalidateForPhase,
  getDraftSynthesisState,
  getPreparedArtifacts,
  computeRuntimeVersion,
  __resetWarmStartForTests,
} from "../../server/lib/runtime/synthesis-warm-start";
import { isDraftSynthesis, isFinalSynthesis, TERMINAL_PROGRESS_EVENT_TYPES } from "../../shared/streaming-events";

beforeEach(() => {
  progressStream.__resetForTests();
  __resetWarmStartForTests();
});

describe("progressStream — event ordering and timing", () => {
  test("records events in arrival order with non-decreasing monotonicMs", async () => {
    const sid = 1001;
    progressStream.emit_(sid, "session_started");
    await new Promise(r => setTimeout(r, 10));
    progressStream.emit_(sid, "phase_entered", { phaseId: "phase_1", phaseName: "Bootstrap" });
    await new Promise(r => setTimeout(r, 10));
    progressStream.emit_(sid, "phase_completed", { phaseId: "phase_1", phaseName: "Bootstrap" });

    const events = progressStream.getEvents(sid);
    expect(events.map(e => e.eventType)).toEqual(["session_started", "phase_entered", "phase_completed"]);
    for (let i = 1; i < events.length; i++) {
      expect(events[i].monotonicMs).toBeGreaterThanOrEqual(events[i - 1].monotonicMs);
    }
    // Phase timing computed automatically.
    expect(events[2].timingMs).toBeGreaterThanOrEqual(0);
  });

  test("terminal latch records first terminal time but allows later terminals to be recorded", () => {
    const sid = 1002;
    progressStream.emit_(sid, "phase_completed", { phaseId: "p1" });
    progressStream.emit_(sid, "delivery_ready");
    expect(progressStream.isTerminal(sid)).toBe(true);
    const t1 = progressStream.getTimings(sid)!.totalDurationMs;
    progressStream.emit_(sid, "certified");
    // Total duration latches at the FIRST terminal — does not move forward.
    expect(progressStream.getTimings(sid)!.totalDurationMs).toBe(t1);
    const events = progressStream.getEvents(sid);
    expect(events.filter(e => TERMINAL_PROGRESS_EVENT_TYPES.has(e.eventType)).length).toBe(2);
  });

  test("`since` cursor returns only newer events", async () => {
    const sid = 1003;
    progressStream.emit_(sid, "session_started");
    const cursor = progressStream.getEvents(sid).at(-1)!.monotonicMs;
    await new Promise(r => setTimeout(r, 5));
    progressStream.emit_(sid, "phase_entered", { phaseId: "p1" });
    const after = progressStream.getEvents(sid, cursor);
    expect(after.length).toBe(1);
    expect(after[0].eventType).toBe("phase_entered");
  });
});

describe("synthesis warm-start — eligibility and invalidation", () => {
  test("refuses ineligible phases without preparing", () => {
    const sid = 2001;
    expect(prepareFromPhase(sid, "x", {
      phaseId: "p1", attemptVersion: 1,
      validatorPassed: false, stable: true, dependenciesResolved: true,
    })).toMatchObject({ prepared: false, reason: "validator_not_passed" });

    expect(prepareFromPhase(sid, "x", {
      phaseId: "p1", attemptVersion: 1,
      validatorPassed: true, stable: false, dependenciesResolved: true,
    })).toMatchObject({ prepared: false, reason: "phase_unstable" });

    expect(prepareFromPhase(sid, "x", {
      phaseId: "p1", attemptVersion: 1,
      validatorPassed: true, stable: true, dependenciesResolved: false,
    })).toMatchObject({ prepared: false, reason: "dependencies_unresolved" });

    expect(prepareFromPhase(sid, "", {
      phaseId: "p1", attemptVersion: 1,
      validatorPassed: true, stable: true, dependenciesResolved: true,
    })).toMatchObject({ prepared: false, reason: "empty_output" });

    expect(getPreparedArtifacts(sid)).toHaveLength(0);
  });

  test("prepares an artefact and updates draft state for eligible phases", () => {
    const sid = 2002;
    const out = "DECISION: do it\nEVIDENCE: because\n";
    const r = prepareFromPhase(sid, out, {
      phaseId: "p1", attemptVersion: 1,
      validatorPassed: true, stable: true, dependenciesResolved: true,
    });
    expect(r.prepared).toBe(true);
    expect(r.artifact?.attemptVersion).toBe(1);
    expect(r.artifact?.sectionMarkers).toEqual(expect.arrayContaining(["DECISION", "EVIDENCE"]));
    const draft = getDraftSynthesisState(sid)!;
    expect(isDraftSynthesis(draft)).toBe(true);
    // Strictly typed call — DraftSynthesisState is a member of the
    // SynthesisState union so isFinalSynthesis accepts it without `any`.
    expect(isFinalSynthesis(draft)).toBe(false);
    expect(draft.preparedFromPhases).toContain("p1");
  });

  test("invalidateForPhase clears artefact and cascades to declared dependents", () => {
    const sid = 2003;
    prepareFromPhase(sid, "A", {
      phaseId: "p1", attemptVersion: 1,
      validatorPassed: true, stable: true, dependenciesResolved: true,
      dependents: ["p2"],
    });
    prepareFromPhase(sid, "B", {
      phaseId: "p2", attemptVersion: 1,
      validatorPassed: true, stable: true, dependenciesResolved: true,
    });
    expect(getPreparedArtifacts(sid)).toHaveLength(2);

    const removed = invalidateForPhase(sid, "p1");
    expect(removed.sort()).toEqual(["p1", "p2"]);
    expect(getPreparedArtifacts(sid)).toHaveLength(0);
    const draft = getDraftSynthesisState(sid)!;
    expect(draft.invalidated).toBe(true);
    expect(draft.preparedFromPhases).toEqual([]);
  });

  test("re-preparing same (phase, attemptVersion) is idempotent", () => {
    const sid = 2004;
    const r1 = prepareFromPhase(sid, "out", {
      phaseId: "p1", attemptVersion: 2,
      validatorPassed: true, stable: true, dependenciesResolved: true,
    });
    const r2 = prepareFromPhase(sid, "out", {
      phaseId: "p1", attemptVersion: 2,
      validatorPassed: true, stable: true, dependenciesResolved: true,
    });
    expect(r1.artifact?.preparedAt).toBe(r2.artifact?.preparedAt);
  });
});

describe("audit-action → progress-event mapping", () => {
  test("maps known actions and ignores internal-only or non-terminal failure actions", () => {
    expect(mapAuditActionToProgressEvent("phase_passed")).toBe("phase_completed");
    // Critical: phase_failed is retriable and MUST NOT mirror to a terminal
    // "failed" event. Terminal "failed" is emitted only at finalisation.
    expect(mapAuditActionToProgressEvent("phase_failed")).toBeNull();
    expect(mapAuditActionToProgressEvent("retry_triggered")).toBe("retry_in_progress");
    expect(mapAuditActionToProgressEvent("validation_started")).toBe("validation_in_progress");
    expect(mapAuditActionToProgressEvent("session_certified")).toBe("certified");
    expect(mapAuditActionToProgressEvent("runtime_spine")).toBeNull();
    expect(mapAuditActionToProgressEvent("internal_debug_only")).toBeNull();
  });
});

describe("warm-start eligibility against retry-exhausted best-available outputs", () => {
  test("a phase whose validatorResults.passed is false is INELIGIBLE for warm-start prep, even when status === 'passed'", () => {
    // The retry-manager's fail-open path returns status='passed' with
    // validatorResults.passed=false when the retry budget is exhausted.
    // The audit-logger's warm-start gate must reject these outputs so
    // the synthesizer never sees draft prep seeded from a failed
    // validation result.
    const sid = 5101;
    // Mirror the audit-logger eligibility predicate.
    const result = {
      status: "passed" as const,
      output: "best-available output text",
      validatorResults: { passed: false },
      hardlockReason: undefined as string | undefined,
    };
    const validator = result.validatorResults as { passed?: boolean } | undefined;
    const validatorTrulyPassed =
      result.status === "passed" && validator?.passed === true;
    expect(validatorTrulyPassed).toBe(false);
    // Confirm the warm-start preparer itself rejects when validatorPassed=false.
    const r = prepareFromPhase(sid, result.output, {
      phaseId: "phase_5",
      attemptVersion: 99,
      validatorPassed: false,
      stable: true,
      dependenciesResolved: true,
    });
    expect(r.prepared).toBe(false);
    expect(r.reason).toBe("validator_not_passed");
  });

  test("a clean phase pass with validatorResults.passed === true IS eligible", () => {
    const sid = 5102;
    const result = {
      status: "passed" as const,
      output: "clean validated output\nLine 2\n",
      validatorResults: { passed: true },
    };
    const r = prepareFromPhase(sid, result.output, {
      phaseId: "phase_3",
      attemptVersion: 1,
      validatorPassed: result.validatorResults.passed === true,
      stable: true,
      dependenciesResolved: true,
    });
    expect(r.prepared).toBe(true);
  });
});

describe("terminal events are emitted only at real boundaries", () => {
  test("synthesis_completed audit action is NOT mapped to a terminal event", () => {
    // Synthesis completion is a stage boundary, not a delivery boundary.
    // Mapping it to a terminal type would risk premature latching before
    // the resolver / finalisation gate has had a chance to withhold.
    expect(mapAuditActionToProgressEvent("final_synthesis_completed")).toBeNull();
  });
  test("phase_failed is NOT mapped to a terminal event (retriable)", () => {
    const m = mapAuditActionToProgressEvent("phase_failed");
    const TERMINAL = new Set(["delivery_ready", "withheld", "failed", "certified", "provisional"]);
    expect(m === null || !TERMINAL.has(m)).toBe(true);
  });
});

describe("failed terminal latch", () => {
  test("a `failed` event latches terminalReached and is sticky against further events", () => {
    const sid = 4101;
    const ps = progressStream;
    expect(ps.isTerminal(sid)).toBe(false);
    ps.emit_(sid, "failed", { meta: { finalStatus: "failed" } });
    expect(ps.isTerminal(sid)).toBe(true);
    // Late post-terminal emissions must not unlatch.
    ps.emit_(sid, "phase_entered", { phaseId: "p99" });
    expect(ps.isTerminal(sid)).toBe(true);
  });
});

describe("warm-start runtimeVersion freshness key", () => {
  test("computeRuntimeVersion changes when the synthesis model env var changes", () => {
    const prev = process.env.OPENAI_SYNTHESIS_MODEL;
    process.env.OPENAI_SYNTHESIS_MODEL = "model-A";
    const vA = computeRuntimeVersion();
    process.env.OPENAI_SYNTHESIS_MODEL = "model-B";
    const vB = computeRuntimeVersion();
    if (prev === undefined) delete process.env.OPENAI_SYNTHESIS_MODEL;
    else process.env.OPENAI_SYNTHESIS_MODEL = prev;
    expect(vA).not.toEqual(vB);
    expect(vA).toMatch(/model:model-A/);
    expect(vB).toMatch(/model:model-B/);
  });

  test("prepared artefact records the current runtimeVersion", async () => {
    const sid = 7301;
    const prev = process.env.OPENAI_SYNTHESIS_MODEL;
    process.env.OPENAI_SYNTHESIS_MODEL = "rv-test-model";
    const result = await prepareFromPhase(sid, "DECISION: ok\nEVIDENCE: yes", {
      phaseId: "phase_1",
      attemptVersion: 1,
      stable: true,
      validatorPassed: true,
      dependenciesResolved: true,
    });
    if (prev === undefined) delete process.env.OPENAI_SYNTHESIS_MODEL;
    else process.env.OPENAI_SYNTHESIS_MODEL = prev;
    expect(result.prepared).toBe(true);
    const arts = getPreparedArtifacts(sid);
    expect(arts.length).toBe(1);
    expect((arts[0] as any).runtimeVersion).toMatch(/model:rv-test-model/);
  });
});

describe("warm-start downstream invalidation cascade by phase order", () => {
  test("invalidating an upstream phase also drops prep for any later phase", async () => {
    const sid = 7401;
    for (const pid of ["phase_2", "phase_3", "phase_5"]) {
      await prepareFromPhase(sid, `DECISION: ${pid}`, {
        phaseId: pid,
        attemptVersion: 1,
        stable: true,
        validatorPassed: true,
        dependenciesResolved: true,
      });
    }
    expect(getPreparedArtifacts(sid).map(a => a.phaseId).sort()).toEqual(["phase_2", "phase_3", "phase_5"]);
    const removed = invalidateForPhase(sid, "phase_3");
    // phase_3 itself + all downstream (phase_5) must be removed; phase_2 retained.
    expect(removed.sort()).toEqual(["phase_3", "phase_5"]);
    expect(getPreparedArtifacts(sid).map(a => a.phaseId)).toEqual(["phase_2"]);
  });
});

describe("warm-start consumption parity (advisory-only contract)", () => {
  test("verified-fresh artefact list filters out stale prep without changing phaseOutputs", () => {
    // Mirrors the verification logic inside synthesizeFinalAnswer:
    // an artefact is verified-fresh iff phaseOutputs contains a matching
    // phaseId AND the live output length matches the artefact's recorded
    // sourceLength. Mismatched artefacts are dropped — never used.
    const phaseOutputs = [
      { phaseId: "p1", output: "AAAA" }, // length 4 — fresh
      { phaseId: "p2", output: "BBBBBBBB" }, // length 8 — stale (artefact says 4)
      { phaseId: "p3", output: "CCC" }, // no artefact — irrelevant
    ];
    const artefacts = [
      { phaseId: "p1", sourceLength: 4, attemptVersion: 1, formatVersion: 1, sourceHash: "h1", headerLines: [], sectionMarkers: [], contextSnippet: "" },
      { phaseId: "p2", sourceLength: 4, attemptVersion: 1, formatVersion: 1, sourceHash: "h2", headerLines: [], sectionMarkers: [], contextSnippet: "" },
      { phaseId: "pX", sourceLength: 1, attemptVersion: 1, formatVersion: 1, sourceHash: "hX", headerLines: [], sectionMarkers: [], contextSnippet: "" },
    ];
    const verified = artefacts.filter(a => {
      const live = phaseOutputs.find(p => p.phaseId === a.phaseId);
      return !!live && typeof live.output === "string" && live.output.length === a.sourceLength;
    });
    expect(verified.map(v => v.phaseId)).toEqual(["p1"]);
    // phaseOutputs are not mutated — the substrate the synthesizer uses is
    // unchanged regardless of how many warm-start artefacts were supplied.
    expect(phaseOutputs.length).toBe(3);
    expect(phaseOutputs[0].output).toBe("AAAA");
  });
});

describe("retry-replacement and terminal-truth semantics", () => {
  test("a retry on a previously prepared phase invalidates prep and the next pass replaces it with the fresh attemptVersion", () => {
    const sid = 3001;
    // Initial pass at attempt 1.
    const r1 = prepareFromPhase(sid, "first output v1", {
      phaseId: "p1", attemptVersion: 1,
      validatorPassed: true, stable: true, dependenciesResolved: true,
    });
    expect(r1.prepared).toBe(true);
    expect(getPreparedArtifacts(sid).length).toBe(1);

    // Retry: invalidate prep first (as audit-logger.logPhaseExecution does on
    // non-passed status), then prepare again with bumped attempt version.
    invalidateForPhase(sid, "p1");
    expect(getPreparedArtifacts(sid).length).toBe(0);
    expect(getDraftSynthesisState(sid)?.invalidated).toBe(true);

    const r2 = prepareFromPhase(sid, "fresh output v2", {
      phaseId: "p1", attemptVersion: 2,
      validatorPassed: true, stable: true, dependenciesResolved: true,
    });
    expect(r2.prepared).toBe(true);
    const arts = getPreparedArtifacts(sid);
    expect(arts.length).toBe(1);
    expect(arts[0].attemptVersion).toBe(2);
    // The draft is back to non-invalidated since fresh prep landed.
    expect(getDraftSynthesisState(sid)?.invalidated).toBe(false);
  });

  test("terminal truth: only delivery_ready / withheld / failed / certified / provisional latch terminalReached", () => {
    const sid = 3002;
    progressStream.emit_(sid, "session_started");
    progressStream.emit_(sid, "phase_entered", { phaseId: "p1" });
    progressStream.emit_(sid, "phase_completed", { phaseId: "p1" });
    progressStream.emit_(sid, "retry_in_progress", { phaseId: "p1", attempt: 2 });
    progressStream.emit_(sid, "validation_in_progress", { phaseId: "p1" });
    progressStream.emit_(sid, "synthesis_prep_started");
    progressStream.emit_(sid, "synthesis_prep_completed", { phaseId: "p1" });
    progressStream.emit_(sid, "synthesis_started");
    progressStream.emit_(sid, "final_validation_started");
    expect(progressStream.isTerminal(sid)).toBe(false);
    progressStream.emit_(sid, "delivery_ready");
    expect(progressStream.isTerminal(sid)).toBe(true);
  });

  test("draft state never advertises status='final' even after many prep updates", () => {
    const sid = 3003;
    for (let i = 0; i < 5; i++) {
      prepareFromPhase(sid, `out-${i}`, {
        phaseId: `p${i}`, attemptVersion: 1,
        validatorPassed: true, stable: true, dependenciesResolved: true,
      });
    }
    const draft = getDraftSynthesisState(sid)!;
    expect(draft.status).toBe("draft");
    expect(isFinalSynthesis(draft)).toBe(false);
    expect(draft.preparedFromPhases).toHaveLength(5);
  });
});
