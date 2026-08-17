/**
 * Task #2439 — Shared benchmark utilities (server/lib mirror).
 *
 * This file is the canonical runtime home for the pure benchmark utility
 * functions so that unit tests (which run in the vitest/esbuild context with
 * server/ in the tsconfig include path) can import them directly.
 *
 * scripts/benchmarks/competitive/benchmark-utils.ts re-exports every symbol
 * from this file so that benchmark scripts continue to use the same API.
 *
 * Single source of truth for:
 *   sha256Hex(text)          — hex SHA-256 for all hashing
 *   selectBestAnswer(...)    — canonical answer selection (non-nullish, non-empty)
 *   atomicWriteJson(...)     — write-to-temp-then-rename for artifact safety
 *   generateRunId()          — timestamp + random suffix for run IDs
 */

import { createHash, randomBytes } from "crypto";
import * as fs from "fs";
import * as path from "path";

// ── sha256Hex ──────────────────────────────────────────────────────────────

/**
 * Return the hex SHA-256 of the given UTF-8 string.
 * Canonical hashing function for all benchmark artifact hashing.
 */
export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

// ── generateRunId ──────────────────────────────────────────────────────────

/**
 * Generate a sortable, human-readable run identifier.
 * Format: "run-<compact-ISO-timestamp>-<6-hex-random>"
 * Example: "run-20260722T155709-a3f2b1"
 */
export function generateRunId(): string {
  const ts = new Date().toISOString().replace(/[-:]/g, "").replace(".", "").slice(0, 15);
  const rand = randomBytes(3).toString("hex");
  return `run-${ts}-${rand}`;
}

// ── selectBestAnswer ───────────────────────────────────────────────────────

export interface AnswerCandidate {
  text?: string | null;
  source: string;
}

export interface SelectedAnswer {
  text: string | null;
  source: string;
  hash: string | null;
  rejected: string[];
  isCleanPublic: boolean;
  isScoreable: boolean;
}

/**
 * Select the best available answer from an ordered list of candidates.
 * A candidate is usable when: typeof c.text === "string" && c.text.trim().length > 0
 * The first usable candidate wins.
 */
export function selectBestAnswer(candidates: AnswerCandidate[]): SelectedAnswer {
  const rejected: string[] = [];
  for (const candidate of candidates) {
    if (typeof candidate.text === "string" && candidate.text.trim().length > 0) {
      const text = candidate.text;
      return {
        text,
        source: candidate.source,
        hash: sha256Hex(text),
        rejected,
        isCleanPublic: true,
        isScoreable: true,
      };
    }
    rejected.push(candidate.source);
  }
  return {
    text: null,
    source: "",
    hash: null,
    rejected,
    isCleanPublic: false,
    isScoreable: false,
  };
}

// ── atomicWriteJson ────────────────────────────────────────────────────────

/**
 * Write JSON data atomically to filePath using write-to-temp-then-rename.
 * Guarantees that a concurrent reader never sees a partial file.
 * Creates parent directories as needed.
 */
export function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
}

// ── assertRunScopedDirectory ───────────────────────────────────────────────

/**
 * Guard that every benchmark script's directory argument is scoped to a
 * specific benchmark run (benchmarks/competitive/runs/<run-id>/<leaf>).
 *
 * Prevents accidentally reading from or writing to the shared legacy folders
 * (benchmarks/competitive/outputs, benchmarks/competitive/scores, etc.) when
 * a fresh run-scoped directory was intended.
 *
 * Throws a descriptive Error when the provided path does not match the
 * required shape; throws (not process.exit) so callers can catch in tests.
 *
 * @param dir          The directory path to validate (relative or absolute).
 * @param expectedLeaf The final path segment expected: "outputs", "controlled-outputs",
 *                     "scores", or "report". Pass an array to accept multiple valid leaves.
 */
export function assertRunScopedDirectory(
  dir: string,
  expectedLeaf: "outputs" | "controlled-outputs" | "scores" | "report" | readonly ("outputs" | "controlled-outputs" | "scores" | "report")[],
): void {
  const resolved = path.resolve(dir);
  const parts = resolved.split(path.sep);
  const runsIndex = parts.lastIndexOf("runs");
  const leaf = parts[parts.length - 1];
  const validLeaves = Array.isArray(expectedLeaf) ? expectedLeaf : [expectedLeaf];
  if (
    runsIndex === -1 ||
    runsIndex >= parts.length - 2 ||
    !validLeaves.includes(leaf as typeof validLeaves[number])
  ) {
    const leafDisplay = validLeaves.length === 1 ? validLeaves[0] : `(${validLeaves.join("|")})`;
    throw new Error(
      `Expected a run-scoped ${leafDisplay} directory, received: ${dir}. ` +
        `Required shape: benchmarks/competitive/runs/<run-id>/${leafDisplay}`,
    );
  }
}
