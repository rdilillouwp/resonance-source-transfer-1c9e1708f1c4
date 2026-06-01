/**
 * Task #1202 Phase A — anti-abuse validation bypass lane.
 *
 * The persona-stress validation harness runs from a small set of operator
 * egress IPs that quickly trip the per-IP throttle on `/api/public/run` and
 * `/api/public/invite/redeem`. To let an operator validate production
 * end-to-end without disabling those throttles for everyone, the harness
 * sends an HMAC-signed `X-Validation-Bypass` header on each request.
 *
 * This module is the SOLE source of truth for verifying that header. The
 * server consults it at the run-side ban gate AND the redeem-side rate
 * limit. On a successful verification the gate is skipped (no
 * `recordIpOffense`, no 429/403); the request still flows through the
 * normal user-mode session creation path with NO admin promotion. Bypass
 * use is audit-logged via `console.info` in the caller.
 *
 * Security invariants:
 *   - When the env var `VALIDATION_BYPASS_SECRET` is unset OR empty,
 *     `verifyValidationBypass` ALWAYS returns `{ ok: false }`. This makes
 *     the bypass surface OFF by default in every environment that has not
 *     explicitly opted in.
 *   - The HMAC payload is `${clientIp}:${utcDay}` (UTC day = `YYYY-MM-DD`).
 *     A token therefore only works for the exact IP it was minted for, and
 *     only on the calendar UTC day it was minted on. There is no other TTL
 *     mechanism — wrong IP or wrong day → `ok: false`.
 *   - String comparison uses `crypto.timingSafeEqual` to avoid timing-side
 *     channel leaks of the secret-derived MAC.
 *   - The `tokenId` returned on success is the first 8 chars of the
 *     submitted token (NOT the secret) — used solely for audit-log
 *     correlation. Never log the full token.
 *
 * Operational rotation: a single env-var change (set/unset
 * `VALIDATION_BYPASS_SECRET` in the production secret store) is enough
 * to enable, rotate, or completely revoke the bypass surface.
 */
import { createHmac, timingSafeEqual } from "crypto";

export interface ValidationBypassResult {
  ok: boolean;
  /**
   * First 8 chars of the SUBMITTED token (never the secret) for audit-log
   * correlation. `null` whenever `ok=false`.
   */
  tokenId: string | null;
}

const FAIL: ValidationBypassResult = { ok: false, tokenId: null };

/**
 * Returns the current UTC day as `YYYY-MM-DD`. Exposed as a parameter
 * default so tests can pin a specific day.
 */
export function utcDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Computes the canonical HMAC token for a given IP + UTC day under the
 * provided secret. Used by both the verification path here and the
 * `scripts/qa/mint-validation-token.ts` operator CLI so that the two
 * surfaces cannot drift on payload format.
 */
export function computeValidationBypassToken(
  secret: string,
  clientIp: string,
  day: string = utcDay(),
): string {
  return createHmac("sha256", secret)
    .update(`${clientIp}:${day}`)
    .digest("hex");
}

/**
 * Verifies a submitted bypass token against the configured secret. Off
 * unless `VALIDATION_BYPASS_SECRET` is set; otherwise constant-time
 * compares the submitted token to the canonical HMAC for `(clientIp, today)`.
 */
export function verifyValidationBypass(
  token: string | undefined | null,
  clientIp: string | undefined | null,
  now: Date = new Date(),
): ValidationBypassResult {
  const secret = process.env.VALIDATION_BYPASS_SECRET;
  if (!secret) return FAIL;
  if (!token || typeof token !== "string") return FAIL;
  if (!clientIp || typeof clientIp !== "string") return FAIL;

  const expected = computeValidationBypassToken(secret, clientIp, utcDay(now));
  if (token.length !== expected.length) return FAIL;

  let equal: boolean;
  try {
    equal = timingSafeEqual(
      Buffer.from(token, "utf8"),
      Buffer.from(expected, "utf8"),
    );
  } catch (err: unknown) {
    console.warn('[VALIDATION-BYPASS] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
    return FAIL;
  }
  if (!equal) return FAIL;

  return { ok: true, tokenId: token.slice(0, 8) };
}

/**
 * Header name the harness sends. Centralized so both the route handlers
 * and the harness reference the same string.
 */
export const VALIDATION_BYPASS_HEADER = "x-validation-bypass";

/**
 * Helper used by route handlers — extracts the header (case-insensitive
 * via Express's normalized header map), trims whitespace, and returns
 * `undefined` when missing.
 */
export function readBypassHeader(headers: Record<string, unknown>): string | undefined {
  const raw = headers[VALIDATION_BYPASS_HEADER];
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}
