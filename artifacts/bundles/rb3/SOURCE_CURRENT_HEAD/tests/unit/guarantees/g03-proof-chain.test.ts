// ═══════════════════════════════════════════════════════════════════════════
// G3 — Proof chain is deterministic and tamper-evident.
//
// User-visible claim: each session's proof chain is reproducible from its
// phase records, and any tampering breaks verification at that step.
//
// P1 (causal production): buildLogicalPhaseProofChain / buildCanonicalProofChain
//     hash each phase's REAL input/output into a linked chain during
//     execution — the chain cannot exist without the phase content.
// P2 (receipt provability): verifyCanonicalProofChain recomputes the chain
//     from the receipt and fails closed on any mismatch (step, length, root).
//     v5 hashes exclude timestamps so re-verification is bit-stable across
//     re-checks at any later time.
// ═══════════════════════════════════════════════════════════════════════════

import { describe, it, expect } from "vitest";
import {
  buildCanonicalProofChain,
  buildLogicalPhaseProofChain,
  verifyCanonicalProofChain,
  computeLogicalPhaseHash,
  PROOF_VERSION_PROVIDER_AWARE,
  PROOF_VERSION_DETERMINISTIC,
  type LogicalPhaseHashInput,
} from "../../../server/lib/runtime/proof/step-hash";

const GENESIS = "0".repeat(64);

// ─── v2/v3 legacy (timestamp-inclusive) fixtures ────────────────────────────

function legacySteps() {
  return [
    { phaseId: "phase_1", phaseInputHash: "i1".padEnd(64, "a"), phaseOutputHash: "o1".padEnd(64, "b"), timestamp: 1751400000000, provider: "openai" },
    { phaseId: "phase_2", phaseInputHash: "i2".padEnd(64, "c"), phaseOutputHash: "o2".padEnd(64, "d"), timestamp: 1751400001000, provider: "openai" },
    { phaseId: "phase_24", phaseInputHash: "i3".padEnd(64, "e"), phaseOutputHash: "o3".padEnd(64, "f"), timestamp: 1751400002000, provider: "anthropic" },
  ];
}

// ─── v5 deterministic fixtures ──────────────────────────────────────────────

function v5Steps(): LogicalPhaseHashInput[] {
  return [
    {
      phaseId: "phase_1",
      structuredInputHash: "si1".padEnd(64, "1"),
      structuredOutputHash: "so1".padEnd(64, "2"),
      previousPhaseHash: "", // overwritten by the builder
      protocolVersion: "1.1",
      executionVersion: "exec-2",
      timestamp: 1751400000000,
      provider: "openai",
    },
    {
      phaseId: "phase_8",
      structuredInputHash: "si2".padEnd(64, "3"),
      structuredOutputHash: "so2".padEnd(64, "4"),
      previousPhaseHash: "",
      protocolVersion: "1.1",
      executionVersion: "exec-2",
      timestamp: 1751400001000,
      provider: "openai",
    },
    {
      phaseId: "phase_24",
      structuredInputHash: "si3".padEnd(64, "5"),
      structuredOutputHash: "so3".padEnd(64, "6"),
      previousPhaseHash: "",
      protocolVersion: "1.1",
      executionVersion: "exec-2",
      timestamp: 1751400002000,
      provider: "anthropic",
    },
  ];
}

function toVerifySteps(steps: LogicalPhaseHashInput[]) {
  return steps.map((s) => ({
    phaseId: s.phaseId,
    phaseInputHash: s.structuredInputHash,
    phaseOutputHash: s.structuredOutputHash,
    timestamp: s.timestamp,
    provider: s.provider,
    protocolVersion: s.protocolVersion,
    executionVersion: s.executionVersion,
  }));
}

describe("G3/P1 — the chain is causally produced from real phase content", () => {
  it("building the same steps twice yields an identical chain and root (deterministic production)", () => {
    const a = buildCanonicalProofChain(legacySteps());
    const b = buildCanonicalProofChain(legacySteps());
    expect(a.chain).toEqual(b.chain);
    expect(a.rootHash).toBe(b.rootHash);
    expect(a.chain).toHaveLength(3);
    expect(a.rootHash).toBe(a.chain[2]);
  });

  it("changing one phase's OUTPUT changes that step hash and every subsequent hash (linkage)", () => {
    const base = buildCanonicalProofChain(legacySteps());
    const mutated = legacySteps();
    mutated[1].phaseOutputHash = "tampered".padEnd(64, "x");
    const changed = buildCanonicalProofChain(mutated);
    expect(changed.chain[0]).toBe(base.chain[0]); // step 1 untouched
    expect(changed.chain[1]).not.toBe(base.chain[1]);
    expect(changed.chain[2]).not.toBe(base.chain[2]); // cascade
    expect(changed.rootHash).not.toBe(base.rootHash);
  });

  it("v5 logical-phase chain links each hash to the previous one from genesis", () => {
    const { chain } = buildLogicalPhaseProofChain(v5Steps());
    const s = v5Steps();
    const h1 = computeLogicalPhaseHash({ ...s[0], previousPhaseHash: GENESIS });
    const h2 = computeLogicalPhaseHash({ ...s[1], previousPhaseHash: h1 });
    expect(chain[0]).toBe(h1);
    expect(chain[1]).toBe(h2);
  });
});

describe("G3/P2 — receipt re-verification is fail-closed and bit-stable", () => {
  it("v3 chain verifies against its own steps", () => {
    const steps = legacySteps();
    const { chain, rootHash } = buildCanonicalProofChain(steps);
    const res = verifyCanonicalProofChain(chain, rootHash, steps, PROOF_VERSION_PROVIDER_AWARE);
    expect(res.valid).toBe(true);
    expect(res.failedAtStep).toBeNull();
    expect(res.reason).toBeNull();
  });

  it("tampering a stored step hash fails verification AT that step", () => {
    const steps = legacySteps();
    const { chain, rootHash } = buildCanonicalProofChain(steps);
    const tampered = [...chain];
    tampered[1] = "f".repeat(64);
    const res = verifyCanonicalProofChain(tampered, rootHash, steps, PROOF_VERSION_PROVIDER_AWARE);
    expect(res.valid).toBe(false);
    expect(res.failedAtStep).toBe(2);
    expect(res.reason).toMatch(/Hash mismatch at step 2/);
  });

  it("truncating the chain fails closed with a length-mismatch reason", () => {
    const steps = legacySteps();
    const { chain, rootHash } = buildCanonicalProofChain(steps);
    const res = verifyCanonicalProofChain(chain.slice(0, 2), rootHash, steps, PROOF_VERSION_PROVIDER_AWARE);
    expect(res.valid).toBe(false);
    expect(res.reason).toMatch(/Chain length/);
  });

  it("a mismatched root hash fails closed even when every step matches", () => {
    const steps = legacySteps();
    const { chain } = buildCanonicalProofChain(steps);
    const res = verifyCanonicalProofChain(chain, "e".repeat(64), steps, PROOF_VERSION_PROVIDER_AWARE);
    expect(res.valid).toBe(false);
    expect(res.failedAtStep).toBeNull();
    expect(res.reason).toMatch(/Root hash mismatch/);
  });

  it("v5: timestamps are EXCLUDED from the hash — re-verification with different timestamps still passes", () => {
    const { chain, rootHash } = buildLogicalPhaseProofChain(v5Steps());
    const rechecked = toVerifySteps(v5Steps()).map((s) => ({
      ...s,
      timestamp: s.timestamp + 999_999, // receipt re-checked much later / re-serialized
    }));
    const res = verifyCanonicalProofChain(chain, rootHash, rechecked, PROOF_VERSION_DETERMINISTIC);
    expect(res.valid).toBe(true);
  });

  it("v5: tampering the structured OUTPUT content fails verification at that step", () => {
    const { chain, rootHash } = buildLogicalPhaseProofChain(v5Steps());
    const steps = toVerifySteps(v5Steps());
    steps[2].phaseOutputHash = "forged".padEnd(64, "9");
    const res = verifyCanonicalProofChain(chain, rootHash, steps, PROOF_VERSION_DETERMINISTIC);
    expect(res.valid).toBe(false);
    expect(res.failedAtStep).toBe(3);
  });

  it("v5 chain is reproducible: two independent builds with different timestamps share the same root", () => {
    const a = buildLogicalPhaseProofChain(v5Steps());
    const shifted = v5Steps().map((s) => ({ ...s, timestamp: s.timestamp + 12345 }));
    const b = buildLogicalPhaseProofChain(shifted);
    expect(b.chain).toEqual(a.chain);
    expect(b.rootHash).toBe(a.rootHash);
  });
});
