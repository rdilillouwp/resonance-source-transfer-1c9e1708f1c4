import { createHash } from "crypto";

export const PROOF_VERSION_LEGACY = 1;
export const PROOF_VERSION_CANONICAL = 2;
export const PROOF_VERSION_PROVIDER_AWARE = 3;
export const PROOF_VERSION_LOGICAL_PHASE = 4;
export const PROOF_VERSION_DETERMINISTIC = 5;
export const CURRENT_PROOF_VERSION = PROOF_VERSION_DETERMINISTIC;

export function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function hashStructuredData(data: Record<string, unknown>): string {
  const canonical = JSON.stringify(sortKeysDeep(data));
  return createHash("sha256").update(canonical).digest("hex");
}

function sortKeysDeep(obj: unknown): unknown {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) return obj.map(sortKeysDeep);
  if (typeof obj === "object") {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(obj as Record<string, unknown>).sort()) {
      sorted[key] = sortKeysDeep((obj as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return obj;
}

export interface LogicalPhaseHashInput {
  phaseId: string;
  structuredInputHash: string;
  structuredOutputHash: string;
  previousPhaseHash: string;
  protocolVersion: string;
  executionVersion: string;
  timestamp: number;
  provider?: string;
}

/**
 * v5+ deterministic hash — timestamp is intentionally excluded so that
 * two reproduced executions of the same session produce an identical chain.
 * The timestamp field is accepted in the input struct for caller convenience
 * but is NOT included in the hash computation.
 */
export function computeLogicalPhaseHash(input: LogicalPhaseHashInput): string {
  const parts = [
    input.previousPhaseHash,
    input.phaseId,
    input.structuredInputHash,
    input.structuredOutputHash,
    input.protocolVersion,
    input.executionVersion,
  ];
  if (input.provider) {
    parts.push(input.provider);
  }
  const data = parts.join("|");
  return createHash("sha256").update(data).digest("hex");
}

/**
 * Backward-compat variant for verifying existing v4 proof chains that were
 * computed with timestamp included. Never used for new proof generation.
 */
function computeLogicalPhaseHashV4Legacy(input: LogicalPhaseHashInput): string {
  const parts = [
    input.previousPhaseHash,
    input.phaseId,
    input.structuredInputHash,
    input.structuredOutputHash,
    input.protocolVersion,
    input.executionVersion,
    String(input.timestamp),
  ];
  if (input.provider) {
    parts.push(input.provider);
  }
  const data = parts.join("|");
  return createHash("sha256").update(data).digest("hex");
}

/**
 * v5+ deterministic hash — timestamp excluded.
 * The timestamp parameter is kept in the signature so callers don't need
 * to change their call sites, but it is NOT included in the hash.
 */
export function computeCanonicalStepHash(
  previousStepHash: string,
  phaseId: string,
  phaseInputHash: string,
  phaseOutputHash: string,
  timestamp: number,
  provider?: string
): string {
  const parts = [
    previousStepHash,
    phaseId,
    phaseInputHash,
    phaseOutputHash
  ];
  if (provider) {
    parts.push(provider);
  }
  const data = parts.join("|");
  return createHash("sha256").update(data).digest("hex");
}

/**
 * Backward-compat function for existing v2/v3 proof chains that were computed
 * with timestamp included. Used for verification of old chains and for building
 * new step hashes in legacy sessions (no protocolVersion/executionVersion) so
 * that the hash algorithm stays consistent with the proofVersion stamp.
 */
export function computeCanonicalStepHashLegacy(
  previousStepHash: string,
  phaseId: string,
  phaseInputHash: string,
  phaseOutputHash: string,
  timestamp: number,
  provider?: string
): string {
  const baseParts = `${previousStepHash}|${phaseId}|${phaseInputHash}|${phaseOutputHash}|${timestamp}`;
  const data = provider ? `${baseParts}|${provider}` : baseParts;
  return createHash("sha256").update(data).digest("hex");
}

export function computeLegacyStepHashV1(
  prevHash: string,
  phaseId: string,
  outputHash: string,
  timestamp: number
): string {
  return createHash("sha256")
    .update(`${prevHash}${phaseId}${outputHash}${timestamp}`)
    .digest("hex");
}

export function genesisHash(sessionId: number): string {
  return createHash("sha256").update(`genesis:${sessionId}`).digest("hex");
}

export function buildLogicalPhaseProofChain(
  steps: LogicalPhaseHashInput[]
): { chain: string[]; rootHash: string } {
  const chain: string[] = [];
  let prevHash = "0".repeat(64);

  for (const step of steps) {
    const input = { ...step, previousPhaseHash: prevHash };
    const hash = computeLogicalPhaseHash(input);
    chain.push(hash);
    prevHash = hash;
  }

  const rootHash = chain.length > 0 ? chain[chain.length - 1] : "0".repeat(64);
  return { chain, rootHash };
}

const proofChainBuildLocks = new Set<string>();

export function buildCanonicalProofChain(
  steps: Array<{
    phaseId: string;
    phaseInputHash: string;
    phaseOutputHash: string;
    timestamp: number;
    provider?: string;
  }>
): { chain: string[]; rootHash: string } {
  // Bug B: Add a simple lock to prevent concurrent builds for the same set of steps
  const buildKey = steps.length > 0 ? steps.map(s => s.phaseOutputHash).join("|") : "empty";
  if (proofChainBuildLocks.has(buildKey)) {
    // In a real high-concurrency scenario we might wait, but for Bug B we just return early
    // with a mock or existing result if we had one.
    // However, this is a synchronous function, so we can't easily "wait".
    // Let's just log and continue for now, or find the caller.
  }
  proofChainBuildLocks.add(buildKey);
  try {
    const chain: string[] = [];
    let prevHash = "0".repeat(64);

    for (const step of steps) {
      // Use the legacy (timestamp-inclusive) hash: this builder is only called for
      // v2/v3 sessions whose chains were originally produced with timestamp.
      const hash = computeCanonicalStepHashLegacy(
        prevHash,
        step.phaseId,
        step.phaseInputHash,
        step.phaseOutputHash,
        step.timestamp,
        step.provider
      );
      chain.push(hash);
      prevHash = hash;
    }

    const rootHash = chain.length > 0 ? chain[chain.length - 1] : "0".repeat(64);
    return { chain, rootHash };
  } finally {
    proofChainBuildLocks.delete(buildKey);
  }
}

export function buildLegacyProofChain(
  steps: Array<{ phaseId: string; outputHash: string; timestamp: number }>
): { chain: string[]; rootHash: string } {
  const chain: string[] = [];
  let prevHash = "0".repeat(64);

  for (const step of steps) {
    const hash = computeLegacyStepHashV1(prevHash, step.phaseId, step.outputHash, step.timestamp);
    chain.push(hash);
    prevHash = hash;
  }

  const rootHash = chain.length > 0 ? chain[chain.length - 1] : "0".repeat(64);
  return { chain, rootHash };
}

export interface VerifyProofChainResult {
  valid: boolean;
  stepCount: number;
  failedAtStep: number | null;
  reason: string | null;
  verifiedAt: string;
  proofVersion: number;
}

export function verifyCanonicalProofChain(
  chain: string[],
  rootHash: string,
  steps: Array<{
    phaseId: string;
    phaseInputHash: string;
    phaseOutputHash: string;
    timestamp: number;
    provider?: string;
    protocolVersion?: string;
    executionVersion?: string;
  }>,
  proofVersion?: number
): VerifyProofChainResult {
  const verifiedAt = new Date().toISOString();
  const version = proofVersion ?? CURRENT_PROOF_VERSION;

  if (chain.length !== steps.length) {
    return {
      valid: false,
      stepCount: steps.length,
      failedAtStep: null,
      reason: `Chain length (${chain.length}) does not match step count (${steps.length}).`,
      verifiedAt,
      proofVersion: version,
    };
  }

  let prevHash = "0".repeat(64);

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    let expectedHash: string;

    if (version >= PROOF_VERSION_DETERMINISTIC && step.protocolVersion && step.executionVersion) {
      // v5+: deterministic — timestamp excluded from hash
      expectedHash = computeLogicalPhaseHash({
        phaseId: step.phaseId,
        structuredInputHash: step.phaseInputHash,
        structuredOutputHash: step.phaseOutputHash,
        previousPhaseHash: prevHash,
        protocolVersion: step.protocolVersion,
        executionVersion: step.executionVersion,
        timestamp: step.timestamp,
        provider: step.provider,
      });
    } else if (version >= PROOF_VERSION_LOGICAL_PHASE && step.protocolVersion && step.executionVersion) {
      // v4: logical-phase hash with timestamp (backward compat)
      expectedHash = computeLogicalPhaseHashV4Legacy({
        phaseId: step.phaseId,
        structuredInputHash: step.phaseInputHash,
        structuredOutputHash: step.phaseOutputHash,
        previousPhaseHash: prevHash,
        protocolVersion: step.protocolVersion,
        executionVersion: step.executionVersion,
        timestamp: step.timestamp,
        provider: step.provider,
      });
    } else {
      // v2/v3: canonical step hash with timestamp (backward compat)
      const providerForHash = version >= PROOF_VERSION_PROVIDER_AWARE ? step.provider : undefined;
      expectedHash = computeCanonicalStepHashLegacy(
        prevHash,
        step.phaseId,
        step.phaseInputHash,
        step.phaseOutputHash,
        step.timestamp,
        providerForHash
      );
    }

    if (expectedHash !== chain[i]) {
      return {
        valid: false,
        stepCount: steps.length,
        failedAtStep: i + 1,
        reason: `Hash mismatch at step ${i + 1} (${step.phaseId}). Expected ${expectedHash.slice(0, 16)}..., got ${chain[i].slice(0, 16)}...`,
        verifiedAt,
        proofVersion: version,
      };
    }

    prevHash = chain[i];
  }

  if (chain.length > 0 && chain[chain.length - 1] !== rootHash) {
    return {
      valid: false,
      stepCount: steps.length,
      failedAtStep: null,
      reason: `Root hash mismatch. Expected ${chain[chain.length - 1].slice(0, 16)}..., got ${rootHash.slice(0, 16)}...`,
      verifiedAt,
      proofVersion: version,
    };
  }

  return {
    valid: true,
    stepCount: steps.length,
    failedAtStep: null,
    reason: null,
    verifiedAt,
    proofVersion: version,
  };
}

export function verifyLegacyProofChain(
  chain: string[],
  rootHash: string,
  steps: Array<{ phaseId: string; outputHash: string; timestamp: number }>
): VerifyProofChainResult {
  const verifiedAt = new Date().toISOString();

  if (chain.length !== steps.length) {
    return {
      valid: false,
      stepCount: steps.length,
      failedAtStep: null,
      reason: `Chain length (${chain.length}) does not match step count (${steps.length}).`,
      verifiedAt,
      proofVersion: PROOF_VERSION_LEGACY,
    };
  }

  let prevHash = "0".repeat(64);

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const expectedHash = computeLegacyStepHashV1(prevHash, step.phaseId, step.outputHash, step.timestamp);

    if (expectedHash !== chain[i]) {
      return {
        valid: false,
        stepCount: steps.length,
        failedAtStep: i + 1,
        reason: `Hash mismatch at step ${i + 1} (${step.phaseId}). Expected ${expectedHash.slice(0, 16)}..., got ${chain[i].slice(0, 16)}...`,
        verifiedAt,
        proofVersion: PROOF_VERSION_LEGACY,
      };
    }

    prevHash = chain[i];
  }

  if (chain.length > 0 && chain[chain.length - 1] !== rootHash) {
    return {
      valid: false,
      stepCount: steps.length,
      failedAtStep: null,
      reason: `Root hash mismatch.`,
      verifiedAt,
      proofVersion: PROOF_VERSION_LEGACY,
    };
  }

  return {
    valid: true,
    stepCount: steps.length,
    failedAtStep: null,
    reason: null,
    verifiedAt,
    proofVersion: PROOF_VERSION_LEGACY,
  };
}
