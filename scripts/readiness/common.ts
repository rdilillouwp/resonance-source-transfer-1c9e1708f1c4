import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

export interface GitProvenance {
  head: string;
  shortHead: string;
  tree: string;
  branch: string;
  dirty: boolean;
  dirtyStatus: string;
  sourceFingerprint: string;
}

export interface CommandRunResult {
  label: string;
  command: string;
  argv: string[];
  cwd: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  exitCode: number;
  signal: string | null;
  timedOut: boolean;
  stdoutFile?: string;
  stderrFile?: string;
  stdout: string;
  stderr: string;
}

export interface CommandRunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  /** Human-readable command identifier. `id` is an alias used by the gate runner. */
  label?: string;
  id?: string;
  /** Directory for raw command logs. `logDir` is an alias used by the gate runner. */
  outputDir?: string;
  logDir?: string;
}

export function utcStamp(date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export function repoRoot(): string {
  return process.cwd();
}

export function ensureDir(directory: string): string {
  mkdirSync(directory, { recursive: true });
  return directory;
}

export function ensureUniqueDirectory(directory: string): string {
  if (existsSync(directory)) {
    throw new Error(`Refusing to reuse readiness evidence directory: ${directory}`);
  }
  mkdirSync(directory, { recursive: true });
  return directory;
}

export function writeJson(filePath: string, value: unknown): void {
  ensureDir(path.dirname(filePath));
  writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export function writeJsonAtomic(filePath: string, value: unknown): void {
  ensureDir(path.dirname(filePath));
  const temp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  renameSync(temp, filePath);
}

export function readJson<T = unknown>(filePath: string): T {
  return JSON.parse(readFileSync(filePath, "utf8")) as T;
}

export function sha256Text(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function sha256File(filePath: string): string {
  const digest = createHash("sha256");
  const buffer = Buffer.allocUnsafe(8 * 1024 * 1024);
  const descriptor = openSync(filePath, "r");
  try {
    let bytesRead = 0;
    while ((bytesRead = readSync(descriptor, buffer, 0, buffer.length, null)) > 0) {
      digest.update(bytesRead === buffer.length ? buffer : buffer.subarray(0, bytesRead));
    }
  } finally {
    closeSync(descriptor);
  }
  return digest.digest("hex");
}

/**
 * Repository paths that hold generated/archived evidence or bulk downloads,
 * never executable source code. Entries may be directory roots or exact files.
 * A source snapshot remains bound to the exact HEAD/tree while omitting them.
 */
export const SOURCE_ARCHIVE_EXCLUDED_PATHS = [
  "artifacts",
  "downloads",
  "reports",
  "RESONANCE_READINESS_EVIDENCE_20260810T050838Z.zip",
] as const;

export function sourceArchivePathspecs(): string[] {
  return [
    ".",
    ...SOURCE_ARCHIVE_EXCLUDED_PATHS.map((excludedPath) => `:(exclude)${excludedPath}`),
  ];
}

export interface ExcludedGitTreeEntry {
  path: string;
  mode: string;
  blob: string;
  size_bytes: number;
}

/** Exact tracked payload provenance for paths omitted from the source-code zip. */
export function excludedGitTreeEntries(
  cwd: string,
  revision: string,
  excludedPaths: readonly string[] = SOURCE_ARCHIVE_EXCLUDED_PATHS,
): ExcludedGitTreeEntry[] {
  const output = execFileSync(
    "git",
    ["ls-tree", "-r", "-l", "-z", revision, "--", ...excludedPaths],
    { cwd, maxBuffer: 256 * 1024 * 1024 },
  ).toString("utf8");

  return output.split("\0").filter(Boolean).map((record) => {
    const tab = record.indexOf("\t");
    if (tab < 0) throw new Error(`Malformed git ls-tree record: ${JSON.stringify(record)}`);
    const metadata = record.slice(0, tab);
    const filePath = record.slice(tab + 1);
    const match = /^(\d{6}) blob ([0-9a-f]+)\s+(\d+)$/.exec(metadata);
    if (!match) {
      throw new Error(`Excluded source-snapshot entry is not a sized blob: ${JSON.stringify(record)}`);
    }
    if (!excludedPaths.some(
      (excludedPath) => filePath === excludedPath || filePath.startsWith(`${excludedPath}/`),
    )) {
      throw new Error(`Excluded source-snapshot path escaped its declared paths: ${filePath}`);
    }
    const sizeBytes = Number(match[3]);
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0) {
      throw new Error(`Invalid excluded source-snapshot blob size: ${JSON.stringify(record)}`);
    }
    return {
      path: filePath,
      mode: match[1],
      blob: match[2],
      size_bytes: sizeBytes,
    };
  });
}

function gitText(args: string[], cwd: string): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }).trim();
}

function gitBuffer(args: string[], cwd: string, maxBuffer = 64 * 1024 * 1024): Buffer {
  return execFileSync("git", args, { cwd, maxBuffer });
}

/**
 * Path prefixes that belong to agent-internal metadata rather than runtime source.
 * Changes under these paths are intentionally excluded from the "source clean"
 * determination and from the source fingerprint so that agent memory writes
 * mid-session cannot block an otherwise-clean readiness run. Any change to a
 * real source/config/test file still fails the gate.
 */
const METADATA_PATH_PREFIXES: readonly string[] = [
  ".agents/memory/",
  // Readiness ownership records, test-generated artifacts, and release-gate
  // reports are verification outputs. They cannot affect the built runtime and
  // must not make an otherwise exact committed source look dirty after the
  // required verification commands create them.
  ".local/",
  "test-output/",
  "reports/",
  // The readiness orchestrator creates its evidence directory before invoking
  // the canary. These write-once logs/manifests are outputs of verification,
  // not executable source, and must not make the nested current-HEAD canary
  // falsely report a dirty source tree.
  "artifacts/readiness/",
  // `npm run build` is a required gate immediately before the canary and
  // recreates this directory from committed source. Bundle identity is proven
  // independently by build-info + runtime HEAD; generated bytes are not a
  // source-tree modification.
  "dist/",
];
const METADATA_EXCLUDE_PATHSPECS = METADATA_PATH_PREFIXES.map(
  (prefix) => `:(exclude)${prefix}`,
);

/** Returns true when a porcelain-v1 status line refers to a metadata-only path. */
function isMetadataStatusLine(line: string): boolean {
  // porcelain v1: "XY <space> path" — path starts at char index 3.
  const filePath = line.length >= 3 ? line.slice(3) : "";
  return METADATA_PATH_PREFIXES.some((prefix) => filePath.startsWith(prefix));
}

/**
 * Source fingerprint shared with the benchmark collector.
 *
 * A clean run is bound to HEAD and HEAD^{tree}. A dirty diagnostic run also
 * includes staged/unstaged binary diffs and all untracked file bytes. The
 * authoritative readiness scripts reject dirty trees, but retaining the dirty
 * branch here makes diagnostic manifests honest rather than falsely labeling
 * them as bare HEAD.
 *
 * Agent-metadata files (.agents/memory/) are excluded from the fingerprint so
 * that memory writes do not produce a distinct fingerprint from the clean HEAD.
 */
export function sourceFingerprint(cwd = repoRoot()): string {
  const head = gitText(["rev-parse", "HEAD"], cwd);
  const tree = gitText(["rev-parse", "HEAD^{tree}"], cwd);
  // Exclude metadata directory so that agent memory writes don't alter the fingerprint.
  const porcelain = gitBuffer(["status", "--porcelain=v1", "-z", "--", ...METADATA_EXCLUDE_PATHSPECS], cwd);
  const digest = createHash("sha256");
  digest.update(`head\0${head}\0tree\0${tree}\0`);

  if (porcelain.length > 0) {
    digest.update(gitBuffer(["diff", "--binary", "HEAD", "--", ...METADATA_EXCLUDE_PATHSPECS], cwd));
    digest.update(gitBuffer(["diff", "--binary", "--cached", "--", ...METADATA_EXCLUDE_PATHSPECS], cwd));
    const untracked = gitBuffer(
      ["ls-files", "--others", "--exclude-standard", "-z"],
      cwd,
      16 * 1024 * 1024,
    ).toString("utf8").split("\0").filter(Boolean).sort();
    for (const relative of untracked) {
      if (METADATA_PATH_PREFIXES.some((prefix) => relative.startsWith(prefix))) continue;
      const absolute = path.resolve(cwd, relative);
      if (!existsSync(absolute) || !statSync(absolute).isFile()) continue;
      digest.update(`untracked\0${relative}\0`);
      digest.update(readFileSync(absolute));
    }
  }
  return digest.digest("hex");
}

export function getGitProvenance(cwd = repoRoot()): GitProvenance {
  const head = gitText(["rev-parse", "HEAD"], cwd);
  const rawDirtyStatus = gitText(["status", "--porcelain=v1", "--untracked-files=all"], cwd);
  // Filter out agent-metadata lines so that uncommitted memory writes do not
  // block the readiness clean-source gate. Real source/config/test changes still fail.
  const sourceDirtyLines = rawDirtyStatus
    .split("\n")
    .filter((line) => line.length > 0 && !isMetadataStatusLine(line));
  const dirtyStatus = sourceDirtyLines.join("\n");
  return {
    head,
    shortHead: head.slice(0, 12),
    tree: gitText(["rev-parse", "HEAD^{tree}"], cwd),
    branch: gitText(["rev-parse", "--abbrev-ref", "HEAD"], cwd) || "DETACHED",
    dirty: sourceDirtyLines.length > 0,
    dirtyStatus,
    sourceFingerprint: sourceFingerprint(cwd),
  };
}

export function resolveCurrentHead(cwd = repoRoot()): string {
  return gitText(["rev-parse", "HEAD"], cwd);
}

export function dirtyTree(cwd = repoRoot()): string {
  return gitText(["status", "--porcelain=v1", "--untracked-files=all"], cwd);
}

export function requireCleanGit<T extends GitProvenance>(provenance: T): T {
  if (provenance.dirty) {
    throw new Error(
      `Authoritative readiness evidence requires a clean committed tree. Current changes:\n${provenance.dirtyStatus}`,
    );
  }
  return provenance;
}

export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Required environment variable ${name} is not set`);
  return value;
}

function shellQuote(part: string): string {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(part) ? part : JSON.stringify(part);
}

function safeLabel(label: string): string {
  return label.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "command";
}

export function runCommand(argv: string[], options: CommandRunOptions = {}): CommandRunResult {
  if (argv.length === 0) throw new Error("runCommand requires a non-empty argv array");
  const cwd = options.cwd ?? repoRoot();
  const label = options.label ?? options.id ?? path.basename(argv[0]);
  const started = new Date();
  const startedMs = Date.now();
  const result = spawnSync(argv[0], argv.slice(1), {
    cwd,
    env: { ...process.env, ...(options.env ?? {}) },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: options.timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  });
  const ended = new Date();
  const stdout = result.stdout ?? "";
  const processError = result.error as NodeJS.ErrnoException | undefined;
  const timedOut = processError?.code === "ETIMEDOUT";
  const stderr = `${result.stderr ?? ""}${processError ? `${result.stderr ? "\n" : ""}${processError.message}\n` : ""}`;
  const exitCode = typeof result.status === "number" ? result.status : timedOut ? 124 : 1;

  const record: CommandRunResult = {
    label,
    command: argv.map(shellQuote).join(" "),
    argv: [...argv],
    cwd,
    startedAt: started.toISOString(),
    endedAt: ended.toISOString(),
    durationMs: Date.now() - startedMs,
    exitCode,
    signal: result.signal ?? null,
    timedOut,
    stdout,
    stderr,
  };

  const outputDir = options.outputDir ?? options.logDir;
  if (outputDir) {
    ensureDir(outputDir);
    const stem = safeLabel(label);
    record.stdoutFile = path.join(outputDir, `${stem}.stdout.log`);
    record.stderrFile = path.join(outputDir, `${stem}.stderr.log`);
    writeFileSync(record.stdoutFile, stdout, "utf8");
    writeFileSync(record.stderrFile, stderr, "utf8");
    writeJsonAtomic(path.join(outputDir, `${stem}.command.json`), {
      label: record.label,
      command: record.command,
      argv: record.argv,
      cwd: record.cwd,
      startedAt: record.startedAt,
      endedAt: record.endedAt,
      durationMs: record.durationMs,
      exitCode: record.exitCode,
      signal: record.signal,
      timedOut: record.timedOut,
      stdoutFile: record.stdoutFile,
      stderrFile: record.stderrFile,
    });
  }
  return record;
}

export function commandManifestEntry(record: CommandRunResult): Record<string, unknown> {
  return {
    label: record.label,
    command: record.command,
    argv: record.argv,
    cwd: record.cwd,
    started_at: record.startedAt,
    ended_at: record.endedAt,
    duration_ms: record.durationMs,
    exit_code: record.exitCode,
    signal: record.signal,
    timed_out: record.timedOut,
    stdout_file: record.stdoutFile ?? null,
    stderr_file: record.stderrFile ?? null,
  };
}
