#!/usr/bin/env tsx
/**
 * Task #1699 — Human-Blind Content Evaluation (original Track 2) output blinding.
 *
 * Strips model labels and randomizes order for human blind scoring.
 * Writes one markdown file per fixture and a sealed REVEAL.json.
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/blind-outputs.ts \
 *     --inputs benchmarks/competitive/outputs \
 *     --output benchmarks/competitive/blinded \
 *     [--session-id <YYYYMMDD-N>]   # default: today's date + random suffix
 *
 * Output layout:
 *   blinded/
 *     <fixture-id>.md        — 4 outputs labeled A/B/C/D, no model names
 *     RUBRIC.md              — human-readable rubric for the evaluator
 *     REVEAL.json            — SEALED (do not open until all scores submitted)
 *     SESSION.json           — session metadata (id, created_at, reveal_hash)
 *     SCORING-SHEET.md       — blank score sheet for the evaluator
 */

import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { COMPETITIVE_FIXTURES } from "./fixtures";
import { RUBRIC_DIMENSIONS } from "./rubric";
import type { ModelId, ModelOutput } from "./types";
import { classifyOutputForScoring, validateCollectedArtifact, outputHash } from "./provenance";

// ── CLI args ───────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}

const INPUTS_DIR = getArg("--inputs") ?? "benchmarks/competitive/outputs";
const OUTPUT_DIR = getArg("--output") ?? "benchmarks/competitive/blinded";
const SESSION_ID_ARG = getArg("--session-id");

// ── Helpers ────────────────────────────────────────────────────────────────

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function generateSessionId(): string {
  const now = new Date();
  const date = now.toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${date}-${suffix}`;
}

/** Fisher-Yates shuffle — returns a new shuffled array */
function shuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** SHA-256 of the mapping JSON (deterministic) */
function hashMapping(mapping: Record<string, string>): string {
  const canonical = JSON.stringify(
    Object.fromEntries(Object.entries(mapping).sort(([a], [b]) => a.localeCompare(b)))
  );
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

// ── Load outputs ───────────────────────────────────────────────────────────

function loadOutputsForFixture(fixtureId: string): ModelOutput[] {
  if (!fs.existsSync(INPUTS_DIR)) return [];
  return fs.readdirSync(INPUTS_DIR)
    .filter((f) => f.endsWith(`--${fixtureId}.json`))
    .map((f) => JSON.parse(fs.readFileSync(path.join(INPUTS_DIR, f), "utf8")) as ModelOutput)
    .filter((o) => {
      const fixture = COMPETITIVE_FIXTURES.find((candidate) => candidate.id === fixtureId);
      return Boolean(fixture) && classifyOutputForScoring(o).scorable && validateCollectedArtifact(o, fixture!).valid;
    });
}

// ── Markdown writers ───────────────────────────────────────────────────────

function buildFixtureMarkdown(
  fixtureId: string,
  prompt: string,
  blindedOutputs: Array<{ label: string; output: string }>
): string {
  const lines: string[] = [
    `# ${fixtureId} — Blind Evaluation`,
    "",
    `## Prompt`,
    "",
    prompt,
    "",
    "---",
    "",
    "## Instructions",
    "",
    "Score each response (A, B, C, D) on all 8 dimensions using the rubric in RUBRIC.md.",
    "Record your scores in SCORING-SHEET.md.",
    "Do NOT attempt to identify which AI system produced which response.",
    "",
    "---",
    "",
  ];

  for (const { label, output } of blindedOutputs) {
    lines.push(`## Response ${label}`);
    lines.push("");
    lines.push(output.trim());
    lines.push("");
    lines.push("---");
    lines.push("");
  }

  return lines.join("\n");
}

function buildRubricMarkdown(): string {
  const lines: string[] = [
    "# Scoring Rubric",
    "",
    "Score each response on **8 dimensions**, each on a scale of **1 to 5**.",
    "",
    "- **1** = fails entirely at this dimension",
    "- **3** = acceptable but generic — what you'd expect from any AI",
    "- **5** = distinctly better than you'd expect from any AI",
    "",
    "Use the full range. A score of 5 should be rare.",
    "",
    "---",
    "",
  ];

  for (const d of RUBRIC_DIMENSIONS) {
    lines.push(`## ${d.label}`);
    lines.push("");
    lines.push(`*${d.description}*`);
    lines.push("");
    lines.push(`**Score 1:** ${d.anchor_1}`);
    lines.push("");
    lines.push(`**Score 3:** ${d.anchor_3}`);
    lines.push("");
    lines.push(`**Score 5:** ${d.anchor_5}`);
    lines.push("");
    lines.push("---");
    lines.push("");
  }

  return lines.join("\n");
}

function buildScoringSheet(fixtureIds: string[], labels: string[]): string {
  const lines: string[] = [
    "# Human-Blind Content Evaluation Scoring Sheet (Original Track 2)",
    "",
    "Fill in a score (1–5) for each cell. Add optional notes in the Notes column.",
    "Submit this sheet to the blinding operator BEFORE the reveal.",
    "",
  ];

  const dims = RUBRIC_DIMENSIONS.map((d) => d.label);
  const dimHeader = `| Fixture | Label | ${dims.join(" | ")} | Total | Notes |`;
  const dimSep = `|---------|-------|${dims.map(() => "------").join("|")}|-------|-------|`;

  lines.push(dimHeader);
  lines.push(dimSep);

  for (const fixtureId of fixtureIds) {
    for (const label of labels) {
      const cols = dims.map(() => "     ").join(" | ");
      lines.push(`| ${fixtureId} | **${label}** | ${cols} |       |       |`);
    }
  }

  lines.push("");
  lines.push("---");
  lines.push(`*Submit scores before reveal. Do not modify after reveal.*`);

  return lines.join("\n");
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  ensureDir(OUTPUT_DIR);

  const sessionId = SESSION_ID_ARG ?? generateSessionId();
  console.log(`\n═══ RESONANCE — Human-Blind Content Evaluation (Original Track 2) ═══`);
  console.log(`Session ID: ${sessionId}`);
  console.log(`Inputs:     ${INPUTS_DIR}`);
  console.log(`Output:     ${OUTPUT_DIR}\n`);

  // Assign one random label per model (consistent across all fixtures)
  const modelIds: ModelId[] = ["resonance", "gpt-5", "claude-sonnet-4-5", "gemini-3.5-flash"];
  const labels = ["A", "B", "C", "D"];
  const shuffledLabels = shuffle(labels);
  const modelToLabel: Record<string, string> = {};
  const labelToModel: Record<string, string> = {};
  for (let i = 0; i < modelIds.length; i++) {
    modelToLabel[modelIds[i]] = shuffledLabels[i];
    labelToModel[shuffledLabels[i]] = modelIds[i];
  }

  // Per-fixture blinded markdown files
  let fixturesBlinded = 0;
  let fixturesMissingOutputs = 0;
  const processedFixtureIds: string[] = [];
  // output_hashes[fixture_id][model_id] = SHA-256 of the output text used for blinding
  const outputHashes: Record<string, Record<string, string>> = {};

  for (const fixture of COMPETITIVE_FIXTURES) {
    const outputs = loadOutputsForFixture(fixture.id);

    if (outputs.length === 0) {
      console.warn(`  [SKIP] ${fixture.id} — no outputs collected yet`);
      fixturesMissingOutputs++;
      continue;
    }

    // Map each output to its blind label and sort by label for consistent ordering
    const blindedOutputs = outputs
      .map((o) => ({ label: modelToLabel[o.model] ?? "?", output: o.deliveredAnswer ?? o.output }))
      .filter((o) => o.label !== "?")
      .sort((a, b) => a.label.localeCompare(b.label));

    // Record output hashes for provenance verification
    outputHashes[fixture.id] = {};
    for (const o of outputs) {
      outputHashes[fixture.id][o.model] = outputHash(o);
    }

    const md = buildFixtureMarkdown(fixture.id, fixture.prompt, blindedOutputs);
    fs.writeFileSync(path.join(OUTPUT_DIR, `${fixture.id}.md`), md);
    console.log(`  [OK] ${fixture.id} — ${blindedOutputs.length} responses blinded`);
    processedFixtureIds.push(fixture.id);
    fixturesBlinded++;
  }

  // Rubric for evaluator
  fs.writeFileSync(path.join(OUTPUT_DIR, "RUBRIC.md"), buildRubricMarkdown());

  // Scoring sheet
  fs.writeFileSync(
    path.join(OUTPUT_DIR, "SCORING-SHEET.md"),
    buildScoringSheet(processedFixtureIds, labels.sort())
  );

  // Sealed REVEAL.json — label → model mapping
  const revealHash = hashMapping(labelToModel);
  const reveal = {
    session_id: sessionId,
    created_at_iso: new Date().toISOString(),
    label_to_model: labelToModel,
    model_to_label: modelToLabel,
  };
  fs.writeFileSync(path.join(OUTPUT_DIR, "REVEAL.json"), JSON.stringify(reveal, null, 2));

  // SESSION.json — safe to share with evaluator (hash only, no mapping)
  const session = {
    schema_version: "1.0.0",
    session_id: sessionId,
    created_at_iso: new Date().toISOString(),
    reveal_hash: revealHash,
    fixture_count: fixturesBlinded,
    labels: labels.sort(),
    /**
     * SHA-256 hashes of the output text used for blinding, keyed by fixture_id then model_id.
     * Backward-compatible: absent in SESSION.json files produced before this field was added.
     * Used by loadAndVerifyHumanBlindScores() to confirm the blinded outputs match the scored outputs.
     */
    output_hashes: outputHashes,
    fixture_ids: processedFixtureIds,
    instructions:
      "Score all outputs using RUBRIC.md. Record scores in SCORING-SHEET.md. " +
      "Do NOT open REVEAL.json until all scores are submitted. " +
      "The reveal_hash in this file confirms REVEAL.json has not been tampered with.",
  };
  fs.writeFileSync(path.join(OUTPUT_DIR, "SESSION.json"), JSON.stringify(session, null, 2));

  console.log(`\n═══ Blinding complete ═══`);
  console.log(`  Session ID:          ${sessionId}`);
  console.log(`  Reveal hash:         ${revealHash.slice(0, 16)}...`);
  console.log(`  Fixtures blinded:    ${fixturesBlinded}`);
  if (fixturesMissingOutputs > 0) {
    console.warn(`  Missing outputs:     ${fixturesMissingOutputs} (run collect-outputs.ts first)`);
  }
  console.log(`\nFiles written to: ${path.resolve(OUTPUT_DIR)}`);
  console.log(`  - <fixture-id>.md  ← send to evaluator`);
  console.log(`  - RUBRIC.md        ← send to evaluator`);
  console.log(`  - SCORING-SHEET.md ← send to evaluator`);
  console.log(`  - SESSION.json     ← send to evaluator`);
  console.log(`  - REVEAL.json      ← DO NOT SEND until all scores submitted\n`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
