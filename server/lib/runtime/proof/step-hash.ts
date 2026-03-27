import { createHash } from "crypto";

export const PROOF_VERSION_LEGACY = 1;
export const PROOF_VERSION_CANONICAL = 2;
export const PROOF_VERSION_PROVIDER_AWARE = 3;
export const CURRENT_PROOF_VERSION = PROOF_VERSION_PROVIDER_AWARE;

export function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function computeCanonicalStepHash(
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

export function buildCanonicalProofChain(
  steps: Array<{
    phaseId: string;
    phaseInputHash: string;
    phaseOutputHash: string;
    timestamp: number;
    provider?: string;
  }>
): { chain: string[]; rootHash: string } {
  const chain: string[] = [];
  let prevHash = "0".repeat(64);

  for (const step of steps) {
    const hash = computeCanonicalStepHash(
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

export function verifyCanonicalProofChain(
  chain: string[],
  rootHash: string,
  steps: Array<{
    phaseId: string;
    phaseInputHash: string;
    phaseOutputHash: string;
    timestamp: number;
    provider?: string;
  }>,
  proofVersion?: number
): {
  valid: boolean;
  stepCount: number;
  failedAtStep: number | null;
  reason: string | null;
  verifiedAt: string;
  proofVersion: number;
} {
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
    const providerForHash = version >= PROOF_VERSION_PROVIDER_AWARE ? step.provider : undefined;
    const expectedHash = computeCanonicalStepHash(
      prevHash,
      step.phaseId,
      step.phaseInputHash,
      step.phaseOutputHash,
      step.timestamp,
      providerForHash
    );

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
): {
  valid: boolean;
  stepCount: number;
  failedAtStep: number | null;
  reason: string | null;
  verifiedAt: string;
  proofVersion: number;
} {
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
