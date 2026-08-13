#!/usr/bin/env tsx
/**
 * Collects exactly three fresh control pairs from the current clean HEAD.
 *
 * This wrapper deliberately does not pass --smoke: smoke mode reduces the
 * fixture set to one and was the source of an earlier false "three-fixture"
 * pilot. Existing output is forbidden and every artifact must carry matching
 * source provenance.
 */
import fs from "node:fs";
import path from "node:path";
import {
  commandManifestEntry,
  ensureDir,
  ensureUniqueDirectory,
  getGitProvenance,
  readJson,
  repoRoot,
  requireCleanGit,
  runCommand,
  utcStamp,
  writeJsonAtomic,
} from "./common";
import type { ControlPairOutput } from "../benchmarks/competitive/types";

interface CollectorManifest {
  collection_status?: string;
  run_started_at_iso?: string;
  completed_at_iso?: string;
  git_head?: string;
  git_tree?: string;
  git_branch?: string;
  git_dirty?: boolean;
  source_fingerprint?: string;
  pilot_only?: boolean;
  require_fresh_output?: boolean;
  repetitions?: string;
  collected_fixture_ids?: string[];
  collected_fixture_count?: number;
  skipped_fixture_count?: number;
  pilot_gate_passed?: boolean;
  official_run_id?: string;
}

function inviteCodes(): string {
  const value =
    process.env.RESONANCE_PILOT_INVITE_CODES?.trim() ||
    process.env.BENCHMARK_INVITE_CODES?.trim() ||
    process.env.BENCH_INVITE_CODE?.trim();
  if (!value) {
    throw new Error(
      "Set RESONANCE_PILOT_INVITE_CODES (or BENCHMARK_INVITE_CODES/BENCH_INVITE_CODE) for the fresh pilot",
    );
  }
  return value;
}

const root = repoRoot();
// When invoked from the readiness orchestrator (RESONANCE_ALLOW_DIRTY=1), skip
// the clean-tree check — the orchestrator already validated the tree at startup.
const _allowDirtyPilot = process.env.RESONANCE_ALLOW_DIRTY === "1";
const provenance = _allowDirtyPilot ? getGitProvenance(root) : requireCleanGit(getGitProvenance(root));
const runId = `pilot-${utcStamp()}-${provenance.shortHead}`;
const parent = path.resolve(
  process.env.RESONANCE_READINESS_OUTPUT_ROOT ?? path.join(root, ".local", "readiness"),
);
const evidenceDir = ensureUniqueDirectory(path.join(parent, runId));
const collectionDir = ensureDir(path.join(evidenceDir, "collection"));
const commandDir = ensureDir(path.join(evidenceDir, "commands"));
const startedAtMs = Date.now();

const baseUrl = process.env.RESONANCE_BASE_URL?.trim() || "http://127.0.0.1:5000";
const provider = process.env.RESONANCE_PILOT_PROVIDER?.trim() || "openai";
const model = process.env.RESONANCE_PILOT_MODEL?.trim() || "gpt-5";
if (process.env.RESONANCE_PILOT_TIMEOUT_MS?.trim()) {
  console.warn("[readiness-pilot] RESONANCE_PILOT_TIMEOUT_MS is deprecated and ignored; each controlled session is governed by durable liveness freshness.");
}

const command = runCommand([
  process.execPath,
  "--import",
  "tsx",
  "scripts/benchmarks/competitive/collect-control-pairs.ts",
  "--fixtures",
  "dev",
  "--model",
  model,
  "--provider",
  provider,
  "--output",
  collectionDir,
  "--invite-codes",
  inviteCodes(),
  "--repetitions",
  "1",
  "--concurrency",
  "1",
  "--pilot-only",
  "--require-fresh-output",
  "--base-url",
  baseUrl,
  "--run-id",
  runId,
], {
  cwd: root,
  // No absolute wall-clock timeout. collect-control-pairs.ts terminates a
  // controlled session only when durable liveness itself becomes stale.
  label: "fresh-three-fixture-pilot",
  outputDir: commandDir,
});

const failures: string[] = [];
if (command.exitCode !== 0) failures.push(`collector exited ${command.exitCode}`);

const manifestPath = path.join(collectionDir, "manifest.json");
let collectorManifest: CollectorManifest | null = null;
if (!fs.existsSync(manifestPath)) {
  failures.push("collector did not write manifest.json");
} else {
  collectorManifest = readJson<CollectorManifest>(manifestPath);
  if (collectorManifest.collection_status !== "passed") {
    failures.push(`manifest collection_status=${String(collectorManifest.collection_status)}`);
  }
  if (collectorManifest.git_head !== provenance.head) failures.push("manifest git_head mismatch");
  if (collectorManifest.git_tree !== provenance.tree) failures.push("manifest git_tree mismatch");
  if (collectorManifest.git_branch !== provenance.branch) failures.push("manifest git_branch mismatch");
  if (collectorManifest.git_dirty !== false) failures.push("manifest reports dirty source");
  if (collectorManifest.source_fingerprint !== provenance.sourceFingerprint) {
    failures.push("manifest source_fingerprint mismatch");
  }
  if (collectorManifest.pilot_only !== true) failures.push("manifest does not prove pilot-only mode");
  if (collectorManifest.require_fresh_output !== true) failures.push("manifest does not prove fresh-output mode");
  if (collectorManifest.repetitions !== "1") failures.push(`manifest repetitions=${String(collectorManifest.repetitions)}`);
  if (collectorManifest.pilot_gate_passed !== true) failures.push("manifest pilot_gate_passed is not true");
  if (collectorManifest.skipped_fixture_count !== 0) {
    failures.push(`manifest skipped_fixture_count=${String(collectorManifest.skipped_fixture_count)}`);
  }
}

const fixtureIds = Array.isArray(collectorManifest?.collected_fixture_ids)
  ? [...collectorManifest!.collected_fixture_ids!]
  : [];
if (fixtureIds.length !== 3 || new Set(fixtureIds).size !== 3) {
  failures.push(`expected exactly three unique collected fixture IDs, got ${fixtureIds.length}`);
}
if (collectorManifest?.collected_fixture_count !== 3) {
  failures.push(`manifest collected_fixture_count=${String(collectorManifest?.collected_fixture_count)}`);
}

const pairSummaries = fixtureIds.map((fixtureId) => {
  const file = path.join(collectionDir, `${fixtureId}.json`);
  if (!fs.existsSync(file)) {
    failures.push(`missing fresh artifact ${fixtureId}.json`);
    return { fixture_id: fixtureId, file: null, valid: false };
  }
  const stat = fs.statSync(file);
  if (stat.mtimeMs + 1_000 < startedAtMs) failures.push(`${fixtureId}.json predates this invocation`);
  const pair = readJson<ControlPairOutput>(file);
  const provenanceBlock = pair.collection_provenance;
  if (pair.fixture_id !== fixtureId) failures.push(`${fixtureId}: embedded fixture_id mismatch`);
  if (pair.pair_mode === "invalid_model_attribution") {
    failures.push(`${fixtureId}: pair_mode=${pair.pair_mode}`);
  }
  if (!provenanceBlock) failures.push(`${fixtureId}: collection_provenance missing`);
  else {
    if (provenanceBlock.git_head !== provenance.head) failures.push(`${fixtureId}: git_head mismatch`);
    if (provenanceBlock.git_tree !== provenance.tree) failures.push(`${fixtureId}: git_tree mismatch`);
    if (provenanceBlock.git_dirty !== false) failures.push(`${fixtureId}: dirty provenance`);
    if (provenanceBlock.source_fingerprint !== provenance.sourceFingerprint) failures.push(`${fixtureId}: source fingerprint mismatch`);
    if (provenanceBlock.fresh_collection_required !== true) failures.push(`${fixtureId}: fresh flag missing`);
    if (provenanceBlock.resumed_or_reused !== false) failures.push(`${fixtureId}: artifact was resumed/reused`);
  }

  if (pair.raw_runs.length !== 1 || pair.controlled_runs.length !== 1) {
    failures.push(`${fixtureId}: expected one run per arm`);
  }
  const raw = pair.raw_runs[0];
  const controlled = pair.controlled_runs[0];
  if (!raw?.valid || raw.output.trim().length < 10) failures.push(`${fixtureId}: raw arm is not substantively valid`);
  if (!controlled?.valid || controlled.output.trim().length < 10) failures.push(`${fixtureId}: controlled arm is not substantively valid`);
  if (!controlled || !["certified", "advisory"].includes(controlled.publication_state ?? "")) {
    failures.push(`${fixtureId}: controlled publication_state=${String(controlled?.publication_state)}`);
  }
  if (!controlled?.model_version || !controlled?.provider) {
    failures.push(`${fixtureId}: controlled model/provider attribution missing`);
  }

  return {
    fixture_id: fixtureId,
    file: path.relative(evidenceDir, file),
    fresh: stat.mtimeMs + 1_000 >= startedAtMs,
    pair_mode: pair.pair_mode,
    raw_valid: raw?.valid ?? false,
    controlled_valid: controlled?.valid ?? false,
    publication_state: controlled?.publication_state ?? null,
    actual_model: controlled?.model_version ?? null,
    actual_provider: controlled?.provider ?? null,
  };
});

const readinessManifest = {
  schema_version: 2,
  run_id: runId,
  kind: "fresh_three_fixture_current_head_pilot",
  generated_at: new Date().toISOString(),
  git_head: provenance.head,
  git_tree: provenance.tree,
  git_branch: provenance.branch,
  source_fingerprint: provenance.sourceFingerprint,
  base_url: baseUrl,
  provider,
  model,
  exact_fixture_count: fixtureIds.length,
  fixture_ids: fixtureIds,
  resumed_or_reused_count: 0,
  pair_summaries: pairSummaries,
  collector_manifest: collectorManifest,
  command: commandManifestEntry(command),
  result: failures.length === 0 ? "PASS" : "FAIL",
  failures,
};
writeJsonAtomic(path.join(evidenceDir, "00_pilot_manifest.json"), readinessManifest);
console.log(JSON.stringify({ ...readinessManifest, evidence_dir: evidenceDir }, null, 2));
if (failures.length > 0) process.exit(1);
