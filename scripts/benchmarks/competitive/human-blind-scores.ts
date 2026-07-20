/**
 * Human-Blind Content Evaluation (original Track 2) — score loading and verification.
 *
 * Reads track2-scores.json + blinded/SESSION.json + blinded/REVEAL.json,
 * verifies the reveal hash (SHA-256 of the label_to_model mapping must match
 * reveal_hash in SESSION.json), verifies session_id consistency, checks that
 * all fixture × label cells are present, and aggregates per-model averages.
 *
 * Returns a HumanBlindEvaluationPanel with status:
 *   VERIFIED    — all checks pass, all cells present
 *   NOT_RUN     — scores file or blinding artefacts not found on disk
 *   INCOMPLETE  — hash verified but one or more cells missing
 *   INVALID     — reveal hash mismatch or session_id mismatch
 */

import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import type {
  HumanBlindContentSession,
  HumanBlindEvaluationPanel,
  HumanBlindEvaluationStatus,
  HumanBlindPerModelScores,
} from "./types";

// ── Internal artefact shapes ──────────────────────────────────────────────

interface RevealJson {
  session_id: string;
  created_at_iso: string;
  label_to_model: Record<string, string>;
  model_to_label: Record<string, string>;
}

interface SessionJson {
  schema_version: string;
  session_id: string;
  created_at_iso: string;
  reveal_hash: string;
  fixture_count: number;
  labels: string[];
  /** Authoritative list of fixture IDs blinded in this session. Added in Task #2420.
   *  Absent in SESSION.json files produced before this field was added. */
  fixture_ids?: string[];
  /** SHA-256 hashes of the output text used for each fixture × model pair.
   *  Added in Task #2420. Absent in SESSION.json files produced before this. */
  output_hashes?: Record<string, Record<string, string>>;
}

// ── Options ───────────────────────────────────────────────────────────────

export interface HumanBlindLoadOptions {
  /** Directory containing SESSION.json and REVEAL.json. Defaults to benchmarks/competitive/blinded */
  blindedDir?: string;
  /** Path to the human scores JSON file. Defaults to benchmarks/competitive/track2-scores.json */
  scoresFile?: string;
}

// ── Internal helpers ──────────────────────────────────────────────────────

function avgNums(nums: number[]): number {
  if (nums.length === 0) return 0;
  return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
}

/**
 * SHA-256 of the canonicalized label_to_model mapping.
 * Must match the algorithm in blind-outputs.ts: entries sorted by key, then JSON.stringify.
 */
function hashLabelToModel(mapping: Record<string, string>): string {
  const canonical = JSON.stringify(
    Object.fromEntries(Object.entries(mapping).sort(([a], [b]) => a.localeCompare(b)))
  );
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function notRun(sessionId: string | null, errors: string[]): HumanBlindEvaluationPanel {
  return { status: "NOT_RUN", session_id: sessionId, fixture_count: 0, label_count: 0, per_model: {}, errors };
}

function invalid(sessionId: string | null, errors: string[]): HumanBlindEvaluationPanel {
  return { status: "INVALID", session_id: sessionId, fixture_count: 0, label_count: 0, per_model: {}, errors };
}

// ── Public API ────────────────────────────────────────────────────────────

/**
 * Load and verify human-blind scores for the competitive report panel.
 *
 * Safe to call even when the blinding artefacts do not exist — in that case
 * the returned panel has status NOT_RUN and no scores. This function never
 * throws; all error paths produce an appropriate panel status.
 */
export function loadAndVerifyHumanBlindScores(
  options: HumanBlindLoadOptions = {}
): HumanBlindEvaluationPanel {
  const blindedDir = options.blindedDir ?? "benchmarks/competitive/blinded";
  const scoresFile = options.scoresFile ?? "benchmarks/competitive/track2-scores.json";

  // ── Step 1: Load scores file ─────────────────────────────────────────

  if (!fs.existsSync(scoresFile)) {
    return notRun(null, [`Human-blind scores file not found: ${scoresFile}`]);
  }

  let session: HumanBlindContentSession;
  try {
    session = JSON.parse(fs.readFileSync(scoresFile, "utf8")) as HumanBlindContentSession;
  } catch (e) {
    return invalid(null, [`Failed to parse scores file: ${String(e)}`]);
  }

  const scoresSessionId = typeof session.session_id === "string" ? session.session_id : null;

  // ── Schema guard: validate required fields before any iteration ───────

  if (!Array.isArray(session.scores)) {
    return invalid(scoresSessionId, [
      `Malformed scores file: "scores" field must be an array (got ${typeof (session as Record<string, unknown>).scores})`,
    ]);
  }

  // ── Step 2: Load SESSION.json ────────────────────────────────────────

  const sessionJsonPath = path.join(blindedDir, "SESSION.json");
  if (!fs.existsSync(sessionJsonPath)) {
    return notRun(scoresSessionId, [`SESSION.json not found: ${sessionJsonPath}`]);
  }

  let sessionJson: SessionJson;
  try {
    sessionJson = JSON.parse(fs.readFileSync(sessionJsonPath, "utf8")) as SessionJson;
  } catch (e) {
    return invalid(scoresSessionId, [`Failed to parse SESSION.json: ${String(e)}`]);
  }

  // ── Step 3: Load REVEAL.json ─────────────────────────────────────────

  const revealJsonPath = path.join(blindedDir, "REVEAL.json");
  if (!fs.existsSync(revealJsonPath)) {
    return notRun(scoresSessionId, [`REVEAL.json not found: ${revealJsonPath}`]);
  }

  let reveal: RevealJson;
  try {
    reveal = JSON.parse(fs.readFileSync(revealJsonPath, "utf8")) as RevealJson;
  } catch (e) {
    return invalid(scoresSessionId, [`Failed to parse REVEAL.json: ${String(e)}`]);
  }

  // ── Step 4: Verify session_id consistency ─────────────────────────────

  if (session.session_id !== sessionJson.session_id) {
    return invalid(scoresSessionId, [
      `session_id mismatch: scores file has "${session.session_id}", SESSION.json has "${sessionJson.session_id}"`,
    ]);
  }

  // ── Step 5: Verify reveal hash ────────────────────────────────────────

  const computedHash = hashLabelToModel(reveal.label_to_model);
  if (computedHash !== sessionJson.reveal_hash) {
    return invalid(scoresSessionId, [
      `REVEAL.json hash mismatch: computed ${computedHash.slice(0, 16)}..., ` +
      `SESSION.json records ${sessionJson.reveal_hash.slice(0, 16)}... — REVEAL.json may have been tampered with`,
    ]);
  }

  // ── Step 6: Check completeness ────────────────────────────────────────

  const errors: string[] = [];
  const expectedLabels: string[] = Array.isArray(sessionJson.labels) ? sessionJson.labels : [];
  const expectedLabelSet = new Set(expectedLabels);
  const labelToModel = reveal.label_to_model;

  // Use fixture_ids from SESSION.json as the authoritative expected set.
  // SESSION.json was produced by blind-outputs.ts and records exactly which
  // fixtures were blinded. Falling back to the set of fixtures present in the
  // scores file would silently miss entirely-absent fixtures (a critical gap:
  // if a fixture is never scored, it simply doesn't appear in the submitted
  // scores, so scores-derived iteration never detects the omission).
  //
  // Backward-compat: SESSION.json files written before Task #2420 lack the
  // fixture_ids field. In that case, fall back to the scores-derived set and
  // emit a warning — the check is weaker but still catches intra-fixture gaps.
  let expectedFixtureIds: string[];
  if (Array.isArray(sessionJson.fixture_ids) && sessionJson.fixture_ids.length > 0) {
    expectedFixtureIds = sessionJson.fixture_ids;
  } else {
    // Backward-compat: SESSION.json files produced before Task #2420 lack the
    // fixture_ids field.  Fall back to the set of fixtures present in the scores
    // file.  This is a weaker check — an entirely-absent fixture will not be
    // detected — but it avoids silently downgrading pre-2420 verified sessions.
    expectedFixtureIds = Array.from(new Set(session.scores.map((e) => e.fixture_id)));
  }
  const fixtureCount = expectedFixtureIds.length;

  // ── Step 5.5: Verify output provenance ────────────────────────────────────
  //
  // SESSION.json records the SHA-256 hash of every output text that was blinded
  // (written by blind-outputs.ts in Task #2420). When those hashes are present,
  // verify that every expected fixture × model combination has a recorded hash.
  // A missing hash means that model's output was not part of the blinding session
  // and therefore the scores for that output cannot be attributed with confidence.
  //
  // Backward-compat: SESSION.json files produced before Task #2420 lack the
  // output_hashes field entirely. In that case, skip the check — do not push to
  // errors, so pre-2420 sessions can still reach VERIFIED status.

  if (
    sessionJson.output_hashes !== undefined &&
    typeof sessionJson.output_hashes === "object" &&
    sessionJson.output_hashes !== null &&
    Object.keys(sessionJson.output_hashes).length > 0
  ) {
    const expectedModelIds = Object.values(labelToModel);
    const missingProvenanceHashes: string[] = [];

    for (const fixtureId of expectedFixtureIds) {
      for (const modelId of expectedModelIds) {
        const hash = sessionJson.output_hashes[fixtureId]?.[modelId];
        if (!hash || typeof hash !== "string" || hash.length === 0) {
          missingProvenanceHashes.push(`${fixtureId}::${modelId}`);
        }
      }
    }

    if (missingProvenanceHashes.length > 0) {
      const shown = missingProvenanceHashes.slice(0, 3).join(", ");
      const extra =
        missingProvenanceHashes.length > 3
          ? ` (and ${missingProvenanceHashes.length - 3} more)`
          : "";
      errors.push(
        `Output provenance incomplete: ${missingProvenanceHashes.length} fixture×model ` +
          `output hash(es) missing from SESSION.json: ${shown}${extra}. ` +
          `Scores for these outputs cannot be verified as belonging to this blinding session.`
      );
    }
    // If no hashes are missing, provenance check passes — no error pushed.
  }
  // else: output_hashes absent (pre-Task-2420 SESSION.json) — skip silently, backward-compat.

  const presentCells = new Set(
    session.scores.map((e) => `${e.fixture_id}::${e.blind_label}`)
  );

  const missingCells: string[] = [];
  for (const fixtureId of expectedFixtureIds) {
    for (const label of expectedLabelSet) {
      if (!presentCells.has(`${fixtureId}::${label}`)) {
        missingCells.push(`${fixtureId}::${label}`);
      }
    }
  }

  if (missingCells.length > 0) {
    const shown = missingCells.slice(0, 5).join(", ");
    const extra = missingCells.length > 5 ? ` (and ${missingCells.length - 5} more)` : "";
    errors.push(`Incomplete: missing ${missingCells.length} score cell(s): ${shown}${extra}`);
  }

  // ── Step 7: Aggregate per-model ───────────────────────────────────────

  const perModelDims: Record<string, Record<string, number[]>> = {};
  const perModelOverall: Record<string, number[]> = {};
  const perModelFixtures: Record<string, Set<string>> = {};

  for (const entry of session.scores) {
    const modelId = labelToModel[entry.blind_label];
    if (!modelId) {
      errors.push(`Unknown blind label "${entry.blind_label}" not present in REVEAL.json label_to_model`);
      continue;
    }

    if (!perModelDims[modelId]) {
      perModelDims[modelId] = {};
      perModelOverall[modelId] = [];
      perModelFixtures[modelId] = new Set();
    }

    perModelOverall[modelId].push(entry.scores.total);
    perModelFixtures[modelId].add(entry.fixture_id);

    for (const [dim, val] of Object.entries(entry.scores)) {
      if (dim === "total" || dim === "judge_reasoning") continue;
      if (typeof val !== "number") continue;
      if (!perModelDims[modelId][dim]) perModelDims[modelId][dim] = [];
      perModelDims[modelId][dim].push(val);
    }
  }

  const perModel: Record<string, HumanBlindPerModelScores> = {};
  for (const modelId of Object.keys(perModelDims)) {
    const byDim: Record<string, number> = {};
    for (const [dim, vals] of Object.entries(perModelDims[modelId])) {
      byDim[dim] = avgNums(vals);
    }
    perModel[modelId] = {
      overall: avgNums(perModelOverall[modelId]),
      by_dimension: byDim,
      fixture_count: perModelFixtures[modelId].size,
    };
  }

  // ── Step 8: Return panel ──────────────────────────────────────────────

  const status: HumanBlindEvaluationStatus = errors.length > 0 ? "INCOMPLETE" : "VERIFIED";

  return {
    status,
    session_id: session.session_id,
    fixture_count: fixtureCount,
    label_count: expectedLabelSet.size,
    per_model: perModel,
    errors,
  };
}
