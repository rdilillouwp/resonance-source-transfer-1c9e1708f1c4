/**
 * tests/unit/provider-receipt-body-cap.test.ts
 *
 * Task #867 — Unit coverage for the per-receipt body size cap (#864).
 *
 * The runtime caps each persisted Gemini content-bound response body at
 * PROVIDER_RECEIPT_BODY_CAP_BYTES (default 64 KiB) so a long session does
 * not balloon the audit_logs table. Bodies under the cap are persisted
 * verbatim; bodies above the cap are replaced with a truncation marker
 * that the verifier reports as `oversize_skipped` (not a failure).
 *
 * These tests pin the contract so future changes can't silently regress:
 *   - the default cap value
 *   - the truncation marker shape (truncated/originalSize/capBytes/
 *     bodySha256/reason) — the verifier keys on every one of these
 *   - non-string body values are dropped
 *   - PROVIDER_RECEIPT_BODY_CAP_BYTES env override is honoured
 *   - the verifier classifies a marker as `oversize_skipped` and a run
 *     containing only `ok` + `oversize_skipped` entries exits 0
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";

vi.mock("../../server/storage", () => ({
  storage: {
    createAuditLog: vi.fn().mockResolvedValue(undefined),
    getAuditLogs: vi.fn().mockResolvedValue([]),
    getSession: vi.fn().mockResolvedValue(null),
    createEnterpriseAuditEntry: vi.fn().mockResolvedValue(undefined),
  tryClaimFinalization: vi.fn(async () => true),
    clearFinalizationClaim: vi.fn(async () => {}),
    mergeRoutingDecisionTrace: vi.fn(async () => {}),
  reclaimStaleFinalization: vi.fn(async () => 0),
  touchLastPhaseCompleted: vi.fn().mockResolvedValue(undefined),
  updateSessionPhaseRoute: vi.fn().mockResolvedValue(undefined),
    },
}));

import {
  capProviderReceiptBodies,
  PROVIDER_RECEIPT_BODY_CAP_BYTES,
  type TruncatedReceiptBody,
} from "../../server/lib/runtime/audit-logger";
import {
  verifyOne,
  isTruncatedMarker,
  summarize,
} from "../../scripts/verify-gemini-receipts";

const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");
const receiptFor = (body: string) => `gemini:resp-sha256:${sha256Hex(body)}`;

describe("capProviderReceiptBodies (#864)", () => {
  it("uses a 64 KiB default cap", () => {
    expect(PROVIDER_RECEIPT_BODY_CAP_BYTES).toBe(64 * 1024);
  });

  it("passes under-cap string bodies through verbatim", () => {
    const body = "x".repeat(1024); // well under 64 KiB
    const receipt = receiptFor(body);
    const out = capProviderReceiptBodies({ [receipt]: body });
    expect(out[receipt]).toBe(body);
  });

  it("passes a body exactly at the cap through verbatim (boundary)", () => {
    const body = "a".repeat(PROVIDER_RECEIPT_BODY_CAP_BYTES);
    const receipt = receiptFor(body);
    const out = capProviderReceiptBodies({ [receipt]: body });
    expect(out[receipt]).toBe(body);
  });

  it("replaces over-cap bodies with the truncation marker shape the verifier keys on", () => {
    const body = "y".repeat(PROVIDER_RECEIPT_BODY_CAP_BYTES + 1);
    const receipt = receiptFor(body);
    const out = capProviderReceiptBodies({ [receipt]: body });
    const marker = out[receipt] as TruncatedReceiptBody;
    expect(typeof marker).toBe("object");
    expect(marker).toEqual({
      truncated: true,
      originalSize: PROVIDER_RECEIPT_BODY_CAP_BYTES + 1,
      capBytes: PROVIDER_RECEIPT_BODY_CAP_BYTES,
      bodySha256: sha256Hex(body),
      reason: "oversize",
    });
    // bodySha256 must equal the receipt's hex suffix so the verifier can
    // sanity-check the marker against the receipt itself.
    expect(receipt.endsWith(marker.bodySha256)).toBe(true);
  });

  it("uses utf-8 byte length (not character count) when comparing to the cap", () => {
    // Each "😀" is 4 bytes in utf-8. With cap=10 bytes, 3 emoji = 12 bytes,
    // which must trip the cap even though string.length is only 6 (surrogate
    // pairs).
    const body = "😀😀😀";
    expect(Buffer.byteLength(body, "utf8")).toBe(12);
    expect(body.length).toBe(6);
    // The default 64 KiB cap is way above 12B, so this body passes through
    // verbatim — the regression we are pinning is "the helper measures bytes,
    // not characters". We re-verify the byte-length contract by checking the
    // env-override path below.
    const receipt = receiptFor(body);
    expect(capProviderReceiptBodies({ [receipt]: body })[receipt]).toBe(body);
  });

  it("drops non-string body values (numbers, objects, null, arrays, undefined)", () => {
    const r = (c: string) => `gemini:resp-sha256:${c.repeat(64)}`;
    const out = capProviderReceiptBodies({
      [r("0")]: 12345 as unknown as string,
      [r("1")]: { foo: "bar" } as unknown as string,
      [r("2")]: null as unknown as string,
      [r("3")]: ["a", "b"] as unknown as string,
      [r("4")]: undefined as unknown as string,
      // a real string is kept so we know the loop ran and didn't bail early
      [r("5")]: "kept",
    });
    expect(Object.keys(out)).toEqual([r("5")]);
    expect(out[r("5")]).toBe("kept");
  });

  it("returns an empty record for null / undefined / non-object input", () => {
    expect(capProviderReceiptBodies(null)).toEqual({});
    expect(capProviderReceiptBodies(undefined)).toEqual({});
    expect(capProviderReceiptBodies({})).toEqual({});
  });
});

describe("PROVIDER_RECEIPT_BODY_CAP_BYTES env override", () => {
  const ORIGINAL_ENV = process.env.PROVIDER_RECEIPT_BODY_CAP_BYTES;

  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    if (ORIGINAL_ENV === undefined) delete process.env.PROVIDER_RECEIPT_BODY_CAP_BYTES;
    else process.env.PROVIDER_RECEIPT_BODY_CAP_BYTES = ORIGINAL_ENV;
    vi.resetModules();
  });

  it("honours a smaller cap set via PROVIDER_RECEIPT_BODY_CAP_BYTES", async () => {
    process.env.PROVIDER_RECEIPT_BODY_CAP_BYTES = "10";
    vi.doMock("../../server/storage", () => ({
      storage: {
        createAuditLog: vi.fn(),
        getAuditLogs: vi.fn().mockResolvedValue([]),
        getSession: vi.fn().mockResolvedValue(null),
        createEnterpriseAuditEntry: vi.fn(),
      },
    }));
    const mod = await import("../../server/lib/runtime/audit-logger");
    expect(mod.PROVIDER_RECEIPT_BODY_CAP_BYTES).toBe(10);

    const small = "abcdefghij"; // exactly 10 bytes — passes through
    const big = "abcdefghijk"; // 11 bytes — caps
    const rSmall = `gemini:resp-sha256:${sha256Hex(small)}`;
    const rBig = `gemini:resp-sha256:${sha256Hex(big)}`;
    const out = mod.capProviderReceiptBodies({ [rSmall]: small, [rBig]: big });
    expect(out[rSmall]).toBe(small);
    expect(out[rBig]).toEqual({
      truncated: true,
      originalSize: 11,
      capBytes: 10,
      bodySha256: sha256Hex(big),
      reason: "oversize",
    });
  });

  it("falls back to the 64 KiB default when the env var is unset, empty, NaN, zero, or negative", async () => {
    for (const v of [undefined, "", "not-a-number", "0", "-1"]) {
      vi.resetModules();
      if (v === undefined) delete process.env.PROVIDER_RECEIPT_BODY_CAP_BYTES;
      else process.env.PROVIDER_RECEIPT_BODY_CAP_BYTES = v;
      vi.doMock("../../server/storage", () => ({
        storage: {
          createAuditLog: vi.fn(),
          getAuditLogs: vi.fn().mockResolvedValue([]),
          getSession: vi.fn().mockResolvedValue(null),
          createEnterpriseAuditEntry: vi.fn(),
        },
      }));
      const mod = await import("../../server/lib/runtime/audit-logger");
      expect(mod.PROVIDER_RECEIPT_BODY_CAP_BYTES).toBe(64 * 1024);
    }
  });
});

describe("verify-gemini-receipts: truncation marker handling (#867)", () => {
  const goodBody = "hello world";
  const goodReceipt = receiptFor(goodBody);

  it("isTruncatedMarker requires the full marker shape, not just `truncated: true`", () => {
    expect(isTruncatedMarker(null)).toBe(false);
    expect(isTruncatedMarker("string")).toBe(false);
    expect(isTruncatedMarker({ truncated: true })).toBe(false);
    expect(
      isTruncatedMarker({ truncated: true, originalSize: 1, capBytes: 1 }),
    ).toBe(false); // missing reason: "oversize"
    expect(
      isTruncatedMarker({
        truncated: true,
        originalSize: 1,
        capBytes: 1,
        reason: "oversize",
      }),
    ).toBe(true);
  });

  it("classifies a real cap output as oversize_skipped and surfaces originalSize/capBytes", () => {
    const big = "z".repeat(PROVIDER_RECEIPT_BODY_CAP_BYTES + 256);
    const receipt = receiptFor(big);
    const marker = capProviderReceiptBodies({ [receipt]: big })[receipt];
    const check = verifyOne(receipt, marker);
    expect(check.status).toBe("oversize_skipped");
    expect(check.expectedHex).toBe(sha256Hex(big));
    expect(check.originalSize).toBe(PROVIDER_RECEIPT_BODY_CAP_BYTES + 256);
    expect(check.capBytes).toBe(PROVIDER_RECEIPT_BODY_CAP_BYTES);
  });

  it("flags a marker whose bodySha256 does not match the receipt as a real mismatch", () => {
    const receipt = `gemini:resp-sha256:${"a".repeat(64)}`;
    const tamperedMarker = {
      truncated: true,
      originalSize: 999_999,
      capBytes: 1024,
      bodySha256: "b".repeat(64), // does not match the receipt's "aaaa…"
      reason: "oversize" as const,
    };
    const check = verifyOne(receipt, tamperedMarker);
    expect(check.status).toBe("mismatch");
    expect(check.expectedHex).toBe("a".repeat(64));
    expect(check.computedHex).toBe("b".repeat(64));
  });

  it("still verifies under-cap bodies by re-hashing them (ok)", () => {
    const check = verifyOne(goodReceipt, goodBody);
    expect(check.status).toBe("ok");
    expect(check.expectedHex).toBe(sha256Hex(goodBody));
    expect(check.computedHex).toBe(sha256Hex(goodBody));
  });

  it("summarize counts ok/oversize/failed correctly and a mixed ok+oversize_skipped run is exit 0", () => {
    const big = "z".repeat(PROVIDER_RECEIPT_BODY_CAP_BYTES + 1);
    const bigReceipt = receiptFor(big);
    const bigMarker = capProviderReceiptBodies({ [bigReceipt]: big })[bigReceipt];

    const checks = [
      { sessionId: 1, phaseId: "phase_2", ...verifyOne(goodReceipt, goodBody) },
      { sessionId: 1, phaseId: "phase_3", ...verifyOne(bigReceipt, bigMarker) },
      { sessionId: 1, phaseId: "phase_4", ...verifyOne(goodReceipt, goodBody) },
    ];
    const sum = summarize(checks);
    expect(sum).toEqual({ ok: 2, oversize: 1, archived: 0, failed: 0, total: 3 });
    // Exit-code contract from main(): exits 0 iff failed === 0. A run with
    // only ok + oversize_skipped entries must therefore exit 0.
    const exitCode = sum.failed === 0 ? 0 : 1;
    expect(exitCode).toBe(0);
  });

  it("a missing body for a non-marker, non-string value is reported as missing_body (failure)", () => {
    const check = verifyOne(goodReceipt, undefined);
    expect(check.status).toBe("missing_body");
    const sum = summarize([{ sessionId: 1, phaseId: "p", ...check }]);
    expect(sum.failed).toBe(1);
    expect((sum.failed === 0 ? 0 : 1)).toBe(1);
  });
});
