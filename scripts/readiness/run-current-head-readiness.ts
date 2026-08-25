#!/usr/bin/env tsx
/**
 * Authoritative current-HEAD readiness orchestrator.
 *
 * Recomputes the real non-live build/static/unit/contract gates for one exact
 * committed HEAD. It intentionally does not launch a canary, pilot, official
 * benchmark, release gate, or publication step. A development canary is a
 * separate workflow that runs only after this command succeeds for the same
 * HEAD.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import {
  commandManifestEntry,
  excludedGitTreeEntries,
  ensureDir,
  ensureUniqueDirectory,
  getGitProvenance,
  repoRoot,
  requireCleanGit,
  runCommand,
  sha256File,
  SOURCE_ARCHIVE_EXCLUDED_PATHS,
  sourceArchivePathspecs,
  utcStamp,
  writeJsonAtomic,
} from "./common";

interface GateDefinition {
  id: string;
  argv: string[];
  timeoutMs: number;
  required: boolean;
}

interface GateResult {
  id: string;
  required: boolean;
  passed: boolean;
  exit_code: number;
  duration_ms: number;
  stdout_file: string | null;
  stderr_file: string | null;
}

const ROOT = repoRoot();
const allowDirty = process.argv.includes("--allow-dirty");
const expectedHead = process.env.RESONANCE_EXPECTED_HEAD?.trim() || null;
const provenance = getGitProvenance(ROOT);
if (!allowDirty) requireCleanGit(provenance);
if (expectedHead && provenance.head !== expectedHead) {
  throw new Error(
    `Current HEAD changed before readiness started: expected=${expectedHead} actual=${provenance.head}`,
  );
}

const outputRoot = path.resolve(
  ROOT,
  process.env.RESONANCE_READINESS_OUTPUT_ROOT ?? ".local/readiness",
);
const evidenceDir = ensureUniqueDirectory(
  path.join(outputRoot, `readiness-${utcStamp()}-${provenance.shortHead}`),
);
const commandLogDir = ensureDir(path.join(evidenceDir, "01_command_logs"));
const sourceDir = ensureDir(path.join(evidenceDir, "04_source"));
const checksumDir = ensureDir(path.join(evidenceDir, "05_checksums"));

const gates: GateDefinition[] = [
  { id: "typecheck", argv: ["npm", "run", "check"], timeoutMs: 20 * 60_000, required: true },
  { id: "build", argv: ["npm", "run", "build"], timeoutMs: 30 * 60_000, required: true },
  { id: "unit_tests", argv: ["npm", "run", "test:unit"], timeoutMs: 60 * 60_000, required: true },
  { id: "contract_tests", argv: ["npm", "run", "test:contracts"], timeoutMs: 45 * 60_000, required: true },
  // These suites perform INSERT/UPDATE/DELETE/ALTER operations and must only
  // run against a disposable test database. Current-head readiness inherits
  // the live deployment DATABASE_URL so it deliberately excludes them; the
  // authenticated canary and release gate exercise the live system instead.
  {
    id: "scoring_authority_smoke",
    argv: ["npm", "exec", "--", "vitest", "run", "tests/unit/benchmark-scoring-authority.test.ts", "--config", "vitest.unit.config.ts"],
    timeoutMs: 20 * 60_000,
    required: true,
  },
  {
    id: "terminal_writer_uniqueness",
    argv: ["npm", "exec", "--", "tsx", "scripts/check-terminal-writer-uniqueness.ts"],
    timeoutMs: 20 * 60_000,
    required: true,
  },
  {
    id: "watchdog_path_verification",
    argv: ["npm", "exec", "--", "tsx", "scripts/watchdog-path-verify.ts", "--static-check"],
    timeoutMs: 20 * 60_000,
    required: true,
  },
  {
    id: "watchdog_raw_write_audit",
    argv: ["npm", "exec", "--", "tsx", "scripts/check-watchdog-raw-writes.ts"],
    timeoutMs: 20 * 60_000,
    required: true,
  },
];

function walkFiles(directory: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkFiles(absolute));
    else if (entry.isFile()) files.push(absolute);
  }
  return files;
}

const commandLedger: Record<string, unknown>[] = [];
const gateResults: GateResult[] = [];
for (const gate of gates) {
  const result = runCommand(gate.argv, {
    cwd: ROOT,
    id: gate.id,
    logDir: commandLogDir,
    timeoutMs: gate.timeoutMs,
  });
  commandLedger.push(commandManifestEntry(result));
  gateResults.push({
    id: gate.id,
    required: gate.required,
    passed: result.exitCode === 0,
    exit_code: result.exitCode,
    duration_ms: result.durationMs,
    stdout_file: result.stdoutFile ?? null,
    stderr_file: result.stderrFile ?? null,
  });
}

const repositoryClean = !provenance.dirty;
const staticPassed = repositoryClean && gateResults.filter((gate) => gate.required).every((gate) => gate.passed);

const sourceSnapshot = path.join(sourceDir, `resonance-source-${provenance.shortHead}.zip`);
const sourceArchiveRun = runCommand(
  [
    "git",
    "archive",
    "--format=zip",
    `--output=${sourceSnapshot}`,
    "HEAD",
    "--",
    ...sourceArchivePathspecs(),
  ],
  { cwd: ROOT, id: "source_snapshot", logDir: commandLogDir, timeoutMs: 10 * 60_000 },
);
commandLedger.push(commandManifestEntry(sourceArchiveRun));
const sourceSnapshotSha256 = sourceArchiveRun.exitCode === 0 && fs.existsSync(sourceSnapshot)
  ? sha256File(sourceSnapshot)
  : null;
const sourceSnapshotSizeBytes = sourceArchiveRun.exitCode === 0 && fs.existsSync(sourceSnapshot)
  ? fs.statSync(sourceSnapshot).size
  : null;
const excludedTreeEntries = excludedGitTreeEntries(
  ROOT,
  provenance.head,
  SOURCE_ARCHIVE_EXCLUDED_PATHS,
);
const excludedTreeManifestPath = path.join(sourceDir, "01_excluded_tree_manifest.json");
const excludedTreeManifest = {
  schema_version: 1,
  git_head: provenance.head,
  git_tree: provenance.tree,
  source_fingerprint: provenance.sourceFingerprint,
  excluded_paths: [...SOURCE_ARCHIVE_EXCLUDED_PATHS],
  entry_count: excludedTreeEntries.length,
  total_bytes: excludedTreeEntries.reduce((total, entry) => total + entry.size_bytes, 0),
  entries: excludedTreeEntries,
};
writeJsonAtomic(excludedTreeManifestPath, excludedTreeManifest);
const excludedTreeManifestSha256 = sha256File(excludedTreeManifestPath);
const sourceSnapshotProvenance = {
  schema_version: 1,
  snapshot_kind: "application_source_only_not_full_repository",
  archive: path.basename(sourceSnapshot),
  archive_sha256: sourceSnapshotSha256,
  archive_size_bytes: sourceSnapshotSizeBytes,
  git_head: provenance.head,
  git_tree: provenance.tree,
  source_fingerprint: provenance.sourceFingerprint,
  excluded_non_source_paths: [...SOURCE_ARCHIVE_EXCLUDED_PATHS],
  excluded_tree_manifest: path.basename(excludedTreeManifestPath),
  excluded_tree_manifest_sha256: excludedTreeManifestSha256,
  excluded_tree_entry_count: excludedTreeManifest.entry_count,
  excluded_tree_total_bytes: excludedTreeManifest.total_bytes,
  exclusion_contract:
    "This is an application-source snapshot, not a full runnable repository archive. Excluded bulk evidence/report/download payloads are non-code and remain exhaustively bound to the exact HEAD/tree by path, mode, blob id, and size in the excluded-tree manifest.",
};
writeJsonAtomic(
  path.join(sourceDir, "00_source_snapshot_provenance.json"),
  sourceSnapshotProvenance,
);

const finalProvenance = getGitProvenance(ROOT);
const sourceIdentityStable =
  finalProvenance.head === provenance.head &&
  finalProvenance.tree === provenance.tree &&
  finalProvenance.sourceFingerprint === provenance.sourceFingerprint;

const overallStatus: "READY_FOR_DEVELOPMENT_CANARY" | "NOT_READY" =
  staticPassed && sourceArchiveRun.exitCode === 0 && sourceIdentityStable
    ? "READY_FOR_DEVELOPMENT_CANARY"
    : "NOT_READY";

const blockingGates = [
  ...(!repositoryClean ? ["repository_clean"] : []),
  ...gateResults.filter((gate) => gate.required && !gate.passed).map((gate) => gate.id),
  ...(sourceArchiveRun.exitCode !== 0 ? ["source_snapshot"] : []),
  ...(!sourceIdentityStable ? ["source_identity_changed"] : []),
];

const readiness = {
  schema_version: 5,
  generated_at: new Date().toISOString(),
  git_head: provenance.head,
  git_tree: provenance.tree,
  git_branch: provenance.branch,
  source_fingerprint: provenance.sourceFingerprint,
  working_tree_dirty: provenance.dirty,
  overall_status: overallStatus,
  development_canary_ready: overallStatus === "READY_FOR_DEVELOPMENT_CANARY",
  verification_scope: "non_live_only",
  development_canary_status: "NOT_RUN",
  full_benchmark_ready: false,
  full_benchmark_note: "No benchmark, release gate, deployment approval, or publication stage is authorized by current-HEAD readiness.",
  gates: {
    repository_clean: repositoryClean ? "PASS" : "FAIL",
    source_identity: sourceIdentityStable ? "PASS" : "FAIL",
    ...Object.fromEntries(gateResults.map((gate) => [gate.id, gate.passed ? "PASS" : "FAIL"])),
  },
  source_snapshot: sourceSnapshotProvenance,
  blocking_defects: blockingGates,
  evidence_root: evidenceDir,
};
writeJsonAtomic(path.join(evidenceDir, "00_readiness.json"), readiness);
writeJsonAtomic(path.join(evidenceDir, "00_manifest.json"), commandLedger);

fs.writeFileSync(
  path.join(evidenceDir, "00_READ_ME_FIRST.md"),
  `# RESONANCE Current-HEAD Readiness\n\n` +
  `- Generated: ${readiness.generated_at}\n` +
  `- HEAD: ${provenance.head}\n` +
  `- Tree: ${provenance.tree}\n` +
  `- Source fingerprint: ${provenance.sourceFingerprint}\n` +
  `- Repository clean: **${repositoryClean ? "YES" : "NO"}**\n` +
  `- Overall: **${overallStatus}**\n` +
  `- Source identity stable: **${sourceIdentityStable ? "YES" : "NO"}**\n` +
  `- Development canary: **NOT RUN**\n` +
  `- Publication: **NOT PERFORMED**\n` +
  `- Full benchmark: **NOT AUTHORIZED / NOT RUN**\n\n` +
  `## Application-source snapshot\n\nThis is not a full runnable repository archive. Application-source archive: \`${path.basename(sourceSnapshot)}\`; SHA-256: \`${sourceSnapshotSha256 ?? "unavailable"}\`; exact HEAD/tree: \`${provenance.head}\` / \`${provenance.tree}\`. Bulk evidence/report/download paths excluded from the zip: ${SOURCE_ARCHIVE_EXCLUDED_PATHS.map((excludedPath) => `\`${excludedPath}\``).join(", ")}. Their ${excludedTreeManifest.entry_count} tracked payloads (${excludedTreeManifest.total_bytes} bytes) remain bound by exact path, mode, blob id, and size in \`${path.basename(excludedTreeManifestPath)}\` (SHA-256 \`${excludedTreeManifestSha256}\`).\n\n` +
  `## Blocking gates\n\n${blockingGates.length ? blockingGates.map((gate) => `- ${gate}`).join("\n") : "None"}\n\n` +
  `## Static gates\n\n${gateResults.map((gate) => `- ${gate.id}: ${gate.passed ? "PASS" : "FAIL"} (exit ${gate.exit_code})`).join("\n")}\n\n` +
  `## Next step\n\nRun the separately configured development canary only after this result is READY_FOR_DEVELOPMENT_CANARY. This command never starts that canary itself.\n`,
  "utf8",
);

const plannedArchiveEntries = walkFiles(evidenceDir)
  .map((file) => path.relative(path.dirname(evidenceDir), file))
  .sort();
fs.writeFileSync(
  path.join(checksumDir, "archive_contents.txt"),
  `${plannedArchiveEntries.join("\n")}\n`,
  "utf8",
);

const preChecksumFiles = walkFiles(evidenceDir).filter((file) => !file.startsWith(checksumDir)).sort();
const checksumManifest = preChecksumFiles.map((file) => ({
  path: path.relative(evidenceDir, file),
  size_bytes: fs.statSync(file).size,
  sha256: sha256File(file),
}));
writeJsonAtomic(path.join(checksumDir, "file_manifest.json"), checksumManifest);
fs.writeFileSync(
  path.join(checksumDir, "SHA256SUMS"),
  `${checksumManifest.map((entry) => `${entry.sha256}  ${entry.path}`).join("\n")}\n`,
  "utf8",
);
// Refresh after the checksum files exist so the listing describes the actual
// archive payload, including its own path and the checksum manifests.
const finalArchiveEntries = walkFiles(evidenceDir)
  .map((file) => path.relative(path.dirname(evidenceDir), file))
  .sort();
fs.writeFileSync(
  path.join(checksumDir, "archive_contents.txt"),
  `${finalArchiveEntries.join("\n")}\n`,
  "utf8",
);

const archivePath = `${evidenceDir}.zip`;
// Archive creation happens after the evidence payload and its checksum
// manifests are frozen. Do not write command logs back inside evidenceDir at
// this point, or the archive would contain post-checksum files that are absent
// from both the checksum manifest and archive_contents.txt. Archive validation
// is recorded in the external .validation.txt sidecar below.
const archiveRun = runCommand(
  ["zip", "-q", "-r", archivePath, path.basename(evidenceDir)],
  { cwd: path.dirname(evidenceDir), id: "archive_evidence", timeoutMs: 15 * 60_000 },
);
if (archiveRun.exitCode !== 0) {
  throw new Error(`Failed to create readiness archive: ${archiveRun.stderr}`);
}
const archiveValidation = runCommand(
  ["unzip", "-t", archivePath],
  { cwd: path.dirname(evidenceDir), id: "validate_evidence_archive", timeoutMs: 15 * 60_000 },
);
const validationSidecar = `${archivePath}.validation.txt`;
fs.writeFileSync(
  validationSidecar,
  `command: unzip -t ${archivePath}\nexit_code: ${archiveValidation.exitCode}\n\nSTDOUT\n${archiveValidation.stdout}\n\nSTDERR\n${archiveValidation.stderr}\n`,
  "utf8",
);
if (archiveValidation.exitCode !== 0) {
  try { fs.unlinkSync(archivePath); } catch { /* best effort */ }
  throw new Error(`Readiness archive validation failed: ${archiveValidation.stderr || archiveValidation.stdout}`);
}
const archiveSha = sha256File(archivePath);
fs.writeFileSync(`${archivePath}.sha256`, `${archiveSha}  ${path.basename(archivePath)}\n`, "utf8");

process.stdout.write(`${JSON.stringify({
  ...readiness,
  archive: archivePath,
  archive_sha256: archiveSha,
  archive_validation: validationSidecar,
}, null, 2)}\n`);
if (overallStatus !== "READY_FOR_DEVELOPMENT_CANARY") {
  process.exitCode = 1;
}
