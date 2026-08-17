import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetPerfInstrumentation1267CacheForTests,
  isPerfInstrumentation1267Enabled,
  recordPhase,
  recordSessionAggregate,
  recordSynthAttempt,
  recordSynthSummary,
} from "../../server/lib/runtime/perf-instrumentation-1267";

const PREFIX = "[PERF-1267]";

function captureLogs(): { lines: string[]; restore: () => void } {
  const lines: string[] = [];
  const spy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
    const first = args[0];
    if (typeof first === "string" && first.startsWith(PREFIX)) {
      lines.push(first);
    }
  });
  return { lines, restore: () => spy.mockRestore() };
}

describe("perf-instrumentation-1267", () => {
  beforeEach(() => {
    delete process.env.PERF_INSTRUMENTATION_1267;
    __resetPerfInstrumentation1267CacheForTests();
  });
  afterEach(() => {
    delete process.env.PERF_INSTRUMENTATION_1267;
    __resetPerfInstrumentation1267CacheForTests();
  });

  describe("flag OFF (default)", () => {
    it("isPerfInstrumentation1267Enabled returns false when env unset", () => {
      expect(isPerfInstrumentation1267Enabled()).toBe(false);
    });

    it("isPerfInstrumentation1267Enabled returns false on '0'", () => {
      process.env.PERF_INSTRUMENTATION_1267 = "0";
      expect(isPerfInstrumentation1267Enabled()).toBe(false);
    });

    it("emits ZERO [PERF-1267] lines after firing all four helpers", () => {
      const { lines, restore } = captureLogs();
      try {
        recordSynthAttempt({
          sessionId: 1,
          attemptIndex: 1,
          synthesisRoute: "primary",
          inputCharCount: 100,
          attemptDurationMs: 50,
          attemptOutcome: "success",
        });
        recordSynthSummary({
          sessionId: 1,
          totalAttempts: 1,
          totalSynthesisDurationMs: 50,
          terminalAttemptOutcome: "success",
          chosenSource: "primary",
          fallbackUsed: false,
        });
        recordPhase({
          sessionId: 1,
          phaseName: "p1",
          phaseDurationMs: 10,
          phaseOutcome: "success",
        });
        recordSessionAggregate({
          sessionId: 1,
          terminalState: "VALID_DECISION",
          publicationState: "certified",
        });
        expect(lines).toEqual([]);
      } finally {
        restore();
      }
    });
  });

  describe("flag ON", () => {
    beforeEach(() => {
      process.env.PERF_INSTRUMENTATION_1267 = "1";
      __resetPerfInstrumentation1267CacheForTests();
    });

    it("recognises every truthy spelling", () => {
      for (const v of ["1", "true", "on", "yes", "TRUE", " On "]) {
        process.env.PERF_INSTRUMENTATION_1267 = v;
        __resetPerfInstrumentation1267CacheForTests();
        expect(isPerfInstrumentation1267Enabled()).toBe(true);
      }
    });

    it("recordSynthAttempt emits one synth_attempt line", () => {
      const { lines, restore } = captureLogs();
      try {
        recordSynthAttempt({
          sessionId: 42,
          attemptIndex: 2,
          synthesisRoute: "primary_retry",
          inputCharCount: 320,
          attemptDurationMs: 1234,
          attemptOutcome: "validator_rejected",
          rejectReason: "missing_required_intents",
        });
        expect(lines).toHaveLength(1);
        const payload = JSON.parse(lines[0].slice(PREFIX.length + 1));
        expect(payload).toMatchObject({
          event: "synth_attempt",
          sessionId: 42,
          attemptIndex: 2,
          synthesisRoute: "primary_retry",
          inputCharCount: 320,
          attemptDurationMs: 1234,
          attemptOutcome: "validator_rejected",
          rejectReason: "missing_required_intents",
        });
        expect(typeof payload.ts).toBe("number");
      } finally {
        restore();
      }
    });

    it("recordSynthSummary emits one synth_summary line", () => {
      const { lines, restore } = captureLogs();
      try {
        recordSynthSummary({
          sessionId: 7,
          totalAttempts: 3,
          totalSynthesisDurationMs: 9876,
          terminalAttemptOutcome: "exhausted_fallback",
          chosenSource: "fallback",
          fallbackUsed: true,
        });
        expect(lines).toHaveLength(1);
        const payload = JSON.parse(lines[0].slice(PREFIX.length + 1));
        expect(payload).toMatchObject({
          event: "synth_summary",
          sessionId: 7,
          totalAttempts: 3,
          totalSynthesisDurationMs: 9876,
          terminalAttemptOutcome: "exhausted_fallback",
          chosenSource: "fallback",
          fallbackUsed: true,
        });
      } finally {
        restore();
      }
    });

    it("recordPhase emits one phase line and increments per-session counter", () => {
      const { lines, restore } = captureLogs();
      try {
        recordPhase({
          sessionId: 99,
          phaseName: "phaseA",
          phaseDurationMs: 250,
          phaseOutcome: "success",
        });
        recordPhase({
          sessionId: 99,
          phaseName: "phaseB",
          phaseDurationMs: 100,
          phaseOutcome: "error",
        });
        expect(lines).toHaveLength(2);
        recordSessionAggregate({
          sessionId: 99,
          terminalState: "FAILED",
          publicationState: "withheld",
        });
        const aggLine = lines[2];
        const agg = JSON.parse(aggLine.slice(PREFIX.length + 1));
        expect(agg).toMatchObject({
          event: "session_aggregate",
          sessionId: 99,
          phaseCount: 2,
          terminalState: "FAILED",
          publicationState: "withheld",
        });
        expect(typeof agg.totalSessionDurationMs).toBe("number");
      } finally {
        restore();
      }
    });

    it("recordSessionAggregate clears counters so a re-aggregate reports zeros", () => {
      const { lines, restore } = captureLogs();
      try {
        recordSynthAttempt({
          sessionId: 555,
          attemptIndex: 1,
          synthesisRoute: "primary",
          inputCharCount: 50,
          attemptDurationMs: 11,
          attemptOutcome: "success",
        });
        recordSessionAggregate({
          sessionId: 555,
          terminalState: "VALID_DECISION",
          publicationState: "certified",
        });
        recordSessionAggregate({
          sessionId: 555,
          terminalState: "VALID_DECISION",
          publicationState: "certified",
        });
        const aggregates = lines
          .map(l => JSON.parse(l.slice(PREFIX.length + 1)))
          .filter(p => p.event === "session_aggregate");
        expect(aggregates).toHaveLength(2);
        expect(aggregates[0].synthesisCallCount).toBe(1);
        expect(aggregates[1].synthesisCallCount).toBe(0);
        expect(aggregates[1].phaseCount).toBe(0);
      } finally {
        restore();
      }
    });

    it("helpers ignore null/undefined sessionId without throwing", () => {
      const { lines, restore } = captureLogs();
      try {
        recordSynthAttempt({
          sessionId: null,
          attemptIndex: 1,
          synthesisRoute: "primary",
          inputCharCount: 0,
          attemptDurationMs: 0,
          attemptOutcome: "success",
        });
        recordSynthSummary({
          sessionId: undefined,
          totalAttempts: 0,
          totalSynthesisDurationMs: 0,
          terminalAttemptOutcome: "success",
          chosenSource: null,
          fallbackUsed: false,
        });
        expect(lines).toEqual([]);
      } finally {
        restore();
      }
    });
  });
});
