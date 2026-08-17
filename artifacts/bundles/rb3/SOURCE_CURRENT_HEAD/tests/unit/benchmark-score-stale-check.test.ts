/**
 * Task #2107 — Fix stale score file collision.
 *
 * Unit tests for the stale-check logic in score-track1.ts.
 * Covers:
 *   (1) Session ID mismatch → "session_mismatch"
 *   (2) Score file older than --since threshold → "too_old"
 *   (3) Valid score file (matching sessionId, recent) → null
 *   (4) Valid score file with null sessionId in both → null (no false positives for non-RESONANCE models)
 *   (5) Score file missing sessionId field, within --since → null
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { checkExistingScoreFile } from "../../scripts/benchmarks/competitive/score-track1";

function writeTmpScore(dir: string, filename: string, content: Record<string, unknown>): string {
  const p = path.join(dir, filename);
  fs.writeFileSync(p, JSON.stringify(content, null, 2));
  return p;
}

describe("checkExistingScoreFile — stale detection", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "score-stale-test-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("(1) returns 'session_mismatch' when file sessionId differs from current session", () => {
    const scoreFile = writeTmpScore(tmpDir, "score--resonance--biz-01.json", {
      fixture_id: "biz-01",
      model: "resonance",
      sessionId: 1001,
      scored_at_iso: new Date().toISOString(),
    });

    const result = checkExistingScoreFile(scoreFile, 9999, null);
    expect(result).toBe("session_mismatch");
  });

  it("(2) returns 'too_old' when file scored_at_iso is before the --since threshold", () => {
    const oldTs = new Date("2026-06-01T00:00:00Z").toISOString();
    const scoreFile = writeTmpScore(tmpDir, "score--resonance--biz-02.json", {
      fixture_id: "biz-02",
      model: "resonance",
      sessionId: 5000,
      scored_at_iso: oldTs,
    });

    const sinceTs = new Date("2026-06-25T00:00:00Z").getTime();
    const result = checkExistingScoreFile(scoreFile, 5000, sinceTs);
    expect(result).toBe("too_old");
  });

  it("(3) returns null when sessionId matches and scored_at_iso is after --since", () => {
    const recentTs = new Date("2026-06-26T12:00:00Z").toISOString();
    const scoreFile = writeTmpScore(tmpDir, "score--resonance--biz-03.json", {
      fixture_id: "biz-03",
      model: "resonance",
      sessionId: 7777,
      scored_at_iso: recentTs,
    });

    const sinceTs = new Date("2026-06-25T00:00:00Z").getTime();
    const result = checkExistingScoreFile(scoreFile, 7777, sinceTs);
    expect(result).toBe(null);
  });

  it("(4) returns null when both file and current sessionId are null (non-RESONANCE model)", () => {
    const recentTs = new Date("2026-06-26T12:00:00Z").toISOString();
    const scoreFile = writeTmpScore(tmpDir, "score--gpt-5--biz-04.json", {
      fixture_id: "biz-04",
      model: "gpt-5",
      sessionId: null,
      scored_at_iso: recentTs,
    });

    const sinceTs = new Date("2026-06-25T00:00:00Z").getTime();
    const result = checkExistingScoreFile(scoreFile, null, sinceTs);
    expect(result).toBe(null);
  });

  it("(5) returns null when file has no sessionId field and is within --since window", () => {
    const recentTs = new Date("2026-06-26T12:00:00Z").toISOString();
    const scoreFile = writeTmpScore(tmpDir, "score--gpt-5--biz-05.json", {
      fixture_id: "biz-05",
      model: "gpt-5",
      scored_at_iso: recentTs,
    });

    const sinceTs = new Date("2026-06-25T00:00:00Z").getTime();
    const result = checkExistingScoreFile(scoreFile, 1234, sinceTs);
    expect(result).toBe(null);
  });

  it("(6) session_mismatch takes priority over too_old when both conditions are true", () => {
    const oldTs = new Date("2026-06-01T00:00:00Z").toISOString();
    const scoreFile = writeTmpScore(tmpDir, "score--resonance--biz-06.json", {
      fixture_id: "biz-06",
      model: "resonance",
      sessionId: 1111,
      scored_at_iso: oldTs,
    });

    const sinceTs = new Date("2026-06-25T00:00:00Z").getTime();
    const result = checkExistingScoreFile(scoreFile, 9999, sinceTs);
    expect(result).toBe("session_mismatch");
  });

  it("(7) returns null when no sinceTs and no sessionId mismatch (legacy behaviour preserved)", () => {
    const scoreFile = writeTmpScore(tmpDir, "score--resonance--biz-07.json", {
      fixture_id: "biz-07",
      model: "resonance",
      sessionId: 4242,
      scored_at_iso: new Date("2026-01-01T00:00:00Z").toISOString(),
    });

    const result = checkExistingScoreFile(scoreFile, 4242, null);
    expect(result).toBe(null);
  });

  it("(8) returns null gracefully when score file is unreadable or malformed", () => {
    const scoreFile = path.join(tmpDir, "corrupt.json");
    fs.writeFileSync(scoreFile, "NOT JSON {{{");

    const result = checkExistingScoreFile(scoreFile, 1234, new Date("2026-06-25T00:00:00Z").getTime());
    expect(result).toBe(null);
  });
});
