/**
 * Unit tests for collect-track2.ts CREATE-call timeout, retry, and auto-resume logic.
 *
 * Covers:
 *   1. httpPostWithTimeout — resolves when the underlying POST finishes in time
 *   2. httpPostWithTimeout — rejects (times out) when the underlying POST hangs
 *   3. CREATE_TIMEOUT_MS / CREATE_MAX_RETRIES — exported constants are sane
 *   4. countT2AComplete — correctly counts clean output files vs. missing/error files
 *
 * The auto-resume pass in modeT2ABatch uses countT2AComplete to detect an
 * incomplete batch and re-runs the task list. Test 4 exercises this detection
 * logic directly against real temp-dir files.
 */

import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

// ── Hoist mocks before the module loads ──────────────────────────────────
// vi.mock calls are hoisted by Vitest to the top of the module (before static
// imports), so these mocks are active before collect-track2.ts initialises.

vi.mock("http", () => ({
  request: vi.fn(),
}));

vi.mock("https", () => ({
  request: vi.fn(),
}));

vi.mock("child_process", () => ({
  execSync: vi.fn(() => "deadbeef1234"),
}));

// ── Typed exports from the module ─────────────────────────────────────────

type HttpPostWithTimeout = (
  url: string,
  body: object,
  headers: Record<string, string>,
  timeoutMs: number,
) => Promise<unknown>;

type CountT2AComplete = (
  metas: Array<{ outPath: string; fixtureId: string; runNum: number }>,
) => number;

let httpPostWithTimeout: HttpPostWithTimeout;
let CREATE_TIMEOUT_MS: number;
let CREATE_MAX_RETRIES: number;
let countT2AComplete: CountT2AComplete;

// ── Module bootstrap ──────────────────────────────────────────────────────
// Set process.argv before the dynamic import so the module-level argv parsing
// (getArg / hasFlag) sees a valid, minimal flag set and does not throw.

const savedArgv = process.argv;

beforeAll(async () => {
  // argv[1] must NOT match the _isDirectRun guard (which checks for
  // "collect-track2.ts" / "collect-track2.js" / "/collect-track2").
  // The CLI flags are read from process.argv as a whole (getArg scans all
  // entries), so placing them after a non-matching argv[1] is safe.
  process.argv = [
    "node",
    "/usr/bin/vitest",
    "--mode", "t2a-batch",
    "--invite-codes", "TEST-C1,TEST-C2,TEST-C3",
    "--base-url", "http://localhost:5000",
    "--output", "/tmp/t2-test-output",
  ];

  const mod = await import("../../scripts/benchmarks/competitive/collect-track2");
  httpPostWithTimeout = mod.httpPostWithTimeout as HttpPostWithTimeout;
  CREATE_TIMEOUT_MS = mod.CREATE_TIMEOUT_MS as number;
  CREATE_MAX_RETRIES = mod.CREATE_MAX_RETRIES as number;
  countT2AComplete = mod.countT2AComplete as CountT2AComplete;
});

afterAll(() => {
  process.argv = savedArgv;
});

// ── Helpers ───────────────────────────────────────────────────────────────

/**
 * Build a minimal mock `http.request` implementation that immediately
 * delivers a successful response with the given JSON body.
 */
function makeSuccessRequest(responseBody: object) {
  return vi.fn((_opts: unknown, callback: (res: unknown) => void) => {
    const encoded = JSON.stringify(responseBody);
    const resMock = {
      statusCode: 200,
      headers: {},
      on: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
        if (event === "data") handler(Buffer.from(encoded));
        if (event === "end") handler();
      }),
    };
    setImmediate(() => callback(resMock));
    return { write: vi.fn(), end: vi.fn(), on: vi.fn() };
  });
}

/**
 * Build a minimal mock `http.request` implementation that hangs indefinitely —
 * it never calls the response callback or the error handler.
 */
function makeHangingRequest() {
  return vi.fn(() => ({
    write: vi.fn(),
    end: vi.fn(),
    on: vi.fn(),
  }));
}

// ── Tests ─────────────────────────────────────────────────────────────────

describe("CREATE_TIMEOUT_MS and CREATE_MAX_RETRIES constants", () => {
  it("CREATE_TIMEOUT_MS is 60 000 ms (60 s)", () => {
    expect(CREATE_TIMEOUT_MS).toBe(60_000);
  });

  it("CREATE_MAX_RETRIES is 3", () => {
    expect(CREATE_MAX_RETRIES).toBe(3);
  });
});

describe("httpPostWithTimeout — resolves within timeout", () => {
  it("returns the parsed JSON body when the POST completes before the timeout", async () => {
    const http = await import("http");
    (http.request as ReturnType<typeof vi.fn>).mockImplementation(
      makeSuccessRequest({ sessionId: 99, ok: true }),
    );

    const result = await httpPostWithTimeout(
      "http://localhost:5000/api/public/run",
      { input: "hello", executionMode: "analyze" },
      { Cookie: "resonance_csrf=tok" },
      5_000,
    );

    expect(result).toEqual({ sessionId: 99, ok: true });
  });
});

describe("httpPostWithTimeout — timeout fires when POST hangs", () => {
  it("rejects with a timeout error message when the underlying POST never resolves", async () => {
    vi.useFakeTimers();

    const http = await import("http");
    (http.request as ReturnType<typeof vi.fn>).mockImplementation(
      makeHangingRequest(),
    );

    // Attach .catch BEFORE advancing timers so Node sees the rejection as
    // handled synchronously and does not emit PromiseRejectionHandledWarning.
    const settled = httpPostWithTimeout(
      "http://localhost:5000/api/public/run",
      { input: "hello", executionMode: "analyze" },
      { Cookie: "resonance_csrf=tok" },
      100,
    ).then(
      (v) => ({ ok: true as const, value: v }),
      (e: Error) => ({ ok: false as const, error: e }),
    );

    await vi.advanceTimersByTimeAsync(200);

    const result = await settled;
    expect(result.ok).toBe(false);
    expect((result as { ok: false; error: Error }).error.message).toMatch(/timed out after 100ms/);

    vi.useRealTimers();
  });

  it("timeout error message includes the target URL for diagnostics", async () => {
    vi.useFakeTimers();

    const http = await import("http");
    (http.request as ReturnType<typeof vi.fn>).mockImplementation(
      makeHangingRequest(),
    );

    const targetUrl = "http://localhost:5000/api/public/run";

    // Attach .catch immediately to prevent PromiseRejectionHandledWarning.
    const settled = httpPostWithTimeout(targetUrl, {}, {}, 50).then(
      (v) => ({ ok: true as const, value: v }),
      (e: Error) => ({ ok: false as const, error: e }),
    );

    await vi.advanceTimersByTimeAsync(100);

    const result = await settled;
    expect(result.ok).toBe(false);
    expect((result as { ok: false; error: Error }).error.message).toContain(targetUrl);

    vi.useRealTimers();
  });
});

describe("countT2AComplete — detects clean vs. missing/error outputs", () => {
  let tmpDir: string;

  beforeAll(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "t2a-test-"));
  });

  afterAll(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("returns 0 when no output files exist", () => {
    const metas = [
      { outPath: path.join(tmpDir, "missing-01--run-1.json"), fixtureId: "missing-01", runNum: 1 },
      { outPath: path.join(tmpDir, "missing-01--run-2.json"), fixtureId: "missing-01", runNum: 2 },
    ];
    expect(countT2AComplete(metas)).toBe(0);
  });

  it("counts files without an error field as complete", () => {
    const cleanPath = path.join(tmpDir, "biz-01--run-1.json");
    fs.writeFileSync(cleanPath, JSON.stringify({ output: "answer", publicationState: "certified" }));

    const metas = [
      { outPath: cleanPath, fixtureId: "biz-01", runNum: 1 },
      { outPath: path.join(tmpDir, "biz-01--run-2.json"), fixtureId: "biz-01", runNum: 2 },
    ];
    expect(countT2AComplete(metas)).toBe(1);
  });

  it("does NOT count files that contain an error field (they need rerun)", () => {
    const errorPath = path.join(tmpDir, "biz-02--run-1.json");
    fs.writeFileSync(errorPath, JSON.stringify({ output: "", error: "CREATE timed out" }));

    const metas = [
      { outPath: errorPath, fixtureId: "biz-02", runNum: 1 },
    ];
    expect(countT2AComplete(metas)).toBe(0);
  });

  it("counts a mixed batch correctly (2 complete, 1 error, 1 missing)", () => {
    const clean1 = path.join(tmpDir, "car-01--run-1.json");
    const clean2 = path.join(tmpDir, "car-01--run-2.json");
    const errored = path.join(tmpDir, "car-01--run-3.json");
    const missing = path.join(tmpDir, "car-02--run-1.json");

    fs.writeFileSync(clean1, JSON.stringify({ output: "ok", publicationState: "advisory" }));
    fs.writeFileSync(clean2, JSON.stringify({ output: "ok", publicationState: "certified" }));
    fs.writeFileSync(errored, JSON.stringify({ output: "", error: "Session exceeded hard limit" }));

    const metas = [
      { outPath: clean1, fixtureId: "car-01", runNum: 1 },
      { outPath: clean2, fixtureId: "car-01", runNum: 2 },
      { outPath: errored, fixtureId: "car-01", runNum: 3 },
      { outPath: missing, fixtureId: "car-02", runNum: 1 },
    ];

    expect(countT2AComplete(metas)).toBe(2);
  });

  it("returns the full count when all sessions have clean output (auto-resume not needed)", () => {
    const paths = [1, 2, 3].map((n) => {
      const p = path.join(tmpDir, `grief-01--run-${n}.json`);
      fs.writeFileSync(p, JSON.stringify({ output: "complete", publicationState: "certified" }));
      return p;
    });

    const metas = paths.map((p, i) => ({
      outPath: p,
      fixtureId: "grief-01",
      runNum: (i + 1) as 1 | 2 | 3,
    }));

    expect(countT2AComplete(metas)).toBe(3);
  });
});
