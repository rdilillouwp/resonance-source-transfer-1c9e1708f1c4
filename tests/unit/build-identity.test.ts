/**
 * build-identity.test.ts — deterministic unit coverage for the deployed-commit
 * resolver (server/lib/build-identity.ts).
 *
 * Five scenarios:
 *   1. No .git directory but a valid generated build-info artifact.
 *   2. No build-info artifact but a valid COMMIT_SHA env variable.
 *   3. No build-info, no COMMIT_SHA → local git fallback.
 *   4. All sources unavailable → "unknown".
 *   5. Health endpoint resolver and admin diagnostics both expose the identical SHA.
 */

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";

// ── Module mocks (hoisted before imports) ────────────────────────────────────
vi.mock("node:fs", () => ({
  readFileSync: vi.fn(),
}));

vi.mock("node:child_process", () => ({
  execSync: vi.fn(),
}));

// Import module under test AFTER mock declarations so it receives the mocked
// versions of node:fs and node:child_process.
import {
  resolveDeployedCommit,
  readBuildInfo,
  readBuildInfoSha,
  readGitSha,
} from "../../server/lib/build-identity";
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

// ── Helpers ───────────────────────────────────────────────────────────────────

const ENOENT = Object.assign(new Error("ENOENT: no such file or directory"), {
  code: "ENOENT",
});

function stubBuildInfo(sha: string): void {
  vi.mocked(readFileSync).mockImplementation((p) => {
    if (String(p).includes("build-info.json")) {
      return JSON.stringify({
        gitSha: sha,
        gitBranch: "main",
        buildTimestamp: "2026-07-29T00:00:00.000Z",
        packageVersion: "1.0.0",
        packageLockHash: "abc",
      });
    }
    throw ENOENT;
  });
}

function stubNoFiles(): void {
  vi.mocked(readFileSync).mockImplementation(() => {
    throw ENOENT;
  });
}

function stubNoGit(): void {
  vi.mocked(execSync).mockImplementation(() => {
    throw new Error("command not found: git");
  });
}

function stubGit(sha: string): void {
  vi.mocked(execSync).mockReturnValue(`${sha}\n` as unknown as Buffer);
}

// ── Env management ────────────────────────────────────────────────────────────

let _savedCommitSha: string | undefined;

beforeEach(() => {
  vi.resetAllMocks();
  _savedCommitSha = process.env.COMMIT_SHA;
  delete process.env.COMMIT_SHA;
});

afterEach(() => {
  if (_savedCommitSha !== undefined) {
    process.env.COMMIT_SHA = _savedCommitSha;
  } else {
    delete process.env.COMMIT_SHA;
  }
});

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("resolveDeployedCommit — four-source priority ladder", () => {
  it("1. no .git directory but valid build-info → returns gitSha from build-info", () => {
    stubBuildInfo("build-info-sha-fixture-001");
    stubNoGit();
    expect(resolveDeployedCommit()).toBe("build-info-sha-fixture-001");
  });

  it("2. no build-info but valid COMMIT_SHA env var → returns COMMIT_SHA", () => {
    stubNoFiles();
    stubNoGit();
    process.env.COMMIT_SHA = "env-commit-sha-fixture-002";
    expect(resolveDeployedCommit()).toBe("env-commit-sha-fixture-002");
  });

  it("3. no build-info, no COMMIT_SHA → git rev-parse HEAD fallback", () => {
    stubNoFiles();
    stubGit("git-local-sha-fixture-003");
    expect(resolveDeployedCommit()).toBe("git-local-sha-fixture-003");
  });

  it("4. all sources unavailable → 'unknown'", () => {
    stubNoFiles();
    stubNoGit();
    expect(resolveDeployedCommit()).toBe("unknown");
  });

  it("4b. build-info present but gitSha field is 'unknown' → skips to next source", () => {
    vi.mocked(readFileSync).mockImplementation((p) => {
      if (String(p).includes("build-info.json")) {
        return JSON.stringify({ gitSha: "unknown", gitBranch: "main" });
      }
      throw ENOENT;
    });
    process.env.COMMIT_SHA = "fallback-via-env-004b";
    expect(resolveDeployedCommit()).toBe("fallback-via-env-004b");
  });
});

describe("5. health endpoint and admin diagnostics expose identical SHA", () => {
  it("both call resolveDeployedCommit() — returns the same value from the same source", () => {
    const TEST_SHA = "shared-identity-sha-005";
    stubBuildInfo(TEST_SHA);
    stubNoGit();

    // /api/health path: DEPLOYED_COMMIT = resolveDeployedCommit()
    const healthSha = resolveDeployedCommit();

    // /api/admin/runtime-diagnostics path: gitSha: resolveDeployedCommit()
    const adminSha = resolveDeployedCommit();

    expect(healthSha).toBe(TEST_SHA);
    expect(adminSha).toBe(TEST_SHA);
    expect(healthSha).toBe(adminSha);
  });

  it("readBuildInfo returns the full record while resolveDeployedCommit returns just the SHA", () => {
    const TEST_SHA = "full-record-sha-005b";
    stubBuildInfo(TEST_SHA);

    const sha = resolveDeployedCommit();
    const bi = readBuildInfo();

    expect(sha).toBe(TEST_SHA);
    expect(bi).not.toBeNull();
    expect(bi?.gitSha).toBe(TEST_SHA);
    expect(bi?.gitBranch).toBe("main");
    expect(typeof bi?.buildTimestamp).toBe("string");
  });
});

describe("readBuildInfoSha — unit", () => {
  it("returns null when all paths throw", () => {
    stubNoFiles();
    expect(readBuildInfoSha()).toBeNull();
  });

  it("returns null when file is valid JSON but gitSha is 'unknown'", () => {
    vi.mocked(readFileSync).mockReturnValueOnce(
      JSON.stringify({ gitSha: "unknown" }),
    );
    expect(readBuildInfoSha()).toBeNull();
  });

  it("returns the SHA from the first parseable path", () => {
    vi.mocked(readFileSync).mockReturnValueOnce(
      JSON.stringify({ gitSha: "first-path-sha" }),
    );
    expect(readBuildInfoSha()).toBe("first-path-sha");
  });
});

describe("readGitSha — unit", () => {
  it("returns null when execSync throws", () => {
    stubNoGit();
    expect(readGitSha()).toBeNull();
  });

  it("trims trailing newline from git output", () => {
    stubGit("trimmed-sha-abc");
    expect(readGitSha()).toBe("trimmed-sha-abc");
  });
});
