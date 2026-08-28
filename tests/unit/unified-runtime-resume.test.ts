import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDurableCell, encryptAuthorizationEnvelope } from "../../scripts/benchmarks/unified/durable-state";
import type { UnifiedBenchmarkFixture } from "../../scripts/benchmarks/unified/types";

const { requestJsonMock } = vi.hoisted(() => ({
  requestJsonMock: vi.fn(),
}));

vi.mock("../../scripts/benchmarks/unified/http", () => ({
  cookieValue: vi.fn(),
  getSetCookies: vi.fn(() => []),
  joinUrl: (base: string, suffix: string) => `${base}${suffix}`,
  requestJson: requestJsonMock,
  sleep: vi.fn(async () => undefined),
}));

import {
  BenchmarkResumeBlockedError,
  ResonanceRuntimeClient,
} from "../../scripts/benchmarks/unified/runtime-client";

const fixture: UnifiedBenchmarkFixture = {
  id: "runtime-restart-01",
  section: "historical",
  category: "restart",
  prompt: "Resume this exact accepted order.",
  sourceVersion: "test-v1",
};
const inviteCode = "INVITE-RUNTIME-SECRET";
const auth = {
  cookieHeader: "resonance_csrf=csrf; resonance_session=session",
  csrfToken: "csrf",
};

function baseCell() {
  const cell = createDurableCell({
    runId: "unified-runtime-test",
    fixture,
    model: "resonance",
    repetition: 1,
    commitHash: "a".repeat(40),
    inviteCode,
  });
  return {
    ...cell,
    authorization: encryptAuthorizationEnvelope(cell.runId, cell.cellId, inviteCode, auth),
  };
}

function client(cell: ReturnType<typeof baseCell>, onCellCheckpoint = vi.fn()) {
  return new ResonanceRuntimeClient({
    baseUrl: "https://example.test",
    bypassToken: "",
    maxSessionMs: null,
    serverSignal: new AbortController().signal,
    durableCell: cell,
    onCellCheckpoint,
    knownSessionIds: new Set(),
    assertCoordinatorOwnership: vi.fn(),
  });
}

function collect(runtimeClient: ResonanceRuntimeClient) {
  return runtimeClient.collect({
    runId: "unified-runtime-test",
    fixture,
    repetition: 1,
    inviteCode,
    commitHash: "a".repeat(40),
  });
}

beforeEach(() => {
  requestJsonMock.mockReset();
});

describe("unified runtime restart boundaries", () => {
  it("recovers an accepted in-flight order through the same principal without submitting again", async () => {
    requestJsonMock.mockImplementation(async ({ url }: { url: string }) => {
      if (url.endsWith("/api/public/session-history")) {
        return {
          status: 200,
          headers: new Headers(),
          body: {
            sessions: [{
              id: 77,
              prompt: fixture.prompt,
              date: new Date().toISOString(),
              status: "in_progress",
            }],
          },
        };
      }
      if (url.endsWith("/api/sessions/77/public-response")) {
        return { status: 500, headers: new Headers(), body: { error: "still restarting" } };
      }
      throw new Error(`Unexpected request ${url}`);
    });
    const checkpoints: Array<Record<string, unknown>> = [];
    const cell = {
      ...baseCell(),
      state: "submission_in_flight" as const,
      submissionStartedAtIso: new Date(Date.now() - 100).toISOString(),
    };
    await expect(collect(client(cell, (patch) => {
      checkpoints.push(patch as Record<string, unknown>);
    }))).rejects.toBeInstanceOf(BenchmarkResumeBlockedError);
    expect(checkpoints).toContainEqual(expect.objectContaining({ state: "submitted", sessionId: 77 }));
    expect(requestJsonMock.mock.calls.filter(([request]) =>
      request.url.endsWith("/api/public/run") && request.method === "POST")).toHaveLength(0);
  });

  it("recovers one recent accepted order when owner history redacts prompt bytes", async () => {
    const submissionStartedAt = Date.now() - 100;
    requestJsonMock.mockImplementation(async ({ url }: { url: string }) => {
      if (url.endsWith("/api/public/session-history")) {
        return {
          status: 200,
          headers: new Headers(),
          body: {
            sessions: [
              {
                id: 77,
                prompt: "",
                date: new Date().toISOString(),
                status: "in_progress",
              },
              {
                id: 76,
                prompt: "",
                date: new Date(submissionStartedAt - 60_000).toISOString(),
                status: "failed",
              },
            ],
          },
        };
      }
      if (url.endsWith("/api/sessions/77/public-response")) {
        return { status: 500, headers: new Headers(), body: { error: "still restarting" } };
      }
      throw new Error(`Unexpected request ${url}`);
    });
    const checkpoints: Array<Record<string, unknown>> = [];
    const cell = {
      ...baseCell(),
      state: "submission_in_flight" as const,
      submissionStartedAtIso: new Date(submissionStartedAt).toISOString(),
    };

    await expect(collect(client(cell, (patch) => {
      checkpoints.push(patch as Record<string, unknown>);
    }))).rejects.toBeInstanceOf(BenchmarkResumeBlockedError);
    expect(checkpoints).toContainEqual(expect.objectContaining({ state: "submitted", sessionId: 77 }));
    expect(requestJsonMock.mock.calls.filter(([request]) =>
      request.url.endsWith("/api/public/run") && request.method === "POST")).toHaveLength(0);
  });

  it("reattaches to a persisted session during polling and never submits a replacement", async () => {
    requestJsonMock.mockResolvedValue({
      status: 500,
      headers: new Headers(),
      body: { error: "still restarting" },
    });
    const cell = {
      ...baseCell(),
      state: "collecting" as const,
      sessionId: 88,
      submittedAtIso: new Date().toISOString(),
    };
    await expect(collect(client(cell))).rejects.toBeInstanceOf(BenchmarkResumeBlockedError);
    expect(requestJsonMock.mock.calls.every(([request]) =>
      request.url.endsWith("/api/sessions/88/public-response"))).toBe(true);
  });

  it("records the canonical terminal-failure 422 without submitting a replacement", async () => {
    requestJsonMock.mockImplementation(async ({ url }: { url: string }) => {
      if (url.endsWith("/api/sessions/88/public-response")) {
        return {
          status: 422,
          headers: new Headers(),
          body: {
            error: "CANONICAL_PUBLICATION_NOT_DELIVERABLE",
            publicationState: "failed",
            reason: "publication_failed",
          },
        };
      }
      if (url.endsWith("/api/public/sessions/88/phases")) {
        return { status: 200, headers: new Headers(), body: { phases: [] } };
      }
      if (url.endsWith("/api/sessions/88/phase-models")) {
        return { status: 200, headers: new Headers(), body: {} };
      }
      throw new Error(`Unexpected request ${url}`);
    });
    const cell = {
      ...baseCell(),
      state: "collecting" as const,
      sessionId: 88,
      submittedAtIso: new Date().toISOString(),
    };

    await expect(collect(client(cell))).resolves.toMatchObject({
      status: "failed",
      error: "RESONANCE_FAILED",
      failureStage: "kitchen",
      resonance: {
        sessionId: 88,
        publicationState: "failed",
        terminalStatus: "failed",
      },
    });
    expect(requestJsonMock.mock.calls.some(([request]) =>
      request.url.endsWith("/api/public/run"))).toBe(false);
  });

  it("persists the in-flight marker before the sole live order submission", async () => {
    const checkpointStates: string[] = [];
    requestJsonMock.mockResolvedValue({
      status: 201,
      headers: new Headers(),
      body: { sessionId: 99 },
    });
    const cell = { ...baseCell(), state: "authorization_checkpointed" as const };
    await expect(collect(client(cell, async (patch) => {
      if (patch.state) checkpointStates.push(patch.state);
      if (patch.state === "submitted") throw new Error("simulated death after accepted submission");
    }))).rejects.toBeInstanceOf(BenchmarkResumeBlockedError);
    expect(checkpointStates[0]).toBe("submission_in_flight");
    expect(requestJsonMock.mock.calls.filter(([request]) =>
      request.url.endsWith("/api/public/run") && request.method === "POST")).toHaveLength(1);
  });

  it("blocks ambiguous history recovery rather than issuing a duplicate order", async () => {
    requestJsonMock.mockResolvedValue({
      status: 200,
      headers: new Headers(),
      body: {
        sessions: [101, 102].map((id) => ({
          id,
          prompt: fixture.prompt,
          date: new Date().toISOString(),
        })),
      },
    });
    const cell = {
      ...baseCell(),
      state: "submission_in_flight" as const,
      submissionStartedAtIso: new Date(Date.now() - 100).toISOString(),
    };
    await expect(collect(client(cell))).rejects.toThrow(/ambiguous/i);
    expect(requestJsonMock.mock.calls).toHaveLength(1);
    expect(requestJsonMock.mock.calls[0][0].url).toMatch(/session-history$/);
  });
});