/**
 * tests/unit/validation-bypass.test.ts
 *
 * Task #1202 Phase A — anti-abuse validation-bypass lane.
 *
 * Covers the HMAC verification surface only. The route-handler integration
 * (gate behavior with the bypass header attached) and the storage tiered
 * expiry are exercised by their own focused tests below.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  computeValidationBypassToken,
  readBypassHeader,
  utcDay,
  VALIDATION_BYPASS_HEADER,
  verifyValidationBypass,
} from "../../server/lib/validation-bypass";

const SECRET = "unit-test-secret-do-not-use-in-prod";
const IP = "203.0.113.42";

describe("validation-bypass: secret-off failsafe", () => {
  const original = process.env.VALIDATION_BYPASS_SECRET;
  beforeEach(() => {
    delete process.env.VALIDATION_BYPASS_SECRET;
  });
  afterEach(() => {
    if (original === undefined) delete process.env.VALIDATION_BYPASS_SECRET;
    else process.env.VALIDATION_BYPASS_SECRET = original;
  });

  it("returns ok=false even with an otherwise-valid token when secret is unset", () => {
    // Compute what would have been a valid token using the secret value the
    // route would have used — but with the secret unset on the verifier
    // side, the result must still be `ok=false`. This is the "feature off"
    // failsafe: the lane only opens when the operator deliberately sets
    // the secret on production.
    const token = computeValidationBypassToken(SECRET, IP);
    const result = verifyValidationBypass(token, IP);
    expect(result.ok).toBe(false);
  });

  it("returns ok=false on missing token / IP regardless of secret state", () => {
    process.env.VALIDATION_BYPASS_SECRET = SECRET;
    expect(verifyValidationBypass(undefined, IP).ok).toBe(false);
    expect(verifyValidationBypass(null, IP).ok).toBe(false);
    expect(verifyValidationBypass("", IP).ok).toBe(false);
    expect(verifyValidationBypass("abc", undefined).ok).toBe(false);
    expect(verifyValidationBypass("abc", "").ok).toBe(false);
  });
});

describe("validation-bypass: HMAC verification", () => {
  const original = process.env.VALIDATION_BYPASS_SECRET;
  beforeEach(() => {
    process.env.VALIDATION_BYPASS_SECRET = SECRET;
  });
  afterEach(() => {
    if (original === undefined) delete process.env.VALIDATION_BYPASS_SECRET;
    else process.env.VALIDATION_BYPASS_SECRET = original;
  });

  it("accepts a token computed from the same (secret, ip, today)", () => {
    const token = computeValidationBypassToken(SECRET, IP);
    const result = verifyValidationBypass(token, IP);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.tokenId).toBe(token.slice(0, 8));
  });

  it("rejects tokens minted for a different IP (cannot share across egress IPs)", () => {
    const token = computeValidationBypassToken(SECRET, IP);
    expect(verifyValidationBypass(token, "198.51.100.99").ok).toBe(false);
  });

  it("rejects tokens minted for a different UTC day (daily rotation)", () => {
    // Mint a token "yesterday" by faking the day input, then verify "today".
    const yesterday = utcDay(new Date(Date.now() - 24 * 60 * 60 * 1000));
    const today = utcDay();
    expect(yesterday).not.toEqual(today);
    const stale = computeValidationBypassToken(SECRET, IP, yesterday);
    expect(verifyValidationBypass(stale, IP).ok).toBe(false);
  });

  it("rejects tokens minted with a different secret (cross-environment leak guard)", () => {
    const token = computeValidationBypassToken("a-different-secret", IP);
    expect(verifyValidationBypass(token, IP).ok).toBe(false);
  });

  it("rejects malformed tokens (length mismatch short-circuit, then constant-time compare)", () => {
    expect(verifyValidationBypass("deadbeef", IP).ok).toBe(false);
    expect(verifyValidationBypass("z".repeat(64), IP).ok).toBe(false);
  });
});

describe("validation-bypass: header reader", () => {
  it("uses the canonical Express-normalized header name", () => {
    expect(VALIDATION_BYPASS_HEADER).toBe("x-validation-bypass");
  });

  it("returns the trimmed header value when present", () => {
    expect(readBypassHeader({ "x-validation-bypass": "  abc  " })).toBe("abc");
  });

  it("returns undefined when the header is missing, empty, or non-string", () => {
    expect(readBypassHeader({})).toBeUndefined();
    expect(readBypassHeader({ "x-validation-bypass": "" })).toBeUndefined();
    expect(readBypassHeader({ "x-validation-bypass": "   " })).toBeUndefined();
    expect(readBypassHeader({ "x-validation-bypass": 42 as unknown as string })).toBeUndefined();
  });
});

describe("validation-bypass: utcDay format", () => {
  it("emits YYYY-MM-DD in UTC regardless of local timezone", () => {
    const day = utcDay(new Date("2026-04-30T23:59:59Z"));
    expect(day).toBe("2026-04-30");
    const next = utcDay(new Date("2026-05-01T00:00:01Z"));
    expect(next).toBe("2026-05-01");
  });
});
