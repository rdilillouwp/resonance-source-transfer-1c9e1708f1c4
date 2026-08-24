#!/usr/bin/env tsx
// ═══════════════════════════════════════════════════════════════════════════
// Benchmark harness runner — Task #912.
//
// Runs the canonical fixture suite end-to-end against a local server and
// emits per-run records + an aggregate report into an output directory.
// Intended to be invoked by hand (baseline capture) and by downstream
// speed/correctness tasks (regression check).
//
// Usage:
//   tsx scripts/benchmarks/run-suite.ts \
//     --fixtures benchmarks/fixtures/v1 \
//     --output benchmarks/baseline \
//     [--base-url http://localhost:5000] \
//     [--scaffold]              # write structurally-valid placeholders only
//     [--invite-code <CODE>]    # invite code for HTTP session creation
//     [--only id1,id2,...]      # only run the listed fixture ids; other
//                               # fixtures' existing run files are preserved
//                               # so the aggregate stays complete
//     [--skip-captured]         # reuse any per-run file whose
//                               # capture_status is already "captured"
//                               # (re-runs only scaffold/failed records)
//
// Environment kill switches (per task §6 — disabled by default; downstream
// optimization tasks turn these on for A/B verification):
//   BENCH_DISABLE_PARALLEL=1     disables cognitive parallelism
//   BENCH_DISABLE_CACHING=1      disables result caching
//   BENCH_DISABLE_COALESCING=1   disables phase coalescing
//   BENCH_DISABLE_FAST_PATHS=1   disables the deterministic validator
//                                format/truncation fast-paths (Task #909)
//   BENCH_DISABLE_PACKING=1      disables prompt packing
//   BENCH_DISABLE_DYNAMIC_TOKENS=1
//                                reverts to flat 25 000 main / 16 000
//                                continuation token reservation (Task #902)
//   BENCH_DISABLE_PER_PHASE_COGNITIVE=1
//                                forces cognitive pipeline ENABLED for every
//                                phase regardless of override (Task #902)
//   BENCH_DISABLE_PHASE_REUSE=1  disables same-session phase result reuse on
//                                retry/resume (Task #906). PHASE_REUSE_DISABLED
//                                and the legacy BENCH_DISABLE_CACHING also
//                                disable it.
// The harness records the active kill-switch set on every report so A/B
// runs are unambiguously labelled.
// ═══════════════════════════════════════════════════════════════════════════

import { execSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { db } from "../../server/db";
import { inviteCodes } from "../../shared/schema";
import { eq } from "drizzle-orm";
import {
  REPORT_SCHEMA_VERSION,
  type AggregateReport,
  type CanonicalFinalReport,
  type ComplexityTier,
  type FixtureIndex,
  type FixtureSpec,
  type PerRunRecord,
  type PhaseTimingRecord,
  type PipelineStructuralFields,
} from "./types";
// Task #1171 — bench-side pipeline-invariant + failure-pattern modules. The
// invariant checker mirrors the runtime A1–A5 contract (with three bench-only
// extensions I6–I8); the failure-pattern aggregator emits a JSON summary
// next to the per-run / aggregate reports.
import {
  BENCH_CANONICAL_FAILURE_BODY,
  BENCH_CANONICAL_WITHHOLD_BODY,
  checkRunRecord,
} from "./bench-pipeline-invariants";
import {
  buildFailurePatternsReport,
  formatFailurePatternsSummary,
  writeFailurePatternsReport,
} from "./failure-patterns";
import {
  ScaffoldBaselineError,
  compareReportDirectories,
} from "./structural-comparator";

const KILL_SWITCH_ENV_KEYS = [
  "BENCH_DISABLE_PARALLEL",
  "BENCH_DISABLE_CACHING",
  "BENCH_DISABLE_COALESCING",
  "BENCH_DISABLE_FAST_PATHS",
  "BENCH_DISABLE_PACKING",
  // Task #902 additions:
  "BENCH_DISABLE_DYNAMIC_TOKENS",
  "BENCH_DISABLE_PER_PHASE_COGNITIVE",
  // Task #906 — same-session phase result reuse on retry/resume:
  "BENCH_DISABLE_PHASE_REUSE",
] as const;

interface CliArgs {
  fixturesDir: string;
  outputDir: string;
  baseUrl: string;
  scaffold: boolean;
  inviteCode?: string;
  onlyIds?: Set<string>;
  skipCaptured: boolean;
  /**
   * Baseline directory to structurally compare the freshly captured run
   * against. Defaults to `benchmarks/baseline`. When the candidate
   * outputDir IS the baseline directory (i.e. we are re-baselining), the
   * comparison is skipped automatically. Pass `--no-compare` to disable
   * regardless.
   */
  baselineDir: string;
  noCompare: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = {
    fixturesDir: "benchmarks/fixtures/v1",
    outputDir: "benchmarks/baseline",
    baseUrl: "http://localhost:5000",
    scaffold: false,
    skipCaptured: false,
    baselineDir: "benchmarks/baseline",
    noCompare: false,
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--fixtures") args.fixturesDir = argv[++i];
    else if (a === "--output") args.outputDir = argv[++i];
    else if (a === "--base-url") args.baseUrl = argv[++i];
    else if (a === "--scaffold") args.scaffold = true;
    else if (a === "--invite-code") args.inviteCode = argv[++i];
    else if (a === "--only") {
      args.onlyIds = new Set(argv[++i].split(",").map((s) => s.trim()).filter(Boolean));
    }
    else if (a === "--skip-captured") args.skipCaptured = true;
    else if (a === "--baseline-dir") args.baselineDir = argv[++i];
    else if (a === "--no-compare") args.noCompare = true;
    else if (a === "--help" || a === "-h") {
      console.log("See file header for usage.");
      process.exit(0);
    }
  }
  return args;
}

function getGitSha(): string {
  try {
    return execSync("git rev-parse HEAD", { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function readFixtureIndex(dir: string): FixtureIndex {
  const idxPath = path.join(dir, "index.json");
  return JSON.parse(fs.readFileSync(idxPath, "utf8")) as FixtureIndex;
}

function readPromptBody(dir: string, fixture: FixtureSpec): string {
  return fs.readFileSync(path.join(dir, fixture.prompt_file), "utf8").trim();
}

function getActiveKillSwitches(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of KILL_SWITCH_ENV_KEYS) {
    if (process.env[k] && process.env[k] !== "0" && process.env[k] !== "") {
      out[k] = String(process.env[k]);
    }
  }
  return out;
}

function emptyCanonicalReport(): CanonicalFinalReport {
  return {
    required_fields_present: {
      core_read_or_decision: false,
      reasoning_substance: false,
      confidence_band: false,
      publication_outcome: false,
    },
    validator_outcomes: [],
    delivery_tier: null,
    terminal_assessment: null,
    publication_outcome: "unknown",
    confidence_band: "unknown",
    core_risk_present: false,
    reasoning_present: false,
    next_action_present: false,
  };
}

function emptyPhaseTimings(): PhaseTimingRecord[] {
  return [];
}

function buildScaffoldRecord(
  fixture: FixtureSpec,
  fixturesVersion: string,
  gitSha: string,
  killSwitches: Record<string, string>,
  reason: string,
): PerRunRecord {
  return {
    schema_version: REPORT_SCHEMA_VERSION,
    fixture_id: fixture.id,
    route: fixture.route,
    complexity_tier: fixture.complexity_tier,
    mode: fixture.mode,
    fixtures_version: fixturesVersion,
    git_sha: gitSha,
    captured_at_iso: new Date().toISOString(),
    total_duration_ms: 0,
    phase_timings: emptyPhaseTimings(),
    retry_count: 0,
    timeout_count: 0,
    continuation_count: 0,
    delivery_tier: null,
    canonical_final_report: emptyCanonicalReport(),
    kill_switches_active: killSwitches,
    capture_status: "scaffold_pending_regeneration",
    capture_error: reason,
  };
}

interface SessionRunOutcome {
  total_duration_ms: number;
  phase_timings: PhaseTimingRecord[];
  retry_count: number;
  timeout_count: number;
  continuation_count: number;
  delivery_tier: string | null;
  canonical_final_report: CanonicalFinalReport;
  /**
   * Task #1171 — structural pipeline-invariant snapshot derived from the
   * /status payload + the typed PublicResponse fetched from
   * /api/sessions/:id/public-response. May contain nulls when a field
   * isn't observable on the running server (e.g. publicResponseV2 disabled,
   * or publicResponse endpoint returning 503). The bench invariant checker
   * tolerates nulls as not_observable rather than as violations.
   */
  pipeline_structural_fields: PipelineStructuralFields;
}

/**
 * Drive a single fixture end-to-end through the running server and return
 * the structured outcome. Implementation is HTTP-based and intentionally
 * narrow — it uses the same admin / invite flows the existing harnesses
 * use (see scripts/audit/live-batch.ts). Network errors propagate so the
 * caller can mark the run as scaffold-failed.
 */
async function runFixtureLive(
  args: CliArgs,
  fixture: FixtureSpec,
  prompt: string,
): Promise<SessionRunOutcome> {
  const inviteCode = args.inviteCode ?? process.env.BENCHMARK_INVITE_CODES?.split(",")[0]?.trim();
  if (!inviteCode) {
    throw new Error(
      "Live capture requires an invite code. Pass --invite-code <CODE> or set BENCHMARK_INVITE_CODES.",
    );
  }

  const startMs = Date.now();

  // Bootstrap a CSRF token: every non-safe /api request requires the
  // resonance_csrf cookie value to be echoed in the x-csrf-token header.
  // The bench-capture workflow runs as a sibling to the Start application
  // workflow at boot, so the server may not be listening yet. Retry the
  // initial /api/health probe with backoff (~30s total) instead of failing
  // every fixture with "fetch failed" the moment the workspace cold-starts.
  let bootstrap: Awaited<ReturnType<typeof httpJson>> | null = null;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 15; attempt++) {
    try {
      bootstrap = await httpJson(args.baseUrl, "GET", "/api/health");
      break;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  if (!bootstrap) {
    throw new Error(
      `Server at ${args.baseUrl} not reachable after 30s: ${(lastErr as Error)?.message ?? "unknown"}`,
    );
  }
  const csrfToken = extractCookie(bootstrap.setCookie, "resonance_csrf");
  if (!csrfToken) {
    throw new Error("Failed to bootstrap CSRF cookie from /api/health");
  }
  const csrfHeaders = {
    "x-csrf-token": csrfToken,
    Cookie: `resonance_csrf=${csrfToken}`,
  };

  const tokenRes = await httpJson(
    args.baseUrl,
    "POST",
    "/api/public/invite/redeem",
    { code: inviteCode, termsAccepted: true },
    csrfHeaders,
  );
  const token: string | undefined = tokenRes.body?.token;
  if (!token) throw new Error(`Failed to redeem invite code (status ${tokenRes.status}): ${JSON.stringify(tokenRes.body)}`);

  const createRes = await httpJson(
    args.baseUrl,
    "POST",
    "/api/public/run",
    {
      input: prompt,
      executionMode: fixture.mode === "Analyze" ? "analyze" : "express",
    },
    {
      ...csrfHeaders,
      "x-session-token": token,
      Cookie: `resonance_csrf=${csrfToken}; resonance_session=${token}`,
    },
  );
  const sessionId: number | undefined =
    createRes.body?.sessionId ?? createRes.body?.session?.id ?? createRes.body?.id;
  if (!sessionId) throw new Error(`Failed to create session (status ${createRes.status}): ${JSON.stringify(createRes.body)}`);

  // Poll until terminal. The public auto-run-status endpoint exposes the
  // session's status without requiring admin auth — same data path used by
  // the runtime UI.
  const TERMINAL = new Set(["completed", "completed_with_errors", "failed", "hardlocked", "hardlocked_reviewable", "knowledge_gap", "cancelled"]);
  const POLL_DEADLINE_MS = startMs + 15 * 60 * 1000;
  const pollHeaders = {
    "x-session-token": token,
    Cookie: `resonance_csrf=${csrfToken}; resonance_session=${token}`,
  };
  let lastStatus: string | undefined;
  while (Date.now() < POLL_DEADLINE_MS) {
    await sleep(2000);
    const statusRes = await httpJson(
      args.baseUrl,
      "GET",
      `/api/public/sessions/${sessionId}/auto-run-status`,
      undefined,
      pollHeaders,
    );
    lastStatus = statusRes.body?.status;
    if (lastStatus && TERMINAL.has(lastStatus)) break;
  }
  if (!lastStatus) throw new Error(`Session ${sessionId} never returned a status before deadline`);

  // Pull the per-phase execution detail (also a public, owner-scoped endpoint).
  // The endpoint returns { phases: [...] } (legacy responses used
  // `phaseOutputs`; see Task #951) where each entry exposes phaseId plus an
  // optional `phaseTimings` object. Status >= 400 is non-fatal — phase
  // timing is diagnostic, not gating, but we surface a warning so the run
  // record's empty phase_timings is traceable.
  const phasesRes = await httpJson(
    args.baseUrl,
    "GET",
    `/api/public/sessions/${sessionId}/phases`,
    undefined,
    pollHeaders,
  );
  let phaseExecs: any[] = [];
  if (phasesRes.status >= 400) {
    console.warn(`[bench] /phases returned ${phasesRes.status} for session ${sessionId} — phase_timings will be empty`);
  } else {
    const body: any = phasesRes.body;
    // Task #951 — public response uses `phases` (the legacy `phaseOutputs`
    // key collides with ADMIN_LEAK_PATTERNS and would 500 the request).
    // Older payloads/fallbacks are still accepted for forward/backward compat.
    phaseExecs = Array.isArray(body?.phases)
      ? body.phases
      : Array.isArray(body?.phaseOutputs)
        ? body.phaseOutputs
        : Array.isArray(body)
          ? body
          : [];
  }

  // The output bundle endpoint returns the synthesized output + final status —
  // everything the canonical-final-report extractor needs. A non-2xx response
  // here means we cannot extract canonical fields, so log and continue with an
  // empty body (record will reflect that via the canonical extractor).
  const bundleRes = await httpJson(
    args.baseUrl,
    "GET",
    `/api/sessions/${sessionId}/output-bundle`,
    undefined,
    pollHeaders,
  );
  if (bundleRes.status >= 400) {
    console.warn(`[bench] /output-bundle returned ${bundleRes.status} for session ${sessionId} — canonical fields may be empty`);
  }

  // Task #937 — pull the canonical TerminalAssessment + delivery tier from
  // the live /status payload (the only surface that emits the canonical
  // three-tier label when DELIVERY_TIERS_V1=1 is set on the running server).
  // Falling back to bundle/auto-run-status fields preserves behaviour when
  // the kill switch is off or the endpoint is unavailable.
  const statusRes2 = await httpJson(
    args.baseUrl,
    "GET",
    `/api/public/status/${sessionId}`,
    undefined,
    pollHeaders,
  );
  if (statusRes2.status >= 400) {
    console.warn(`[bench] /status returned ${statusRes2.status} for session ${sessionId} — terminal_assessment may be null`);
  }
  const statusBody: any = statusRes2.body ?? {};

  const sessionBody: any = {
    status: lastStatus,
    phaseExecutions: phaseExecs,
    synthesizedOutput: statusBody?.synthesizedOutput ?? bundleRes.body?.synthesizedOutput ?? bundleRes.body?.output ?? "",
    finalStatus: statusBody?.finalStatus ?? statusBody?.status ?? bundleRes.body?.finalStatus ?? bundleRes.body?.status ?? lastStatus,
    deliveryTier: statusBody?.deliveryTier ?? bundleRes.body?.deliveryTier ?? null,
    // Task #937 — canonical TerminalAssessment from /status payload, which
    // is the surface that computes the canonical three-tier label. Used by
    // buildCanonicalReportFromSession to record the new tier alongside the
    // legacy free-form delivery_tier string.
    terminalAssessment: statusBody?.terminalAssessment ?? bundleRes.body?.terminalAssessment ?? null,
    objectiveScores: statusBody?.objectiveScores ?? bundleRes.body?.objectiveScores ?? null,
  };

  // Task #1171 — fetch the typed PublicResponse for structural-invariant
  // capture. The endpoint is owner-scoped (session token grants access) and
  // returns 404 when publicResponseV2 is disabled or 503 when assembly
  // failed. Either failure mode is non-fatal: we capture what we have and
  // leave the unobservable fields as null, which the I-checker tolerates.
  const publicResponseRes = await httpJson(
    args.baseUrl,
    "GET",
    `/api/sessions/${sessionId}/public-response`,
    undefined,
    pollHeaders,
  );
  if (publicResponseRes.status >= 400) {
    console.warn(
      `[bench] /public-response returned ${publicResponseRes.status} for session ${sessionId} — pipeline_structural_fields will record nulls for the publicResponse-sourced fields`,
    );
  }
  const publicResponseBody: any = publicResponseRes.body ?? {};
  const pipeline_structural_fields = buildPipelineStructuralFields(
    statusBody,
    publicResponseBody,
  );

  const total_duration_ms = Date.now() - startMs;
  // Task #951 — the public /phases endpoint nests the structured timing
  // payload under `phaseTimings` (snake-case fields mirroring
  // PhaseTimingRecord). Read from the nested object first; fall back to any
  // top-level camel/snake fields so legacy or admin payloads still work.
  const phase_timings: PhaseTimingRecord[] = phaseExecs.map((p: any) => {
    const pt = (p && typeof p.phaseTimings === "object" && p.phaseTimings) || {};
    return {
      phase_id: String(pt.phase_id ?? p.phaseId ?? "unknown"),
      cognitive_duration_ms: numOrNull(pt.cognitive_duration_ms ?? p.cognitiveDurationMs ?? p.cognitive_duration_ms),
      llm_duration_ms: numOrNull(pt.llm_duration_ms ?? p.llmDurationMs ?? p.llm_duration_ms),
      validation_duration_ms: numOrNull(pt.validation_duration_ms ?? p.validationDurationMs ?? p.validation_duration_ms),
      total_phase_duration_ms: numOrNull(pt.total_phase_duration_ms ?? p.totalPhaseDurationMs ?? p.total_phase_duration_ms),
    };
  });

  const retry_count = phaseExecs.reduce((s, p) => s + (p.retries ?? 0), 0);
  const timeout_count = (sessionBody?.timeoutCount ?? sessionBody?.timeout_count ?? 0) | 0;
  const continuation_count = (sessionBody?.continuationCount ?? sessionBody?.continuation_count ?? 0) | 0;
  const delivery_tier = sessionBody?.deliveryTier ?? sessionBody?.delivery_tier ?? sessionBody?.finalStatus ?? null;

  const canonical_final_report = buildCanonicalReportFromSession(sessionBody, phaseExecs);

  return {
    total_duration_ms,
    phase_timings,
    retry_count,
    timeout_count,
    continuation_count,
    delivery_tier,
    canonical_final_report,
    pipeline_structural_fields,
  };
}

/**
 * Task #1171 — derive the structural-invariant snapshot from the live
 * /status payload + the typed PublicResponse.
 *
 * Field-by-field provenance is documented on `PipelineStructuralFields`
 * in `types.ts`. Where a field is absent on the wire the helper records
 * `null`, which the bench invariant checker treats as "not_observable".
 *
 * Design rule: never invent values. If the server didn't emit it, the
 * snapshot says null — never guess from sibling signals. That keeps the
 * comparator honest about what the public surface really exposes.
 */
function buildPipelineStructuralFields(
  statusBody: any,
  publicResponseEnvelope: any,
): PipelineStructuralFields {
  const publicResponse = publicResponseEnvelope?.publicResponse ?? null;
  const ti = publicResponse?.truthIntegrity ?? null;

  // Body capture: never invent. If neither publicResponse nor /status
  // exposed a body, record null for body_length and the envelope booleans
  // — the I-checker treats null as not_observable rather than as an
  // empty-body violation. This was the source of false I4 fires when
  // publicResponseV2 was disabled.
  const rawBody =
    publicResponse?.synthesizedFinalAnswer?.body
      ?? publicResponse?.body
      ?? statusBody?.synthesizedOutput;
  const bodyObserved = typeof rawBody === "string";
  const synthBody: string = bodyObserved ? (rawBody as string) : "";
  const body_length: number | null = bodyObserved ? synthBody.length : null;
  const body_equals_withhold_envelope: boolean | null = bodyObserved
    ? synthBody === BENCH_CANONICAL_WITHHOLD_BODY
    : null;
  const body_equals_failure_envelope: boolean | null = bodyObserved
    ? synthBody === BENCH_CANONICAL_FAILURE_BODY
    : null;

  // Cause arrays: /status (V2 view) and the typed publicResponse both can
  // carry them. Prefer publicResponse; fall back to statusBody.
  const withheld_causes = pickStringArray(
    publicResponse?.withheldCauses
      ?? statusBody?.withheldCauses
      ?? statusBody?.publicOutcome?.withheldCauses,
  );
  const advisory_causes = pickStringArray(
    publicResponse?.advisoryCauses ?? statusBody?.advisoryCauses,
  );

  // publication_state: pass through the raw value as-is. The I1 checker
  // is responsible for vocab enforcement; pre-normalising to null here
  // would silently mask invalid-vocab violations as not_observable info.
  const rawState = statusBody?.publicationState;
  const publication_state: string | null =
    typeof rawState === "string" && rawState.length > 0 ? rawState : null;

  // candidate_count: passthrough + derived `>0` semantic for the comparator.
  const candidate_count =
    typeof ti?.candidateCount === "number" && Number.isFinite(ti.candidateCount)
      ? ti.candidateCount
      : null;
  const candidate_count_positive: boolean | null =
    candidate_count === null ? null : candidate_count > 0;

  // posture: surfaced only when publicResponseV2 is on. Maps directly to
  // PublicResponse.confidencePosture. Recorded as null when the V2
  // payload is absent so the comparator skips the field rather than
  // emitting a strict diff for an observability gap.
  const posture: string | null = pickString(publicResponse?.confidencePosture);

  // suppressed_candidates_present: today the admin/payload doesn't surface
  // this on /status; if a future task adds a redacted boolean field
  // (terminalAssessment.suppressedCandidatesPresent or
  // publicResponse.truthIntegrity.suppressedCandidatesPresent), we read
  // it through here. Until then it stays null and the comparator skips.
  const sca = statusBody?.terminalAssessment?.suppressedCandidatesPresent
    ?? ti?.suppressedCandidatesPresent;
  const suppressed_candidates_present: boolean | null =
    typeof sca === "boolean" ? sca : null;

  return {
    publication_state,
    publication_reason_code: pickString(statusBody?.publicationReasonCode),
    withhold_reason_code: pickString(statusBody?.withholdReasonCode),
    withhold_reason_detail: pickString(statusBody?.withholdReasonDetail),
    withheld_causes,
    advisory_causes,
    chosen_source: pickString(ti?.chosenSource),
    candidate_count,
    candidate_count_positive,
    confidence_tier: pickString(ti?.confidenceTier),
    posture,
    fallback_used: typeof ti?.fallbackUsed === "boolean" ? ti.fallbackUsed : null,
    body_length,
    body_equals_withhold_envelope,
    body_equals_failure_envelope,
    source_answer_type: pickString(
      statusBody?.sourceAnswerType
        ?? statusBody?.finalPublicAnswerSource
        ?? publicResponse?.synthesizedFinalAnswer?.sourceAnswerType,
    ),
    // Task #1178 — suppressed-candidate COUNT (no token list, no bodies)
    // surfaced on the public /status payload as a redacted non-negative
    // integer. The CONTENT remains admin-only; only the count rides the
    // public surface so the bench harness's I9 invariant has something to
    // verify. `null` when the field was not observable on this capture
    // (legacy server, in-flight session, or no V2 publication state on
    // the row); a number ≥ 0 when observable.
    suppressed_candidates_count: numOrNull(statusBody?.suppressedCandidatesCount),
    suppressed_candidates_present,
  };
}

function pickString(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function pickStringArray(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const out: string[] = [];
  for (const x of v) {
    if (typeof x === "string" && x.length > 0) out.push(x);
  }
  return out;
}

function numOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function buildCanonicalReportFromSession(session: any, phaseExecs: any[]): CanonicalFinalReport {
  const synth: string = String(session?.synthesizedOutput ?? "");
  const has = (re: RegExp) => re.test(synth);
  const required_fields_present = {
    core_read_or_decision: has(/<!--\s*BLOCK_CORE_READ\s*-->/),
    reasoning_substance: has(/<!--\s*BLOCK_FULL_ANALYSIS\s*-->/),
    confidence_band: has(/<!--\s*BLOCK_CONFIDENCE\s*-->/),
    publication_outcome: typeof session?.finalStatus === "string" && session.finalStatus.length > 0,
  };
  const validator_outcomes = phaseExecs.map((p: any) => ({
    phase_id: String(p.phaseId ?? "unknown"),
    passed: p.status === "passed" || p.status === "completed",
  }));
  const finalStatus = String(session?.finalStatus ?? "").toUpperCase();
  let publication_outcome: CanonicalFinalReport["publication_outcome"] = "unknown";
  if (finalStatus.includes("CERTIFIED")) publication_outcome = "certified";
  else if (finalStatus.includes("ADVISORY") || finalStatus.includes("PROVISIONAL")) publication_outcome = "advisory";
  else if (
    finalStatus.includes("FAIL") ||
    finalStatus.includes("HARDLOCK") ||
    finalStatus.includes("WITHHELD") ||
    finalStatus.includes("KNOWLEDGE_GAP")
  ) publication_outcome = "withheld";

  const confRaw = String(session?.objectiveScores?.confidence ?? session?.confidence_band ?? "").toLowerCase();
  let confidence_band: CanonicalFinalReport["confidence_band"] = "unknown";
  if (/high/.test(confRaw)) confidence_band = "high";
  else if (/med/.test(confRaw)) confidence_band = "medium";
  else if (/low/.test(confRaw)) confidence_band = "low";

  // Task #924: capture the canonical TerminalAssessment alongside the
  // legacy free-form delivery_tier string. Recorded as null when the
  // DELIVERY_TIERS_V1 kill switch was OFF on the captured run so the diff
  // tool can distinguish "tier not yet emitted" from "tier flipped".
  const ta = session?.terminalAssessment ?? null;
  const terminal_assessment = ta && typeof ta === "object" && typeof ta.delivery_tier === "string"
    ? {
        delivery_tier: ta.delivery_tier as "certified" | "advisory" | "withheld",
        usable_answer_exists: !!ta.usable_answer_exists,
        certification_passed: !!ta.certification_passed,
      }
    : null;

  return {
    required_fields_present,
    validator_outcomes,
    delivery_tier: session?.deliveryTier ?? null,
    terminal_assessment,
    publication_outcome,
    confidence_band,
    core_risk_present: /risk|caution|tradeoff/i.test(synth),
    reasoning_present: synth.length > 200,
    next_action_present: /next step|recommend|action/i.test(synth),
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

interface HttpResult {
  status: number;
  body: any;
  setCookie: string[];
}

async function httpJson(
  baseUrl: string,
  method: string,
  pathPart: string,
  body?: any,
  extraHeaders?: Record<string, string>,
): Promise<HttpResult> {
  const url = baseUrl.replace(/\/$/, "") + pathPart;
  const res = await fetch(url, {
    method,
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(extraHeaders ?? {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let parsed: any;
  const text = await res.text();
  try { parsed = JSON.parse(text); } catch { parsed = text; }
  // Node fetch exposes set-cookie via getSetCookie() (Undici). Fall back to
  // headers.get("set-cookie") for older runtimes; result is best-effort.
  let setCookie: string[] = [];
  const anyHeaders = res.headers as any;
  if (typeof anyHeaders.getSetCookie === "function") {
    setCookie = anyHeaders.getSetCookie();
  } else {
    const raw = res.headers.get("set-cookie");
    if (raw) setCookie = [raw];
  }
  return { status: res.status, body: parsed, setCookie };
}

function extractCookie(setCookie: string[], name: string): string | undefined {
  for (const c of setCookie) {
    const m = c.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
    if (m) return m[1];
  }
  return undefined;
}

function buildAggregate(
  records: PerRunRecord[],
  fixturesVersion: string,
  gitSha: string,
  killSwitches: Record<string, string>,
): AggregateReport {
  const tiers: ComplexityTier[] = ["light", "medium", "heavy"];
  const per_tier = tiers.reduce((acc, tier) => {
    const subset = records.filter((r) => r.complexity_tier === tier);
    const durations = subset.map((r) => r.total_duration_ms).sort((a, b) => a - b);
    const p50 = durations.length ? durations[Math.floor(durations.length / 2)] : 0;
    const worst = durations.length ? durations[durations.length - 1] : 0;
    acc[tier] = {
      total_duration_ms_p50: p50,
      total_duration_ms_worst: worst,
      sample_count: subset.length,
    };
    return acc;
  }, {} as AggregateReport["per_tier"]);

  const totals = records.reduce(
    (acc, r) => {
      acc.retry_count += r.retry_count;
      acc.timeout_count += r.timeout_count;
      acc.continuation_count += r.continuation_count;
      return acc;
    },
    { retry_count: 0, timeout_count: 0, continuation_count: 0 },
  );

  const per_phase_attribution_ms: Record<string, number> = {};
  for (const r of records) {
    for (const p of r.phase_timings) {
      const v = p.total_phase_duration_ms ?? 0;
      per_phase_attribution_ms[p.phase_id] = (per_phase_attribution_ms[p.phase_id] ?? 0) + v;
    }
  }

  const allCaptured = records.every((r) => r.capture_status === "captured");

  return {
    schema_version: REPORT_SCHEMA_VERSION,
    fixtures_version: fixturesVersion,
    git_sha: gitSha,
    captured_at_iso: new Date().toISOString(),
    per_tier,
    totals,
    per_phase_attribution_ms,
    kill_switches_active: killSwitches,
    capture_status: allCaptured ? "captured" : "scaffold_pending_regeneration",
  };
}

/**
 * Task #1433 — Pre-flight invite code validation.
 *
 * Before running any fixtures, verify that the configured invite code exists
 * and has at least `needed` remaining uses. Exits the process non-zero with a
 * human-readable error when the code is absent, expired, or exhausted so the
 * harness never silently writes scaffold_pending_regeneration records.
 *
 * Uses a direct DB query (same pattern as scripts/qa/_invite-lookup.ts) so the
 * check is authoritative and does not consume a use.
 */
async function assertInviteCodeUsable(code: string, needed: number): Promise<void> {
  let invite: typeof inviteCodes.$inferSelect | undefined;
  try {
    const [row] = await db
      .select()
      .from(inviteCodes)
      .where(eq(inviteCodes.code, code));
    invite = row;
  } catch (dbErr) {
    console.error(
      `[bench] FATAL: could not query invite code "${code}" from DB — refusing to start fixtures without a confirmed valid code.` +
      ` (${(dbErr as Error).message})` +
      ` Fix the DB connection or pass --scaffold to skip live capture.`,
    );
    process.exit(1);
  }

  if (!invite) {
    console.error(
      `[bench] FATAL: invite code "${code}" does not exist in the database.` +
      ` Run \`tsx scripts/benchmarks/ensure-bench-invite.ts\` or pass a valid --invite-code.`,
    );
    process.exit(1);
  }

  const isExpired = invite.expiresAt ? new Date(invite.expiresAt).getTime() < Date.now() : false;
  if (isExpired) {
    console.error(
      `[bench] FATAL: invite code "${code}" expired at ${invite.expiresAt?.toISOString()}.` +
      ` Run \`tsx scripts/benchmarks/ensure-bench-invite.ts\` to provision a fresh code.`,
    );
    process.exit(1);
  }

  const remaining = invite.maxUses - invite.useCount;
  if (remaining < needed) {
    console.error(
      `[bench] FATAL: invite code "${code}" has ${remaining} remaining use(s) but ${needed} fixture(s) need to run.` +
      ` useCount=${invite.useCount} maxUses=${invite.maxUses}.` +
      ` Run \`tsx scripts/benchmarks/ensure-bench-invite.ts\` to top up the code, or pass a different --invite-code.`,
    );
    process.exit(1);
  }

  console.log(
    `[bench] invite code "${code}" OK — ${remaining} remaining use(s), need ${needed}.`,
  );
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv);
  const idx = readFixtureIndex(args.fixturesDir);
  const gitSha = getGitSha();
  const killSwitches = getActiveKillSwitches();

  fs.mkdirSync(args.outputDir, { recursive: true });
  fs.mkdirSync(path.join(args.outputDir, "runs"), { recursive: true });

  // Task #1433 — pre-flight: validate the invite code has enough uses before
  // starting any fixtures. Skipped in scaffold mode (no live runs are made).
  if (!args.scaffold) {
    const inviteCode = args.inviteCode ?? process.env.BENCHMARK_INVITE_CODES?.split(",")[0]?.trim();
    if (inviteCode) {
      // Count fixtures that will actually consume a use (not skipped/pre-captured).
      let fixturesNeeded = 0;
      for (const fixture of idx.fixtures) {
        if (args.onlyIds && !args.onlyIds.has(fixture.id)) continue;
        if (args.skipCaptured) {
          const existingPath = path.join(args.outputDir, "runs", `${fixture.id}.json`);
          if (fs.existsSync(existingPath)) {
            try {
              const prior = JSON.parse(fs.readFileSync(existingPath, "utf8"));
              if (prior.capture_status === "captured") continue;
            } catch { /* will re-run */ }
          }
        }
        fixturesNeeded++;
      }
      if (fixturesNeeded > 0) {
        await assertInviteCodeUsable(inviteCode, fixturesNeeded);
      }
    }
  }

  const records: PerRunRecord[] = [];

  for (const fixture of idx.fixtures) {
    if (args.onlyIds && !args.onlyIds.has(fixture.id)) {
      // Preserve any existing record so the aggregate stays complete.
      const existingPath = path.join(args.outputDir, "runs", `${fixture.id}.json`);
      if (fs.existsSync(existingPath)) {
        try {
          records.push(JSON.parse(fs.readFileSync(existingPath, "utf8")));
          console.log(`[bench] kept existing ${existingPath}`);
        } catch (e) {
          console.warn(`[bench] could not load existing ${existingPath}: ${(e as Error).message}`);
        }
      }
      continue;
    }
    if (args.skipCaptured) {
      const existingPath = path.join(args.outputDir, "runs", `${fixture.id}.json`);
      if (fs.existsSync(existingPath)) {
        try {
          const prior = JSON.parse(fs.readFileSync(existingPath, "utf8"));
          if (prior.capture_status === "captured") {
            records.push(prior);
            console.log(`[bench] skipped already-captured ${fixture.id}`);
            continue;
          }
        } catch { /* fall through to re-run */ }
      }
    }
    const prompt = readPromptBody(args.fixturesDir, fixture);
    let record: PerRunRecord;

    if (args.scaffold) {
      record = buildScaffoldRecord(
        fixture,
        idx.fixtures_version,
        gitSha,
        killSwitches,
        "scaffold mode — run without --scaffold against a live server to capture real numbers",
      );
    } else {
      try {
        const outcome = await runFixtureLive(args, fixture, prompt);
        record = {
          schema_version: REPORT_SCHEMA_VERSION,
          fixture_id: fixture.id,
          route: fixture.route,
          complexity_tier: fixture.complexity_tier,
          mode: fixture.mode,
          fixtures_version: idx.fixtures_version,
          git_sha: gitSha,
          captured_at_iso: new Date().toISOString(),
          total_duration_ms: outcome.total_duration_ms,
          phase_timings: outcome.phase_timings,
          retry_count: outcome.retry_count,
          timeout_count: outcome.timeout_count,
          continuation_count: outcome.continuation_count,
          delivery_tier: outcome.delivery_tier,
          canonical_final_report: outcome.canonical_final_report,
          kill_switches_active: killSwitches,
          capture_status: "captured",
          pipeline_structural_fields: outcome.pipeline_structural_fields,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[bench] fixture ${fixture.id} failed: ${msg}`);
        record = buildScaffoldRecord(fixture, idx.fixtures_version, gitSha, killSwitches, msg);
      }
    }

    // Task #1171 — apply the I1–I8 invariant checker against the captured
    // structural snapshot. The checker tolerates scaffold / legacy records by
    // emitting only an info note. Persist the violation list on the record
    // so reviewers can read it directly out of the per-run JSON without
    // re-running the checker, and so failure-patterns.ts can roll it up.
    const invariantResult = checkRunRecord(record);
    record.pipeline_invariant_violations = invariantResult.records;
    if (invariantResult.hasViolations) {
      const violations = invariantResult.records.filter((r) => r.severity === "violation");
      console.error(
        `[bench] FIXTURE ${fixture.id} — ${violations.length} pipeline invariant violation(s)`,
      );
      for (const r of violations) {
        // Uniform actionable format: code | fixture | observed-fields |
        // remediation-pointer. Reviewers can grep `[bench-i-violation]`
        // to surface every contract failure across a captured suite.
        const observed = JSON.stringify(r.fields);
        console.error(
          `[bench-i-violation] ${r.code} fixture=${fixture.id} fields=${observed} — ${r.detail} (remediation: see benchmarks/CONTRACT.md §"${r.code.split("_")[0]}" or scripts/benchmarks/bench-pipeline-invariants.ts)`,
        );
      }
    }

    const outPath = path.join(args.outputDir, "runs", `${fixture.id}.json`);
    fs.writeFileSync(outPath, JSON.stringify(record, null, 2) + "\n");
    console.log(`[bench] wrote ${outPath} (${record.capture_status})`);
    records.push(record);
  }

  const aggregate = buildAggregate(records, idx.fixtures_version, gitSha, killSwitches);
  const aggPath = path.join(args.outputDir, "aggregate.json");
  fs.writeFileSync(aggPath, JSON.stringify(aggregate, null, 2) + "\n");
  console.log(`[bench] wrote ${aggPath} (${aggregate.capture_status})`);

  // Task #1171 — write failure-patterns.json next to aggregate.json. The
  // reporter is strictly non-gating: any error here is logged but never
  // affects the suite exit code. Only I1–I8 invariant violations and
  // structural-comparator strict diffs may fail the bench-capture run.
  // A missing failure-patterns.json is an observability gap, not a
  // contract regression.
  try {
    const patternsReport = buildFailurePatternsReport(records, args.outputDir);
    const patternsPath = writeFailurePatternsReport(args.outputDir, patternsReport);
    console.log(`[bench] wrote ${patternsPath}`);
    // Human-readable summary line(s) — surfaces rates, candidate==0 cluster,
    // top withhold causes and any I-violations directly into the
    // bench-capture console without needing to crack open the JSON.
    console.log(formatFailurePatternsSummary(patternsReport));
  } catch (e) {
    console.error(
      `[bench] failure-patterns reporter failed (non-gating): ${(e as Error).message}`,
    );
  }

  // Task #1171 — non-zero exit if any captured run violated I1–I8. Each
  // violation was already surfaced per-run with a `[bench] fixture X
  // violated N invariants` line; the aggregate count below makes the suite
  // exit code align with the contract: a single I-violation across the
  // suite is enough to fail the bench-capture workflow.
  const totalViolations = records.reduce(
    (sum, r) =>
      sum
      + (r.pipeline_invariant_violations ?? []).filter((v) => v.severity === "violation").length,
    0,
  );
  if (totalViolations > 0) {
    console.error(
      `[bench] FAIL — ${totalViolations} pipeline-invariant violation(s) across the suite`,
    );
    process.exitCode = 1;
  }

  // Task #1171 — structural-equivalence comparison vs the pinned baseline.
  // Each strict diff is a locked-field regression (publication_state,
  // posture, chosen_source, candidate_count_positive, …) and forces a
  // non-zero exit so the bench-capture workflow can fail the run. The
  // comparator is skipped when:
  //   - the candidate IS the baseline (we're re-baselining), or
  //   - --no-compare was passed, or
  //   - the baseline directory has no captured runs (first-time bootstrap).
  // Scaffolded baselines also short-circuit (exit-3-equivalent inside the
  // CLI) — surfaced as a warning here without failing the suite.
  const candidateIsBaseline =
    path.resolve(args.outputDir) === path.resolve(args.baselineDir);
  const baselineRunsDir = path.join(args.baselineDir, "runs");
  if (args.noCompare) {
    console.log("[bench] structural-comparator skipped (--no-compare)");
  } else if (candidateIsBaseline) {
    console.log(
      `[bench] structural-comparator skipped (candidate dir == baseline dir, ${args.outputDir})`,
    );
  } else if (!fs.existsSync(baselineRunsDir)) {
    console.log(
      `[bench] structural-comparator skipped (baseline runs dir missing at ${baselineRunsDir})`,
    );
  } else {
    try {
      const cmp = compareReportDirectories(args.baselineDir, args.outputDir);
      if (cmp.strictFailureCount > 0) {
        console.error(
          `[bench] structural-diff FAIL — ${cmp.strictFailureCount} strict diff(s) vs baseline ${args.baselineDir}`,
        );
        for (const d of cmp.diffs) {
          if (d.severity !== "strict") continue;
          // Mirror the per-run [bench-i-violation] format: grep-able tag,
          // explicit fixture/field/baseline→candidate, and a remediation
          // pointer so triagers know where the field's contract lives.
          console.error(
            `[bench-structural-diff] strict fixture=${d.fixture_id} field=${d.field} baseline=${JSON.stringify(d.baseline)} candidate=${JSON.stringify(d.candidate)} — ${d.message} (remediation: re-baseline only after confirming the regression in benchmarks/CONTRACT.md "Structural-equivalence comparator" fields; otherwise fix the candidate path that produced the divergent value)`,
          );
        }
        process.exitCode = 1;
      } else {
        const infoCount = cmp.diffs.filter((d) => d.severity === "info").length;
        console.log(
          `[bench] structural-diff OK — ${cmp.diffs.length} diff(s) vs baseline ${args.baselineDir} (${infoCount} info)`,
        );
      }
    } catch (e) {
      if (e instanceof ScaffoldBaselineError) {
        console.warn(
          `[bench] structural-comparator skipped (baseline contains scaffold record(s)): ${e.message}`,
        );
      } else {
        console.error(
          `[bench] structural-comparator failed: ${e instanceof Error ? e.message : String(e)}`,
        );
        process.exitCode = 1;
      }
    }
  }

  // Task #949 — concurrent-coalescing stress scenario. Runs a hermetic,
  // mocked-provider workload that exercises the in-flight coalescer under
  // realistic multi-session concurrent identical phase calls and asserts
  // (a) coalesced & kill-switched runs produce the SAME output stream and
  // (b) the kill-switched run issues strictly MORE upstream calls. Output
  // is written next to aggregate.json so the bench-capture workflow ships
  // it as part of the standard bench output.
  try {
    const { runAndWriteCoalescingStress } = await import("./coalescing-stress");
    await runAndWriteCoalescingStress(args.outputDir, { gitSha });
  } catch (e) {
    console.error(`[bench] coalescing-stress scenario failed: ${(e as Error).message}`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
