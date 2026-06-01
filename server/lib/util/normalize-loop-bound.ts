/**
 * Task #1073 — shared loop-bound normalizer.
 *
 * Several retry / poll / continuation loops across the codebase guard their
 * iteration count with a numeric upper bound that originates from a function
 * parameter or a JSON-loaded config value. When that upper bound is `undefined`,
 * `null`, `NaN`, non-finite, or negative, the loop guard evaluates to `false`
 * on the very first iteration and the loop body never executes. Depending on
 * the surrounding code, this manifests as:
 *
 *   - "exhausted all 0 retries" thrown without ever invoking the function
 *   - phase results with `model=""`, zero tokens, no provider call (the
 *     original Task #1072 symptom in `executeWithRetry`)
 *   - poll loops that throw "timed out after 0s" before issuing one request
 *   - silent skip-and-return-false paths with no audit trail
 *
 * This module exposes a single pure helper that callers wrap their numeric
 * bound in at function entry. It returns the safe normalized value plus
 * structured metadata callers can log when normalization actually happened.
 *
 * Design choices:
 *   - Returns a structured result rather than just a number so callers can
 *     emit a one-shot warning with the original (unsafe) value's type and
 *     serialized form. Mirrors the audit shape Task #1072 emits via
 *     `phase_retry_limit_normalized`.
 *   - Floors finite valid numbers to `Math.floor(value)` — loop counters are
 *     integers and a fractional bound would compare correctly in JS but
 *     reads suspiciously in audit traces.
 *   - Negative-zero (`-0`) is preserved as `0` after `Math.floor`.
 *   - Distinguishes "value below `safeMin`" (clamped up) from "value invalid"
 *     (defaulted to `safeMin`) only via `originalSerialized`, since both
 *     produce the same normalized value.
 *
 * This helper deliberately does NOT call into `audit-logger` or `console`.
 * That's the caller's responsibility because (a) several call sites run in
 * pre-bind / boot contexts where the audit-logger isn't safe to invoke, and
 * (b) different sites want different log levels and contextual fields.
 */

export interface NormalizeLoopBoundOptions {
  /**
   * The minimum permitted bound. Invalid inputs fall back to this; valid
   * inputs below this are clamped up to it.
   *
   * For "must execute at least one attempt" loops, callers pass `1`.
   * For "retry budget" semantics where 0 means "no retries beyond the
   * initial attempt", callers pass `0`.
   */
  safeMin: number;
  /**
   * Optional ceiling. Valid inputs above this are clamped down. Invalid
   * inputs are NOT capped here — they fall back to `safeMin`. Pass
   * `Number.POSITIVE_INFINITY` (or omit) to disable.
   */
  safeMax?: number;
}

export interface NormalizeLoopBoundResult {
  /** The safe value the caller should use as its loop bound. */
  normalized: number;
  /**
   * True when `normalized` differs from the input the caller passed in
   * (either coerced from invalid or clamped to safeMin/safeMax). Callers
   * should emit a single warning when this is true.
   */
  wasNormalized: boolean;
  /**
   * `typeof input` at the call site. Useful in warnings to distinguish
   * "undefined config field" from "NaN bug" from "valid number out of range".
   */
  originalType: string;
  /**
   * String form of the original input, suitable for logging. NaN serializes
   * as `"NaN"`, undefined as `"undefined"`, etc. Avoids JSON.stringify which
   * would drop NaN / undefined / Infinity.
   */
  originalSerialized: string;
}

function serializeOriginal(value: unknown): string {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (typeof value === "number") {
    if (Number.isNaN(value)) return "NaN";
    if (value === Infinity) return "Infinity";
    if (value === -Infinity) return "-Infinity";
    return String(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch (err: unknown) {
    console.warn('[NORMALIZE-LOOP-BOUND] non-fatal operation failed:', err instanceof Error ? err.message : String(err));
    return Object.prototype.toString.call(value);
  }
}

/**
 * Normalize a numeric loop bound. Returns `safeMin` for any input that is
 * not a finite number >= `safeMin`. Floors valid inputs. Optionally clamps
 * to `safeMax`.
 *
 * @throws TypeError if `safeMin` is not a finite, non-negative integer, or
 *   if `safeMax` is provided and is either non-finite or less than `safeMin`.
 *   This guards against a misconfigured caller silently reintroducing the
 *   very class of invalid-bound bug this helper exists to prevent.
 */
export function normalizeLoopBound(
  value: unknown,
  options: NormalizeLoopBoundOptions,
): NormalizeLoopBoundResult {
  const { safeMin } = options;
  // Invariant guards on options. A bad `safeMin` (NaN, Infinity, negative,
  // non-number) would propagate the original pitfall straight through this
  // helper. Likewise a `safeMax < safeMin` would yield a normalized value
  // below the floor we promised.
  if (typeof safeMin !== "number" || !Number.isFinite(safeMin) || safeMin < 0) {
    throw new TypeError(
      `normalizeLoopBound: safeMin must be a finite non-negative number, got ${serializeOriginal(safeMin)}`,
    );
  }
  if (
    options.safeMax !== undefined &&
    (typeof options.safeMax !== "number" ||
      Number.isNaN(options.safeMax) ||
      options.safeMax < safeMin)
  ) {
    throw new TypeError(
      `normalizeLoopBound: safeMax must be a number >= safeMin (${safeMin}), got ${serializeOriginal(options.safeMax)}`,
    );
  }
  const safeMax = options.safeMax ?? Number.POSITIVE_INFINITY;
  const originalType = typeof value;
  const originalSerialized = serializeOriginal(value);

  if (typeof value !== "number" || !Number.isFinite(value)) {
    return {
      normalized: safeMin,
      wasNormalized: true,
      originalType,
      originalSerialized,
    };
  }

  const floored = Math.floor(value);
  if (floored < safeMin) {
    return {
      normalized: safeMin,
      wasNormalized: true,
      originalType,
      originalSerialized,
    };
  }
  if (floored > safeMax) {
    return {
      normalized: safeMax,
      wasNormalized: true,
      originalType,
      originalSerialized,
    };
  }

  return {
    normalized: floored,
    wasNormalized: floored !== value,
    originalType,
    originalSerialized,
  };
}
