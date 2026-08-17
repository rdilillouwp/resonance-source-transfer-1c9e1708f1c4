// ═══════════════════════════════════════════════════════════════════════════
// V2 OUTPUT AUTHORITY HELPERS — Task #1255
//
// Single read-side helper module for the V2 output-path migration. Every
// reader of the published final answer / source label / publication state
// MUST go through one of these accessors instead of reading
// `ai.finalPublicAnswer` / `ai.finalPublicAnswerSource` directly.
//
// CONTRACT
// ────────
// • When the V2 envelope (`ai.terminalOutcome`) is present, it is the
//   source of truth. The V1 fields (`finalPublicAnswer`,
//   `finalPublicAnswerSource`) are read-only compatibility mirrors of
//   the V2 values, written by `persistTerminalOutcome`.
//
// • When the V2 envelope is absent, the session predates the V2 cutover
//   and the V1 fields are the authority. Such sessions are flagged with
//   `legacy_session_fallback: true` so admin/audit surfaces can tell the
//   difference between "V2 returned nothing" (a bug) and "this session
//   was finalized before V2 existed" (expected).
//
// • V1↔V2 disagreement is a P0 bug and the helpers below will fail loud
//   in dev/test and log loudly in production. The runtime invariant
//   (Task #1255 §6) is enforced by `assertV1MirrorMatchesV2`.
//
// COMPATIBILITY MIRROR BRAND
// ──────────────────────────
// The `CompatibilityMirrorOnly<T>` brand is a documentation marker on
// V1 fields that survive the migration as read-only mirrors. It carries
// no runtime cost; it exists so that grep / IDE hover surfaces the
// mirror-only contract on every legacy field declaration.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Brand for V1 fields that survive the V2 migration as read-only
 * compatibility mirrors. Stamping a field with this brand asserts:
 *   1. The value is written exclusively by `persistTerminalOutcome`.
 *   2. No legacy writer may produce a value that disagrees with V2.
 *   3. New readers should consult the V2 envelope first; reading the
 *      mirror directly is allowed only inside the helpers below.
 */
export type CompatibilityMirrorOnly<T> = T & {
  readonly __compatibilityMirrorOnly?: never;
};

/** Minimal shape of the V2 envelope used by the read helpers. */
export interface V2EnvelopeShape {
  finalAnswer?: string | null;
  sourceAnswerType?: string | null;
  publicationState?: string | null;
  publicationReasonCode?: string | null;
}

/** Minimal shape of the V1-mirror surface used by the read helpers. */
export interface V1MirrorShape {
  terminalOutcome?: V2EnvelopeShape | null;
  finalPublicAnswer?: CompatibilityMirrorOnly<string | null | undefined>;
  finalPublicAnswerSource?: CompatibilityMirrorOnly<string | null | undefined>;
  publicationState?: string | null;
  publicationReasonCode?: string | null;
}

function asString(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

// ─── FORCE_V1_FALLBACK indirection ──────────────────────────────────────────
// The flag lives in `server/lib/runtime/terminal-outcome/feature-flag.ts`,
// which is server-only. To keep this module isomorphic (the helpers are
// imported by client code in `client/src/pages/admin/ip-assessment.tsx`),
// we read the env var directly and cache once. Server-side tests can
// override with `setForceV1FallbackOverrideForTests`.
let _forceV1FallbackCached: boolean | null = null;
let _forceV1FallbackOverride: boolean | null = null;

function isForceV1Fallback(
  ai?: V1MirrorShape | Record<string, unknown> | null | undefined,
): boolean {
  // Per-payload override stamped server-side via `stampRuntimeFlagsForClient`
  // and shipped to the browser on the AI envelope. This is how the
  // server's FORCE_V1_FALLBACK setting reaches client-side reads — the
  // browser bundle never reads `process.env`, so the server resolves the
  // flag at serialization time and the client honours whatever it
  // received. Works identically on server & browser.
  if (ai && typeof ai === "object") {
    const flag = (ai as Record<string, unknown>).__forceV1Fallback;
    if (flag === true) return true;
    if (flag === false) return false;
  }
  if (_forceV1FallbackOverride !== null) return _forceV1FallbackOverride;
  if (_forceV1FallbackCached !== null) return _forceV1FallbackCached;
  // Browser builds without a stamped per-payload flag default to OFF.
  // The server-side accessor call already produced the bytes the V1
  // mirror branch would yield (V1≡V2 by writer-parity), so omitting the
  // stamp on a payload means the client just trusts the server's V2-first
  // reads.
  if (typeof window !== "undefined") {
    _forceV1FallbackCached = false;
    return _forceV1FallbackCached;
  }
  try {
    // Task #1260 — accept both `FORCE_V1_FALLBACK` (#1257 short name) and
    // `FORCE_V1_READ_FALLBACK` (canonical spec / runbook name). Either
    // truthy value enables V1-first reads.
    const env =
      typeof process !== "undefined" && process.env ? process.env : null;
    const raw = env
      ? (typeof env.FORCE_V1_READ_FALLBACK === "string"
          ? env.FORCE_V1_READ_FALLBACK
          : env.FORCE_V1_FALLBACK)
      : undefined;
    if (typeof raw === "string") {
      const norm = raw.trim().toLowerCase();
      _forceV1FallbackCached = norm === "1" || norm === "true" || norm === "yes" || norm === "on";
      return _forceV1FallbackCached;
    }
  } catch { /* ignore — non-Node environments */ }
  _forceV1FallbackCached = false;
  return _forceV1FallbackCached;
}

/** Test-only override for `FORCE_V1_FALLBACK`. Pass `null` to clear. */
export function __setForceV1FallbackOverrideForTests(v: boolean | null): void {
  _forceV1FallbackOverride = v;
  _forceV1FallbackCached = null;
}

/**
 * Canonical reader for the published final answer body.
 *
 * Returns the V2 envelope's `terminalOutcome.finalAnswer` when present;
 * otherwise falls back to the V1 mirror `finalPublicAnswer` for
 * pre-V2 sessions (legacy_session_fallback path).
 */
export function getCanonicalFinalAnswer(
  ai: V1MirrorShape | Record<string, unknown> | null | undefined,
): string | null {
  if (!ai || typeof ai !== "object") return null;
  // Task #1257 §9 — FORCE_V1_FALLBACK: emergency rollback flag flips
  // **reads only** to consult the V1 mirror first. Writers remain V2-only.
  if (isForceV1Fallback(ai)) {
    const v1 = asString((ai as V1MirrorShape).finalPublicAnswer);
    if (v1 !== null) return v1;
    const env = (ai as V1MirrorShape).terminalOutcome;
    return env ? asString(env.finalAnswer) : null;
  }
  const env = (ai as V1MirrorShape).terminalOutcome;
  // Once a V2 envelope exists, V2 is the SOLE authority — even when its
  // finalAnswer is null/empty. Falling back to V1 in that case would
  // re-introduce dual authority and let a stale legacy writer win.
  if (env) {
    return asString(env.finalAnswer);
  }
  // Legacy session predating V2 — V1 mirror is the authority.
  return asString((ai as V1MirrorShape).finalPublicAnswer);
}

/**
 * Tagged reader — returns the canonical final answer plus an explicit
 * `legacySessionFallback` flag and `forceV1Fallback` flag. Surfaces that
 * need to label legacy_session_fallback rows in admin/audit views consume
 * this richer shape; the plain `getCanonicalFinalAnswer` helper remains
 * the simple-string accessor for code paths that don't need the tag.
 */
export interface CanonicalFinalAnswerResult {
  value: string | null;
  source: string | null;
  publicationState: string | null;
  legacySessionFallback: boolean;
  forceV1Fallback: boolean;
}

export function getCanonicalFinalAnswerTagged(
  ai: V1MirrorShape | Record<string, unknown> | null | undefined,
): CanonicalFinalAnswerResult {
  return {
    value: getCanonicalFinalAnswer(ai),
    source: getCanonicalFinalAnswerSource(ai),
    publicationState: getCanonicalPublicationState(ai),
    legacySessionFallback: isLegacySessionFallback(ai),
    forceV1Fallback: isForceV1Fallback(ai),
  };
}

/**
 * Server-side stamp helper. Mutates the AI payload to attach
 * `__forceV1Fallback` so the browser-side accessor honours the
 * server's FORCE_V1_FALLBACK env flag on this specific response.
 *
 * Returns the same object for chainable usage; safe to call with
 * null/undefined (no-op).
 */
export function stampRuntimeFlagsForClient<
  T extends Record<string, unknown> | null | undefined,
>(ai: T, flags: { forceV1Fallback: boolean }): T {
  if (!ai || typeof ai !== "object") return ai;
  (ai as Record<string, unknown>).__forceV1Fallback = !!flags.forceV1Fallback;
  return ai;
}

/**
 * Canonical reader for the published source label
 * ("synth" | "baseline" | "withhold_message" | "provisional_baseline_fallback" | …).
 */
export function getCanonicalFinalAnswerSource(
  ai: V1MirrorShape | Record<string, unknown> | null | undefined,
): string | null {
  if (!ai || typeof ai !== "object") return null;
  if (isForceV1Fallback(ai)) {
    const v1 = asString((ai as V1MirrorShape).finalPublicAnswerSource);
    if (v1 !== null) return v1;
    const env = (ai as V1MirrorShape).terminalOutcome;
    return env ? asString(env.sourceAnswerType) : null;
  }
  const env = (ai as V1MirrorShape).terminalOutcome;
  // Same authority rule as getCanonicalFinalAnswer: once V2 envelope
  // exists it is the sole source for the source label.
  if (env) {
    return asString(env.sourceAnswerType);
  }
  return asString((ai as V1MirrorShape).finalPublicAnswerSource);
}

/**
 * Canonical reader for publication state. Always reads the column-mirrored
 * `publicationState` field, but goes through V2 envelope first when present
 * to surface the V2-authoritative value during dual-path operation.
 */
export function getCanonicalPublicationState(
  ai: V1MirrorShape | Record<string, unknown> | null | undefined,
): string | null {
  if (!ai || typeof ai !== "object") return null;
  if (isForceV1Fallback(ai)) {
    const v1 = asString((ai as V1MirrorShape).publicationState);
    if (v1 !== null) return v1;
    const env = (ai as V1MirrorShape).terminalOutcome;
    return env ? asString(env.publicationState) : null;
  }
  const env = (ai as V1MirrorShape).terminalOutcome;
  // V2 authority rule: once a V2 envelope is present it is the SOLE
  // source of truth for publicationState — even when its publicationState
  // is null/empty. Falling back to V1 here would re-introduce dual
  // authority and let a stale legacy writer's publicationState win.
  if (env) {
    return asString(env.publicationState);
  }
  return asString((ai as V1MirrorShape).publicationState);
}

// ═══════════════════════════════════════════════════════════════════════════
// SOURCE-LABEL INVARIANTS — Task #1257 §8
//
// Two hard invariants land at the resolver/finalization boundary so that
// post-resolver mutations cannot smuggle a contradictory source label
// onto the persisted envelope:
//
//   I1.  Advisory or certified publication state must NOT carry the
//        `withhold_message` source label. A withhold body cannot be
//        published as advisory/certified — that's the exact mask the
//        Task #1009 advisory mask incident produced.
//
//   I2.  Whenever a synthesized output of length ≥ 200 chars exists,
//        the published source MUST NOT be `provisional_baseline_fallback`.
//        Falling back to the raw vanilla baseline while a substantive
//        synth body sits in the row is the bypass that re-opens the
//        source-ladder leak this collapse is meant to close.
//
// `assertSourceLabelInvariants` throws in dev/test and returns a
// structured violation in production so the persist chokepoint can
// fail-closed (force WITHHELD) and log the offending session/source pair.
// ═══════════════════════════════════════════════════════════════════════════

export interface SourceLabelInvariantViolation {
  invariant: "advisory_certified_with_withhold_message" | "substantive_synth_with_baseline_fallback";
  publicationState: string;
  source: string;
  detail: string;
}

const SUBSTANTIVE_SYNTH_THRESHOLD = 200;

export function assertSourceLabelInvariants(args: {
  publicationState: string | null | undefined;
  source: string | null | undefined;
  synthesizedOutput: string | null | undefined;
  context: string;
}): SourceLabelInvariantViolation | null {
  const ps = (args.publicationState || "").toLowerCase();
  const src = (args.source || "").toLowerCase();
  const synthLen = typeof args.synthesizedOutput === "string"
    ? args.synthesizedOutput.length
    : 0;

  // I1 — advisory/certified must not carry withhold_message source.
  if ((ps === "advisory" || ps === "certified") && src === "withhold_message") {
    return raiseViolation({
      invariant: "advisory_certified_with_withhold_message",
      publicationState: ps,
      source: src,
      detail:
        "Published as " + ps + " with source=withhold_message — withhold body " +
        "cannot be promoted to advisory/certified. Fail-closed to WITHHELD.",
    }, args.context);
  }

  // I2 — substantive synth must not yield a provisional_baseline_fallback.
  if (synthLen >= SUBSTANTIVE_SYNTH_THRESHOLD && src === "provisional_baseline_fallback") {
    return raiseViolation({
      invariant: "substantive_synth_with_baseline_fallback",
      publicationState: ps,
      source: src,
      detail:
        "Synthesized output length=" + synthLen + " (≥" + SUBSTANTIVE_SYNTH_THRESHOLD +
        ") yet source=provisional_baseline_fallback. Baseline must not be promoted " +
        "while substantive synth exists. Fail-closed to WITHHELD.",
    }, args.context);
  }

  return null;
}

function raiseViolation(
  v: SourceLabelInvariantViolation,
  context: string,
): SourceLabelInvariantViolation {
  const env_name = (typeof process !== "undefined" && process.env)
    ? (process.env.NODE_ENV || "").toLowerCase()
    : "";
  const message =
    "[v2-output-authority] source-label invariant violation at " + context +
    " (" + v.invariant + "): publicationState=" + v.publicationState +
    " source=" + v.source + " — " + v.detail;
  if (env_name === "production") {
    // eslint-disable-next-line no-console
    console.error(message + " [P0_SOURCE_LABEL_VIOLATION]");
    return v;
  }
  throw new Error(message);
}

/**
 * Returns true when a V2 terminal-outcome envelope is persisted on this
 * session (regardless of whether its `finalAnswer` is null/empty).
 *
 * Readers that need to distinguish "no envelope → may use legacy
 * fallback" from "envelope says null → V2-authoritative withhold,
 * MUST NOT fall back" should branch on this helper. Falling back to
 * `synthesizedOutput` when an envelope is present with `finalAnswer:
 * null` re-introduces dual authority and lets a synth body bypass the
 * V2-authoritative withhold.
 */
export function hasV2TerminalOutcome(
  ai: V1MirrorShape | Record<string, unknown> | null | undefined,
): boolean {
  if (!ai || typeof ai !== "object") return false;
  const env = (ai as V1MirrorShape).terminalOutcome;
  return !!(env && typeof env === "object");
}

/**
 * Returns true when this session is a pre-V2 session and the read path
 * is operating under `legacy_session_fallback` semantics. Surfaces should
 * surface this as an explicit label in admin/audit views — never silently.
 */
export function isLegacySessionFallback(
  ai: V1MirrorShape | Record<string, unknown> | null | undefined,
): boolean {
  if (!ai || typeof ai !== "object") return false;
  const env = (ai as V1MirrorShape).terminalOutcome;
  if (env && (asString(env.finalAnswer) || asString(env.sourceAnswerType))) {
    return false;
  }
  // V2 envelope absent but a V1 final answer exists → legacy session.
  return asString((ai as V1MirrorShape).finalPublicAnswer) !== null;
}

/**
 * Runtime invariant: when the V2 envelope carries a finalAnswer, the
 * V1 mirror MUST be present AND byte-identical. This is strict parity,
 * not null-tolerant — a legacy writer that nulls `finalPublicAnswer`
 * after a V2 write is also a P0 drift. Behaviour:
 *   • dev / test → throws (fail-loud)
 *   • production → console.error + structured log; returns false so callers
 *     can decide whether to surface the V2 value or refuse to render.
 *
 * The only legitimate null-tolerant case is when the V2 envelope itself
 * has no finalAnswer (e.g. withhold-with-empty-body or pre-persist
 * sanitization stripped it); in that case both V1 and V2 must be null.
 *
 * Returns true when the invariant holds (or no V2 envelope is present).
 */
export function assertV1MirrorMatchesV2(
  ai: V1MirrorShape | Record<string, unknown> | null | undefined,
  context: string,
): boolean {
  if (!ai || typeof ai !== "object") return true;
  const env = (ai as V1MirrorShape).terminalOutcome;
  if (!env) return true; // legacy session, nothing to compare
  const mirror = ai as V1MirrorShape;

  // Strict byte-identity comparison across all three surfaces:
  // finalAnswer, sourceAnswerType, and publicationState. Any mismatch
  // is a P0 (parity invariant for V1 mirror writers).
  const v2Body = (env.finalAnswer ?? null) as string | null;
  const v1Body = (mirror.finalPublicAnswer ?? null) as string | null;
  const v2Source = (env.sourceAnswerType ?? null) as string | null;
  const v1Source = (mirror.finalPublicAnswerSource ?? null) as string | null;
  const v2State = (env.publicationState ?? null) as string | null;
  const v1State = (mirror.publicationState ?? null) as string | null;

  const mismatches: string[] = [];
  if (v1Body !== v2Body) {
    const v1Tag = v1Body === null ? "null" : `len=${v1Body.length}`;
    const v2Tag = v2Body === null ? "null" : `len=${v2Body.length}`;
    const divTag =
      v1Body !== null && v2Body !== null
        ? ` (first divergence at byte ${firstDivergence(v1Body, v2Body)})`
        : "";
    mismatches.push(`finalAnswer: V2 ${v2Tag} V1 ${v1Tag}${divTag}`);
  }
  if (v1Source !== v2Source) {
    mismatches.push(`sourceAnswerType: V2=${v2Source ?? "null"} V1=${v1Source ?? "null"}`);
  }
  if (v1State !== v2State) {
    mismatches.push(`publicationState: V2=${v2State ?? "null"} V1=${v1State ?? "null"}`);
  }
  if (mismatches.length === 0) return true;

  const env_name = (typeof process !== "undefined" && process.env)
    ? (process.env.NODE_ENV || "").toLowerCase()
    : "";
  const message =
    `[v2-output-authority] V1↔V2 disagreement at ${context}: ` +
    mismatches.join("; ");
  if (env_name === "production") {
    // eslint-disable-next-line no-console
    console.error(message + " [P0_INVARIANT_VIOLATION]");
    return false;
  }
  throw new Error(message);
}

function firstDivergence(a: string, b: string): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    if (a.charCodeAt(i) !== b.charCodeAt(i)) return i;
  }
  return len;
}
