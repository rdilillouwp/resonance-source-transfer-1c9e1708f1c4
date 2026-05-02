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
 * Canonical reader for the published source label
 * ("synth" | "baseline" | "withhold_message" | "provisional_baseline_fallback" | …).
 */
export function getCanonicalFinalAnswerSource(
  ai: V1MirrorShape | Record<string, unknown> | null | undefined,
): string | null {
  if (!ai || typeof ai !== "object") return null;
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
  const env = (ai as V1MirrorShape).terminalOutcome;
  const v2 = env ? asString(env.publicationState) : null;
  if (v2 !== null) return v2;
  return asString((ai as V1MirrorShape).publicationState);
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
  // Strict byte-identity comparison — DO NOT use asString here, it
  // would mask "" vs null mismatches as a false-pass. Both V1 and V2
  // are normalized to `null` for the empty-body case at the persist
  // chokepoint, so the only legitimate equal pairs are
  // (null, null) or (identical non-empty string, identical non-empty string).
  const v2Raw = (env.finalAnswer ?? null) as string | null;
  const v1Raw = ((ai as V1MirrorShape).finalPublicAnswer ?? null) as
    | string
    | null;
  const v2 = typeof v2Raw === "string" ? v2Raw : null;
  const v1 = typeof v1Raw === "string" ? v1Raw : null;
  if (v1 === v2) return true; // both null or byte-identical → OK

  const env_name = (typeof process !== "undefined" && process.env)
    ? (process.env.NODE_ENV || "").toLowerCase()
    : "";
  const v1Tag = v1 === null ? "null" : `len=${v1.length}`;
  const v2Tag = v2 === null ? "null" : `len=${v2.length}`;
  const divergenceTag =
    v1 !== null && v2 !== null
      ? ` (first divergence at byte ${firstDivergence(v1, v2)})`
      : "";
  const message =
    `[v2-output-authority] V1↔V2 disagreement at ${context}: ` +
    `V2.finalAnswer ${v2Tag} V1.finalPublicAnswer ${v1Tag}${divergenceTag}`;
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
