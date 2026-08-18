import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../server/storage", () => ({ storage: {} }));
vi.mock("../../server/db", () => ({ pool: {}, db: {} }));

import {
  projectV1ParseRunPublicResponse,
  isValidV1IdempotencyKey,
  sanitizeV1AuditLog,
  sanitizeV1DecisionProof,
  sanitizeV1EnterpriseAuditEntry,
} from "../../server/v1-routes";

const delivery = {
  kind: "deliverable" as const,
  body: "Exact canonical bytes only.",
  bodySha256: "a".repeat(64),
  publicationId: "pub-42",
  publicationState: "certified" as const,
};

const run = {
  id: 42,
  orgId: 7,
  status: "succeeded",
  tierId: 5,
  creditsCost: 2,
  requestFingerprintSha256: `v1:${"b".repeat(64)}`,
  createdAt: new Date("2026-08-18T00:00:00.000Z"),
  completedAt: new Date("2026-08-18T00:01:00.000Z"),
  errorMessage: null,
  result: {
    answer: "RAW OUTPUT BUNDLE MUST NEVER ESCAPE",
    literalObservation: "raw phase bytes",
  },
};

const receipt = {
  id: 9,
  parseRunId: 42,
  orgId: 7,
  creditsCharged: 2,
  tierId: 5,
  settlementVersion: "v1-exact-0104",
  publicationId: "pub-42",
  publicationBodySha256: "a".repeat(64),
  requestFingerprintSha256: `v1:${"b".repeat(64)}`,
  reservationLedgerId: 77,
  reservationVerified: true,
  createdAt: new Date("2026-08-18T00:01:00.000Z"),
};

describe("V1 canonical publication authority", () => {
  it("accepts exactly 1-255 visible ASCII idempotency bytes and rejects unsafe keys", () => {
    expect(isValidV1IdempotencyKey("a")).toBe(true);
    expect(isValidV1IdempotencyKey("x".repeat(255))).toBe(true);
    for (const invalid of ["", "   ", "x".repeat(256), "line\nbreak", "tab\tkey", "nul\0key", "é"]) {
      expect(isValidV1IdempotencyKey(invalid)).toBe(false);
    }
  });

  it("returns only exact canonical publication bytes after an exact billing receipt", () => {
    const response = projectV1ParseRunPublicResponse(run as never, delivery, receipt as never);

    expect(response.status).toBe("succeeded");
    expect(response.result).toEqual({
      answer: delivery.body,
      publicationState: "certified",
      publicationId: "pub-42",
      publicationBodySha256: "a".repeat(64),
    });
    expect(JSON.stringify(response)).not.toContain("RAW OUTPUT BUNDLE");
    expect(JSON.stringify(response)).not.toContain("literalObservation");
  });

  it("fails closed instead of reporting success when the billing receipt is absent", () => {
    const response = projectV1ParseRunPublicResponse(run as never, delivery, null);

    expect(response.status).toBe("failed");
    expect(response.result).toBeNull();
    expect(JSON.stringify(response)).not.toContain(delivery.body);
  });

  it("fails closed when the reservation was reversed after a billing receipt was written", () => {
    const response = projectV1ParseRunPublicResponse(
      run as never,
      delivery,
      { ...receipt, reservationVerified: false } as never,
    );

    expect(response.status).toBe("failed");
    expect(response.result).toBeNull();
    expect(JSON.stringify(response)).not.toContain(delivery.body);

    const billingAuthority = readFileSync(
      new URL("../../server/lib/v1-parse-run-billing.ts", import.meta.url),
      "utf8",
    );
    expect(billingAuthority).toContain("reversal.parse_run_id = be.parse_run_id");
    expect(billingAuthority).toContain("reversal.reverses_ledger_id = cl.id");
  });

  it("keeps historical pre-0104 successes fail-closed instead of fabricating exact authority", () => {
    const legacyRun = { ...run, requestFingerprintSha256: null };
    const legacyReceipt = {
      ...receipt,
      settlementVersion: "legacy-v1",
      requestFingerprintSha256: null,
    };
    const response = projectV1ParseRunPublicResponse(
      legacyRun as never,
      delivery,
      legacyReceipt as never,
    );

    expect(response.status).toBe("failed");
    expect(response.result).toBeNull();
    expect(JSON.stringify(response)).not.toContain(delivery.body);
  });

  it("fails closed instead of returning a result for non-delivery authority", () => {
    const response = projectV1ParseRunPublicResponse(
      run as never,
      {
        kind: "non_delivery",
        body: null,
        publicationId: null,
        publicationState: "withheld",
        reason: "publication_withheld",
      },
      receipt as never,
    );

    expect(response.status).toBe("failed");
    expect(response.result).toBeNull();
    expect(response.publicationState).toBe("withheld");
  });

  it("removes answer, prompt, replay, constraints, and arbitrary detail bytes from audit projections", () => {
    const enterprise = sanitizeV1EnterpriseAuditEntry({
      id: 1,
      sessionId: 71,
      input: "secret prompt",
      constraints: { secret: true },
      decision: "legacy standardOutput bytes",
      risk: "medium",
      reasoningFingerprint: "fingerprint",
      confidence: 0.8,
      executionPath: { phaseOutput: "raw" },
      proofHash: "proof",
      timestamps: { started: "now" },
      metadata: { draft: "raw" },
      createdAt: new Date(),
    } as never);
    const proof = sanitizeV1DecisionProof({
      proofVersion: 1,
      inputHash: "input-hash",
      decision: "legacy standardOutput bytes",
      primaryRisk: "medium",
      reasoningFingerprint: "fingerprint",
      constraintMap: { raw: true },
      confidence: 0.8,
      executionHash: "execution-hash",
      replayData: { phaseOutput: "raw" },
      timestamp: "now",
    } as never);
    const log = sanitizeV1AuditLog({
      id: 3,
      action: "phase_passed",
      createdAt: new Date(),
      prompt: "secret prompt",
      output: "raw phase output",
      details: { output: "raw detail" },
    } as never);

    const serialized = JSON.stringify({ enterprise, proof, log });
    expect(serialized).not.toContain("secret prompt");
    expect(serialized).not.toContain("legacy standardOutput bytes");
    expect(serialized).not.toContain("phaseOutput");
    expect(serialized).not.toContain("raw detail");
    expect(log).toMatchObject({ hasPrompt: true, hasOutput: true });
  });

  it("contains no legacy output-bundle delivery call or raw parse result projection", () => {
    const source = readFileSync(new URL("../../server/v1-routes.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/getOutputBundleBySession\s*\(/);
    expect(source).not.toMatch(/result\s*:\s*(?:run|existing)\.result/);
    expect(source).toContain("resolveCanonicalPublicDelivery");
    expect(source).toContain("pr.org_id = ${orgId}");
  });
});
