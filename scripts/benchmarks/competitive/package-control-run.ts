#!/usr/bin/env tsx
/**
 * Task #2653 — Official Control Benchmark: Run Packager
 *
 * Assembles the final distributable package for an official control run.
 * Writes a package manifest to <run-dir>/package/package-manifest.json and
 * a human-readable summary to <run-dir>/package/PACKAGE-SUMMARY.md.
 *
 * Packaging steps:
 *   1. Load run manifest — verify run_id, head_sha, publishability
 *   2. Load audit report — must have audit_passed=true
 *   3. Locate and reference all score artifacts
 *   4. Compute a payload digest (SHA-256 of stable JSON over all artifact paths)
 *   5. Write package manifest
 *   6. Write human-readable summary
 *   7. Update run manifest publishability if all checks pass
 *
 * Usage:
 *   tsx scripts/benchmarks/competitive/package-control-run.ts \
 *     --run-dir benchmarks/competitive/runs/<run-id>
 */

import * as fs from "fs";
import * as path from "path";
import { createHash } from "crypto";
import {
  loadControlRunManifest,
  saveControlRunManifest,
  CONTROL_RUN_ID_REGEX,
} from "./control-run-context";
import { isPlaceholderProvenance } from "./run-artifact";

// ── CLI args ───────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(flag: string): string | undefined {
  const idx = args.indexOf(flag);
  return idx !== -1 ? args[idx + 1] : undefined;
}
function requireArg(flag: string): string {
  const v = getArg(flag);
  if (!v) { console.error(`[ERROR] Missing required argument: ${flag}`); process.exit(1); }
  return v;
}

const RUN_DIR = requireArg("--run-dir");

// ── Helpers ────────────────────────────────────────────────────────────────

function sha256(s: string): string {
  return createHash("sha256").update(s, "utf8").digest("hex");
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    return `{${Object.keys(rec).sort().map((k) => `${JSON.stringify(k)}:${stableJson(rec[k])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function collectArtifacts(dir: string, relBase: string): Array<{ relPath: string; bytes: number; sha256: string }> {
  if (!fs.existsSync(dir)) return [];
  const result: Array<{ relPath: string; bytes: number; sha256: string }> = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = path.join(relBase, entry.name);
    if (entry.isDirectory()) {
      result.push(...collectArtifacts(full, rel));
    } else if (entry.isFile() && (entry.name.endsWith(".json") || entry.name.endsWith(".md"))) {
      const contents = fs.readFileSync(full);
      result.push({
        relPath: rel,
        bytes: contents.length,
        sha256: sha256(contents.toString("utf8")),
      });
    }
  }
  return result;
}

// ── Package manifest type ─────────────────────────────────────────────────

interface PackageManifest {
  schema_version: "1.0.0";
  packaged_at_iso: string;
  run_id: string;
  run_dir: string;
  head_sha: string;
  branch: string;
  started_at: string;
  completed_at: string | null;
  source_tree_clean_at_start: boolean;
  source_files_changed_during_run: string[];
  fixture_manifest_hashes: {
    dev: string;
    held_out: string;
    calibration: string;
  };
  audit_passed: boolean;
  publishable: boolean;
  publishability_reason: string;
  artifacts: Array<{ relPath: string; bytes: number; sha256: string }>;
  payload_digest: string;
}

// ── Main ───────────────────────────────────────────────────────────────────

function main(): void {
  console.log(`\n══ Official Control Benchmark — Packaging Run: ${path.basename(RUN_DIR)} ══\n`);

  // 1. Load run manifest
  const manifest = loadControlRunManifest(RUN_DIR);

  if (!CONTROL_RUN_ID_REGEX.test(manifest.run_id)) {
    console.error(`[FATAL] Run ID "${manifest.run_id}" does not match expected format — aborting package.`);
    process.exit(1);
  }

  if (isPlaceholderProvenance(manifest.head_sha)) {
    console.error(`[FATAL] head_sha is a placeholder value: "${manifest.head_sha}" — aborting package.`);
    process.exit(1);
  }

  // 2. Load audit report
  const auditPath = path.join(RUN_DIR, "audit", "audit-report.json");
  let auditPassed = false;
  if (!fs.existsSync(auditPath)) {
    console.warn("[WARN] Audit report not found — proceeding but marking as not publishable.");
  } else {
    const audit = JSON.parse(fs.readFileSync(auditPath, "utf8")) as { audit_passed?: boolean };
    auditPassed = audit.audit_passed === true;
    if (!auditPassed) {
      console.warn("[WARN] Audit did not pass — run will be packaged but marked as not publishable.");
    }
  }

  // 3. Collect all artifacts under the run dir
  const artifacts = collectArtifacts(RUN_DIR, "");

  // 4. Compute payload digest
  const digestInput = stableJson(
    artifacts
      .sort((a, b) => a.relPath.localeCompare(b.relPath))
      .map((a) => ({ p: a.relPath, h: a.sha256 }))
  );
  const payloadDigest = sha256(digestInput);

  // 5. Determine publishability
  const publishable =
    auditPassed &&
    manifest.source_tree_clean_at_start &&
    (manifest.source_files_changed_during_run ?? []).length === 0 &&
    !isPlaceholderProvenance(manifest.head_sha);

  const publishabilityReason = !auditPassed
    ? "Audit did not pass"
    : !manifest.source_tree_clean_at_start
    ? "Working tree was not clean at run start"
    : (manifest.source_files_changed_during_run ?? []).length > 0
    ? `Source files changed during run: ${manifest.source_files_changed_during_run.join(", ")}`
    : "All conditions met";

  // 6. Write package manifest
  const pkg: PackageManifest = {
    schema_version: "1.0.0",
    packaged_at_iso: new Date().toISOString(),
    run_id: manifest.run_id,
    run_dir: RUN_DIR,
    head_sha: manifest.head_sha,
    branch: manifest.branch,
    started_at: manifest.started_at,
    completed_at: manifest.completed_at,
    source_tree_clean_at_start: manifest.source_tree_clean_at_start,
    source_files_changed_during_run: manifest.source_files_changed_during_run ?? [],
    fixture_manifest_hashes: manifest.fixture_manifest_hashes,
    audit_passed: auditPassed,
    publishable,
    publishability_reason: publishabilityReason,
    artifacts,
    payload_digest: payloadDigest,
  };

  const packageDir = path.join(RUN_DIR, "package");
  fs.mkdirSync(packageDir, { recursive: true });
  const manifestPath = path.join(packageDir, "package-manifest.json");
  fs.writeFileSync(manifestPath, JSON.stringify(pkg, null, 2));
  console.log(`[PACKAGE] Manifest written to ${manifestPath}`);

  // 7. Write human-readable summary
  const summaryLines: string[] = [
    `# Control Benchmark Package Summary`,
    ``,
    `**Run ID:** \`${manifest.run_id}\`  `,
    `**HEAD SHA:** \`${manifest.head_sha}\`  `,
    `**Branch:** ${manifest.branch}  `,
    `**Started:** ${manifest.started_at}  `,
    `**Completed:** ${manifest.completed_at ?? "N/A"}  `,
    `**Packaged:** ${pkg.packaged_at_iso}  `,
    ``,
    `## Publishability`,
    ``,
    `| Field | Value |`,
    `| --- | --- |`,
    `| Audit passed | ${auditPassed ? "✓ Yes" : "✗ No"} |`,
    `| Source tree clean at start | ${manifest.source_tree_clean_at_start ? "✓ Yes" : "✗ No"} |`,
    `| Source changes during run | ${(manifest.source_files_changed_during_run ?? []).length} |`,
    `| **Publishable** | **${publishable ? "✓ YES" : "✗ NO"}** |`,
    `| Reason | ${publishabilityReason} |`,
    ``,
    `## Artifacts`,
    ``,
    `| File | Size | SHA-256 (first 16) |`,
    `| --- | --- | --- |`,
    ...artifacts
      .sort((a, b) => a.relPath.localeCompare(b.relPath))
      .map((a) => `| \`${a.relPath}\` | ${a.bytes} bytes | \`${a.sha256.slice(0, 16)}…\` |`),
    ``,
    `**Payload digest:** \`${payloadDigest}\`  `,
    `**Artifact count:** ${artifacts.length}  `,
    ``,
    `---`,
    `_Generated by package-control-run.ts at ${pkg.packaged_at_iso}_`,
  ];

  const summaryPath = path.join(packageDir, "PACKAGE-SUMMARY.md");
  fs.writeFileSync(summaryPath, summaryLines.join("\n"));
  console.log(`[PACKAGE] Summary written to ${summaryPath}`);

  // 8. Update run manifest publishability
  manifest.publishability = { publishable, reason: publishabilityReason };
  manifest.completed_at = manifest.completed_at ?? new Date().toISOString();
  saveControlRunManifest(RUN_DIR, manifest);

  console.log(`\n[PACKAGE] Run ${publishable ? "IS" : "is NOT"} publishable — ${publishabilityReason}`);
  console.log(`[PACKAGE] ${artifacts.length} artifacts, payload digest: ${payloadDigest.slice(0, 16)}…`);

  if (!publishable) {
    process.exit(1);
  }
}

main();
