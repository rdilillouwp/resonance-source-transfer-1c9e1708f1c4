/**
 * Task #2439 — Shared benchmark utilities.
 *
 * This file re-exports all symbols from server/lib/benchmark-utils.ts, which
 * is the canonical source. Tests import from server/lib/benchmark-utils.ts
 * directly (vitest resolves server/ but not scripts/).
 */

export {
  sha256Hex,
  generateRunId,
  selectBestAnswer,
  atomicWriteJson,
  assertRunScopedDirectory,
  type AnswerCandidate,
  type SelectedAnswer,
} from "../../../server/lib/benchmark-utils";
