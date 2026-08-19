import { createHash } from "crypto";
import type { ApiBillingEvent, ParseRun } from "@shared/schema";
import { isSuccessfulTerminalTruthWriteReceipt } from "@shared/terminal-write-receipt";
import { pool } from "../db";
import { storage } from "../storage";
import {
  resolveCanonicalPublicDelivery,
  type CanonicalPublicDeliveryResult,
} from "./runtime/canonical-public-delivery";

export const V1_BILLING_SETTLEMENT_VERSION = "v1-exact-0104" as const;
export const LEGACY_V1_EXACT_BILLING_CUTOVER_ISO = "2026-08-19T00:00:00.000Z" as const;
export const LEGACY_V1_DUPLICATE_RELEASE_CORRECTION_TYPE =
  "legacy_release_duplicate_correction" as const;
export const LEGACY_V1_USAGE_CORRECTION_TYPE =
  "legacy_release_usage_correction" as const;
const EMPTY_PUBLIC_BODY_SHA256 = createHash("sha256").update("", "utf8").digest("hex");
type V1PoolClient = Awaited<ReturnType<typeof pool.connect>>;

interface LockedCanonicalRow extends Record<string, unknown> {
  session_id: number;
  status: string | null;
  final_status: string | null;
  output_status: string | null;
  publication_state: string | null;
  publication_reason_code: string | null;
  terminal_decision_id: string | null;
  terminal_decision_body_sha256: string | null;
  terminal_committed_at: Date | string | null;
  terminal_commit_source: string | null;
  publication_id: string;
  publication_session_id: number;
  rendered_body: string;
  rendered_body_hash: string | null;
  internal_body_hash: string | null;
  record_publication_state: string | null;
  computed_body_sha256: string;
}

interface LockedParseRunAuthorityRow extends Record<string, unknown> {
  id: number;
  status: string;
  org_id: number;
  api_key_id: number;
  tier_id: number;
  credits_cost: number;
  session_id: number | null;
  request_fingerprint_sha256: string | null;
  updated_at: Date | string;
}

interface LockedReservationRow extends Record<string, unknown> {
  id: number;
  org_id: number;
  amount: number | string;
  type: string;
  created_at: Date | string;
}

interface LockedBillingOrgRow extends Record<string, unknown> {
  id: number;
  monthly_credits_used: number;
  current_period_start: Date | string | null;
}

interface V1ReconcileSnapshot extends Record<string, unknown> {
  id: number;
  status: string;
  session_id: number | null;
  updated_at: Date | string;
}

interface LockedLegacyV1RunRow extends Record<string, unknown> {
  id: number;
  status: TerminalParseStatus;
  org_id: number;
  tier_id: number;
  credits_cost: number | string;
  session_id: number | null;
  idempotency_key: string;
  request_fingerprint_sha256: null;
  created_at: Date | string;
}

interface LockedLegacyLedgerRow extends Record<string, unknown> {
  id: number;
  org_id: number;
  amount: number | string;
  type: string;
  description: string | null;
  parse_run_id: number | null;
  reverses_ledger_id: number | null;
  created_at: Date | string;
}

interface LockedLegacyBillingRow extends Record<string, unknown> {
  id: number;
  parse_run_id: number;
  org_id: number;
  credits_charged: number | string;
  tier_id: number;
  settlement_version: string;
  publication_id: string | null;
  publication_body_sha256: string | null;
  request_fingerprint_sha256: string | null;
  reservation_ledger_id: number | null;
}

export interface LegacyV1FinancialReconcileResult {
  examined: number;
  repaired: number;
  alreadyClear: number;
  blocked: number;
  errors: number;
}

let legacyV1FinancialReconciliationCompleted = false;

class LegacyV1FinancialDispositionBlockedError extends Error {
  constructor(parseRunId: number, reason: string) {
    super(`[V1_LEGACY_FINANCIAL_BLOCKED] Parse run ${parseRunId}: ${reason}`);
  }
}

async function rotateV1ReconcileSnapshot(snapshot: V1ReconcileSnapshot): Promise<void> {
  await pool.query(
    `UPDATE parse_runs
     SET billing_reconcile_checked_at = CURRENT_TIMESTAMP
     WHERE id = $1 AND status = $2
       AND session_id IS NOT DISTINCT FROM $3
       AND updated_at = $4`,
    [snapshot.id, snapshot.status, snapshot.session_id, snapshot.updated_at],
  );
}

export interface V1CanonicalParseResult {
  answer: string;
  publicationState: "certified" | "advisory";
  publicationId: string;
  publicationBodySha256: string;
}

export type V1ExactBillingReceipt = ApiBillingEvent & {
  reservationVerified?: boolean;
};

type TerminalParseStatus = "succeeded" | "failed" | "cancelled";

function isIrreversibleV1SessionStatus(status: string): boolean {
  return new Set([
    "completed",
    "completed_with_errors",
    "hardlocked",
    "hardlocked_reviewable",
    "knowledge_gap",
    "failed",
  ]).has(status);
}

export function buildV1CanonicalParseResult(
  delivery: CanonicalPublicDeliveryResult,
): V1CanonicalParseResult | null {
  if (delivery.kind !== "deliverable") return null;
  return {
    answer: delivery.body,
    publicationState: delivery.publicationState,
    publicationId: delivery.publicationId,
    publicationBodySha256: delivery.bodySha256,
  };
}

export function computeV1RequestFingerprint(input: {
  apiKeyId: number;
  tierId: number;
  normalizedInput: string;
  explicitModelOutput?: string;
  domain: string;
  constraints: unknown;
}): string {
  const explicitModelOutput = input.explicitModelOutput;
  const payload = JSON.stringify({
    version: "v1-request-fingerprint-v1",
    apiKeyId: input.apiKeyId,
    tierId: input.tierId,
    normalizedInput: input.normalizedInput,
    domain: input.domain,
    constraints: canonicalizeFingerprintValue(input.constraints),
    modelOutputPresent: explicitModelOutput !== undefined,
    modelOutputSha256: explicitModelOutput === undefined
      ? null
      : createHash("sha256").update(explicitModelOutput).digest("hex"),
  });
  return `v1:${createHash("sha256").update(payload).digest("hex")}`;
}

function canonicalizeFingerprintValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalizeFingerprintValue);
  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(source)
        .filter((key) => source[key] !== undefined)
        .sort()
        .map((key) => [key, canonicalizeFingerprintValue(source[key])]),
    );
  }
  return value;
}

export function exactV1BillingReceiptMatches(
  run: Pick<ParseRun, "id" | "orgId" | "tierId" | "creditsCost" | "requestFingerprintSha256">,
  receipt: V1ExactBillingReceipt | null,
  canonicalResult: V1CanonicalParseResult | null,
): boolean {
  return receipt !== null
    && canonicalResult !== null
    && receipt.settlementVersion === V1_BILLING_SETTLEMENT_VERSION
    && receipt.parseRunId === run.id
    && receipt.orgId === run.orgId
    && receipt.tierId === run.tierId
    && Number(receipt.creditsCharged) === Number(run.creditsCost)
    && receipt.publicationId === canonicalResult.publicationId
    && receipt.publicationBodySha256 === canonicalResult.publicationBodySha256
    && receipt.requestFingerprintSha256 === run.requestFingerprintSha256
    && /^v1:[0-9a-f]{64}$/.test(receipt.requestFingerprintSha256 ?? "")
    && Number(receipt.reservationLedgerId) > 0
    && receipt.reservationVerified === true;
}

export async function loadExactV1BillingReceipt(
  parseRunId: number,
): Promise<V1ExactBillingReceipt | null> {
  const result = await pool.query(
    `SELECT be.id,
       be.parse_run_id AS "parseRunId",
       be.org_id AS "orgId",
       be.credits_charged AS "creditsCharged",
       be.tier_id AS "tierId",
       be.settlement_version AS "settlementVersion",
       be.publication_id AS "publicationId",
       be.publication_body_sha256 AS "publicationBodySha256",
       be.request_fingerprint_sha256 AS "requestFingerprintSha256",
       be.reservation_ledger_id AS "reservationLedgerId",
       be.created_at AS "createdAt",
       (
         cl.id = be.reservation_ledger_id
         AND cl.parse_run_id = be.parse_run_id
         AND cl.org_id = be.org_id
         AND cl.type = 'reservation'
         AND cl.amount::numeric = -be.credits_charged::numeric
         AND NOT EXISTS (
           SELECT 1
           FROM credits_ledger reversal
           WHERE reversal.type = 'reservation_reversal'
             AND (
               reversal.parse_run_id = be.parse_run_id
               OR reversal.reverses_ledger_id = cl.id
             )
         )
       ) AS "reservationVerified"
     FROM billing_events be
     JOIN credits_ledger cl ON cl.id = be.reservation_ledger_id
     WHERE be.parse_run_id = $1
     LIMIT 1`,
    [parseRunId],
  );
  return (result.rows[0] as V1ExactBillingReceipt | undefined) ?? null;
}

async function resolveRunCanonicalResult(run: ParseRun): Promise<V1CanonicalParseResult | null> {
  if (!run.sessionId) return null;
  const [session, activePublication] = await Promise.all([
    storage.getSession(run.sessionId),
    storage.getActivePublicationRecord(run.sessionId),
  ]);
  if (!session) return null;
  return buildV1CanonicalParseResult(resolveCanonicalPublicDelivery(session, activePublication));
}

async function lockAndVerifyReservation(
  client: V1PoolClient,
  run: ParseRun,
): Promise<{ id: number; createdAt: Date }> {
  const reservationResult = await client.query<LockedReservationRow>(
    `SELECT id, org_id, amount, type, created_at
     FROM credits_ledger
     WHERE parse_run_id = $1 AND type = 'reservation'
     FOR UPDATE`,
    [run.id],
  );
  if (reservationResult.rows.length !== 1) {
    throw new Error(`[V1_RESERVATION_CARDINALITY] Parse run ${run.id}`);
  }
  const reservation = reservationResult.rows[0];
  if (
    Number(reservation.org_id) !== run.orgId
    || Number(reservation.amount) !== -Number(run.creditsCost)
  ) {
    throw new Error(`[V1_RESERVATION_MISMATCH] Parse run ${run.id}`);
  }
  const createdAt = new Date(reservation.created_at);
  if (!Number.isFinite(createdAt.getTime())) {
    throw new Error(`[V1_RESERVATION_TIMESTAMP_INVALID] Parse run ${run.id}`);
  }
  return { id: Number(reservation.id), createdAt };
}

async function lockAndVerifyCanonical(
  client: V1PoolClient,
  run: ParseRun,
  canonicalResult: V1CanonicalParseResult,
): Promise<void> {
  if (!run.sessionId) throw new Error(`[V1_CANONICAL_SESSION_MISSING] Parse run ${run.id}`);
  const result = await client.query<LockedCanonicalRow>(
    `SELECT s.id AS session_id,
       s.status,
       s.final_status,
       s.output_status,
       s.publication_state,
       s.publication_reason_code,
       s.terminal_decision_id,
       s.terminal_decision_body_sha256,
       s.terminal_committed_at,
       s.terminal_commit_source,
       pr.publication_id,
       pr.session_id AS publication_session_id,
       pr.rendered_body,
       pr.rendered_body_hash,
       pr.internal_body_hash,
       pr.publication_state AS record_publication_state
       ,encode(digest(convert_to(pr.rendered_body, 'UTF8'), 'sha256'), 'hex') AS computed_body_sha256
     FROM sessions s
     JOIN publication_records pr
       ON pr.session_id = s.id AND pr.is_active = TRUE
     WHERE s.id = $1
     FOR SHARE OF s, pr`,
    [run.sessionId],
  );
  if (result.rows.length !== 1) {
    throw new Error(`[V1_CANONICAL_RECORD_CARDINALITY] Parse run ${run.id}`);
  }
  const row = result.rows[0];
  const lockedDelivery = resolveCanonicalPublicDelivery(
    {
      id: Number(row.session_id),
      status: row.status,
      finalStatus: row.final_status,
      outputStatus: row.output_status,
      publicationState: row.publication_state,
      publicationReasonCode: row.publication_reason_code,
      terminalDecisionId: row.terminal_decision_id,
      terminalDecisionBodySha256: row.terminal_decision_body_sha256,
      terminalCommittedAt: row.terminal_committed_at,
      terminalCommitSource: row.terminal_commit_source,
    },
    {
      sessionId: Number(row.publication_session_id),
      publicationId: row.publication_id,
      renderedBody: row.rendered_body,
      renderedBodyHash: row.rendered_body_hash,
      internalBodyHash: row.internal_body_hash,
      publicationState: row.record_publication_state,
      isActive: true,
    },
  );
  if (
    lockedDelivery.kind !== "deliverable"
    || lockedDelivery.publicationId !== canonicalResult.publicationId
    || lockedDelivery.bodySha256 !== canonicalResult.publicationBodySha256
    || lockedDelivery.body !== canonicalResult.answer
    || lockedDelivery.publicationState !== canonicalResult.publicationState
    || row.computed_body_sha256 !== canonicalResult.publicationBodySha256
  ) {
    throw new Error(`[V1_CANONICAL_RECORD_DRIFT] Parse run ${run.id}`);
  }
}

function assertLockedRunAuthority(row: LockedParseRunAuthorityRow, run: ParseRun): void {
  if (
    Number(row.id) !== run.id
    || Number(row.org_id) !== run.orgId
    || Number(row.api_key_id) !== run.apiKeyId
    || Number(row.tier_id) !== run.tierId
    || Number(row.credits_cost) !== Number(run.creditsCost)
    || (row.session_id === null ? null : Number(row.session_id)) !== run.sessionId
    || row.request_fingerprint_sha256 !== run.requestFingerprintSha256
  ) {
    throw new Error(`[V1_PARSE_RUN_AUTHORITY_DRIFT] Parse run ${run.id}`);
  }
}

function isExactNonDeliveryTuple(row: {
  status: string | null;
  finalStatus: string | null;
  outputStatus: string | null;
  publicationState: string | null;
  terminalDecisionId: string | null;
  terminalDecisionBodySha256: string | null;
  terminalCommittedAt: Date | string | null;
  terminalCommitSource: string | null;
}): boolean {
  const hasReceipt =
    typeof row.terminalDecisionId === "string"
    && row.terminalDecisionId.trim().length > 0
    && row.terminalDecisionBodySha256 === EMPTY_PUBLIC_BODY_SHA256
    && row.terminalCommittedAt !== null
    && typeof row.terminalCommitSource === "string"
    && row.terminalCommitSource.trim().length > 0;
  if (!hasReceipt) return false;
  if (
    row.status === "failed"
    && row.finalStatus === "failed"
    && row.outputStatus === "failed"
    && row.publicationState === "failed"
  ) return true;
  if (
    row.status === "knowledge_gap"
    && row.finalStatus === "knowledge_gap"
    && row.outputStatus === "withheld"
    && row.publicationState === "withheld"
  ) return true;
  return (
    (row.status === "hardlocked" || row.status === "hardlocked_reviewable")
    && row.finalStatus === "hardlocked"
    && row.outputStatus === "hardlocked"
    && row.publicationState === "withheld"
  );
}

async function currentLinkedSessionDisposition(run: ParseRun): Promise<
  | { kind: "unlinked" }
  | { kind: "deliverable"; result: V1CanonicalParseResult }
  | { kind: "non_delivery" }
  | { kind: "unresolved" }
> {
  if (!run.sessionId) return { kind: "unlinked" };
  const [session, activePublication] = await Promise.all([
    storage.getSession(run.sessionId),
    storage.getActivePublicationRecord(run.sessionId),
  ]);
  if (!session) return { kind: "unresolved" };
  const result = buildV1CanonicalParseResult(
    resolveCanonicalPublicDelivery(session, activePublication),
  );
  if (result) return { kind: "deliverable", result };
  if (!activePublication && isExactNonDeliveryTuple(session)) {
    return { kind: "non_delivery" };
  }
  return { kind: "unresolved" };
}

async function ensureLinkedSessionNonDelivery(
  run: ParseRun,
  failureReason: string | undefined,
): Promise<{ kind: "non_delivery" } | { kind: "deliverable"; result: V1CanonicalParseResult }> {
  const initial = await currentLinkedSessionDisposition(run);
  if (initial.kind === "unlinked" || initial.kind === "non_delivery") {
    return { kind: "non_delivery" };
  }
  if (initial.kind === "deliverable") return initial;
  if (!run.sessionId) throw new Error(`[V1_LINKED_SESSION_MISSING] Parse run ${run.id}`);

  const receipt = await storage.persistNonDeliveryTerminalDecision({
    sessionId: run.sessionId,
    publicationState: "failed",
    terminalClass: "failed",
    failureReason: failureReason ?? "V1 parse run ended without a canonical deliverable.",
    publicationReasonCode: "RUNTIME_FAILURE",
    source: "v1_parse_run_non_delivery",
    standardError: failureReason ?? "V1 parse run ended without a canonical deliverable.",
  });
  if (isSuccessfulTerminalTruthWriteReceipt(receipt)) {
    const confirmed = await currentLinkedSessionDisposition(run);
    if (confirmed.kind === "non_delivery") return confirmed;
    if (confirmed.kind === "deliverable") return confirmed;
    throw new Error(`[V1_SESSION_CLOSURE_NOT_DURABLE] Parse run ${run.id}`);
  }

  // A concurrent positive publication can legitimately win the terminal CAS.
  // Re-read once and route that exact publication to success; never reverse it.
  const afterConflict = await currentLinkedSessionDisposition(run);
  if (afterConflict.kind === "deliverable") return afterConflict;
  if (afterConflict.kind === "non_delivery") return afterConflict;
  throw new Error(`[V1_SESSION_CLOSURE_CONFLICT] Parse run ${run.id}`);
}

async function lockAndVerifyNonDeliverySession(
  client: V1PoolClient,
  run: ParseRun,
): Promise<void> {
  if (!run.sessionId) return;
  const locked = await client.query<{
    status: string | null;
    final_status: string | null;
    output_status: string | null;
    publication_state: string | null;
    terminal_decision_id: string | null;
    terminal_decision_body_sha256: string | null;
    terminal_committed_at: Date | string | null;
    terminal_commit_source: string | null;
  } & Record<string, unknown>>(
    `SELECT status, final_status, output_status, publication_state,
        terminal_decision_id, terminal_decision_body_sha256,
        terminal_committed_at, terminal_commit_source
     FROM sessions WHERE id = $1 FOR UPDATE`,
    [run.sessionId],
  );
  const row = locked.rows[0];
  if (!row || !isExactNonDeliveryTuple({
    status: row.status,
    finalStatus: row.final_status,
    outputStatus: row.output_status,
    publicationState: row.publication_state,
    terminalDecisionId: row.terminal_decision_id,
    terminalDecisionBodySha256: row.terminal_decision_body_sha256,
    terminalCommittedAt: row.terminal_committed_at,
    terminalCommitSource: row.terminal_commit_source,
  })) {
    throw new Error(`[V1_LINKED_SESSION_NOT_NONDELIVERY] Parse run ${run.id}`);
  }
  const activePublication = await client.query(
    `SELECT id FROM publication_records
     WHERE session_id = $1 AND is_active = TRUE
     LIMIT 1 FOR SHARE`,
    [run.sessionId],
  );
  if (activePublication.rows.length !== 0) {
    throw new Error(`[V1_NONDELIVERY_HAS_ACTIVE_PUBLICATION] Parse run ${run.id}`);
  }
}

function assertReconcileSnapshot(
  row: LockedParseRunAuthorityRow,
  expected?: V1ReconcileSnapshot,
): void {
  if (!expected) return;
  if (
    row.status !== expected.status
    || (row.session_id === null ? null : Number(row.session_id)) !== expected.session_id
    || new Date(row.updated_at).getTime() !== new Date(expected.updated_at).getTime()
  ) {
    throw new Error(`[V1_RECONCILE_STALE_SNAPSHOT] Parse run ${row.id}`);
  }
}

async function commitSuccessfulRun(
  run: ParseRun,
  canonicalResult: V1CanonicalParseResult,
  expected?: V1ReconcileSnapshot,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const lockedResult = await client.query<LockedParseRunAuthorityRow>(
      `SELECT id, status, org_id, api_key_id, tier_id, credits_cost,
          session_id, request_fingerprint_sha256, updated_at
       FROM parse_runs WHERE id = $1 FOR UPDATE`,
      [run.id],
    );
    const lockedRow = lockedResult.rows[0];
    if (!lockedRow) throw new Error(`[V1_PARSE_RUN_MISSING] Parse run ${run.id}`);
    assertLockedRunAuthority(lockedRow, run);
    assertReconcileSnapshot(lockedRow, expected);
    const lockedStatus = lockedRow.status;
    if (lockedStatus === "succeeded" || lockedStatus === "failed" || lockedStatus === "cancelled") {
      await client.query("ROLLBACK");
      return;
    }

    const reservation = await lockAndVerifyReservation(client, run);
    const reversal = await client.query(
      `SELECT id FROM credits_ledger
       WHERE parse_run_id = $1 AND type = 'reservation_reversal'
       LIMIT 1 FOR UPDATE`,
      [run.id],
    );
    if (reversal.rows.length > 0) {
      throw new Error(`[V1_SUCCESS_AFTER_REVERSAL] Parse run ${run.id}`);
    }
    await lockAndVerifyCanonical(client, run, canonicalResult);

    const inserted = await client.query(
      `INSERT INTO billing_events (
         parse_run_id, org_id, credits_charged, tier_id,
         settlement_version, publication_id, publication_body_sha256,
         request_fingerprint_sha256, reservation_ledger_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (parse_run_id) DO NOTHING
       RETURNING id`,
      [
        run.id,
        run.orgId,
        run.creditsCost,
        run.tierId,
        V1_BILLING_SETTLEMENT_VERSION,
        canonicalResult.publicationId,
        canonicalResult.publicationBodySha256,
        run.requestFingerprintSha256,
        reservation.id,
      ],
    );
    if (inserted.rows.length !== 1) {
      throw new Error(`[V1_DUPLICATE_BILLING_RECEIPT] Parse run ${run.id}`);
    }

    const updated = await client.query(
      `UPDATE parse_runs
       SET status = 'succeeded', result = $2, error_message = NULL,
           completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND status IN ('pending', 'running')
       RETURNING id`,
      [run.id, canonicalResult],
    );
    if (updated.rows.length !== 1) {
      throw new Error(`[V1_SUCCESS_STATUS_CAS_FAILED] Parse run ${run.id}`);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function commitNonDeliveryRun(
  run: ParseRun,
  status: Exclude<TerminalParseStatus, "succeeded">,
  errorMessage?: string,
  expected?: V1ReconcileSnapshot,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const lockedResult = await client.query<LockedParseRunAuthorityRow>(
      `SELECT id, status, org_id, api_key_id, tier_id, credits_cost,
          session_id, request_fingerprint_sha256, updated_at
       FROM parse_runs WHERE id = $1 FOR UPDATE`,
      [run.id],
    );
    const lockedRow = lockedResult.rows[0];
    if (!lockedRow) throw new Error(`[V1_PARSE_RUN_MISSING] Parse run ${run.id}`);
    assertLockedRunAuthority(lockedRow, run);
    assertReconcileSnapshot(lockedRow, expected);
    const lockedStatus = lockedRow.status;
    if (lockedStatus === "succeeded" || lockedStatus === "failed" || lockedStatus === "cancelled") {
      await client.query("ROLLBACK");
      return;
    }
    // A linked session must be durably and canonically non-deliverable before
    // its reservation can be reversed. The row lock fences concurrent positive
    // publication while the refund and parse-run transition commit.
    await lockAndVerifyNonDeliverySession(client, run);
    const billed = await client.query(
      `SELECT id FROM billing_events WHERE parse_run_id = $1 LIMIT 1 FOR UPDATE`,
      [run.id],
    );
    if (billed.rows.length > 0) {
      throw new Error(`[V1_FAILURE_AFTER_BILLING] Parse run ${run.id}`);
    }

    const reservation = await lockAndVerifyReservation(client, run);
    const reversal = await client.query(
      `INSERT INTO credits_ledger (
         org_id, amount, type, description, parse_run_id, reverses_ledger_id
       ) VALUES ($1, $2, 'reservation_reversal', $3, $4, $5)
       ON CONFLICT (parse_run_id, type)
         WHERE parse_run_id IS NOT NULL AND type IN ('reservation', 'reservation_reversal')
       DO NOTHING
       RETURNING id`,
      [run.orgId, run.creditsCost, `Reversed reservation for ${status} parse run ${run.id}`, run.id, reservation.id],
    );
    if (reversal.rows.length !== 1) {
      throw new Error(`[V1_REVERSAL_RECEIPT_CONFLICT] Parse run ${run.id}`);
    }

    const orgLock = await client.query<LockedBillingOrgRow>(
      `SELECT id, monthly_credits_used, current_period_start
       FROM organizations WHERE id = $1 FOR UPDATE`,
      [run.orgId],
    );
    if (orgLock.rows.length !== 1) {
      throw new Error(`[V1_REVERSAL_ORG_MISSING] Parse run ${run.id}`);
    }
    const periodStartRaw = orgLock.rows[0].current_period_start;
    const periodStart = periodStartRaw === null || periodStartRaw === undefined
      ? null
      : new Date(periodStartRaw);
    if (periodStart && !Number.isFinite(periodStart.getTime())) {
      throw new Error(`[V1_ORG_PERIOD_TIMESTAMP_INVALID] Parse run ${run.id}`);
    }
    if (!periodStart || reservation.createdAt >= periodStart) {
      const orgUpdate = await client.query(
        `UPDATE organizations
         SET monthly_credits_used = monthly_credits_used - $1
         WHERE id = $2 AND monthly_credits_used >= $1
         RETURNING id`,
        [run.creditsCost, run.orgId],
      );
      if (orgUpdate.rows.length !== 1) {
        throw new Error(`[V1_REVERSAL_USAGE_DRIFT] Parse run ${run.id}`);
      }
    }

    const updated = await client.query(
      `UPDATE parse_runs
       SET status = $2, result = NULL, error_message = $3,
           completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND status IN ('pending', 'running')
       RETURNING id`,
      [run.id, status, errorMessage ?? null],
    );
    if (updated.rows.length !== 1) {
      throw new Error(`[V1_NONDELIVERY_STATUS_CAS_FAILED] Parse run ${run.id}`);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function quarantineLegacyParseRun(
  run: ParseRun,
  reason: string,
  expected?: V1ReconcileSnapshot,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query<LockedParseRunAuthorityRow>(
      `SELECT id, status, org_id, api_key_id, tier_id, credits_cost,
          session_id, request_fingerprint_sha256, updated_at
       FROM parse_runs WHERE id = $1 FOR UPDATE`,
      [run.id],
    );
    if (!locked.rows[0] || ["succeeded", "failed", "cancelled"].includes(locked.rows[0].status)) {
      await client.query("ROLLBACK");
      return;
    }
    assertLockedRunAuthority(locked.rows[0], run);
    assertReconcileSnapshot(locked.rows[0], expected);
    const updated = await client.query(
      `UPDATE parse_runs
       SET status = 'failed', result = NULL, error_message = $2,
           completed_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
       WHERE id = $1 AND status IN ('pending', 'running')`,
      [run.id, `MANUAL_BILLING_RECONCILIATION_REQUIRED: ${reason}`],
    );
    if (updated.rowCount !== 1) {
      throw new Error(`[V1_LEGACY_QUARANTINE_CAS_FAILED] Parse run ${run.id}`);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function finalizeV1ParseRun(
  parseRunId: number,
  requestedStatus: TerminalParseStatus,
  errorMessage?: string,
  options: { expected?: V1ReconcileSnapshot } = {},
): Promise<void> {
  const run = await storage.getParseRun(parseRunId);
  if (!run) return;
  if (run.status === "succeeded" || run.status === "failed" || run.status === "cancelled") return;

  const hasExactFingerprint = /^v1:[0-9a-f]{64}$/.test(run.requestFingerprintSha256 ?? "");
  if (!hasExactFingerprint) {
    await quarantineLegacyParseRun(run, "exact request fingerprint unavailable", options.expected);
    return;
  }

  // Exact canonical delivery dominates every caller-supplied status. In
  // particular, a retry of success settlement must never fall through to a
  // refund merely because its first billing transaction threw.
  const canonicalResult = await resolveRunCanonicalResult(run);
  if (canonicalResult) {
    await commitSuccessfulRun(run, canonicalResult, options.expected);
    return;
  }

  // A linked session must first commit an exact empty-body terminal receipt.
  // If a concurrent positive publication wins that CAS, settle success.
  const disposition = await ensureLinkedSessionNonDelivery(
    run,
    errorMessage ?? (
      requestedStatus === "succeeded"
        ? "Session completed without an exact active canonical publication."
        : undefined
    ),
  );
  if (disposition.kind === "deliverable") {
    await commitSuccessfulRun(run, disposition.result, options.expected);
    return;
  }

  if (requestedStatus === "succeeded") {
    await commitNonDeliveryRun(
      run,
      "failed",
      "Session completed without an exact active canonical publication.",
      options.expected,
    );
    return;
  }
  await commitNonDeliveryRun(run, requestedStatus, errorMessage, options.expected);
}

export async function reconcileStaleV1ParseRuns(options: {
  staleMinutes?: number;
  limit?: number;
  startupSafeOnly?: boolean;
} = {}): Promise<{ examined: number; settled: number; active: number; errors: number }> {
  const staleMinutes = options.staleMinutes ?? 10;
  const limit = options.limit ?? 100;
  // Kept in the API to make startup intent explicit. Both startup and interval
  // passes obey the same safety rule: absence of an inferred worker heartbeat
  // is never authority to refund a linked non-terminal session.
  void options.startupSafeOnly;
  const claim = await pool.connect();
  let snapshots: V1ReconcileSnapshot[] = [];
  try {
    await claim.query("BEGIN");
    const result = await claim.query<V1ReconcileSnapshot>(
      `SELECT id, status, session_id, updated_at
       FROM parse_runs
       WHERE status IN ('pending', 'running')
         AND updated_at <= CURRENT_TIMESTAMP - ($1::text || ' minutes')::interval
         AND (
           request_fingerprint_sha256 IS NULL
           OR request_fingerprint_sha256 !~ '^v1:[0-9a-f]{64}$'
           OR session_id IS NULL
           OR NOT EXISTS (SELECT 1 FROM sessions s WHERE s.id = parse_runs.session_id)
           OR EXISTS (
             SELECT 1 FROM publication_records pr
             WHERE pr.session_id = parse_runs.session_id AND pr.is_active = TRUE
           )
           OR EXISTS (
             SELECT 1 FROM sessions s
             WHERE s.id = parse_runs.session_id
               AND s.status IN (
                 'completed', 'completed_with_errors', 'hardlocked',
                 'hardlocked_reviewable', 'knowledge_gap', 'failed'
               )
           )
         )
       ORDER BY billing_reconcile_checked_at ASC NULLS FIRST, id
       LIMIT $2
       FOR UPDATE SKIP LOCKED`,
      [staleMinutes, limit],
    );
    snapshots = result.rows.map((row) => ({
      id: Number(row.id),
      status: row.status,
      session_id: row.session_id === null ? null : Number(row.session_id),
      updated_at: row.updated_at,
    }));
    await claim.query("COMMIT");
  } catch (error) {
    await claim.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    claim.release();
  }

  let settled = 0;
  let active = 0;
  let errors = 0;
  for (const snapshot of snapshots) {
    const id = snapshot.id;
    try {
      const run = await storage.getParseRun(id);
      if (!run || run.status === "succeeded" || run.status === "failed" || run.status === "cancelled") continue;
      if (!/^v1:[0-9a-f]{64}$/.test(run.requestFingerprintSha256 ?? "")) {
        await quarantineLegacyParseRun(run, "stale legacy run lacks exact request fingerprint", snapshot);
        settled += 1;
        continue;
      }
      if (!run.sessionId) {
        await finalizeV1ParseRun(id, "failed", "Stale parse run has no session to recover.", { expected: snapshot });
        settled += 1;
        continue;
      }
      const [session, publication] = await Promise.all([
        storage.getSession(run.sessionId),
        storage.getActivePublicationRecord(run.sessionId),
      ]);
      if (!session) {
        await finalizeV1ParseRun(id, "failed", "Stale parse run session is missing.", { expected: snapshot });
        settled += 1;
        continue;
      }
      const delivery = resolveCanonicalPublicDelivery(session, publication);
      if (delivery.kind === "deliverable") {
        await finalizeV1ParseRun(id, "succeeded", undefined, { expected: snapshot });
        settled += 1;
      } else if (session.status === "interrupted" || session.status === "awaiting_clarification") {
        // Both states have an explicit recovery/resume owner outside billing.
        // They are not irreversible non-delivery outcomes.
        await rotateV1ReconcileSnapshot(snapshot);
        active += 1;
      } else if (isIrreversibleV1SessionStatus(session.status)) {
        await finalizeV1ParseRun(id, "failed", "Session reached a non-delivery terminal outcome.", { expected: snapshot });
        settled += 1;
      } else {
        // Linked non-terminal and recoverable sessions remain reserved. Billing
        // does not own execution liveness and therefore cannot infer a refund
        // from an absent/stale heartbeat. Session recovery or an exact terminal
        // receipt must decide the outcome first.
        await rotateV1ReconcileSnapshot(snapshot);
        active += 1;
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("[V1_RECONCILE_STALE_SNAPSHOT]")) {
        active += 1;
      } else {
        errors += 1;
        console.error(`[V1-RECONCILE] Failed to reconcile parse run ${id}:`, error);
        // Rotate a persistent actionable poison row behind unseen candidates
        // without mutating updated_at (which is part of the settlement fence).
        await rotateV1ReconcileSnapshot(snapshot).catch((rotationError) => {
          console.error(`[V1-RECONCILE] Failed to rotate parse run ${id}:`, rotationError);
        });
      }
    }
  }
  return { examined: snapshots.length, settled, active, errors };
}

type LegacyV1RepairDisposition = "repaired" | "already_clear" | "skipped";

export interface LegacyV1CandidateProfile extends Record<string, unknown> {
  id: number;
  status: TerminalParseStatus;
  org_exists: boolean;
  current_period_start: Date | string | null;
  reservation_count: number;
  bound_reservation_count: number;
  reservation_created_at: Date | string | null;
  billing_count: number;
  exact_legacy_billing_count: number;
  linked_ledger_count: number;
  raw_release_count: number;
  linked_release_count: number;
  reversal_count: number;
  duplicate_correction_count: number;
  usage_correction_count: number;
  related_disposition_count: number;
}

export function legacyV1CandidateProfileIsClear(profile: LegacyV1CandidateProfile): boolean {
  const reservationCount = Number(profile.reservation_count);
  const boundReservationCount = Number(profile.bound_reservation_count);
  const billingCount = Number(profile.billing_count);
  const exactBillingCount = Number(profile.exact_legacy_billing_count);
  const linkedLedgerCount = Number(profile.linked_ledger_count);
  const rawReleaseCount = Number(profile.raw_release_count);
  const linkedReleaseCount = Number(profile.linked_release_count);
  const reversalCount = Number(profile.reversal_count);
  const duplicateCorrectionCount = Number(profile.duplicate_correction_count);
  const usageCorrectionCount = Number(profile.usage_correction_count);
  const relatedDispositionCount = Number(profile.related_disposition_count);
  const recognizedLinkedCount = boundReservationCount
    + linkedReleaseCount
    + reversalCount
    + duplicateCorrectionCount
    + usageCorrectionCount;
  if (
    profile.org_exists !== true
    || reservationCount !== 1
    || linkedLedgerCount !== recognizedLinkedCount
  ) return false;
  if (profile.status === "succeeded") {
    return billingCount === 1
      && exactBillingCount === 1
      && relatedDispositionCount === 0;
  }
  if (billingCount !== 0) return false;
  if (
    reversalCount === 1
    && rawReleaseCount === 0
    && linkedReleaseCount === 0
    && duplicateCorrectionCount === 0
    && usageCorrectionCount === 0
    && relatedDispositionCount === 1
  ) return true;
  if (
    reversalCount === 0
    && rawReleaseCount === 1
    && linkedReleaseCount === 0
    && duplicateCorrectionCount === 0
    && usageCorrectionCount === 0
    && relatedDispositionCount === 1
  ) return true;
  if (
    reversalCount === 0
    && rawReleaseCount === 0
    && linkedReleaseCount === 1
    && duplicateCorrectionCount === 0
  ) {
    const reservationCreatedAt = profile.reservation_created_at === null
      ? Number.NaN
      : new Date(profile.reservation_created_at).getTime();
    const periodStart = profile.current_period_start === null
      ? Number.NaN
      : new Date(profile.current_period_start).getTime();
    const outsideCurrentPeriod = Number.isFinite(reservationCreatedAt)
      && Number.isFinite(periodStart)
      && reservationCreatedAt < periodStart;
    return (
      outsideCurrentPeriod
      && usageCorrectionCount === 0
      && relatedDispositionCount === 1
    ) || (
      usageCorrectionCount === 1
      && relatedDispositionCount === 2
    );
  }
  return reversalCount === 0
    && rawReleaseCount === 1
    && linkedReleaseCount === 1
    && duplicateCorrectionCount === 1
    && usageCorrectionCount === 0
    && relatedDispositionCount === 3;
}

function legacyV1ReservationDescription(run: LockedLegacyV1RunRow): string {
  return `Reserved for parse run (idempotency: ${run.idempotency_key})`;
}

function legacyV1RawReleaseDescription(run: LockedLegacyV1RunRow): string {
  return `Released for ${run.status} parse run ${run.id}`;
}

function legacyV1LinkedReleaseDescription(run: LockedLegacyV1RunRow): string {
  return `Released credits for ${run.status} parse run ${run.id}`;
}

function legacyV1ReversalDescription(run: LockedLegacyV1RunRow, status: "failed" | "cancelled"): string {
  return `Reversed legacy reservation for ${status} parse run ${run.id}`;
}

function legacyV1DuplicateCorrectionDescription(run: LockedLegacyV1RunRow): string {
  return `Corrected duplicate legacy release for ${run.status} parse run ${run.id}`;
}

function legacyV1UsageCorrectionDescription(run: LockedLegacyV1RunRow): string {
  return `Corrected legacy release monthly usage for ${run.status} parse run ${run.id}`;
}

function isExactLegacyBillingReceipt(
  row: LockedLegacyBillingRow,
  run: LockedLegacyV1RunRow,
): boolean {
  return Number(row.parse_run_id) === Number(run.id)
    && Number(row.org_id) === Number(run.org_id)
    && Number(row.tier_id) === Number(run.tier_id)
    && Number(row.credits_charged) === Number(run.credits_cost)
    && row.settlement_version === "legacy-v1"
    && row.publication_id === null
    && row.publication_body_sha256 === null
    && row.request_fingerprint_sha256 === null
    && row.reservation_ledger_id === null;
}

function isExactLegacyReversal(
  row: LockedLegacyLedgerRow,
  run: LockedLegacyV1RunRow,
  reservationId: number,
): boolean {
  return row.type === "reservation_reversal"
    && Number(row.parse_run_id) === Number(run.id)
    && Number(row.reverses_ledger_id) === reservationId
    && Number(row.org_id) === Number(run.org_id)
    && Number(row.amount) === Number(run.credits_cost)
    && (
      row.description === legacyV1ReversalDescription(run, "failed")
      || row.description === legacyV1ReversalDescription(run, "cancelled")
      || row.description === `Reversed reservation for failed parse run ${run.id}`
      || row.description === `Reversed reservation for cancelled parse run ${run.id}`
    );
}

async function assertLegacySucceededSessionIsDurableNonDelivery(
  client: V1PoolClient,
  run: LockedLegacyV1RunRow,
): Promise<void> {
  if (run.session_id === null) {
    throw new LegacyV1FinancialDispositionBlockedError(run.id, "succeeded run has no linked session");
  }
  const sessionResult = await client.query<{
    status: string | null;
    final_status: string | null;
    output_status: string | null;
    publication_state: string | null;
    terminal_decision_id: string | null;
    terminal_decision_body_sha256: string | null;
    terminal_committed_at: Date | string | null;
    terminal_commit_source: string | null;
  } & Record<string, unknown>>(
    `SELECT status, final_status, output_status, publication_state,
        terminal_decision_id, terminal_decision_body_sha256,
        terminal_committed_at, terminal_commit_source
     FROM sessions WHERE id = $1 FOR UPDATE`,
    [run.session_id],
  );
  const session = sessionResult.rows[0];
  if (!session) {
    throw new LegacyV1FinancialDispositionBlockedError(run.id, "linked session is missing");
  }
  const activePublication = await client.query(
    `SELECT id FROM publication_records
     WHERE session_id = $1 AND is_active = TRUE
     LIMIT 1 FOR SHARE`,
    [run.session_id],
  );
  if (activePublication.rows.length > 0) {
    throw new LegacyV1FinancialDispositionBlockedError(run.id, "linked session has an active publication");
  }
  if (!isExactNonDeliveryTuple({
    status: session.status,
    finalStatus: session.final_status,
    outputStatus: session.output_status,
    publicationState: session.publication_state,
    terminalDecisionId: session.terminal_decision_id,
    terminalDecisionBodySha256: session.terminal_decision_body_sha256,
    terminalCommittedAt: session.terminal_committed_at,
    terminalCommitSource: session.terminal_commit_source,
  })) {
    throw new LegacyV1FinancialDispositionBlockedError(
      run.id,
      "linked session is deliverable, recoverable, or lacks a durable non-delivery receipt",
    );
  }
}

async function restoreLegacyMonthlyUsageForReservation(
  client: V1PoolClient,
  run: LockedLegacyV1RunRow,
  reservation: LockedLegacyLedgerRow,
): Promise<boolean> {
  const orgResult = await client.query<LockedBillingOrgRow>(
    `SELECT id, monthly_credits_used, current_period_start
     FROM organizations WHERE id = $1 FOR UPDATE`,
    [run.org_id],
  );
  const org = orgResult.rows[0];
  if (!org) {
    throw new LegacyV1FinancialDispositionBlockedError(run.id, "billing organization is missing");
  }
  const reservationCreatedAt = new Date(reservation.created_at);
  const periodStart = org.current_period_start === null
    ? null
    : new Date(org.current_period_start);
  if (
    !Number.isFinite(reservationCreatedAt.getTime())
    || (periodStart !== null && !Number.isFinite(periodStart.getTime()))
  ) {
    throw new LegacyV1FinancialDispositionBlockedError(run.id, "billing period timestamp is invalid");
  }
  if (periodStart === null || reservationCreatedAt >= periodStart) {
    const restored = await client.query(
      `UPDATE organizations
       SET monthly_credits_used = monthly_credits_used - $1
       WHERE id = $2 AND monthly_credits_used >= $1
       RETURNING id`,
      [run.credits_cost, run.org_id],
    );
    if (restored.rows.length !== 1) {
      throw new LegacyV1FinancialDispositionBlockedError(run.id, "monthly usage restoration would underflow");
    }
    return true;
  }
  return false;
}

async function insertLegacyReservationReversal(
  client: V1PoolClient,
  run: LockedLegacyV1RunRow,
  reservation: LockedLegacyLedgerRow,
  status: "failed" | "cancelled",
): Promise<void> {
  const inserted = await client.query(
    `INSERT INTO credits_ledger (
       org_id, amount, type, description, parse_run_id, reverses_ledger_id
     ) VALUES ($1, $2, 'reservation_reversal', $3, $4, $5)
     RETURNING id`,
    [
      run.org_id,
      run.credits_cost,
      legacyV1ReversalDescription(run, status),
      run.id,
      reservation.id,
    ],
  );
  if (inserted.rows.length !== 1) {
    throw new LegacyV1FinancialDispositionBlockedError(run.id, "reversal insert did not return a receipt");
  }
  await restoreLegacyMonthlyUsageForReservation(client, run, reservation);
}

async function reconcileOneLegacyV1FinancialDisposition(
  parseRunId: number,
  cutoffDate: Date,
): Promise<LegacyV1RepairDisposition> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const runResult = await client.query<LockedLegacyV1RunRow>(
      `SELECT id, status, org_id, tier_id, credits_cost, session_id,
          idempotency_key, request_fingerprint_sha256, created_at
       FROM parse_runs WHERE id = $1 FOR UPDATE`,
      [parseRunId],
    );
    const run = runResult.rows[0];
    if (
      !run
      || run.request_fingerprint_sha256 !== null
      || !(["succeeded", "failed", "cancelled"] as string[]).includes(run.status)
      || new Date(run.created_at) >= cutoffDate
    ) {
      await client.query("ROLLBACK");
      return "skipped";
    }
    if (!Number.isFinite(new Date(run.created_at).getTime())) {
      throw new LegacyV1FinancialDispositionBlockedError(run.id, "parse-run timestamp is invalid");
    }

    const reservationResult = await client.query<LockedLegacyLedgerRow>(
      `SELECT id, org_id, amount, type, description, parse_run_id,
          reverses_ledger_id, created_at
       FROM credits_ledger
       WHERE (parse_run_id IS NULL OR parse_run_id = $1)
         AND org_id = $2
         AND amount::numeric = -$3::numeric
         AND type = 'reservation'
         AND description = $4
         AND created_at = (
           SELECT exact_run.created_at
           FROM parse_runs exact_run
           WHERE exact_run.id = $1
         )
       FOR UPDATE`,
      [run.id, run.org_id, run.credits_cost, legacyV1ReservationDescription(run)],
    );
    if (reservationResult.rows.length !== 1) {
      throw new LegacyV1FinancialDispositionBlockedError(
        run.id,
        `expected exactly one original reservation, found ${reservationResult.rows.length}`,
      );
    }
    const reservation = reservationResult.rows[0];

    const billingResult = await client.query<LockedLegacyBillingRow>(
      `SELECT id, parse_run_id, org_id, credits_charged, tier_id,
          settlement_version, publication_id, publication_body_sha256,
          request_fingerprint_sha256, reservation_ledger_id
       FROM billing_events WHERE parse_run_id = $1 FOR UPDATE`,
      [run.id],
    );
    const rawDescription = legacyV1RawReleaseDescription(run);
    const linkedDescription = legacyV1LinkedReleaseDescription(run);
    const ledgerResult = await client.query<LockedLegacyLedgerRow>(
      `SELECT id, org_id, amount, type, description, parse_run_id,
          reverses_ledger_id, created_at
       FROM credits_ledger
       WHERE parse_run_id = $1
          OR reverses_ledger_id = $2
          OR (org_id = $3 AND type = 'release' AND description IN ($4, $5))
       FOR UPDATE`,
      [run.id, reservation.id, run.org_id, rawDescription, linkedDescription],
    );

    const exactReversals = ledgerResult.rows.filter((row) =>
      isExactLegacyReversal(row, run, Number(reservation.id))
    );
    const rawReleases = ledgerResult.rows.filter((row) =>
      row.type === "release"
      && row.parse_run_id === null
      && Number(row.org_id) === Number(run.org_id)
      && Number(row.amount) === Number(run.credits_cost)
      && row.description === rawDescription
      && row.reverses_ledger_id === null
    );
    const linkedReleases = ledgerResult.rows.filter((row) =>
      row.type === "release"
      && Number(row.parse_run_id) === Number(run.id)
      && Number(row.org_id) === Number(run.org_id)
      && Number(row.amount) === Number(run.credits_cost)
      && row.description === linkedDescription
      && row.reverses_ledger_id === null
    );
    const corrections = ledgerResult.rows.filter((row) =>
      row.type === LEGACY_V1_DUPLICATE_RELEASE_CORRECTION_TYPE
      && Number(row.parse_run_id) === Number(run.id)
      && Number(row.org_id) === Number(run.org_id)
      && Number(row.amount) === -Number(run.credits_cost)
      && row.description === legacyV1DuplicateCorrectionDescription(run)
      && row.reverses_ledger_id === null
    );
    const usageCorrections = ledgerResult.rows.filter((row) =>
      row.type === LEGACY_V1_USAGE_CORRECTION_TYPE
      && Number(row.parse_run_id) === Number(run.id)
      && Number(row.org_id) === Number(run.org_id)
      && Number(row.amount) === 0
      && row.description === legacyV1UsageCorrectionDescription(run)
      && row.reverses_ledger_id === null
    );
    const recognizedIds = new Set<number>([
      Number(reservation.id),
      ...exactReversals.map((row) => Number(row.id)),
      ...rawReleases.map((row) => Number(row.id)),
      ...linkedReleases.map((row) => Number(row.id)),
      ...corrections.map((row) => Number(row.id)),
      ...usageCorrections.map((row) => Number(row.id)),
    ]);
    const unrecognized = ledgerResult.rows.filter((row) => !recognizedIds.has(Number(row.id)));
    if (unrecognized.length > 0) {
      throw new LegacyV1FinancialDispositionBlockedError(run.id, "ambiguous ledger rows are linked to the run");
    }
    if (
      exactReversals.length > 1
      || rawReleases.length > 1
      || linkedReleases.length > 1
      || corrections.length > 1
      || usageCorrections.length > 1
    ) {
      throw new LegacyV1FinancialDispositionBlockedError(run.id, "duplicate disposition receipts are ambiguous");
    }

    let mutated = false;
    if (billingResult.rows.length > 0) {
      if (
        run.status !== "succeeded"
        || billingResult.rows.length !== 1
        || !isExactLegacyBillingReceipt(billingResult.rows[0], run)
        || exactReversals.length > 0
        || rawReleases.length > 0
        || linkedReleases.length > 0
        || corrections.length > 0
        || usageCorrections.length > 0
      ) {
        throw new LegacyV1FinancialDispositionBlockedError(run.id, "billing receipt conflicts with terminal disposition");
      }
      // A matching legacy-v1 billing event is the historical success receipt.
      // Keep the original reservation immutable; the gate recognizes its exact
      // transaction-stable unbound evidence.
      await client.query("ROLLBACK");
      return "already_clear";
    }

    if (run.status === "succeeded") {
      if (
        exactReversals.length > 0
        || rawReleases.length > 0
        || linkedReleases.length > 0
        || corrections.length > 0
        || usageCorrections.length > 0
      ) {
        throw new LegacyV1FinancialDispositionBlockedError(run.id, "succeeded run has conflicting release evidence");
      }
      await assertLegacySucceededSessionIsDurableNonDelivery(client, run);
      await insertLegacyReservationReversal(client, run, reservation, "failed");
      const demoted = await client.query(
        `UPDATE parse_runs
         SET status = 'failed', result = NULL,
             error_message = 'LEGACY_V1_NONDELIVERY_RECONCILED',
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $1
           AND status = 'succeeded'
           AND request_fingerprint_sha256 IS NULL
         RETURNING id`,
        [run.id],
      );
      if (demoted.rows.length !== 1) {
        throw new LegacyV1FinancialDispositionBlockedError(run.id, "succeeded-to-failed demotion CAS failed");
      }
      await client.query("COMMIT");
      return "repaired";
    }

    if (exactReversals.length === 1) {
      if (
        rawReleases.length > 0
        || linkedReleases.length > 0
        || corrections.length > 0
        || usageCorrections.length > 0
      ) {
        throw new LegacyV1FinancialDispositionBlockedError(run.id, "reversal conflicts with legacy release evidence");
      }
      await client.query("ROLLBACK");
      return "already_clear";
    }

    if (rawReleases.length === 1 || linkedReleases.length === 1) {
      const hasDuplicateReleasePair = rawReleases.length === 1 && linkedReleases.length === 1;
      if (hasDuplicateReleasePair) {
        if (usageCorrections.length > 0) {
          throw new LegacyV1FinancialDispositionBlockedError(
            run.id,
            "duplicate-release pair conflicts with a usage-only correction",
          );
        }
        if (corrections.length === 0) {
          const correction = await client.query(
            `INSERT INTO credits_ledger (
               org_id, amount, type, description, parse_run_id
             ) VALUES ($1, -$2::numeric, $3, $4, $5)
             RETURNING id`,
            [
              run.org_id,
              run.credits_cost,
              LEGACY_V1_DUPLICATE_RELEASE_CORRECTION_TYPE,
              legacyV1DuplicateCorrectionDescription(run),
              run.id,
            ],
          );
          if (correction.rows.length !== 1) {
            throw new LegacyV1FinancialDispositionBlockedError(run.id, "duplicate-release correction insert failed");
          }
          mutated = true;
        }
      } else if (rawReleases.length === 1) {
        if (corrections.length > 0 || usageCorrections.length > 0) {
          throw new LegacyV1FinancialDispositionBlockedError(
            run.id,
            "raw release conflicts with a correction receipt",
          );
        }
      } else {
        if (corrections.length > 0) {
          throw new LegacyV1FinancialDispositionBlockedError(
            run.id,
            "duplicate correction exists without the exact duplicate-release pair",
          );
        }
        if (usageCorrections.length === 0) {
          const usageRestored = await restoreLegacyMonthlyUsageForReservation(client, run, reservation);
          if (usageRestored) {
            const usageCorrection = await client.query(
              `INSERT INTO credits_ledger (
                 org_id, amount, type, description, parse_run_id
               ) VALUES ($1, 0, $2, $3, $4)
               RETURNING id`,
              [
                run.org_id,
                LEGACY_V1_USAGE_CORRECTION_TYPE,
                legacyV1UsageCorrectionDescription(run),
                run.id,
              ],
            );
            if (usageCorrection.rows.length !== 1) {
              throw new LegacyV1FinancialDispositionBlockedError(run.id, "usage-correction receipt insert failed");
            }
            mutated = true;
          }
        }
      }
      // One exact historical release offsets the one exact reservation and is
      // already net-zero. The duplicate pair is repaired append-only with one
      // negative correction; monthly usage is deliberately untouched because
      // the historical path decremented it only once.
      if (mutated) await client.query("COMMIT");
      else await client.query("ROLLBACK");
      return mutated ? "repaired" : "already_clear";
    }

    if (corrections.length > 0 || usageCorrections.length > 0) {
      throw new LegacyV1FinancialDispositionBlockedError(run.id, "correction exists without legacy release evidence");
    }
    await insertLegacyReservationReversal(client, run, reservation, run.status);
    await client.query("COMMIT");
    return "repaired";
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Reconciles only pre-cutover, NULL-fingerprint V1 rows whose original
 * reservation is still unbound. Every mutation is fenced by the parse-run row
 * lock and commits with its evidence receipt; ambiguous or recoverable rows are
 * rolled back without mutation.
 */
export async function reconcileLegacyV1FinancialDispositions(options: {
  cutoffDate?: Date;
  limit?: number;
  forceScan?: boolean;
} = {}): Promise<LegacyV1FinancialReconcileResult> {
  if (legacyV1FinancialReconciliationCompleted && options.forceScan !== true) {
    return { examined: 0, repaired: 0, alreadyClear: 0, blocked: 0, errors: 0 };
  }
  const cutoffDate = options.cutoffDate
    ? new Date(options.cutoffDate)
    : new Date(LEGACY_V1_EXACT_BILLING_CUTOVER_ISO);
  if (!Number.isFinite(cutoffDate.getTime())) {
    throw new Error("[V1_LEGACY_FINANCIAL_CUTOFF_INVALID]");
  }
  const limit = Math.max(1, Math.min(options.limit ?? 10_000, 100_000));
  const candidateProfiles = await pool.query<LegacyV1CandidateProfile>(
    `SELECT pr.id,
       pr.status,
       (legacy_org.id IS NOT NULL) AS org_exists,
       legacy_org.current_period_start,
       legacy_reservation.reservation_count,
       legacy_reservation.bound_reservation_count,
       legacy_reservation.reservation_created_at,
       legacy_billing.billing_count,
       legacy_billing.exact_legacy_billing_count,
       legacy_linked_ledger.linked_ledger_count,
       legacy_disposition.raw_release_count,
       legacy_disposition.linked_release_count,
       legacy_disposition.reversal_count,
       legacy_disposition.duplicate_correction_count,
       legacy_disposition.usage_correction_count,
       legacy_disposition.related_disposition_count
     FROM parse_runs pr
     LEFT JOIN organizations legacy_org ON legacy_org.id = pr.org_id
     LEFT JOIN LATERAL (
       SELECT
         count(*)::int AS reservation_count,
         count(*) FILTER (WHERE reservation.parse_run_id = pr.id)::int
           AS bound_reservation_count,
         min(reservation.id)::int AS reservation_id,
         min(reservation.created_at) AS reservation_created_at
       FROM credits_ledger reservation
       WHERE (reservation.parse_run_id IS NULL OR reservation.parse_run_id = pr.id)
         AND reservation.org_id = pr.org_id
         AND reservation.type = 'reservation'
         AND reservation.amount::numeric = -pr.credits_cost::numeric
         AND reservation.description =
           'Reserved for parse run (idempotency: ' || pr.idempotency_key || ')'
         AND reservation.created_at = pr.created_at
     ) legacy_reservation ON TRUE
     LEFT JOIN LATERAL (
       SELECT
         count(*)::int AS billing_count,
         count(*) FILTER (WHERE
           be.org_id = pr.org_id
           AND be.tier_id = pr.tier_id
           AND be.credits_charged::numeric = pr.credits_cost::numeric
           AND be.settlement_version = 'legacy-v1'
           AND be.publication_id IS NULL
           AND be.publication_body_sha256 IS NULL
           AND be.request_fingerprint_sha256 IS NULL
           AND be.reservation_ledger_id IS NULL
         )::int AS exact_legacy_billing_count
       FROM billing_events be
       WHERE be.parse_run_id = pr.id
     ) legacy_billing ON TRUE
     LEFT JOIN LATERAL (
       SELECT count(*)::int AS linked_ledger_count
       FROM credits_ledger linked_ledger
       WHERE linked_ledger.parse_run_id = pr.id
     ) legacy_linked_ledger ON TRUE
     LEFT JOIN LATERAL (
       SELECT
         count(*) FILTER (WHERE
           ledger.type = 'release'
           AND ledger.parse_run_id IS NULL
           AND ledger.org_id = pr.org_id
           AND ledger.amount::numeric = pr.credits_cost::numeric
           AND ledger.description =
             'Released for ' || pr.status || ' parse run ' || pr.id::text
           AND ledger.reverses_ledger_id IS NULL
         )::int AS raw_release_count,
         count(*) FILTER (WHERE
           ledger.type = 'release'
           AND ledger.parse_run_id = pr.id
           AND ledger.org_id = pr.org_id
           AND ledger.amount::numeric = pr.credits_cost::numeric
           AND ledger.description =
             'Released credits for ' || pr.status || ' parse run ' || pr.id::text
           AND ledger.reverses_ledger_id IS NULL
         )::int AS linked_release_count,
         count(*) FILTER (WHERE
           ledger.type = 'reservation_reversal'
           AND ledger.parse_run_id = pr.id
           AND ledger.reverses_ledger_id = legacy_reservation.reservation_id
           AND ledger.org_id = pr.org_id
           AND ledger.amount::numeric = pr.credits_cost::numeric
           AND ledger.description IN (
             'Reversed legacy reservation for ' || pr.status || ' parse run ' || pr.id::text,
             'Reversed reservation for ' || pr.status || ' parse run ' || pr.id::text
           )
         )::int AS reversal_count,
         count(*) FILTER (WHERE
           ledger.type = 'legacy_release_duplicate_correction'
           AND ledger.parse_run_id = pr.id
           AND ledger.org_id = pr.org_id
           AND ledger.amount::numeric = -pr.credits_cost::numeric
           AND ledger.description =
             'Corrected duplicate legacy release for ' || pr.status || ' parse run ' || pr.id::text
           AND ledger.reverses_ledger_id IS NULL
         )::int AS duplicate_correction_count,
         count(*) FILTER (WHERE
           ledger.type = 'legacy_release_usage_correction'
           AND ledger.parse_run_id = pr.id
           AND ledger.org_id = pr.org_id
           AND ledger.amount::numeric = 0
           AND ledger.description =
             'Corrected legacy release monthly usage for ' || pr.status || ' parse run ' || pr.id::text
           AND ledger.reverses_ledger_id IS NULL
         )::int AS usage_correction_count,
         count(*)::int AS related_disposition_count
       FROM credits_ledger ledger
       WHERE (
           ledger.type = 'release'
           AND (
             ledger.parse_run_id = pr.id
             OR (
               ledger.org_id = pr.org_id
               AND ledger.description IN (
                 'Released for ' || pr.status || ' parse run ' || pr.id::text,
                 'Released credits for ' || pr.status || ' parse run ' || pr.id::text
               )
             )
           )
         )
         OR (
           ledger.type = 'reservation_reversal'
           AND (
             ledger.parse_run_id = pr.id
             OR ledger.reverses_ledger_id = legacy_reservation.reservation_id
           )
         )
         OR (
           ledger.type IN (
             'legacy_release_duplicate_correction',
             'legacy_release_usage_correction'
           )
           AND ledger.parse_run_id = pr.id
         )
     ) legacy_disposition ON TRUE
     WHERE pr.request_fingerprint_sha256 IS NULL
       AND pr.created_at < $1
       AND pr.status IN ('succeeded', 'failed', 'cancelled')
     ORDER BY pr.id
     LIMIT $2`,
    [cutoffDate, limit + 1],
  );
  if (candidateProfiles.rows.length > limit) {
    throw new Error(
      `[V1_LEGACY_FINANCIAL_LIMIT_EXCEEDED] More than ${limit} candidate rows require one startup pass`,
    );
  }

  const candidates = candidateProfiles.rows.filter(
    (profile) => !legacyV1CandidateProfileIsClear(profile),
  );

  const result: LegacyV1FinancialReconcileResult = {
    examined: candidateProfiles.rows.length,
    repaired: 0,
    alreadyClear: candidateProfiles.rows.length - candidates.length,
    blocked: 0,
    errors: 0,
  };
  for (const candidate of candidates) {
    try {
      const disposition = await reconcileOneLegacyV1FinancialDisposition(
        Number(candidate.id),
        cutoffDate,
      );
      if (disposition === "repaired") result.repaired += 1;
      else if (disposition === "already_clear") result.alreadyClear += 1;
    } catch (error) {
      if (error instanceof LegacyV1FinancialDispositionBlockedError) {
        result.blocked += 1;
        console.error(error.message);
      } else {
        result.errors += 1;
        console.error(
          `[V1-LEGACY-FINANCIAL] Failed to reconcile parse run ${candidate.id}:`,
          error,
        );
      }
    }
  }
  if (result.blocked === 0 && result.errors === 0) {
    // Current V1 creation always writes an exact fingerprint, so the historical
    // pre-cutover set is immutable after a successful startup pass. Duplicate
    // in-process invocations remain safe no-ops.
    legacyV1FinancialReconciliationCompleted = true;
  }
  return result;
}
