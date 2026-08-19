#!/usr/bin/env tsx
/**
 * Authoritative current-HEAD readiness orchestrator.
 *
 * Runs the real build/static/unit/contract/integration gates, then (unless
 * --skip-live) a fresh authenticated runtime canary and a fresh three-fixture
 * pilot. It never runs the full competitive benchmark and never treats reused
 * output as fresh evidence.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import {
  commandManifestEntry,
  excludedGitTreeEntries,
  ensureDir,
  ensureUniqueDirectory,
  getGitProvenance,
  readJson,
  repoRoot,
  requireCleanGit,
  runCommand,
  sha256File,
  SOURCE_ARCHIVE_EXCLUDED_PREFIXES,
  sourceArchivePathspecs,
  utcStamp,
  writeJsonAtomic,
} from "./common";
import {
  acquireReadinessRunLease,
  recoveredManagedServerPid,
  readinessLeaseProcessAlive,
  releaseReadinessRunLease,
  updateReadinessRunLease,
  type AcquiredReadinessLease,
} from "./readiness-run-lease";
import {
  DEFAULT_DEPLOYMENT_APPROVAL_MAX_AGE_MS,
  DEFAULT_DEPLOYMENT_APPROVAL_RECEIPT_PATH,
  DEFAULT_VALIDATED_CANARY_MAX_AGE_MS,
  createDeploymentApprovalReceipt,
  isSafeDeploymentApprovalReceiptPath,
  releaseGateOutputIsAuthoritativePass,
} from "./deployment-approval-contract";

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
const skipLive = process.argv.includes("--skip-live");
const forceLive = process.argv.includes("--force-live"); // proceed to live gates only for explicit diagnostic evidence collection
const allowDirty = process.argv.includes("--allow-dirty");
const runPilotRequested = process.argv.includes("--run-pilot");
const runPilotAuthorized = runPilotRequested && process.env.RESONANCE_OWNER_AUTHORIZED_PILOT === "1";

function positivePolicyMs(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  const parsed = raw ? Number(raw) : fallback;
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive number of milliseconds`);
  }
  return parsed;
}

const approvalReceiptRelativePath = process.env.RESONANCE_DEPLOYMENT_APPROVAL_RECEIPT?.trim()
  || DEFAULT_DEPLOYMENT_APPROVAL_RECEIPT_PATH;
if (!isSafeDeploymentApprovalReceiptPath(approvalReceiptRelativePath)) {
  throw new Error(
    "RESONANCE_DEPLOYMENT_APPROVAL_RECEIPT must remain under artifacts/readiness/ or .local/readiness/",
  );
}
const approvalReceiptPath = path.resolve(ROOT, approvalReceiptRelativePath);
if (!approvalReceiptPath.startsWith(`${path.resolve(ROOT)}${path.sep}`)) {
  throw new Error("Deployment approval receipt path escapes the repository");
}
const approvalMaxAgeMs = positivePolicyMs(
  "RESONANCE_DEPLOYMENT_APPROVAL_MAX_AGE_MS",
  DEFAULT_DEPLOYMENT_APPROVAL_MAX_AGE_MS,
);
const validatedCanaryMaxAgeMs = positivePolicyMs(
  "RESONANCE_RELEASE_CANARY_MAX_AGE_MS",
  DEFAULT_VALIDATED_CANARY_MAX_AGE_MS,
);
if (approvalMaxAgeMs > DEFAULT_DEPLOYMENT_APPROVAL_MAX_AGE_MS) {
  throw new Error("RESONANCE_DEPLOYMENT_APPROVAL_MAX_AGE_MS cannot exceed six hours");
}
if (validatedCanaryMaxAgeMs > DEFAULT_VALIDATED_CANARY_MAX_AGE_MS) {
  throw new Error("RESONANCE_RELEASE_CANARY_MAX_AGE_MS cannot exceed six hours for deploy approval");
}
// Starting any new readiness determination revokes the prior deploy approval.
// A crash, skipped-live run, or failed gate must never leave an older current
// receipt available to the deployment build.
try { fs.unlinkSync(approvalReceiptPath); } catch (error) {
  if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") throw error;
}
if (runPilotRequested && !runPilotAuthorized) {
  throw new Error(
    "Pilot execution requires both --run-pilot and RESONANCE_OWNER_AUTHORIZED_PILOT=1. " +
    "The owner alone authorizes pilot/benchmark-like work.",
  );
}
const provenance = getGitProvenance(ROOT);
if (!allowDirty) requireCleanGit(provenance);

const outputRoot = path.resolve(
  ROOT,
  process.env.RESONANCE_READINESS_OUTPUT_ROOT ?? "artifacts/readiness",
);
const evidenceDir = ensureUniqueDirectory(
  path.join(outputRoot, `readiness-${utcStamp()}-${provenance.shortHead}`),
);
const commandLogDir = ensureDir(path.join(evidenceDir, "01_command_logs"));
const runtimeRoot = ensureDir(path.join(evidenceDir, "02_runtime"));
const pilotRoot = ensureDir(path.join(evidenceDir, "03_pilot"));
const sourceDir = ensureDir(path.join(evidenceDir, "04_source"));
const checksumDir = ensureDir(path.join(evidenceDir, "05_checksums"));

const configuredBaseUrl = process.env.RESONANCE_BASE_URL?.trim() || null;
const readinessPort = process.env.RESONANCE_READINESS_PORT?.trim() || "5055";
const readinessBaseUrl = configuredBaseUrl || `http://127.0.0.1:${readinessPort}`;
const manageLocalServer = !skipLive && configuredBaseUrl === null && process.env.RESONANCE_READINESS_START_SERVER !== "0";
const readinessLease: AcquiredReadinessLease = acquireReadinessRunLease({
  root: ROOT,
  head: provenance.head,
  evidenceDir,
  baseUrl: readinessBaseUrl,
});
let managedServer: ChildProcess | null = null;
let managedServerPid: number | null = manageLocalServer
  ? recoveredManagedServerPid(readinessLease, provenance.head, readinessBaseUrl)
  : null;
let managedServerLog: string | null = managedServerPid
  ? path.join(runtimeRoot, "managed_server_recovered.log")
  : null;
let managedServerSpawnError: string | null = null;
let stoppingManagedServer = false;
let canaryInFlight = false;
let preserveManagedServerForResume = false;
updateReadinessRunLease(readinessLease, {
  evidenceDir,
  baseUrl: readinessBaseUrl,
  managedServerPid,
  canaryInFlight: false,
  interrupted: false,
});

function sleepSync(milliseconds: number): void {
  const signal = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(signal, 0, 0, milliseconds);
}

function processGroupExists(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    return code === "EPERM";
  }
}

function startManagedServer(): void {
  if (!manageLocalServer) return;
  if (managedServerPid && readinessLeaseProcessAlive(managedServerPid)) {
    managedServerLog = managedServerLog ?? path.join(runtimeRoot, "managed_server_recovered.log");
    fs.writeFileSync(
      managedServerLog,
      `[readiness] adopted managed server pid=${managedServerPid} from interrupted readiness lease\n`,
      { encoding: "utf8", flag: "a" },
    );
    updateReadinessRunLease(readinessLease, { managedServerPid });
    return;
  }
  if (managedServer) return;
  managedServerLog = path.join(runtimeRoot, "managed_server.log");
  const fd = fs.openSync(managedServerLog, "w");
  managedServerSpawnError = null;
  managedServer = spawn("npm", ["run", "start"], {
    cwd: ROOT,
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: readinessPort,
      COMMIT_SHA: provenance.head,
    },
    detached: true,
    stdio: ["ignore", fd, fd],
  });
  managedServer.once("error", (error) => {
    managedServerSpawnError = error instanceof Error ? error.message : String(error);
    fs.appendFileSync(managedServerLog!, `\n[readiness] managed server spawn error: ${managedServerSpawnError}\n`, "utf8");
  });
  fs.closeSync(fd);
  managedServerPid = managedServer.pid ?? null;
  updateReadinessRunLease(readinessLease, { managedServerPid });
}

function stopManagedServer(): void {
  if (stoppingManagedServer || preserveManagedServerForResume) return;
  stoppingManagedServer = true;
  const child = managedServer;
  const pid = child?.pid ?? managedServerPid;
  managedServer = null;
  managedServerPid = null;
  try {
    if (!pid) return;
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      try { child?.kill("SIGTERM"); } catch { /* already exited */ }
    }

    const deadline = Date.now() + 5_000;
    while (Date.now() < deadline && processGroupExists(pid)) sleepSync(100);
    if (processGroupExists(pid)) {
      try { process.kill(-pid, "SIGKILL"); } catch {
        try { child?.kill("SIGKILL"); } catch { /* already exited */ }
      }
    }
    try { updateReadinessRunLease(readinessLease, { managedServerPid: null }); } catch { /* process may be exiting */ }
  } finally {
    stoppingManagedServer = false;
  }
}

function cleanupReadinessOwnership(): void {
  if (preserveManagedServerForResume) return;
  stopManagedServer();
  releaseReadinessRunLease(readinessLease);
}

process.once("exit", cleanupReadinessOwnership);
for (const [signal, exitCode] of [["SIGINT", 130], ["SIGTERM", 143]] as const) {
  process.once(signal, () => {
    if (canaryInFlight) {
      preserveManagedServerForResume = true;
      try {
        updateReadinessRunLease(readinessLease, {
          managedServerPid,
          canaryInFlight: true,
          interrupted: true,
        });
      } catch { /* best-effort durable resume marker */ }
    } else {
      cleanupReadinessOwnership();
    }
    process.exit(exitCode);
  });
}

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

function findNewest(directory: string, filename: string): string | null {
  if (!fs.existsSync(directory)) return null;
  const matches = walkFiles(directory).filter((file) => path.basename(file) === filename);
  matches.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return matches[0] ?? null;
}

function classifyLiveFailure(stderr: string): "BLOCKED" | "FAILED" {
  return /Missing (live canary|fresh-pilot) environment|Required environment variable|Set RESONANCE_PILOT_INVITE_CODES|not configured|no api key/i.test(stderr)
    ? "BLOCKED"
    : "FAILED";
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
let canaryStatus: "NOT_RUN" | "PASS" | "FAILED" | "BLOCKED" | "SKIPPED" = skipLive ? "SKIPPED" : "NOT_RUN";
let pilotStatus: "NOT_RUN" | "PASS" | "FAILED" | "BLOCKED" | "SKIPPED" = skipLive ? "SKIPPED" : "NOT_RUN";
let canaryManifestPath: string | null = null;
let pilotManifestPath: string | null = null;
let releaseGateStatus: "NOT_RUN" | "PASS" | "FAILED" | "BLOCKED" = "NOT_RUN";

if ((staticPassed || forceLive) && !skipLive) {
  const missingCanary = ["RESONANCE_CANARY_INVITE_CODE", "RESONANCE_ADMIN_EMAIL", "RESONANCE_ADMIN_PASSWORD"]
    .filter((name) => !process.env[name]?.trim());
  if (missingCanary.length > 0) {
    canaryStatus = "BLOCKED";
    fs.writeFileSync(path.join(runtimeRoot, "BLOCKED.txt"), `Missing live canary environment: ${missingCanary.join(", ")}\n`, "utf8");
  } else {
    try {
      startManagedServer();
      if (managedServerSpawnError) {
        throw new Error(`Managed readiness server failed to start: ${managedServerSpawnError}`);
      }
      canaryInFlight = true;
      updateReadinessRunLease(readinessLease, {
        managedServerPid,
        canaryInFlight: true,
        interrupted: false,
      });
      const canaryRun = runCommand(["npm", "run", "readiness:canary"], {
        cwd: ROOT,
        id: "fresh_authenticated_runtime_canary",
        logDir: commandLogDir,
        // No parent-process timeout: the canary itself enforces both its
        // absolute wall-clock ceiling and durable-liveness freshness.
        env: {
          RESONANCE_READINESS_OUTPUT_ROOT: runtimeRoot,
          RESONANCE_BASE_URL: readinessBaseUrl,
          // Orchestrator already validated clean tree at startup; sub-scripts
          // skip their own requireCleanGit so in-session memory writes don't fail them.
          RESONANCE_ALLOW_DIRTY: "1",
        },
      });
      canaryInFlight = false;
      updateReadinessRunLease(readinessLease, {
        managedServerPid,
        canaryInFlight: false,
        interrupted: false,
      });
      commandLedger.push(commandManifestEntry(canaryRun));
      canaryStatus = canaryRun.exitCode === 0 ? "PASS" : classifyLiveFailure(`${canaryRun.stdout}\n${canaryRun.stderr}`);
      canaryManifestPath = findNewest(runtimeRoot, "00_canary_manifest.json");

      if (canaryStatus === "PASS" && runPilotAuthorized) {
        const pilotInviteCodes =
          process.env.RESONANCE_PILOT_INVITE_CODES?.trim() ||
          process.env.BENCHMARK_INVITE_CODES?.trim() ||
          process.env.BENCH_INVITE_CODE?.trim();
        if (!pilotInviteCodes) {
          pilotStatus = "BLOCKED";
          fs.writeFileSync(
            path.join(pilotRoot, "BLOCKED.txt"),
            "Owner-authorized pilot requested but no pilot invite code was configured.\n",
            "utf8",
          );
        } else {
          const pilotRun = runCommand(["npm", "run", "readiness:pilot"], {
            cwd: ROOT,
            id: "owner_authorized_three_fixture_pilot",
            logDir: commandLogDir,
            // No absolute wall-clock timeout: each pilot fixture is governed by
            // the collector's durable-liveness timeout, not total runtime.
            env: {
              RESONANCE_READINESS_OUTPUT_ROOT: pilotRoot,
              RESONANCE_BASE_URL: readinessBaseUrl,
              RESONANCE_ALLOW_DIRTY: "1",
            },
          });
          commandLedger.push(commandManifestEntry(pilotRun));
          pilotStatus = pilotRun.exitCode === 0 ? "PASS" : classifyLiveFailure(`${pilotRun.stdout}\n${pilotRun.stderr}`);
          pilotManifestPath = findNewest(pilotRoot, "00_pilot_manifest.json");
        }
      } else if (!runPilotAuthorized) {
        pilotStatus = "SKIPPED";
      }

      if (canaryStatus === "PASS" && canaryManifestPath) {
        const cutoff = process.env.RESONANCE_RELEASE_CUTOFF_DATE?.trim();
        if (!cutoff) {
          releaseGateStatus = "BLOCKED";
          fs.writeFileSync(path.join(runtimeRoot, "RELEASE_GATE_BLOCKED.txt"), "Missing RESONANCE_RELEASE_CUTOFF_DATE\n", "utf8");
        } else {
          const releaseRun = runCommand([
            "npm", "exec", "--", "tsx", "scripts/release-gate.ts",
            "--cutoff-date", cutoff,
            "--validated-canary-manifest", canaryManifestPath,
          ], {
            cwd: ROOT,
            id: "authoritative_release_gate",
            logDir: commandLogDir,
            timeoutMs: 30 * 60_000,
            env: { GATE_BASE_URL: readinessBaseUrl },
          });
          commandLedger.push(commandManifestEntry(releaseRun));
          releaseGateStatus = releaseGateOutputIsAuthoritativePass(
            releaseRun.exitCode,
            releaseRun.stdout,
            releaseRun.stderr,
          ) ? "PASS" : "FAILED";
        }
      }
    } finally {
      // Once the canary command returns, it has either observed a terminal result
      // or failed on stale durable liveness. It is then safe to stop a server this
      // readiness owner started/adopted. Signal interruption during an in-flight
      // canary takes the separate preserve-for-resume path above.
      if (!canaryInFlight) stopManagedServer();
    }
  }
}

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
  SOURCE_ARCHIVE_EXCLUDED_PREFIXES,
);
const excludedTreeManifestPath = path.join(sourceDir, "01_excluded_tree_manifest.json");
const excludedTreeManifest = {
  schema_version: 1,
  git_head: provenance.head,
  git_tree: provenance.tree,
  source_fingerprint: provenance.sourceFingerprint,
  excluded_prefixes: [...SOURCE_ARCHIVE_EXCLUDED_PREFIXES],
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
  excluded_non_source_prefixes: [...SOURCE_ARCHIVE_EXCLUDED_PREFIXES],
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

let overallStatus: "READY_FOR_OWNER_REVIEW" | "NOT_READY" | "BLOCKED_FROM_DETERMINATION";
if (
  !staticPassed ||
  sourceArchiveRun.exitCode !== 0 ||
  canaryStatus === "FAILED" ||
  releaseGateStatus === "FAILED" ||
  (runPilotAuthorized && pilotStatus === "FAILED")
) {
  overallStatus = "NOT_READY";
} else if (canaryStatus !== "PASS" || releaseGateStatus !== "PASS" || (runPilotAuthorized && pilotStatus !== "PASS")) {
  overallStatus = "BLOCKED_FROM_DETERMINATION";
} else {
  overallStatus = "READY_FOR_OWNER_REVIEW";
}

const blockingGates = [
  ...(!repositoryClean ? ["repository_clean"] : []),
  ...gateResults.filter((gate) => gate.required && !gate.passed).map((gate) => gate.id),
  ...(sourceArchiveRun.exitCode !== 0 ? ["source_snapshot"] : []),
  ...(canaryStatus !== "PASS" ? [`runtime_canary:${canaryStatus}`] : []),
  ...(releaseGateStatus !== "PASS" ? [`release_gate:${releaseGateStatus}`] : []),
  ...(runPilotAuthorized && pilotStatus !== "PASS" ? [`owner_authorized_pilot:${pilotStatus}`] : []),
];

const readiness = {
  schema_version: 4,
  generated_at: new Date().toISOString(),
  git_head: provenance.head,
  git_tree: provenance.tree,
  git_branch: provenance.branch,
  source_fingerprint: provenance.sourceFingerprint,
  working_tree_dirty: provenance.dirty,
  overall_status: overallStatus,
  runtime_ready: canaryStatus === "PASS",
  owner_review_ready: overallStatus === "READY_FOR_OWNER_REVIEW",
  benchmark_smoke_ready: false,
  full_benchmark_ready: false,
  full_benchmark_note: "No benchmark or benchmark-like stage is authorized by readiness. Publication and any later benchmark require separate explicit owner authorization.",
  gates: {
    repository_clean: repositoryClean ? "PASS" : "FAIL",
    ...Object.fromEntries(gateResults.map((gate) => [gate.id, gate.passed ? "PASS" : "FAIL"])),
  },
  canary_status: canaryStatus,
  release_gate_status: releaseGateStatus,
  pilot_status: pilotStatus,
  pilot_requested: runPilotRequested,
  pilot_authorized: runPilotAuthorized,
  canary_manifest: canaryManifestPath,
  pilot_manifest: pilotManifestPath,
  runtime_base_url: readinessBaseUrl,
  managed_server: manageLocalServer,
  managed_server_log: managedServerLog,
  source_snapshot: sourceSnapshotProvenance,
  blocking_defects: blockingGates,
  evidence_root: evidenceDir,
};
writeJsonAtomic(path.join(evidenceDir, "00_readiness.json"), readiness);
writeJsonAtomic(path.join(evidenceDir, "00_manifest.json"), commandLedger);

const canarySummary = canaryManifestPath && fs.existsSync(canaryManifestPath)
  ? readJson<Record<string, unknown>>(canaryManifestPath)
  : null;
const pilotSummary = pilotManifestPath && fs.existsSync(pilotManifestPath)
  ? readJson<Record<string, unknown>>(pilotManifestPath)
  : null;

fs.writeFileSync(
  path.join(evidenceDir, "00_READ_ME_FIRST.md"),
  `# RESONANCE Current-HEAD Readiness\n\n` +
  `- Generated: ${readiness.generated_at}\n` +
  `- HEAD: ${provenance.head}\n` +
  `- Tree: ${provenance.tree}\n` +
  `- Source fingerprint: ${provenance.sourceFingerprint}\n` +
  `- Repository clean: **${repositoryClean ? "YES" : "NO"}**\n` +
  `- Overall: **${overallStatus}**\n` +
  `- Runtime canary: **${canaryStatus}**\n` +
  `- Three-fixture pilot: **${pilotStatus}**${runPilotAuthorized ? " (owner-authorized)" : " (not authorized; skipped)"}\n` +
  `- Publication: **NOT PERFORMED**\n` +
  `- Benchmark: **NOT AUTHORIZED / NOT RUN**\n\n` +
  `## Application-source snapshot\n\nThis is not a full runnable repository archive. Application-source archive: \`${path.basename(sourceSnapshot)}\`; SHA-256: \`${sourceSnapshotSha256 ?? "unavailable"}\`; exact HEAD/tree: \`${provenance.head}\` / \`${provenance.tree}\`. Bulk evidence/report/download roots excluded from the zip: ${SOURCE_ARCHIVE_EXCLUDED_PREFIXES.map((prefix) => `\`${prefix}/\``).join(", ")}. Their ${excludedTreeManifest.entry_count} tracked payloads (${excludedTreeManifest.total_bytes} bytes) remain bound by exact path, mode, blob id, and size in \`${path.basename(excludedTreeManifestPath)}\` (SHA-256 \`${excludedTreeManifestSha256}\`).\n\n` +
  `## Blocking gates\n\n${blockingGates.length ? blockingGates.map((gate) => `- ${gate}`).join("\n") : "None"}\n\n` +
  `## Static gates\n\n${gateResults.map((gate) => `- ${gate.id}: ${gate.passed ? "PASS" : "FAIL"} (exit ${gate.exit_code})`).join("\n")}\n\n` +
  `## Runtime evidence\n\n${canarySummary ? `Session: ${String(canarySummary.session_id)}; publication: ${String(canarySummary.publication_state)}; distinct completed phases: ${String(canarySummary.distinct_completed_phase_count ?? "unknown")}/${String(canarySummary.planned_phase_count ?? "unknown")}; raw phase-pass receipts: ${String(canarySummary.raw_phase_passed_event_count ?? canarySummary.phase_passed_count ?? "unknown")}; semantic reruns: ${String(canarySummary.semantic_rerun_count ?? "unknown")}; collective status: ${String(canarySummary.collective_execution_status ?? "unknown")}.` : "No valid fresh canary manifest."}\n\n` +
  `## Pilot evidence\n\n${pilotSummary ? `Fixtures: ${JSON.stringify(pilotSummary.fixture_ids ?? [])}; status: ${String(pilotSummary.result ?? "UNKNOWN")}.` : runPilotAuthorized ? "No valid owner-authorized pilot manifest." : "Pilot was not owner-authorized and was not run."}\n`,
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

let deploymentApprovalReceipt: string | null = null;
if (overallStatus === "READY_FOR_OWNER_REVIEW") {
  if (!canaryManifestPath || !fs.existsSync(canaryManifestPath)) {
    throw new Error("Ready status cannot mint deployment approval without the validated canary manifest");
  }
  const finalProvenance = getGitProvenance(ROOT);
  requireCleanGit(finalProvenance);
  if (
    finalProvenance.head !== provenance.head ||
    finalProvenance.tree !== provenance.tree ||
    finalProvenance.sourceFingerprint !== provenance.sourceFingerprint
  ) {
    throw new Error("Source identity changed during readiness; deployment approval was not minted");
  }
  const canaryManifest = readJson<Record<string, unknown>>(canaryManifestPath);
  const canaryFinishedAtMs = typeof canaryManifest.finished_at === "string"
    ? Date.parse(canaryManifest.finished_at)
    : Number.NaN;
  if (!Number.isFinite(canaryFinishedAtMs)) {
    throw new Error("Validated canary manifest has no parseable finished_at timestamp");
  }
  const generatedAtMs = Date.now();
  const expiresAtMs = Math.min(
    generatedAtMs + approvalMaxAgeMs,
    canaryFinishedAtMs + validatedCanaryMaxAgeMs,
  );
  if (expiresAtMs <= generatedAtMs) {
    throw new Error("Validated canary expired before deployment approval could be minted");
  }
  const canaryRelativePath = path.relative(ROOT, canaryManifestPath).split(path.sep).join("/");
  const receipt = createDeploymentApprovalReceipt({
    source: finalProvenance,
    generatedAtMs,
    expiresAtMs,
    canaryManifest,
    canaryManifestPath: canaryRelativePath,
    canaryManifestSha256: sha256File(canaryManifestPath),
    canaryBaseUrl: readinessBaseUrl,
    canaryMaxAgeMs: validatedCanaryMaxAgeMs,
    maxApprovalLifetimeMs: approvalMaxAgeMs,
  });
  writeJsonAtomic(approvalReceiptPath, receipt);
  deploymentApprovalReceipt = approvalReceiptRelativePath;
}

process.stdout.write(`${JSON.stringify({
  ...readiness,
  archive: archivePath,
  archive_sha256: archiveSha,
  archive_validation: validationSidecar,
  deployment_approval_receipt: deploymentApprovalReceipt,
}, null, 2)}\n`);
if (skipLive) {
  if (!staticPassed || sourceArchiveRun.exitCode !== 0) process.exitCode = 1;
} else if (overallStatus !== "READY_FOR_OWNER_REVIEW") {
  process.exitCode = 1;
}
