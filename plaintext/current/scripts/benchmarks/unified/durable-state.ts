import * as fs from "node:fs";
import * as path from "node:path";
import { execFileSync } from "node:child_process";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  scryptSync,
} from "node:crypto";
import type { ModelId } from "./model-types";
import type {
  BenchmarkSectionId,
  UnifiedBenchmarkFixture,
  UnifiedBenchmarkManifest,
  UnifiedCollectedAnswer,
  UnifiedJudgeResult,
} from "./types";

export const DURABLE_BENCHMARK_STATE_VERSION = "1.0.0";
export const DURABLE_BENCHMARK_ROOT = path.join("benchmarks", "unified", "runs");
export const DURABLE_LEASE_STALE_MS = 10 * 60_000;

export type DurableCellKind = "order" | "judge";
export type DurableCellState =
  | "pending"
  | "authorization_checkpointed"
  | "submission_in_flight"
  | "submitted"
  | "collecting"
  | "artifact_prepared"
  | "completed"
  | "judging"
  | "judged"
  | "failed";
export type DurableResumeAction =
  | "submit"
  | "recover_uncertain_submission"
  | "poll_existing_session"
  | "reuse_answer"
  | "run_judges"
  | "reuse_score"
  | "block";

export interface EncryptedAuthorizationEnvelope {
  version: 1;
  algorithm: "aes-256-gcm";
  keyDerivation: "scrypt";
  salt: string;
  iv: string;
  authTag: string;
  ciphertext: string;
}

export interface DurableResumeEvent {
  event: "resumed" | "lease_reclaimed";
  atIso: string;
  previousOwnerId: string | null;
}

export interface DurableCellRecord {
  schemaVersion: typeof DURABLE_BENCHMARK_STATE_VERSION;
  runId: string;
  cellId: string;
  kind: DurableCellKind;
  fixtureId: string;
  section: BenchmarkSectionId;
  category: string;
  model: ModelId | "judge_panel";
  repetition: number;
  promptHash: string;
  commitHash: string;
  orderKey: string | null;
  inviteFingerprint: string | null;
  authorization: EncryptedAuthorizationEnvelope | null;
  state: DurableCellState;
  submissionStartedAtIso: string | null;
  submittedAtIso: string | null;
  sessionId: number | null;
  answerPath: string | null;
  answerHash: string | null;
  scorePath: string | null;
  scoreHash: string | null;
  updatedAtIso: string;
  error: string | null;
}

export interface DurableLeaseRecord {
  schemaVersion: typeof DURABLE_BENCHMARK_STATE_VERSION;
  runId: string;
  ownerId: string;
  acquiredAtIso: string;
  heartbeatAtIso: string;
  expiresAtIso: string;
}

export interface DurableCompletionRecord {
  schemaVersion: typeof DURABLE_BENCHMARK_STATE_VERSION;
  runId: string;
  status: "completed";
  ownershipState: "completion_sealed";
  resumed: boolean;
  authorityHash: string;
  manifestHash: string;
  cellCount: number;
  completedCellCount: number;
  judgedPanelCount: number;
  artifacts: Array<{
    cellId: string;
    kind: DurableCellKind;
    artifactHash: string;
  }>;
  completionHash: string;
  completedAtIso: string;
}

export interface DurableRunRecord {
  schemaVersion: typeof DURABLE_BENCHMARK_STATE_VERSION;
  runId: string;
  manifest: UnifiedBenchmarkManifest;
  authorityHash: string;
  resumed: boolean;
  resumeEvents: DurableResumeEvent[];
  createdAtIso: string;
  updatedAtIso: string;
  completion: DurableCompletionRecord | null;
}

export interface DurableAuthorityInput {
  commitHash: string;
  tree: string;
  sourceFingerprint: string;
  trackedBenchmarkSourceHashes: Record<string, string>;
  fixtureCatalogHash: string;
  methodologyIdentity: unknown;
  judgeAuthority: unknown;
  config: unknown;
  logicalRunId: string;
}

export function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object).sort().map((key) => `${JSON.stringify(key)}:${stableJson(object[key])}`).join(",")}}`;
}

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function authorityHash(input: DurableAuthorityInput): string {
  return sha256(stableJson(input));
}

export function inviteFingerprint(inviteCode: string): string {
  return sha256(`benchmark-invite-fingerprint:v1:${inviteCode}`);
}

export function deterministicOrderKey(runId: string, cellId: string): string {
  return sha256(`resonance-public-order:v1:${runId}:${cellId}`);
}

export function deterministicCellId(input: {
  kind?: DurableCellKind;
  fixtureId: string;
  model: ModelId | "judge_panel";
  repetition: number;
}): string {
  const kind = input.kind ?? (input.model === "judge_panel" ? "judge" : "order");
  return `${kind}-${sha256(`${input.fixtureId}:${input.model}:${input.repetition}`).slice(0, 24)}`;
}

export function resolvePrimaryWorkspaceRoot(cwd = process.cwd()): string {
  try {
    const commonDir = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
      cwd,
      encoding: "utf8",
    }).trim();
    return path.dirname(path.resolve(cwd, commonDir));
  } catch {
    return path.resolve(cwd);
  }
}

export function resolveDurableRunRoot(explicitRoot?: string, cwd = process.cwd()): string {
  const workspaceRoot = resolvePrimaryWorkspaceRoot(cwd);
  const candidate = path.resolve(workspaceRoot, explicitRoot ?? DURABLE_BENCHMARK_ROOT);
  const relative = path.relative(workspaceRoot, candidate);
  if (relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error("Benchmark durable state must remain beneath the primary Git workspace");
  }
  const tempRoot = path.resolve(requireOsTmpdir());
  if (candidate === tempRoot || candidate.startsWith(`${tempRoot}${path.sep}`)) {
    throw new Error("Benchmark durable state cannot be stored under an ephemeral temporary directory");
  }
  return candidate;
}

function requireOsTmpdir(): string {
  return process.env.TMPDIR || "/tmp";
}

export function hashTrackedBenchmarkSources(workspaceRoot = resolvePrimaryWorkspaceRoot()): Record<string, string> {
  const files = execFileSync("git", ["ls-files", "--", "scripts/benchmarks/unified", "scripts/benchmarks/naturalistic-v1", "scripts/benchmarks/competitive/benchmark-config.ts", "scripts/benchmarks/competitive/calibration-part1b.ts", "scripts/benchmarks/competitive/fixtures.ts", "scripts/release-gate.ts", "scripts/release-gate-canary-contract.ts", ".replit"], {
    cwd: workspaceRoot,
    encoding: "utf8",
  }).trim().split("\n").filter(Boolean).sort();
  const output: Record<string, string> = {};
  for (const relative of files) {
    output[relative] = sha256(fs.readFileSync(path.join(workspaceRoot, relative)));
  }
  return output;
}

export function encryptAuthorizationEnvelope(
  runId: string,
  cellId: string,
  inviteCode: string,
  envelope: { cookieHeader: string; csrfToken: string },
  keyContext = "",
): EncryptedAuthorizationEnvelope {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = scryptSync(
    `${inviteCode}\0${keyContext}`,
    `resonance-benchmark-auth:v1:${runId}:${cellId}:${salt.toString("hex")}`,
    32,
  );
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(envelope), "utf8"),
    cipher.final(),
  ]);
  return {
    version: 1,
    algorithm: "aes-256-gcm",
    keyDerivation: "scrypt",
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

export function decryptAuthorizationEnvelope(
  runId: string,
  cellId: string,
  inviteCode: string,
  encrypted: EncryptedAuthorizationEnvelope,
  keyContext = "",
): { cookieHeader: string; csrfToken: string } {
  if (encrypted.version !== 1 || encrypted.algorithm !== "aes-256-gcm" || encrypted.keyDerivation !== "scrypt") {
    throw new Error("Unsupported durable authorization envelope");
  }
  const salt = Buffer.from(encrypted.salt, "base64");
  const key = scryptSync(
    `${inviteCode}\0${keyContext}`,
    `resonance-benchmark-auth:v1:${runId}:${cellId}:${salt.toString("hex")}`,
    32,
  );
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(encrypted.iv, "base64"));
  decipher.setAuthTag(Buffer.from(encrypted.authTag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(encrypted.ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
  const parsed = JSON.parse(plaintext) as Record<string, unknown>;
  if (typeof parsed.cookieHeader !== "string" || typeof parsed.csrfToken !== "string") {
    throw new Error("Durable authorization envelope is invalid");
  }
  return { cookieHeader: parsed.cookieHeader, csrfToken: parsed.csrfToken };
}

export function sanitizeDurableError(error: unknown, secrets: readonly string[] = []): string {
  let message = error instanceof Error ? error.message : String(error);
  for (const secret of secrets) {
    if (secret) message = message.split(secret).join("[REDACTED]");
  }
  return message
    .replace(/(resonance_session|resonance_csrf|x-validation-bypass|authorization)\s*[=:]\s*[^;\s,}]+/gi, "$1=[REDACTED]")
    .slice(0, 1_000);
}

export function answerArtifactHash(answer: UnifiedCollectedAnswer): string {
  return sha256(stableJson(answer));
}

export function scoreArtifactHash(score: UnifiedJudgeResult): string {
  return sha256(stableJson(score));
}

export function decideDurableResumeAction(input: {
  cell: DurableCellRecord;
  answerArtifactExists: boolean;
  scoreArtifactExists: boolean;
}): DurableResumeAction {
  const { cell } = input;
  if (cell.kind === "judge") {
    if (input.scoreArtifactExists) return cell.scoreHash ? "reuse_score" : "block";
    if (cell.state === "pending" || cell.state === "judging") return "run_judges";
    return "block";
  }
  if (input.answerArtifactExists) return cell.answerHash ? "reuse_answer" : "block";
  if (cell.state === "pending" || cell.state === "authorization_checkpointed" || cell.state === "failed") {
    return "submit";
  }
  if (cell.state === "submission_in_flight" && cell.sessionId === null) {
    return "recover_uncertain_submission";
  }
  if ((cell.state === "submitted" || cell.state === "collecting" || cell.state === "artifact_prepared") &&
    cell.sessionId !== null) {
    return "poll_existing_session";
  }
  return "block";
}

export class DurableBenchmarkStore {
  readonly runDir: string;
  private readonly cellsDir: string;
  private readonly leasePath: string;
  private readonly runPath: string;
  private readonly ownerId: string;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private ownershipLostHandler: ((error: Error) => void) | null = null;

  constructor(
    readonly root: string,
    readonly runId: string,
    ownerId = `${process.pid}-${randomBytes(8).toString("hex")}`,
  ) {
    if (!/^[A-Za-z0-9._-]+$/.test(runId)) {
      throw new Error("Durable benchmark run ID contains invalid path characters");
    }
    this.runDir = path.join(root, runId);
    this.cellsDir = path.join(this.runDir, "cells");
    this.leasePath = path.join(this.runDir, "coordinator-lease.json");
    this.runPath = path.join(this.runDir, "run.json");
    this.ownerId = ownerId;
  }

  static activeRunId(root: string): string | null {
    const activePath = path.join(root, "active-run.json");
    if (!fs.existsSync(activePath)) return null;
    const value = readJson(activePath) as { runId?: unknown };
    return typeof value.runId === "string" ? value.runId : null;
  }

  exists(): boolean {
    return fs.existsSync(this.runPath);
  }

  loadRun(): DurableRunRecord {
    const run = readJson(this.runPath) as DurableRunRecord;
    if (run.schemaVersion !== DURABLE_BENCHMARK_STATE_VERSION || run.runId !== this.runId) {
      throw new Error("Durable benchmark run record is corrupt or belongs to another run");
    }
    return run;
  }

  initialize(run: DurableRunRecord): void {
    if (this.exists()) throw new Error(`Durable benchmark run ${this.runId} already exists`);
    fs.mkdirSync(this.cellsDir, { recursive: true, mode: 0o700 });
    atomicWriteJson(this.runPath, run);
    atomicWriteJson(path.join(this.root, "active-run.json"), {
      schemaVersion: DURABLE_BENCHMARK_STATE_VERSION,
      runId: this.runId,
      updatedAtIso: new Date().toISOString(),
    });
  }

  saveRun(run: DurableRunRecord): void {
    if (run.runId !== this.runId) throw new Error("Cannot write a different durable benchmark run");
    atomicWriteJson(this.runPath, { ...run, updatedAtIso: new Date().toISOString() });
  }

  readCell(cellId: string): DurableCellRecord | null {
    const cellPath = path.join(this.cellsDir, `${cellId}.json`);
    if (!fs.existsSync(cellPath)) return null;
    const cell = readJson(cellPath) as DurableCellRecord;
    if (cell.schemaVersion !== DURABLE_BENCHMARK_STATE_VERSION || cell.runId !== this.runId || cell.cellId !== cellId) {
      throw new Error(`Durable cell ${cellId} is corrupt or belongs to another run`);
    }
    return cell;
  }

  saveCell(cell: DurableCellRecord): void {
    if (cell.runId !== this.runId) throw new Error("Cannot write a cell from another run");
    fs.mkdirSync(this.cellsDir, { recursive: true, mode: 0o700 });
    atomicWriteJson(path.join(this.cellsDir, `${cell.cellId}.json`), {
      ...cell,
      updatedAtIso: new Date().toISOString(),
    });
  }

  listCells(): DurableCellRecord[] {
    if (!fs.existsSync(this.cellsDir)) return [];
    return fs.readdirSync(this.cellsDir)
      .filter((name) => name.endsWith(".json"))
      .sort()
      .map((name) => this.readCell(name.slice(0, -5)))
      .filter((cell): cell is DurableCellRecord => cell !== null);
  }

  async acquireLease(nowMs = Date.now(), staleMs = DURABLE_LEASE_STALE_MS): Promise<"acquired" | "reclaimed"> {
    fs.mkdirSync(this.runDir, { recursive: true, mode: 0o700 });
    const next = (): "acquired" | "reclaimed" => {
      const reclaimed = fs.existsSync(this.leasePath);
      try {
        const descriptor = fs.openSync(this.leasePath, "wx", 0o600);
        const lease: DurableLeaseRecord = {
          schemaVersion: DURABLE_BENCHMARK_STATE_VERSION,
          runId: this.runId,
          ownerId: this.ownerId,
          acquiredAtIso: new Date(nowMs).toISOString(),
          heartbeatAtIso: new Date(nowMs).toISOString(),
          expiresAtIso: new Date(nowMs + staleMs).toISOString(),
        };
        fs.writeFileSync(descriptor, `${JSON.stringify(lease, null, 2)}\n`, { encoding: "utf8" });
        fs.fsyncSync(descriptor);
        fs.closeSync(descriptor);
        this.startHeartbeat(staleMs);
        return reclaimed ? "reclaimed" : "acquired";
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
        const existing = readJson(this.leasePath) as DurableLeaseRecord;
        if (existing.ownerId === this.ownerId) {
          this.renewLease(nowMs, staleMs);
          this.startHeartbeat(staleMs);
          return "acquired";
        }
        if (Date.parse(existing.expiresAtIso) > nowMs) {
          throw new Error("Another benchmark coordinator currently owns this logical run");
        }
        try {
          fs.renameSync(this.leasePath, `${this.leasePath}.stale-${process.pid}`);
        } catch (renameError) {
          if ((renameError as NodeJS.ErrnoException).code === "ENOENT") return next();
          throw renameError;
        }
        const result = next();
        return result === "acquired" ? "reclaimed" : result;
      }
    };
    return next();
  }

  renewLease(nowMs = Date.now(), staleMs = DURABLE_LEASE_STALE_MS): void {
    const current = readJson(this.leasePath) as DurableLeaseRecord;
    if (current.ownerId !== this.ownerId) throw new Error("Cannot renew a lease owned by another coordinator");
    atomicWriteJson(this.leasePath, {
      ...current,
      heartbeatAtIso: new Date(nowMs).toISOString(),
      expiresAtIso: new Date(nowMs + staleMs).toISOString(),
    });
  }

  assertLeaseOwned(nowMs = Date.now()): void {
    const current = readJson(this.leasePath) as DurableLeaseRecord;
    if (current.runId !== this.runId ||
      current.ownerId !== this.ownerId ||
      Date.parse(current.expiresAtIso) <= nowMs) {
      throw new Error(`Coordinator ${this.ownerId} no longer owns durable benchmark run ${this.runId}`);
    }
  }

  onOwnershipLost(handler: (error: Error) => void): void {
    this.ownershipLostHandler = handler;
  }

  releaseLease(): void {
    this.stopHeartbeat();
    if (!fs.existsSync(this.leasePath)) return;
    const current = readJson(this.leasePath) as DurableLeaseRecord;
    if (current.ownerId === this.ownerId) fs.rmSync(this.leasePath, { force: true });
  }

  markResumeEvent(event: DurableResumeEvent): DurableRunRecord {
    const run = this.loadRun();
    const updated = {
      ...run,
      resumed: true,
      resumeEvents: [...run.resumeEvents, event],
    };
    this.saveRun(updated);
    return updated;
  }

  setCompletion(completion: DurableCompletionRecord): DurableRunRecord {
    const run = this.loadRun();
    const updated = { ...run, completion };
    this.saveRun(updated);
    return updated;
  }

  private startHeartbeat(staleMs: number): void {
    if (this.heartbeatTimer) return;
    const intervalMs = Math.max(1_000, Math.floor(staleMs / 3));
    this.heartbeatTimer = setInterval(() => {
      try {
        this.renewLease(Date.now(), staleMs);
      } catch (error) {
        this.stopHeartbeat();
        this.ownershipLostHandler?.(error instanceof Error ? error : new Error(String(error)));
      }
    }, intervalMs);
    this.heartbeatTimer.unref();
  }

  private stopHeartbeat(): void {
    if (!this.heartbeatTimer) return;
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
  }
}

export function createDurableCell(input: {
  runId: string;
  fixture: UnifiedBenchmarkFixture;
  model: ModelId | "judge_panel";
  repetition: number;
  commitHash: string;
  inviteCode?: string;
  kind?: DurableCellKind;
}): DurableCellRecord {
  const kind = input.kind ?? (input.model === "judge_panel" ? "judge" : "order");
  const cellId = deterministicCellId({
    kind,
    fixtureId: input.fixture.id,
    model: input.model,
    repetition: input.repetition,
  });
  return {
    schemaVersion: DURABLE_BENCHMARK_STATE_VERSION,
    runId: input.runId,
    cellId,
    kind,
    fixtureId: input.fixture.id,
    section: input.fixture.section,
    category: input.fixture.category,
    model: input.model,
    repetition: input.repetition,
    promptHash: sha256(input.fixture.prompt),
    commitHash: input.commitHash,
    orderKey: kind === "order" && input.model === "resonance" ? deterministicOrderKey(input.runId, cellId) : null,
    inviteFingerprint: input.inviteCode ? inviteFingerprint(input.inviteCode) : null,
    authorization: null,
    state: "pending",
    submissionStartedAtIso: null,
    submittedAtIso: null,
    sessionId: null,
    answerPath: null,
    answerHash: null,
    scorePath: null,
    scoreHash: null,
    updatedAtIso: new Date().toISOString(),
    error: null,
  };
}

export function validateReusableAnswer(
  answer: UnifiedCollectedAnswer,
  cell: DurableCellRecord,
  expectedRunId: string,
  expectedCommitHash: string,
): boolean {
  return answer.schemaVersion === "2.1.0" &&
    answer.runId === expectedRunId &&
    answer.fixtureId === cell.fixtureId &&
    answer.section === cell.section &&
    answer.model === cell.model &&
    answer.repetition === cell.repetition &&
    answer.promptHash === cell.promptHash &&
    answer.commitHash === expectedCommitHash &&
    answer.source === (cell.model === "resonance" ? "live" : answer.source) &&
    answer.runtimePath === (cell.model === "resonance" ? "public_session_api" : answer.runtimePath);
}

export function validateReusableScore(
  score: UnifiedJudgeResult,
  cell: DurableCellRecord,
  expectedRunId: string,
): boolean {
  return score.schemaVersion === "2.1.0" &&
    score.runId === expectedRunId &&
    score.fixtureId === cell.fixtureId &&
    score.section === cell.section &&
    score.repetition === cell.repetition &&
    score.authorityStatus === "authoritative" &&
    score.judgeMode === "dual" &&
    score.judgeA?.receiptHash !== undefined &&
    score.judgeB?.receiptHash !== undefined;
}

export function atomicWriteJson(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const temporaryPath = `${filePath}.tmp-${process.pid}-${randomBytes(6).toString("hex")}`;
  const descriptor = fs.openSync(temporaryPath, "wx", 0o600);
  try {
    fs.writeFileSync(descriptor, `${JSON.stringify(value, null, 2)}\n`, "utf8");
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
  fs.renameSync(temporaryPath, filePath);
  try {
    const directory = fs.openSync(path.dirname(filePath), "r");
    fs.fsyncSync(directory);
    fs.closeSync(directory);
  } catch {
    // Directory fsync is not available on every supported filesystem.
  }
}

export function atomicWriteText(filePath: string, value: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const temporaryPath = `${filePath}.tmp-${process.pid}-${randomBytes(6).toString("hex")}`;
  const descriptor = fs.openSync(temporaryPath, "wx", 0o600);
  try {
    fs.writeFileSync(descriptor, value, "utf8");
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
  fs.renameSync(temporaryPath, filePath);
  try {
    const directory = fs.openSync(path.dirname(filePath), "r");
    fs.fsyncSync(directory);
    fs.closeSync(directory);
  } catch {
    // Directory fsync is not available on every supported filesystem.
  }
}

export function preparedArtifactPath(finalPath: string): string {
  return `${finalPath}.prepared`;
}

export function prepareJsonArtifact(finalPath: string, value: unknown): void {
  atomicWriteJson(preparedArtifactPath(finalPath), value);
}

export function commitPreparedArtifact(finalPath: string): void {
  const preparedPath = preparedArtifactPath(finalPath);
  if (!fs.existsSync(preparedPath)) {
    throw new Error(`Prepared artifact is missing: ${preparedPath}`);
  }
  fs.renameSync(preparedPath, finalPath);
  try {
    const directory = fs.openSync(path.dirname(finalPath), "r");
    fs.fsyncSync(directory);
    fs.closeSync(directory);
  } catch {
    // Directory fsync is not available on every supported filesystem.
  }
}

function readJson(filePath: string): unknown {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
}