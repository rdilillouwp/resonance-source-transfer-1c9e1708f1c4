/**
 * Unit tests for loadAndVerifyHumanBlindScores (human-blind-scores.ts).
 *
 * Each test stands up a temporary directory, writes the required JSON files
 * inside it, then calls loadAndVerifyHumanBlindScores with the temp paths.
 * No real benchmarks/competitive/ files are read.
 */

import { describe, it, expect, afterEach } from "vitest";
import * as fs from "fs";
import * as path from "path";
import * as os from "os";
import * as crypto from "crypto";
import { loadAndVerifyHumanBlindScores } from "../../../scripts/benchmarks/competitive/human-blind-scores";

// ── Helpers ────────────────────────────────────────────────────────────────

const TEMP_DIRS: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hbe-test-"));
  TEMP_DIRS.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of TEMP_DIRS) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  TEMP_DIRS.length = 0;
});

function hashLabelToModel(mapping: Record<string, string>): string {
  const canonical = JSON.stringify(
    Object.fromEntries(Object.entries(mapping).sort(([a], [b]) => a.localeCompare(b)))
  );
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function buildSessionJson(opts: {
  sessionId: string;
  revealHash: string;
  labels?: string[];
  fixtureCount?: number;
  /** Explicit fixture_ids list (Task #2420+). Omit to simulate pre-2420 SESSION.json. */
  fixtureIds?: string[];
  /** Output hashes for provenance check (Task #2420+). Omit to simulate pre-2420 SESSION.json. */
  output_hashes?: Record<string, Record<string, string>>;
}) {
  const base: Record<string, unknown> = {
    schema_version: "1.0.0",
    session_id: opts.sessionId,
    created_at_iso: "2026-07-20T00:00:00.000Z",
    reveal_hash: opts.revealHash,
    fixture_count: opts.fixtureCount ?? 2,
    labels: opts.labels ?? ["A", "B", "C", "D"],
    instructions: "Score all outputs using RUBRIC.md.",
  };
  if (opts.fixtureIds !== undefined) {
    base.fixture_ids = opts.fixtureIds;
  }
  if (opts.output_hashes !== undefined) {
    base.output_hashes = opts.output_hashes;
  }
  return base;
}

function buildRevealJson(opts: {
  sessionId: string;
  labelToModel: Record<string, string>;
}) {
  const modelToLabel: Record<string, string> = {};
  for (const [label, model] of Object.entries(opts.labelToModel)) {
    modelToLabel[model] = label;
  }
  return {
    session_id: opts.sessionId,
    created_at_iso: "2026-07-20T00:00:00.000Z",
    label_to_model: opts.labelToModel,
    model_to_label: modelToLabel,
  };
}

function buildScoreEntry(fixtureId: string, label: string, total = 3.5) {
  return {
    blind_label: label,
    fixture_id: fixtureId,
    scores: {
      usefulness: 4 as const,
      trustworthiness: 3 as const,
      specificity: 3 as const,
      emotional_intelligence: 4 as const,
      actionability: 3 as const,
      decisiveness: 4 as const,
      nuance: 3 as const,
      after_effect: 3 as const,
      total,
    },
    scored_at_iso: "2026-07-20T12:00:00.000Z",
  };
}

function writeFiles(opts: {
  blindedDir: string;
  scoresDir: string;
  sessionJson?: object;
  revealJson?: object;
  scoresJson?: object;
}): { blindedDir: string; scoresFile: string } {
  const { blindedDir, scoresDir } = opts;

  if (!fs.existsSync(blindedDir)) fs.mkdirSync(blindedDir, { recursive: true });
  if (!fs.existsSync(scoresDir)) fs.mkdirSync(scoresDir, { recursive: true });

  if (opts.sessionJson !== undefined) {
    fs.writeFileSync(path.join(blindedDir, "SESSION.json"), JSON.stringify(opts.sessionJson, null, 2));
  }
  if (opts.revealJson !== undefined) {
    fs.writeFileSync(path.join(blindedDir, "REVEAL.json"), JSON.stringify(opts.revealJson, null, 2));
  }

  const scoresFile = path.join(scoresDir, "track2-scores.json");
  if (opts.scoresJson !== undefined) {
    fs.writeFileSync(scoresFile, JSON.stringify(opts.scoresJson, null, 2));
  }

  return { blindedDir, scoresFile };
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("loadAndVerifyHumanBlindScores", () => {
  it("returns NOT_RUN when scores file is absent", () => {
    const tmp = makeTempDir();
    const blindedDir = path.join(tmp, "blinded");
    const scoresFile = path.join(tmp, "track2-scores.json");

    const panel = loadAndVerifyHumanBlindScores({ blindedDir, scoresFile });

    expect(panel.status).toBe("NOT_RUN");
    expect(panel.session_id).toBeNull();
    expect(panel.per_model).toEqual({});
    expect(panel.errors.length).toBeGreaterThan(0);
  });

  it("returns VERIFIED for a complete valid session", () => {
    const tmp = makeTempDir();
    const blindedDir = path.join(tmp, "blinded");
    const scoresDir = path.join(tmp, "scores");

    const sessionId = "20260720-ABC123";
    const labelToModel: Record<string, string> = {
      A: "resonance",
      B: "gpt-5",
      C: "claude-sonnet-4-5",
      D: "gemini-2.5-flash",
    };
    const revealHash = hashLabelToModel(labelToModel);

    const scoresJson = {
      schema_version: "1.0.0",
      session_id: sessionId,
      created_at_iso: "2026-07-20T00:00:00.000Z",
      reveal_hash: revealHash,
      scores: [
        buildScoreEntry("biz-01", "A", 4.0),
        buildScoreEntry("biz-01", "B", 3.5),
        buildScoreEntry("biz-01", "C", 3.0),
        buildScoreEntry("biz-01", "D", 3.25),
        buildScoreEntry("rel-01", "A", 4.25),
        buildScoreEntry("rel-01", "B", 3.75),
        buildScoreEntry("rel-01", "C", 3.5),
        buildScoreEntry("rel-01", "D", 3.0),
      ],
    };

    const { scoresFile } = writeFiles({
      blindedDir,
      scoresDir,
      sessionJson: buildSessionJson({
        sessionId,
        revealHash,
        labels: ["A", "B", "C", "D"],
        fixtureCount: 2,
        fixtureIds: ["biz-01", "rel-01"],
      }),
      revealJson: buildRevealJson({ sessionId, labelToModel }),
      scoresJson,
    });

    const panel = loadAndVerifyHumanBlindScores({ blindedDir, scoresFile });

    expect(panel.status).toBe("VERIFIED");
    expect(panel.session_id).toBe(sessionId);
    expect(panel.fixture_count).toBe(2);
    expect(panel.label_count).toBe(4);
    expect(panel.errors).toHaveLength(0);

    expect(panel.per_model["resonance"]).toBeDefined();
    expect(panel.per_model["gpt-5"]).toBeDefined();
    expect(panel.per_model["resonance"].overall).toBe(4.13);
    expect(panel.per_model["resonance"].fixture_count).toBe(2);
  });

  it("returns INCOMPLETE when fixture×label cells are missing", () => {
    const tmp = makeTempDir();
    const blindedDir = path.join(tmp, "blinded");
    const scoresDir = path.join(tmp, "scores");

    const sessionId = "20260720-PARTIAL";
    const labelToModel: Record<string, string> = {
      A: "resonance",
      B: "gpt-5",
      C: "claude-sonnet-4-5",
      D: "gemini-2.5-flash",
    };
    const revealHash = hashLabelToModel(labelToModel);

    const scoresJson = {
      schema_version: "1.0.0",
      session_id: sessionId,
      created_at_iso: "2026-07-20T00:00:00.000Z",
      reveal_hash: revealHash,
      scores: [
        buildScoreEntry("biz-01", "A", 4.0),
        buildScoreEntry("biz-01", "B", 3.5),
      ],
    };

    const { scoresFile } = writeFiles({
      blindedDir,
      scoresDir,
      sessionJson: buildSessionJson({
        sessionId,
        revealHash,
        labels: ["A", "B", "C", "D"],
        fixtureCount: 1,
        fixtureIds: ["biz-01"],
      }),
      revealJson: buildRevealJson({ sessionId, labelToModel }),
      scoresJson,
    });

    const panel = loadAndVerifyHumanBlindScores({ blindedDir, scoresFile });

    expect(panel.status).toBe("INCOMPLETE");
    expect(panel.errors.length).toBeGreaterThan(0);
    expect(panel.errors[0]).toMatch(/missing/i);
    expect(panel.per_model["resonance"]).toBeDefined();
    expect(panel.per_model["gpt-5"]).toBeDefined();
    expect(panel.per_model["claude-sonnet-4-5"]).toBeUndefined();
  });

  it("returns INCOMPLETE when an entire fixture is absent from scores", () => {
    // Critical regression guard: fixture_ids in SESSION.json must be the authoritative
    // expected set — otherwise a completely unscored fixture is silently missed.
    const tmp = makeTempDir();
    const blindedDir = path.join(tmp, "blinded");
    const scoresDir = path.join(tmp, "scores");

    const sessionId = "20260720-MISSING-FIXTURE";
    const labelToModel: Record<string, string> = {
      A: "resonance",
      B: "gpt-5",
      C: "claude-sonnet-4-5",
      D: "gemini-2.5-flash",
    };
    const revealHash = hashLabelToModel(labelToModel);

    // SESSION.json declares TWO fixtures were blinded (biz-01 and rel-01)
    // but scores file only contains entries for biz-01 — rel-01 is entirely absent.
    const scoresJson = {
      schema_version: "1.0.0",
      session_id: sessionId,
      scores: [
        buildScoreEntry("biz-01", "A", 4.0),
        buildScoreEntry("biz-01", "B", 3.5),
        buildScoreEntry("biz-01", "C", 3.0),
        buildScoreEntry("biz-01", "D", 3.25),
      ],
    };

    const { scoresFile } = writeFiles({
      blindedDir,
      scoresDir,
      sessionJson: buildSessionJson({
        sessionId,
        revealHash,
        labels: ["A", "B", "C", "D"],
        fixtureCount: 2,
        fixtureIds: ["biz-01", "rel-01"],   // rel-01 never scored
      }),
      revealJson: buildRevealJson({ sessionId, labelToModel }),
      scoresJson,
    });

    const panel = loadAndVerifyHumanBlindScores({ blindedDir, scoresFile });

    expect(panel.status).toBe("INCOMPLETE");
    expect(panel.errors.length).toBeGreaterThan(0);
    // Should report the 4 missing rel-01 cells
    expect(panel.errors.join(" ")).toMatch(/rel-01/);
  });

  it("returns INVALID when scores file has a malformed schema (scores is not an array)", () => {
    // Regression guard: the function must never throw on malformed input —
    // it must return INVALID with an error message instead.
    const tmp = makeTempDir();
    const blindedDir = path.join(tmp, "blinded");
    const scoresDir = path.join(tmp, "scores");

    const sessionId = "20260720-MALFORMED";
    const labelToModel: Record<string, string> = {
      A: "resonance",
      B: "gpt-5",
      C: "claude-sonnet-4-5",
      D: "gemini-2.5-flash",
    };
    const revealHash = hashLabelToModel(labelToModel);

    // scores field is a string instead of an array — should produce INVALID, not throw
    const malformedScores = {
      schema_version: "1.0.0",
      session_id: sessionId,
      scores: "this-is-not-an-array",
    };

    const scoresFile = path.join(scoresDir, "track2-scores.json");
    if (!fs.existsSync(scoresDir)) fs.mkdirSync(scoresDir, { recursive: true });
    fs.writeFileSync(scoresFile, JSON.stringify(malformedScores));

    // SESSION.json and REVEAL.json are not needed — schema guard fires before loading them
    const panel = loadAndVerifyHumanBlindScores({ blindedDir, scoresFile });

    expect(panel.status).toBe("INVALID");
    expect(panel.errors.length).toBeGreaterThan(0);
    expect(panel.errors[0]).toMatch(/scores.*array|array.*scores/i);
  });

  it("returns INVALID when REVEAL.json has been tampered (hash mismatch)", () => {
    const tmp = makeTempDir();
    const blindedDir = path.join(tmp, "blinded");
    const scoresDir = path.join(tmp, "scores");

    const sessionId = "20260720-TAMPER";
    const originalLabelToModel: Record<string, string> = {
      A: "resonance",
      B: "gpt-5",
      C: "claude-sonnet-4-5",
      D: "gemini-2.5-flash",
    };
    const correctHash = hashLabelToModel(originalLabelToModel);

    const tamperedReveal = {
      session_id: sessionId,
      created_at_iso: "2026-07-20T00:00:00.000Z",
      label_to_model: { A: "gpt-5", B: "resonance", C: "claude-sonnet-4-5", D: "gemini-2.5-flash" },
      model_to_label: { "gpt-5": "A", "resonance": "B", "claude-sonnet-4-5": "C", "gemini-2.5-flash": "D" },
    };

    const scoresJson = {
      schema_version: "1.0.0",
      session_id: sessionId,
      created_at_iso: "2026-07-20T00:00:00.000Z",
      reveal_hash: correctHash,
      scores: [buildScoreEntry("biz-01", "A", 4.0)],
    };

    if (!fs.existsSync(blindedDir)) fs.mkdirSync(blindedDir, { recursive: true });
    if (!fs.existsSync(scoresDir)) fs.mkdirSync(scoresDir, { recursive: true });

    fs.writeFileSync(path.join(blindedDir, "SESSION.json"), JSON.stringify(
      buildSessionJson({ sessionId, revealHash: correctHash, labels: ["A", "B", "C", "D"] })
    ));
    fs.writeFileSync(path.join(blindedDir, "REVEAL.json"), JSON.stringify(tamperedReveal));

    const scoresFile = path.join(scoresDir, "track2-scores.json");
    fs.writeFileSync(scoresFile, JSON.stringify(scoresJson));

    const panel = loadAndVerifyHumanBlindScores({ blindedDir, scoresFile });

    expect(panel.status).toBe("INVALID");
    expect(panel.per_model).toEqual({});
    expect(panel.errors[0]).toMatch(/hash mismatch/i);
  });

  it("returns INVALID when session_id in scores does not match SESSION.json", () => {
    const tmp = makeTempDir();
    const blindedDir = path.join(tmp, "blinded");
    const scoresDir = path.join(tmp, "scores");

    const sessionIdInSession = "20260720-CORRECT";
    const sessionIdInScores = "20260720-WRONG";
    const labelToModel: Record<string, string> = {
      A: "resonance",
      B: "gpt-5",
      C: "claude-sonnet-4-5",
      D: "gemini-2.5-flash",
    };
    const revealHash = hashLabelToModel(labelToModel);

    const scoresJson = {
      schema_version: "1.0.0",
      session_id: sessionIdInScores,
      created_at_iso: "2026-07-20T00:00:00.000Z",
      reveal_hash: revealHash,
      scores: [buildScoreEntry("biz-01", "A", 4.0)],
    };

    const { scoresFile } = writeFiles({
      blindedDir,
      scoresDir,
      sessionJson: buildSessionJson({ sessionId: sessionIdInSession, revealHash, labels: ["A", "B", "C", "D"] }),
      revealJson: buildRevealJson({ sessionId: sessionIdInSession, labelToModel }),
      scoresJson,
    });

    const panel = loadAndVerifyHumanBlindScores({ blindedDir, scoresFile });

    expect(panel.status).toBe("INVALID");
    expect(panel.per_model).toEqual({});
    expect(panel.errors[0]).toMatch(/session_id mismatch/i);
  });

  it("returns VERIFIED when SESSION.json output_hashes covers all fixture×model combos (provenance — hashes present+complete)", () => {
    const tmp = makeTempDir();
    const blindedDir = path.join(tmp, "blinded");
    const scoresDir = path.join(tmp, "scores");

    const sessionId = "20260720-PROV-OK";
    const labelToModel: Record<string, string> = {
      A: "resonance",
      B: "gpt-5",
      C: "claude-sonnet-4-5",
      D: "gemini-2.5-flash",
    };
    const revealHash = hashLabelToModel(labelToModel);

    const fakeHash = (n: number) => crypto.createHash("sha256").update(String(n)).digest("hex");
    const outputHashes = {
      "biz-01": {
        resonance: fakeHash(1),
        "gpt-5": fakeHash(2),
        "claude-sonnet-4-5": fakeHash(3),
        "gemini-2.5-flash": fakeHash(4),
      },
      "rel-01": {
        resonance: fakeHash(5),
        "gpt-5": fakeHash(6),
        "claude-sonnet-4-5": fakeHash(7),
        "gemini-2.5-flash": fakeHash(8),
      },
    };

    const scoresJson = {
      schema_version: "1.0.0",
      session_id: sessionId,
      scores: [
        buildScoreEntry("biz-01", "A", 4.0),
        buildScoreEntry("biz-01", "B", 3.5),
        buildScoreEntry("biz-01", "C", 3.0),
        buildScoreEntry("biz-01", "D", 3.25),
        buildScoreEntry("rel-01", "A", 4.25),
        buildScoreEntry("rel-01", "B", 3.75),
        buildScoreEntry("rel-01", "C", 3.5),
        buildScoreEntry("rel-01", "D", 3.0),
      ],
    };

    const { scoresFile } = writeFiles({
      blindedDir,
      scoresDir,
      sessionJson: buildSessionJson({
        sessionId,
        revealHash,
        labels: ["A", "B", "C", "D"],
        fixtureCount: 2,
        fixtureIds: ["biz-01", "rel-01"],
        output_hashes: outputHashes,
      }),
      revealJson: buildRevealJson({ sessionId, labelToModel }),
      scoresJson,
    });

    const panel = loadAndVerifyHumanBlindScores({ blindedDir, scoresFile });

    expect(panel.status).toBe("VERIFIED");
    expect(panel.errors).toHaveLength(0);
    expect(panel.per_model["resonance"]).toBeDefined();
  });

  it("returns INCOMPLETE when SESSION.json output_hashes is missing a model hash (provenance — hashes present+incomplete)", () => {
    const tmp = makeTempDir();
    const blindedDir = path.join(tmp, "blinded");
    const scoresDir = path.join(tmp, "scores");

    const sessionId = "20260720-PROV-MISSING";
    const labelToModel: Record<string, string> = {
      A: "resonance",
      B: "gpt-5",
      C: "claude-sonnet-4-5",
      D: "gemini-2.5-flash",
    };
    const revealHash = hashLabelToModel(labelToModel);

    const fakeHash = (n: number) => crypto.createHash("sha256").update(String(n)).digest("hex");
    // biz-01 "gpt-5" hash is intentionally absent — provenance check must detect this
    const outputHashes = {
      "biz-01": {
        resonance: fakeHash(1),
        // "gpt-5" missing
        "claude-sonnet-4-5": fakeHash(3),
        "gemini-2.5-flash": fakeHash(4),
      },
    };

    const scoresJson = {
      schema_version: "1.0.0",
      session_id: sessionId,
      scores: [
        buildScoreEntry("biz-01", "A", 4.0),
        buildScoreEntry("biz-01", "B", 3.5),
        buildScoreEntry("biz-01", "C", 3.0),
        buildScoreEntry("biz-01", "D", 3.25),
      ],
    };

    const { scoresFile } = writeFiles({
      blindedDir,
      scoresDir,
      sessionJson: buildSessionJson({
        sessionId,
        revealHash,
        labels: ["A", "B", "C", "D"],
        fixtureCount: 1,
        fixtureIds: ["biz-01"],
        output_hashes: outputHashes,
      }),
      revealJson: buildRevealJson({ sessionId, labelToModel }),
      scoresJson,
    });

    const panel = loadAndVerifyHumanBlindScores({ blindedDir, scoresFile });

    expect(panel.status).toBe("INCOMPLETE");
    expect(panel.errors.length).toBeGreaterThan(0);
    const allErrors = panel.errors.join(" ");
    expect(allErrors).toMatch(/provenance/i);
    expect(allErrors).toMatch(/gpt-5/);
  });

  it("returns VERIFIED when SESSION.json has no output_hashes (pre-Task-2420 backward-compat — provenance check skipped)", () => {
    const tmp = makeTempDir();
    const blindedDir = path.join(tmp, "blinded");
    const scoresDir = path.join(tmp, "scores");

    const sessionId = "20260720-PRE-2420";
    const labelToModel: Record<string, string> = {
      A: "resonance",
      B: "gpt-5",
      C: "claude-sonnet-4-5",
      D: "gemini-2.5-flash",
    };
    const revealHash = hashLabelToModel(labelToModel);

    const scoresJson = {
      schema_version: "1.0.0",
      session_id: sessionId,
      scores: [
        buildScoreEntry("biz-01", "A", 4.0),
        buildScoreEntry("biz-01", "B", 3.5),
        buildScoreEntry("biz-01", "C", 3.0),
        buildScoreEntry("biz-01", "D", 3.25),
      ],
    };

    const { scoresFile } = writeFiles({
      blindedDir,
      scoresDir,
      // No output_hashes — simulates a pre-Task-2420 SESSION.json
      sessionJson: buildSessionJson({
        sessionId,
        revealHash,
        labels: ["A", "B", "C", "D"],
        fixtureCount: 1,
        fixtureIds: ["biz-01"],
      }),
      revealJson: buildRevealJson({ sessionId, labelToModel }),
      scoresJson,
    });

    const panel = loadAndVerifyHumanBlindScores({ blindedDir, scoresFile });

    // Provenance check must be skipped silently — no error pushed — so old sessions remain VERIFIED
    expect(panel.status).toBe("VERIFIED");
    expect(panel.errors).toHaveLength(0);
  });
});
