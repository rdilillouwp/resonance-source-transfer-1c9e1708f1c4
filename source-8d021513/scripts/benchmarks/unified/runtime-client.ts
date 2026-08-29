import { createHash } from "node:crypto";
import { SessionPollResponseSchema, type SessionPollResponse } from "../../../shared/session-poll-schema";
import { cookieValue, getSetCookies, joinUrl, requestJson, sleep } from "./http";
import {
  decryptAuthorizationEnvelope,
  encryptAuthorizationEnvelope,
  inviteFingerprint,
  type DurableCellRecord,
  sanitizeDurableError,
} from "./durable-state";
import type {
  PhaseTimingSnapshot,
  ProofSnapshot,
  UnifiedBenchmarkFixture,
  UnifiedCollectedAnswer,
} from "./types";
import { UNIFIED_BENCHMARK_SCHEMA_VERSION } from "./types";


export const MAX_CONSECUTIVE_POLL_FAILURES = 5;
const POLL_INTERVAL_MS = 4_000;
const PUBLICATION_SETTLE_POLLS = 5;

function parsePublicResponsePoll(status: number, body: unknown): SessionPollResponse {
  if (
    status === 422
    && isRecord(body)
    && body.error === "CANONICAL_PUBLICATION_NOT_DELIVERABLE"
    && body.publicationState === "failed"
    && body.reason === "publication_failed"
  ) {
    return SessionPollResponseSchema.parse({
      endpointState: "terminal_failed",
      status: "failed",
      publicationState: "failed",
      publicResponse: null,
      publication: null,
      artifactDocument: null,
    });
  }
  if (status !== 200) {
    throw new Error(`public response returned ${status}: ${safeJson(body)}`);
  }
  return SessionPollResponseSchema.parse(body);
}

export class ResonanceRuntimeClient {
  constructor(
    private readonly options: {
      baseUrl: string;
      bypassToken: string;
      maxSessionMs: number | null;
      serverSignal: AbortSignal;
      durableCell?: DurableCellRecord;
      onCellCheckpoint?: (patch: Partial<DurableCellRecord>) => Promise<void> | void;
      knownSessionIds?: ReadonlySet<number>;
      assertCoordinatorOwnership?: () => void;
      authorizationKeyContext?: string;
    },
  ) {}

  async collect(input: {
    runId: string;
    fixture: UnifiedBenchmarkFixture;
    repetition: number;
    inviteCode: string;
    commitHash: string;
  }): Promise<UnifiedCollectedAnswer> {
    const startedAt = Date.now();
    let sessionId: number | null = this.options.durableCell?.sessionId ?? null;
    let cellState = this.options.durableCell?.state ?? "pending";
    const checkpoint = async (patch: Partial<DurableCellRecord>): Promise<void> => {
      cellState = patch.state ?? cellState;
      if (this.options.onCellCheckpoint) await this.options.onCellCheckpoint(patch);
    };
    try {
      if (!input.inviteCode) throw new BenchmarkPreOrderError("No benchmark invite code is configured");
      const auth = this.options.durableCell?.authorization
        ? this.decryptAuth(this.options.durableCell, input.inviteCode)
        : await this.createSessionAuth(input.inviteCode);
      if (this.options.durableCell && this.options.durableCell.inviteFingerprint !== inviteFingerprint(input.inviteCode)) {
        throw new BenchmarkResumeBlockedError("The supplied invite does not match the durable authorization fingerprint");
      }
      if (!this.options.durableCell?.authorization) {
        await checkpoint({
          state: "authorization_checkpointed",
          inviteFingerprint: inviteFingerprint(input.inviteCode),
          authorization: encryptAuthorizationEnvelope(
            input.runId,
            this.options.durableCell?.cellId ?? "transient",
            input.inviteCode,
            auth,
            this.options.authorizationKeyContext,
          ),
        });
      }

      if (sessionId === null && cellState === "submission_in_flight") {
        sessionId = await this.recoverAcceptedSession({
          prompt: input.fixture.prompt,
          submittedAtIso: this.options.durableCell?.submissionStartedAtIso ?? null,
          cookieHeader: auth.cookieHeader,
        });
        await checkpoint({
          state: "submitted",
          sessionId,
          submittedAtIso: this.options.durableCell?.submittedAtIso ?? new Date().toISOString(),
        });
      }
      if (sessionId === null) {
        if (this.options.durableCell?.state === "submitted" || this.options.durableCell?.state === "collecting") {
          throw new BenchmarkResumeBlockedError("A submitted benchmark cell has no recoverable session ID");
        }
        await checkpoint({
          state: "submission_in_flight",
          submissionStartedAtIso: new Date().toISOString(),
        });
        // This is the exact normal customer order entry point. No benchmark-only
        // auto-run endpoint or alternate execution path is used. Recovery never
        // re-POSTs an uncertain order; it reattaches through owner session history.
        this.assertCoordinatorOwnership();
        const runResponse = await requestJson<unknown>({
          url: joinUrl(this.options.baseUrl, "/api/public/run"),
          method: "POST",
          body: { input: input.fixture.prompt },
          headers: auth.headers,
          signal: this.options.serverSignal,
        });
        if ((runResponse.status !== 200 && runResponse.status !== 201) ||
          !isRecord(runResponse.body) ||
          typeof runResponse.body.sessionId !== "number") {
          throw new BenchmarkPreOrderError(
            `Order submission failed (${runResponse.status}): ${safeJson(runResponse.body)}`,
          );
        }
        sessionId = runResponse.body.sessionId;
        await checkpoint({
          state: "submitted",
          sessionId,
          submittedAtIso: new Date().toISOString(),
        });
      }

      await checkpoint({ state: "collecting" });
      const terminal = await this.waitForTerminal(sessionId, auth.cookieHeader);
      const [phaseTimings, diagnostics] = await Promise.all([
        this.fetchPhaseTimings(sessionId, auth.cookieHeader),
        this.fetchOwnerDiagnostics(sessionId, auth.cookieHeader),
      ]);

      if (terminal.endpointState === "published") {
        const output = terminal.publication.content;
        const proof = await this.verifyOutputProvenance({
          sessionId,
          cookieHeader: auth.cookieHeader,
          publicationId: String(terminal.publication.publicationId),
          output,
          publicationState: terminal.publicationState,
          persistedProof: diagnostics.proof,
        });
        return this.buildAnswer({
          input,
          startedAt,
          sessionId,
          status: "answered",
          output,
          error: null,
          failureStage: null,
          routeFamily: diagnostics.routeFamily,
          publicationState: terminal.publicationState,
          terminalStatus: terminal.status,
          phaseTimings,
          diagnostics,
          proof,
        });
      }

      if (terminal.endpointState === "terminal_withheld") {
        return this.buildAnswer({
          input,
          startedAt,
          sessionId,
          status: "withheld",
          output: "",
          error: "RESONANCE_WITHHELD",
          failureStage: null,
          routeFamily: diagnostics.routeFamily,
          publicationState: terminal.publicationState,
          terminalStatus: terminal.status,
          phaseTimings,
          diagnostics,
          proof: diagnostics.proof,
        });
      }

      if (terminal.endpointState === "terminal_failed") {
        return this.buildAnswer({
          input,
          startedAt,
          sessionId,
          status: "failed",
          output: "",
          error: "RESONANCE_FAILED",
          failureStage: "kitchen",
          routeFamily: diagnostics.routeFamily,
          publicationState: terminal.publicationState,
          terminalStatus: terminal.status,
          phaseTimings,
          diagnostics,
          proof: diagnostics.proof,
        });
      }

      throw new Error(
        `Canonical public-delivery integrity failure for session ${sessionId}: ${terminal.endpointState}`,
      );
    } catch (error) {
      if (this.options.durableCell && (
        cellState === "submission_in_flight" ||
        cellState === "submitted" ||
        cellState === "collecting"
      )) {
        throw new BenchmarkResumeBlockedError(sanitizeDurableError(error, [
          input.inviteCode,
          this.options.bypassToken,
          this.options.durableCell.authorization ? "" : input.inviteCode,
        ]));
      }
      const preOrder = error instanceof BenchmarkPreOrderError || sessionId === null;
      return this.buildAnswer({
        input,
        startedAt,
        sessionId,
        status: "infrastructure_error",
        output: "",
        error: sanitizeDurableError(error, [input.inviteCode, this.options.bypassToken]),
        failureStage: preOrder ? "pre_order" : "kitchen",
        routeFamily: null,
        publicationState: null,
        terminalStatus: null,
        phaseTimings: [],
        diagnostics: emptyOwnerDiagnostics(),
        proof: null,
      });
    }
  }

  private buildAnswer(input: {
    input: {
      runId: string;
      fixture: UnifiedBenchmarkFixture;
      repetition: number;
      commitHash: string;
    };
    startedAt: number;
    sessionId: number | null;
    status: UnifiedCollectedAnswer["status"];
    output: string;
    error: string | null;
    failureStage: UnifiedCollectedAnswer["failureStage"];
    routeFamily: string | null;
    publicationState: string | null;
    terminalStatus: string | null;
    phaseTimings: PhaseTimingSnapshot[];
    diagnostics: Awaited<ReturnType<ResonanceRuntimeClient["fetchOwnerDiagnostics"]>>;
    proof: ProofSnapshot | null;
  }): UnifiedCollectedAnswer {
    return {
      schemaVersion: UNIFIED_BENCHMARK_SCHEMA_VERSION,
      runId: input.input.runId,
      fixtureId: input.input.fixture.id,
      section: input.input.fixture.section,
      category: input.input.fixture.category,
      repetition: input.input.repetition,
      model: "resonance",
      modelVersion: input.input.commitHash,
      promptHash: hashText(input.input.fixture.prompt),
      collectedAtIso: new Date().toISOString(),
      durationMs: Date.now() - input.startedAt,
      status: input.status,
      output: input.output,
      error: input.error,
      failureStage: input.failureStage,
      source: "live",
      runtimePath: "public_session_api",
      commitHash: input.input.commitHash,
      resonance: {
        sessionId: input.sessionId,
        routeFamily: input.routeFamily,
        publicationState: input.publicationState,
        terminalStatus: input.terminalStatus,
        phaseTimings: input.phaseTimings,
        retryCount: observedNumber(
          input.phaseTimings.every((phase) => phase.retries !== null)
            ? input.phaseTimings.reduce((sum, phase) => sum + (phase.retries ?? 0), 0)
            : null,
          "owner_phase_timings",
        ),
        timeoutCount: input.diagnostics.timeoutCount,
        continuationCount: input.diagnostics.continuationCount,
        semanticVerifierUnavailableCount: input.diagnostics.semanticVerifierUnavailableCount,
        semanticRepairCount: input.diagnostics.semanticRepairCount,
        semanticWholePhaseRerunCount: input.diagnostics.semanticWholePhaseRerunCount,
        fallbackUsed: input.diagnostics.fallbackUsed,
        models: input.diagnostics.models,
        providers: input.diagnostics.providers,
        proof: input.proof,
      },
    };
  }

  private async createSessionAuth(inviteCode: string): Promise<{
    headers: Record<string, string>;
    cookieHeader: string;
    csrfToken: string;
  }> {
    const bypassHeaders: Record<string, string> = this.options.bypassToken
      ? { "x-validation-bypass": this.options.bypassToken }
      : {};
    this.assertCoordinatorOwnership();
    const health = await requestJson<any>({
      url: joinUrl(this.options.baseUrl, "/api/health"),
      headers: bypassHeaders,
      signal: this.options.serverSignal,
    });
    if (health.status >= 500) throw new BenchmarkPreOrderError(`Opening inspection failed (${health.status})`);
    const csrfToken = cookieValue(getSetCookies(health.headers), "resonance_csrf");
    if (!csrfToken) throw new BenchmarkPreOrderError("Opening inspection did not issue a CSRF cookie");
    const csrfCookie = `resonance_csrf=${csrfToken}`;
    this.assertCoordinatorOwnership();
    const redeem = await requestJson<any>({
      url: joinUrl(this.options.baseUrl, "/api/public/invite/redeem"),
      method: "POST",
      body: { code: inviteCode, termsAccepted: true },
      headers: {
        Cookie: csrfCookie,
        "x-csrf-token": csrfToken,
        ...bypassHeaders,
      },
      signal: this.options.serverSignal,
    });
    if (redeem.status >= 400 || typeof redeem.body?.token !== "string") {
      throw new BenchmarkPreOrderError(`Invite redemption failed (${redeem.status}): ${safeJson(redeem.body)}`);
    }
    const cookieHeader = `${csrfCookie}; resonance_session=${redeem.body.token}`;
    return {
      cookieHeader,
      csrfToken,
      headers: {
        Cookie: cookieHeader,
        "x-csrf-token": csrfToken,
        ...bypassHeaders,
      },
    };
  }

  private decryptAuth(cell: DurableCellRecord, inviteCode: string): {
    headers: Record<string, string>;
    cookieHeader: string;
    csrfToken: string;
  } {
    if (cell.inviteFingerprint !== inviteFingerprint(inviteCode) || !cell.authorization) {
      throw new BenchmarkResumeBlockedError("Durable authorization cannot be opened with the supplied invite");
    }
    const decrypted = decryptAuthorizationEnvelope(
      cell.runId,
      cell.cellId,
      inviteCode,
      cell.authorization,
      this.options.authorizationKeyContext,
    );
    return {
      ...decrypted,
      headers: {
        Cookie: decrypted.cookieHeader,
        "x-csrf-token": decrypted.csrfToken,
        ...(this.options.bypassToken ? { "x-validation-bypass": this.options.bypassToken } : {}),
      },
    };
  }

  private async recoverAcceptedSession(input: {
    prompt: string;
    submittedAtIso: string | null;
    cookieHeader: string;
  }): Promise<number> {
    this.assertCoordinatorOwnership();
    const response = await requestJson<unknown>({
      url: joinUrl(this.options.baseUrl, "/api/public/session-history"),
      headers: this.readHeaders(input.cookieHeader),
      signal: this.options.serverSignal,
    });
    if (response.status !== 200 || !isRecord(response.body) || !Array.isArray(response.body.sessions)) {
      throw new BenchmarkResumeBlockedError("Cannot recover an uncertain benchmark submission from session history");
    }
    const submittedAt = input.submittedAtIso ? Date.parse(input.submittedAtIso) : Number.NaN;
    const candidates = response.body.sessions.filter((value): value is Record<string, unknown> => {
      if (!isRecord(value) || typeof value.id !== "number" || typeof value.prompt !== "string") return false;
      if (value.prompt !== "" && value.prompt !== input.prompt) return false;
      const createdAt = typeof value.date === "string" ? Date.parse(value.date) : Number.NaN;
      if (Number.isFinite(submittedAt) && (!Number.isFinite(createdAt) || createdAt < submittedAt - 5_000)) return false;
      return !this.options.knownSessionIds?.has(value.id);
    });
    if (candidates.length !== 1) {
      throw new BenchmarkResumeBlockedError(
        candidates.length === 0
          ? "Accepted benchmark submission is not visible to the authenticated session history"
          : "Accepted benchmark submission is ambiguous in the authenticated session history",
      );
    }
    return candidates[0].id as number;
  }

  private readHeaders(cookieHeader: string): Record<string, string> {
    return {
      Cookie: cookieHeader,
      ...(this.options.bypassToken ? { "x-validation-bypass": this.options.bypassToken } : {}),
    };
  }

  private assertCoordinatorOwnership(): void {
    this.options.assertCoordinatorOwnership?.();
  }

  private async waitForTerminal(sessionId: number, cookieHeader: string): Promise<Exclude<SessionPollResponse, { endpointState: "pending" }>> {
    const startedAt = Date.now();
    let consecutiveFailures = 0;
    let terminalCandidate: Exclude<SessionPollResponse, { endpointState: "pending" }> | null = null;

    for (;;) {
      if (this.options.serverSignal.aborted) throw abortReason(this.options.serverSignal, "benchmark server stopped");
      if (this.options.maxSessionMs !== null && Date.now() - startedAt > this.options.maxSessionMs) {
        throw new Error(`Order exceeded the explicitly configured maximum session duration (${this.options.maxSessionMs}ms)`);
      }
      await sleep(POLL_INTERVAL_MS);
      try {
        this.assertCoordinatorOwnership();
        const response = await requestJson<any>({
          url: joinUrl(this.options.baseUrl, `/api/sessions/${sessionId}/public-response`),
          headers: this.readHeaders(cookieHeader),
          signal: this.options.serverSignal,
        });
        if (response.status >= 500) throw new Error(`public response returned ${response.status}`);
        const parsed = parsePublicResponsePoll(response.status, response.body);
        consecutiveFailures = 0;
        if (parsed.endpointState === "pending") continue;

        terminalCandidate = parsed;
        // The schema is already fail-closed. A small bounded settle loop only
        // accommodates the final write-once publication record appearing one
        // poll after the terminal state; it does not manufacture an answer.
        if (parsed.endpointState !== "terminal_integrity_error") return parsed;
        for (let attempt = 1; attempt < PUBLICATION_SETTLE_POLLS; attempt++) {
          await sleep(POLL_INTERVAL_MS);
          this.assertCoordinatorOwnership();
          const settledResponse = await requestJson<any>({
            url: joinUrl(this.options.baseUrl, `/api/sessions/${sessionId}/public-response`),
            headers: this.readHeaders(cookieHeader),
            signal: this.options.serverSignal,
          });
          if (settledResponse.status !== 200) continue;
          const settled = SessionPollResponseSchema.parse(settledResponse.body);
          if (settled.endpointState !== "pending" && settled.endpointState !== "terminal_integrity_error") return settled;
          terminalCandidate = settled.endpointState === "terminal_integrity_error" ? settled : terminalCandidate;
        }
        return terminalCandidate;
      } catch (error) {
        this.assertCoordinatorOwnership();
        consecutiveFailures += 1;
        if (consecutiveFailures >= MAX_CONSECUTIVE_POLL_FAILURES) {
          throw new Error(
            `The restaurant became unreachable during order ${sessionId}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
    }
  }

  private async fetchPhaseTimings(sessionId: number, cookieHeader: string): Promise<PhaseTimingSnapshot[]> {
    try {
      this.assertCoordinatorOwnership();
      const response = await requestJson<any>({
        url: joinUrl(this.options.baseUrl, `/api/public/sessions/${sessionId}/phases`),
        headers: this.readHeaders(cookieHeader),
        signal: this.options.serverSignal,
      });
      const rows = Array.isArray(response.body) ? response.body : Array.isArray(response.body?.phases) ? response.body.phases : [];
      return rows.map((row: any) => {
        const timings = row?.phaseTimings && typeof row.phaseTimings === "object" ? row.phaseTimings : {};
        return {
          phaseId: String(timings.phase_id ?? row.phaseId ?? row.phase_id ?? "unknown"),
          status: stringOrNull(row.status),
          retries: numberOrNull(timings.retry_count ?? row.retries),
          totalDurationMs: numberOrNull(timings.total_phase_duration_ms ?? row.totalPhaseDurationMs),
          llmDurationMs: numberOrNull(timings.llm_duration_ms ?? row.llmDurationMs),
          validationDurationMs: numberOrNull(timings.validation_duration_ms ?? row.validationDurationMs),
          queueWaitMs: numberOrNull(timings.queue_wait_ms ?? row.queueWaitMs),
          retryBackoffMs: numberOrNull(timings.retry_backoff_ms ?? row.retryBackoffMs),
        };
      });
    } catch {
      this.assertCoordinatorOwnership();
      return [];
    }
  }

  private async fetchOwnerDiagnostics(sessionId: number, cookieHeader: string): Promise<ReturnType<typeof emptyOwnerDiagnostics>> {
    try {
      this.assertCoordinatorOwnership();
      const response = await requestJson<any>({
        url: joinUrl(this.options.baseUrl, `/api/sessions/${sessionId}/phase-models`),
        headers: this.readHeaders(cookieHeader),
        signal: this.options.serverSignal,
      });
      if (response.status !== 200 || !response.body || typeof response.body !== "object") {
        return emptyOwnerDiagnostics();
      }
      const accounting = response.body.phaseAccounting && typeof response.body.phaseAccounting === "object"
        ? response.body.phaseAccounting
        : {};
      const terminalization = response.body.terminalization && typeof response.body.terminalization === "object"
        ? response.body.terminalization
        : {};
      const models = Array.isArray(response.body.models)
        ? response.body.models.filter((value: unknown): value is string => typeof value === "string" && value.length > 0)
        : [];
      const providers = Array.isArray(response.body.providers)
        ? response.body.providers.filter((value: unknown): value is string => typeof value === "string" && value.length > 0)
        : [];
      return {
        routeFamily: stringOrNull(response.body.lockedRouteFamily),
        terminalStatus: stringOrNull(terminalization.sessionStatus),
        publicationState: stringOrNull(terminalization.publicationState),
        timeoutCount: unobservableNumber(),
        continuationCount: unobservableNumber(),
        semanticVerifierUnavailableCount: unobservableNumber(),
        semanticRepairCount: unobservableNumber(),
        semanticWholePhaseRerunCount: observedNumber(
          numberOrNull(accounting.semanticRerunCount),
          "owner_phase_models",
        ),
        fallbackUsed: typeof response.body.hasFallback === "boolean" ? response.body.hasFallback : null,
        models,
        providers,
        proof: {
          publicationState: stringOrNull(terminalization.publicationState),
          terminalClass: null,
          deliveryState: stringOrNull(terminalization.outputStatus),
          proofRootHash: null,
          proofVersion: null,
          actualModel: models.length > 0 ? models[models.length - 1] : null,
          actualProvider: providers.length > 0 ? providers[providers.length - 1] : null,
          recovered: typeof response.body.hasFallback === "boolean" ? response.body.hasFallback : null,
          recoveredBy: null,
          publicationId: null,
          publicationBodySha256: null,
          publicationBodyLength: null,
          publicationHashVerified: null,
          publicationLengthVerified: null,
          publicationIdVerified: null,
          observability: {
            proofRoot: "not_observable",
            terminalClass: "not_observable",
            modelProvider: models.length || providers.length ? "observable" : "not_observable",
            recovery: typeof response.body.hasFallback === "boolean" ? "observable" : "not_observable",
            publication: "not_observable",
          },
        },
      };
    } catch {
      this.assertCoordinatorOwnership();
      return emptyOwnerDiagnostics();
    }
  }

  private async verifyOutputProvenance(input: {
    sessionId: number;
    cookieHeader: string;
    publicationId: string;
    output: string;
    publicationState: "certified" | "advisory";
    persistedProof: ProofSnapshot | null;
  }): Promise<ProofSnapshot> {
    this.assertCoordinatorOwnership();
    const response = await requestJson<any>({
      url: joinUrl(this.options.baseUrl, `/api/sessions/${input.sessionId}/output-provenance`),
      headers: this.readHeaders(input.cookieHeader),
      signal: this.options.serverSignal,
    });
    if (response.status !== 200) throw new Error(`Output provenance returned ${response.status}`);
    const ledger = response.body?.output_finalization_ledger;
    const verification = verifyPublicationProvenance({
      output: input.output,
      expectedPublicationId: input.publicationId,
      endpointPublicationId: response.body?.publication_id,
      ledger,
    });
    const { bodyHash, bodyLength, hashVerified, lengthVerified, publicationIdVerified } = verification;
    return {
      publicationState: input.publicationState,
      terminalClass: input.persistedProof?.terminalClass ?? null,
      deliveryState: "published",
      proofRootHash: input.persistedProof?.proofRootHash ?? null,
      proofVersion: input.persistedProof?.proofVersion ?? null,
      actualModel: input.persistedProof?.actualModel ?? null,
      actualProvider: input.persistedProof?.actualProvider ?? null,
      recovered: input.persistedProof?.recovered ?? null,
      recoveredBy: input.persistedProof?.recoveredBy ?? null,
      publicationId: input.publicationId,
      publicationBodySha256: bodyHash,
      publicationBodyLength: bodyLength,
      publicationHashVerified: true,
      publicationLengthVerified: true,
      publicationIdVerified: true,
      observability: {
        proofRoot: input.persistedProof?.observability.proofRoot ?? "not_observable",
        terminalClass: input.persistedProof?.observability.terminalClass ?? "not_observable",
        modelProvider: input.persistedProof?.observability.modelProvider ?? "not_observable",
        recovery: input.persistedProof?.observability.recovery ?? "not_observable",
        publication: "observable",
      },
    };
  }
}

function emptyOwnerDiagnostics() {
  return {
    routeFamily: null as string | null,
    terminalStatus: null as string | null,
    publicationState: null as string | null,
    timeoutCount: unobservableNumber(),
    continuationCount: unobservableNumber(),
    semanticVerifierUnavailableCount: unobservableNumber(),
    semanticRepairCount: unobservableNumber(),
    semanticWholePhaseRerunCount: unobservableNumber(),
    fallbackUsed: null as boolean | null,
    models: [] as string[],
    providers: [] as string[],
    proof: null as ProofSnapshot | null,
  };
}

function observedNumber(value: number | null, source: string) {
  return value === null
    ? unobservableNumber()
    : { value, observability: "observable" as const, source };
}

function unobservableNumber() {
  return { value: null, observability: "not_observable" as const, source: null };
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}


function hashText(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value).slice(0, 500);
  } catch {
    return String(value).slice(0, 500);
  }
}

function abortReason(signal: AbortSignal, fallback: string): Error {
  return signal.reason instanceof Error ? signal.reason : new Error(fallback);
}

export class BenchmarkPreOrderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BenchmarkPreOrderError";
  }
}

export class BenchmarkResumeBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BenchmarkResumeBlockedError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}


export function verifyPublicationProvenance(input: {
  output: string;
  expectedPublicationId: string;
  endpointPublicationId: unknown;
  ledger: unknown;
}): {
  bodyHash: string;
  bodyLength: number;
  hashVerified: true;
  lengthVerified: true;
  publicationIdVerified: true;
} {
  const ledger = input.ledger && typeof input.ledger === "object"
    ? input.ledger as Record<string, unknown>
    : {};
  const bodyHash = hashText(input.output);
  const bodyLength = Buffer.byteLength(input.output, "utf8");
  const ledgerPublicationId = stringOrNull(ledger.publication_id);
  const endpointPublicationId = input.endpointPublicationId == null
    ? null
    : String(input.endpointPublicationId);
  const hashVerified = stringOrNull(ledger.final_public_body_sha256) === bodyHash;
  const lengthVerified = numberOrNull(ledger.final_public_body_len) === bodyLength;
  const publicationIdVerified = ledgerPublicationId === input.expectedPublicationId &&
    endpointPublicationId === input.expectedPublicationId;
  if (!hashVerified || !lengthVerified || !publicationIdVerified) {
    throw new Error(
      `Canonical publication provenance mismatch ` +
      `(hash=${hashVerified}, length=${lengthVerified}, publicationId=${publicationIdVerified})`,
    );
  }
  return { bodyHash, bodyLength, hashVerified: true, lengthVerified: true, publicationIdVerified: true };
}
