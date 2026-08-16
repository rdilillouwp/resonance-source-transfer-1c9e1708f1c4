import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IStorage } from "../../../server/storage";
import {
  _resetForTests,
  getSessionAbortControllerCount,
  registerSessionAbortController,
} from "../../../server/lib/runtime/session-execution-abort";
import { afterCanonicalTerminalCommit } from "../../../server/lib/runtime/terminal-commit-effects";

describe("afterCanonicalTerminalCommit", () => {
  beforeEach(() => _resetForTests());
  afterEach(() => _resetForTests());

  it("broadcasts terminal cancellation to every local controller and records the durable fence", async () => {
    const first = new AbortController();
    const second = new AbortController();
    registerSessionAbortController(43096, first);
    registerSessionAbortController(43096, second);

    const createAuditLog = vi.fn(async () => ({ id: 1 }));
    const updateSessionAdaptiveIntelligence = vi.fn(async () => undefined);
    const storage = {
      getSession: vi.fn(async () => ({
        id: 43096,
        routeExecutionGeneration: 8,
        adaptiveIntelligence: { routeExecutionGeneration: 7 },
      })),
      getRouteExecutionGeneration: vi.fn(async () => 8),
      updateSessionAdaptiveIntelligence,
      createAuditLog,
    } as unknown as IStorage;

    const result = await afterCanonicalTerminalCommit(storage, {
      sessionId: 43096,
      source: "unit_test_terminal_commit",
      targetStatus: "failed",
      publicationState: "failed",
    });

    expect(result).toEqual({
      controllerCountBefore: 2,
      controllersSignalled: 2,
      executionGeneration: 7,
      invalidatedGeneration: 8,
    });
    expect(first.signal.aborted).toBe(true);
    expect(second.signal.aborted).toBe(true);
    expect(getSessionAbortControllerCount(43096)).toBe(2);
    expect(updateSessionAdaptiveIntelligence).toHaveBeenCalledWith(43096, expect.objectContaining({
      terminalExecutionFence: expect.objectContaining({
        generation: 8,
        executionGeneration: 7,
        invalidatedGeneration: 8,
        controllerCountBefore: 2,
        controllersSignalled: 2,
      }),
    }));
    expect(createAuditLog).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: 43096,
      action: "terminal_execution_fence_committed",
      details: expect.objectContaining({
        executionGeneration: 7,
        invalidatedGeneration: 8,
        controllerCountBefore: 2,
        controllersSignalled: 2,
        durableFence: "terminal_tuple_plus_route_execution_generation",
      }),
    }));
  });

  it("is safe when the terminal writer has no local controllers", async () => {
    const storage = {
      getSession: vi.fn(async () => ({
        id: 7,
        routeExecutionGeneration: 3,
        adaptiveIntelligence: { routeExecutionGeneration: 2 },
      })),
      getRouteExecutionGeneration: vi.fn(async () => 3),
      updateSessionAdaptiveIntelligence: vi.fn(async () => undefined),
      createAuditLog: vi.fn(async () => ({ id: 1 })),
    } as unknown as IStorage;

    await expect(afterCanonicalTerminalCommit(storage, {
      sessionId: 7,
      source: "cross_process_terminal_commit",
    })).resolves.toMatchObject({
      controllerCountBefore: 0,
      controllersSignalled: 0,
      executionGeneration: 2,
      invalidatedGeneration: 3,
    });
  });
});
