// Task #1262 — Publish-matrix invariant test.
// Runs offline against the captured live snapshot at PUBLISH_MATRIX.md
// (git-tracked at the repo root, written by `scripts/qa/run-publish-matrix.ts`).
// FAILS if the snapshot is missing.
//
// Enforces five Stream-C decision-logic spec rules (R1–R5) on the parsed
// row data — this test owns the rules and applies them independently of
// the matrix runner's own pre-existing harness allowlist semantics.

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

interface MatrixRow {
  lockedRouteFamily: string;
  synthesizedOutputLength: number;
  verifiedPhaseOutputRescueUsed: boolean;
  finalPublicAnswerSource: string;
  publicationState: string;
  publicationReasonCode: string;
  synthesisFailureClass: string;
  standardOutputUsed: boolean;
}

const HEADERS = [
  "lockedRouteFamily",
  "synthesizedOutput.length",
  "verified_phase_output_rescue_used",
  "finalPublicAnswerSource",
  "publicationState",
  "publicationReasonCode",
  "synthesisFailureClass",
  "standardOutput_used",
];

const SNAPSHOT_PATH = resolve(process.cwd(), "PUBLISH_MATRIX.md");

function parseBool(c: string): boolean {
  return c.trim().toLowerCase() === "true";
}
function parseInt10(c: string): number {
  const n = Number.parseInt(c.trim(), 10);
  return Number.isFinite(n) ? n : 0;
}

function parseSnapshot(md: string): MatrixRow[] {
  const lines = md.split("\n");
  const headerIdx = lines.findIndex((line) =>
    HEADERS.every((h) => line.includes(h)),
  );
  if (headerIdx < 0) return [];
  const rows: MatrixRow[] = [];
  for (let i = headerIdx + 2; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line || !line.trim().startsWith("|")) break;
    const cells = line.split("|").slice(1, -1).map((c) => c.trim());
    if (cells.length < HEADERS.length) continue;
    rows.push({
      lockedRouteFamily: cells[0],
      synthesizedOutputLength: parseInt10(cells[1]),
      verifiedPhaseOutputRescueUsed: parseBool(cells[2]),
      finalPublicAnswerSource: cells[3],
      publicationState: cells[4],
      publicationReasonCode: cells[5],
      synthesisFailureClass: cells[6],
      standardOutputUsed: parseBool(cells[7]),
    });
  }
  return rows;
}

describe("Task #1262 — publish-matrix snapshot invariants", () => {
  it("PUBLISH_MATRIX.md is present at the repo root (captured snapshot, git-tracked)", () => {
    expect(existsSync(SNAPSHOT_PATH)).toBe(true);
  });

  it("snapshot parses to exactly 10 per-prompt rows", () => {
    const rows = parseSnapshot(readFileSync(SNAPSHOT_PATH, "utf8"));
    expect(rows.length).toBe(10);
  });

  it("R1 — no baseline fallback over substantive synthesis (synth ≥ 200)", () => {
    const rows = parseSnapshot(readFileSync(SNAPSHOT_PATH, "utf8"));
    const v = rows
      .map((r, i) => ({ idx: i + 1, r }))
      .filter(
        ({ r }) =>
          r.synthesizedOutputLength >= 200 &&
          r.finalPublicAnswerSource === "provisional_baseline_fallback",
      );
    expect(
      v,
      `rows with substantive synth that fell back to baseline: ${JSON.stringify(v)}`,
    ).toEqual([]);
  });

  it("R2 — no withhold_message source on published rows", () => {
    const rows = parseSnapshot(readFileSync(SNAPSHOT_PATH, "utf8"));
    const v = rows
      .map((r, i) => ({ idx: i + 1, r }))
      .filter(
        ({ r }) =>
          (r.publicationState === "advisory" ||
            r.publicationState === "certified") &&
          r.finalPublicAnswerSource === "withhold_message",
      );
    expect(v, `published rows carrying withhold_message: ${JSON.stringify(v)}`).toEqual([]);
  });

  it("R3 — no WITHHELD_OTHER reason code on any row", () => {
    const rows = parseSnapshot(readFileSync(SNAPSHOT_PATH, "utf8"));
    const v = rows
      .map((r, i) => ({ idx: i + 1, r }))
      .filter(({ r }) => r.publicationReasonCode === "WITHHELD_OTHER");
    expect(v, `rows with WITHHELD_OTHER: ${JSON.stringify(v)}`).toEqual([]);
  });

  it("R4 — no candidate_generation_empty synthesisFailureClass on any row", () => {
    const rows = parseSnapshot(readFileSync(SNAPSHOT_PATH, "utf8"));
    const v = rows
      .map((r, i) => ({ idx: i + 1, r }))
      .filter(({ r }) => r.synthesisFailureClass === "candidate_generation_empty");
    expect(v, `rows with candidate_generation_empty: ${JSON.stringify(v)}`).toEqual([]);
  });

  it("R5 — standardOutput_used is false on every row", () => {
    const rows = parseSnapshot(readFileSync(SNAPSHOT_PATH, "utf8"));
    const v = rows
      .map((r, i) => ({ idx: i + 1, r }))
      .filter(({ r }) => r.standardOutputUsed === true);
    expect(v, `rows with standardOutput_used=true: ${JSON.stringify(v)}`).toEqual([]);
  });
});
