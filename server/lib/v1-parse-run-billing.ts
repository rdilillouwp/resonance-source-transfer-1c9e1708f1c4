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
