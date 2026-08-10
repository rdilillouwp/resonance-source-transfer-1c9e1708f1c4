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
import { spawnSync } from "child_process";
import {
  loadControlRunManifest,
  saveControlRunManifest,
  CONTROL_RUN_ID_REGEX,
} from "./control-run-context";
import { isPlaceholderProvenance } from "./run-artifact";
import { makeControlRunPaths } from "./control-run-paths";
import {
  computePackagePublishability,
  type ComputePackagePublishabilityOpts,
  type PackagePublishabilityResult,
} from "./package-publishability";

// Re-export so callers that currently import from this file keep working.
export { computePackagePublishability };
export type { ComputePackagePublishabilityOpts, PackagePublishabilityResult };

// ── Secret-scan patterns ───────────────────────────────────────────────────
// Patterns that indicate a real credential leaked into a package file.
// This list matches obvious credential shapes, NOT placeholder/test values.
const CREDENTIAL_PATTERNS: RegExp[] = [
  /sk-[A-Za-z0-9]{20,}/,                        // OpenAI API keys
  /AKIA[0-9A-Z]{16}/,                            // AWS access key IDs
  /(?:eyJ[A-Za-z0-9-_=]+\.){2}[A-Za-z0-9-_=]+/, // JWT tokens (3-part)
  /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/, // PEM private keys
  /(?:password|passwd|secret|api.?key)\s*[:=]\s*["']?[A-Za-z0-9+/!@#$%^&*_\-]{16,}["']?/i,
];

/** Returns the first credential-shaped match found in text, or null if clean. */
function scanForCredentials(text: string): string | null {
  for (const pattern of CREDENTIAL_PATTERNS) {
    const m = pattern.exec(text);
    if (m) return m[0].slice(0, 40) + "…";
  }
  return null;
}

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

  const runPaths = makeControlRunPaths(RUN_DIR);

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

  // 1b. Pre-check: control-effectiveness-summary.json must exist before packaging
  if (!fs.existsSync(runPaths.controlEffectivenessSummaryPath)) {
    // Check legacy locations as fallback
    const legacyPaths = [
      path.join(RUN_DIR, "pair-results", "control-effectiveness-summary.json"),
      path.join(RUN_DIR, "control-effectiveness-summary.json"),
    ];
    const legacyFound = legacyPaths.find((p) => fs.existsSync(p));
    if (!legacyFound) {
      console.error(
        `[FATAL] control-effectiveness-summary.json not found at canonical path ` +
        `"${runPaths.controlEffectivenessSummaryPath}" or any legacy location. ` +
        `Run scoring stage before packaging.`
      );
      process.exit(1);
    }
    console.warn(`[WARN] control-effectiveness-summary.json at legacy path "${legacyFound}" — consider re-running scorer.`);
  }

  // 2. Load audit report
  const auditPath = runPaths.auditReportPath;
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
  // IMPORTANT: the orchestrator may have already vetoed publishability
  // (e.g. H4 judge-identity failure under --skip-collection).  That veto
  // is irreversible — packaging must not upgrade a run to publishable once
  // the orchestrator has explicitly marked it otherwise.
  const { publishable, publishabilityReason } = computePackagePublishability({
    priorPublishable: manifest.publishability?.publishable,
    priorReason: manifest.publishability?.reason ?? "",
    auditPassed,
    sourceTreeClean: manifest.source_tree_clean_at_start,
    sourceFilesChangedDuringRun: manifest.source_files_changed_during_run ?? [],
    headSha: manifest.head_sha,
  });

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

  // 7a. Secret scan — reject any JSON or MD file that contains a credential pattern
  let secretScanPassed = true;
  const secretScanIssues: string[] = [];
  for (const artifact of artifacts) {
    const fullPath = path.join(RUN_DIR, artifact.relPath);
    try {
      const content = fs.readFileSync(fullPath, "utf8");
      const hit = scanForCredentials(content);
      if (hit) {
        secretScanPassed = false;
        secretScanIssues.push(`${artifact.relPath}: possible credential pattern detected ("${hit}")`);
        console.error(`[SECRET SCAN] ✗ ${artifact.relPath}: "${hit}"`);
      }
    } catch {
      // binary or unreadable — skip
    }
  }
  if (!secretScanPassed) {
    console.error(`[FATAL] Secret scan found ${secretScanIssues.length} potential credential(s) in package artifacts. Aborting.`);
    process.exit(1);
  }
  console.log(`[SECRET SCAN] ✓ ${artifacts.length} artifacts scanned — no credentials detected`);

  // 7b. Write human-readable summary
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

  // 7c. Write package-file-list.txt
  const fileListPath = path.join(packageDir, "package-file-list.txt");
  fs.writeFileSync(
    fileListPath,
    artifacts
      .sort((a, b) => a.relPath.localeCompare(b.relPath))
      .map((a) => `${a.sha256}  ${a.relPath}`)
      .join("\n") + "\n"
  );
  console.log(`[PACKAGE] File list written to ${fileListPath}`);

  // 7d. Write package-sha256.txt (top-level digest)
  const sha256TxtPath = path.join(packageDir, "package-sha256.txt");
  fs.writeFileSync(sha256TxtPath, `${payloadDigest}  payload-digest\n`);
  console.log(`[PACKAGE] Digest file written to ${sha256TxtPath}`);

  // 7e. Write README.md for the package
  const readmePath = path.join(packageDir, "README.md");
  fs.writeFileSync(readmePath, [
    `# RESONANCE Control Benchmark Package`,
    ``,
    `**Run ID:** \`${manifest.run_id}\``,
    `**Packaged:** ${pkg.packaged_at_iso}`,
    `**Publishable:** ${publishable ? "YES" : "NO"}`,
    ``,
    `## Contents`,
    ``,
    `- \`package-manifest.json\` — full run metadata and artifact inventory`,
    `- \`PACKAGE-SUMMARY.md\` — human-readable summary`,
    `- \`package-file-list.txt\` — SHA-256 checksums for all artifacts`,
    `- \`package-sha256.txt\` — top-level payload digest`,
    `- \`${manifest.run_id}.zip\` — ZIP archive of all artifacts (if created)`,
    ``,
    `## Verification`,
    ``,
    `\`\`\`bash`,
    `# Verify payload digest`,
    `cat package-sha256.txt`,
    `# Verify individual files`,
    `sha256sum -c package-file-list.txt`,
    `\`\`\``,
    ``,
    `---`,
    `_Generated by RESONANCE benchmark packager_`,
  ].join("\n"));
  console.log(`[PACKAGE] README written to ${readmePath}`);

  // 7f. Create ZIP archive
  const zipName = `${manifest.run_id}.zip`;
  const zipPath = path.join(packageDir, zipName);
  const zipResult = spawnSync(
    "zip",
    ["-r", zipPath, "."],
    { cwd: RUN_DIR, encoding: "utf8" }
  );
  if (zipResult.status === 0) {
    const zipStat = fs.statSync(zipPath);
    console.log(`[PACKAGE] ZIP created at ${zipPath} (${(zipStat.size / 1024 / 1024).toFixed(1)} MB)`);
  } else {
    console.warn(`[WARN] ZIP creation failed (exit=${zipResult.status}) — artifacts still packaged without archive`);
    if (zipResult.stderr) console.warn(zipResult.stderr.slice(0, 200));
  }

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
