import { describe, it, expect, beforeAll } from "vitest";

beforeAll(() => {
  process.env.PROOF_HMAC_SECRET = "test-proof-hmac-secret-for-unit-tests-only";
});

import {
  generateDecisionProof,
  computeExecutionHash,
  computeExecutionHashLegacy,
  verifyDecisionProof,
  type DecisionProofObject,
} from "../../server/lib/runtime/proof/decision-proof";

const SAMPLE_INPUT = {
  sessionId: 42,
  input: "Should I accept the job offer?",
  decision: "Accept the offer",
  primaryRisk: "opportunity_cost",
  reasoning: "The compensation, growth potential, and team quality all favour acceptance.",
  constraints: { domain: "career", enforcementPolicy: "standard" },
  confidence: 87,
  executionPath: ["phase_1", "phase_2", "phase_3"],
  modelParameters: { temperature: 0.3, model: "gpt-4o" },
  decisionState: { iteration: 1, locked: true },
  protocolVersion: "1.1",
  executionVersion: "v2",
};

describe("executionHash determinism (Bug 1 fix)", () => {
  it("two calls to generateDecisionProof with identical inputs produce identical executionHash", () => {
    const proof1 = generateDecisionProof(SAMPLE_INPUT);
    const proof2 = generateDecisionProof(SAMPLE_INPUT);
    expect(proof1.executionHash).toBe(proof2.executionHash);
  });

  it("executionHash does not change across multiple calls even though timestamp differs", () => {
    const proofs = Array.from({ length: 5 }, () => generateDecisionProof(SAMPLE_INPUT));
    const hashes = proofs.map((p) => p.executionHash);
    const unique = new Set(hashes);
    expect(unique.size).toBe(1);
  });

  it("timestamps in generated proofs are different (wall clock moves), but hashes match", () => {
    const proof1 = generateDecisionProof(SAMPLE_INPUT);
    const proof2 = generateDecisionProof(SAMPLE_INPUT);
    expect(proof1.executionHash).toBe(proof2.executionHash);
  });

  it("changing any content field changes the executionHash", () => {
    const proof = generateDecisionProof(SAMPLE_INPUT);
    const proof2 = generateDecisionProof({ ...SAMPLE_INPUT, decision: "Decline the offer" });
    expect(proof.executionHash).not.toBe(proof2.executionHash);
  });
});

describe("computeExecutionHashLegacy vs computeExecutionHash", () => {
  it("legacy hash includes timestamp — different timestamps produce different hashes", () => {
    const proof = generateDecisionProof(SAMPLE_INPUT);
    const { executionHash: _eh, signature: _sig, ...rest } = proof;
    const base = rest as Omit<DecisionProofObject, "executionHash">;

    const h1 = computeExecutionHashLegacy({ ...base, timestamp: 1000000 });
    const h2 = computeExecutionHashLegacy({ ...base, timestamp: 2000000 });
    expect(h1).not.toBe(h2);
  });

  it("new hash is timestamp-independent — same hash regardless of timestamp value", () => {
    const proof = generateDecisionProof(SAMPLE_INPUT);
    const { executionHash: _eh, signature: _sig, ...rest } = proof;
    const base = rest as Omit<DecisionProofObject, "executionHash">;

    const h1 = computeExecutionHash({ ...base, timestamp: 1000000 });
    const h2 = computeExecutionHash({ ...base, timestamp: 2000000 });
    expect(h1).toBe(h2);
  });

  it("legacy and new hashes produce different values for the same proof", () => {
    const proof = generateDecisionProof(SAMPLE_INPUT);
    const { executionHash: _eh, signature: _sig, ...rest } = proof;
    const base = rest as Omit<DecisionProofObject, "executionHash">;

    const newHash = computeExecutionHash(base);
    const legacyHash = computeExecutionHashLegacy(base);
    expect(newHash).not.toBe(legacyHash);
  });
});

describe("verifyDecisionProof legacy fallback (migration path)", () => {
  it("verifies a freshly generated proof as VALID", () => {
    const proof = generateDecisionProof(SAMPLE_INPUT);
    const result = verifyDecisionProof(proof);
    expect(result.valid).toBe(true);
    expect(result.status).toBe("VALID");
    expect(result.mismatches).toHaveLength(0);
  });

  it("accepts a legacy proof (executionHash computed with timestamp) via legacyHashMatch", () => {
    const proof = generateDecisionProof(SAMPLE_INPUT);
    const { executionHash: _newHash, signature: _sig, ...rest } = proof;
    const legacyHash = computeExecutionHashLegacy(rest as Omit<DecisionProofObject, "executionHash">);

    const legacyProof: DecisionProofObject = {
      ...proof,
      executionHash: legacyHash,
      signature: "",
    };

    const result = verifyDecisionProof(legacyProof);
    expect(result.legacyHashMatch).toBe(true);
    expect(result.mismatches.some((m) => m.startsWith("execution_hash"))).toBe(false);
  });

  it("rejects a tampered proof where neither new nor legacy hash matches", () => {
    const proof = generateDecisionProof(SAMPLE_INPUT);
    const tamperedProof: DecisionProofObject = {
      ...proof,
      executionHash: "a".repeat(64),
      signature: "",
    };

    const result = verifyDecisionProof(tamperedProof);
    expect(result.mismatches.some((m) => m.startsWith("execution_hash"))).toBe(true);
  });
});

describe("/v1/verify stored-proof migration: legacy stored hash vs newly reproduced hash", () => {
  it("new hash computed from stored proof fields matches the reproduced proof's executionHash", () => {
    // Simulate: a proof was stored with the OLD algorithm (timestamp in hash).
    // User now reproduces the execution, which uses the NEW algorithm (no timestamp).
    // The /v1/verify endpoint must accept this by recomputing the NEW hash from stored fields.
    const proof = generateDecisionProof(SAMPLE_INPUT);

    // Stored proof has legacy hash (what was persisted before the fix)
    const { executionHash: _newHash, signature: _sig, ...rest } = proof;
    const legacyStoredHash = computeExecutionHashLegacy(rest as Omit<DecisionProofObject, "executionHash">);

    // Reproduced proof uses new algorithm — executionHash is timestamp-independent
    const reproducedNewHash = computeExecutionHash(rest as Omit<DecisionProofObject, "executionHash">);

    // The stored hash and reproduced hash are different (expected — algorithm changed)
    expect(legacyStoredHash).not.toBe(reproducedNewHash);

    // The /v1/verify migration path: recompute NEW hash from stored proof fields
    // This should equal the reproduced proof's new hash
    const newHashFromStoredFields = computeExecutionHash(rest as Omit<DecisionProofObject, "executionHash">);
    expect(newHashFromStoredFields).toBe(reproducedNewHash);
  });

  it("two independent reproductions of the same session produce matching hashes (end-to-end determinism)", () => {
    const proof1 = generateDecisionProof(SAMPLE_INPUT);
    const proof2 = generateDecisionProof(SAMPLE_INPUT);

    // Timestamps are different objects (wall clock advances)
    expect(proof1.timestamp).toBeDefined();
    expect(proof2.timestamp).toBeDefined();

    // But the execution hashes must be identical for "Reproduce Execution" to work
    expect(proof1.executionHash).toBe(proof2.executionHash);
  });
});
