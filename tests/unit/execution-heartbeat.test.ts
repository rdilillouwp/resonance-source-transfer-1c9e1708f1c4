import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ExecutionHeartbeatLeaseLostError,
  startExecutionHeartbeat,
  type ExecutionHeartbeatAuditEntry,
} from "../../server/lib/runtime/execution-heartbeat";
import {
  _resetForTests,
  abortSessionExecution,
  clearSessionAbortController,
  registerSessionAbortController,
} from "../../server/lib/runtime/session-execution-abort";

afterEach(() => {
  vi.useRealTimers();
  _resetForTests();
});

describe("startExecutionHeartbeat", () => {
  it("writes immediately, refreshes every 30s, and stops without leaking", async () => {
    vi.useFakeTimers();
    const entries: ExecutionHeartbeatAuditEntry[] = [];
    const writer = vi.fn(async (entry: ExecutionHeartbeatAuditEntry) => {
      entries.push(entry);
    });

    const handle = await startExecutionHeartbeat(41500, writer, {
      intervalMs: 30_000,
      now: () => Date.now(),
    });

    expect(writer).toHaveBeenCalledTimes(1);
    expect(entries[0]).toMatchObject({
      sessionId: 41500,
      action: "execution_heartbeat",
      details: {
        stage: "pre_phase",
        source: "runSessionToCompletion",
        sessionId: 41500,
        sequence: 1,
      },
    });

    await vi.advanceTimersByTimeAsync(30_000);
    expect(writer).toHaveBeenCalledTimes(2);
    expect(entries[1].details.sequence).toBe(2);

    handle.stop();
    expect(handle.isStopped()).toBe(true);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(writer).toHaveBeenCalledTimes(2);
  });

  it("fails before pre-phase work if the initial durable heartbeat cannot be written", async () => {
    const writer = vi.fn(async () => {
      throw new Error("db unavailable");
    });

    await expect(startExecutionHeartbeat(99, writer)).rejects.toThrow(
      /Initial durable heartbeat failed/,
    );
  });

  it("logs but does not throw when a later refresh fails", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    let call = 0;
    const writer = vi.fn(async () => {
      call += 1;
      if (call > 1) throw new Error("temporary write failure");
    });

    const handle = await startExecutionHeartbeat(100, writer, { intervalMs: 30_000 });
    await vi.advanceTimersByTimeAsync(30_000);

    expect(writer).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Refresh failed for session 100"));
    handle.stop();
    warn.mockRestore();
  });

  it("fails closed when the initial generation-fenced heartbeat is rejected", async () => {
    const writer = vi.fn(async () => ({ written: false }));

    await expect(startExecutionHeartbeat(101, writer)).rejects.toBeInstanceOf(
      ExecutionHeartbeatLeaseLostError,
    );
  });

  it("stops refreshing when a later generation-fenced heartbeat loses its lease", async () => {
    vi.useFakeTimers();
    let call = 0;
    const writer = vi.fn(async () => {
      call += 1;
      return { written: call === 1 };
    });

    const handle = await startExecutionHeartbeat(102, writer, { intervalMs: 30_000 });
    await vi.advanceTimersByTimeAsync(30_000);

    expect(writer).toHaveBeenCalledTimes(2);
    expect(handle.isStopped()).toBe(true);
    await vi.advanceTimersByTimeAsync(90_000);
    expect(writer).toHaveBeenCalledTimes(2);
  });

  it("calls onLeaseLost when the durable generation fence rejects a refresh", async () => {
    vi.useFakeTimers();
    const onLeaseLost = vi.fn();
    const writer = vi.fn()
      .mockResolvedValueOnce({ written: true })
      .mockResolvedValueOnce({ written: false });
    const handle = await startExecutionHeartbeat(43096, writer, {
      intervalMs: 30_000,
      onLeaseLost,
    });

    await vi.advanceTimersByTimeAsync(30_000);

    expect(onLeaseLost).toHaveBeenCalledTimes(1);
    expect(handle.isStopped()).toBe(true);
    vi.useRealTimers();
  });

  it("stops a registered pre-phase heartbeat immediately after watchdog terminalization", async () => {
    vi.useFakeTimers();
    const sessionId = 3107;
    const writer = vi.fn(async () => ({ written: true }));
    const heartbeat = await startExecutionHeartbeat(sessionId, writer, {
      intervalMs: 30_000,
    });
    const controller = new AbortController();
    controller.signal.addEventListener("abort", () => heartbeat.stop(), { once: true });
    registerSessionAbortController(sessionId, controller);

    expect(writer).toHaveBeenCalledTimes(1);
    expect(abortSessionExecution(sessionId, {
      code: "stuck_session_watchdog_escalation",
      source: "test_no_phase_progress_recovery",
    })).toBe(1);
    expect(heartbeat.isStopped()).toBe(true);

    await vi.advanceTimersByTimeAsync(90_000);
    expect(writer).toHaveBeenCalledTimes(1);
    clearSessionAbortController(sessionId, controller);
  });

});
