import { createHash, createHmac } from "crypto";

const PROOF_HMAC_SECRET = (() => {
  const secret = process.env.PROOF_HMAC_SECRET;
  if (!secret) {
    throw new Error("[FATAL] PROOF_HMAC_SECRET environment variable is required but not set. Set this secret before starting the server.");
  }
  return secret;
})();

export interface DecisionProofObject {
  proofVersion: number;
  protocolVersion: string;
  executionVersion: string;
  inputHash: string;
  decision: string;
  primaryRisk: string;
  reasoningFingerprint: string;
  constraintMap: Record<string, string>;
  confidence: number;
  executionHash: string;
  signature: string;
  timestamp: number;
  replay: {
    executionPath: string[];
    modelParameters: Record<string, unknown>;
    decisionStateSnapshot: Record<string, unknown>;
    inputHash: string;
  };
  sessionId: number;
  runId: string;
}

export interface DecisionProofInput {
  sessionId: number;
  input: string;
  decision: string;
  primaryRisk: string;
  reasoning: string;
  constraints: Record<string, string>;
  confidence: number;
  executionPath: string[];
  modelParameters: Record<string, unknown>;
  decisionState: Record<string, unknown>;
  protocolVersion?: string;
  executionVersion?: string;
}

export const DECISION_PROOF_VERSION = 1;

export function computeInputHash(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export function computeReasoningFingerprint(reasoning: string): string {
  const normalized = reasoning.replace(/\s+/g, " ").trim().toLowerCase();
  return createHash("sha256").update(normalized).digest("hex").slice(0, 32);
}

export function computeExecutionHash(proof: Omit<DecisionProofObject, "executionHash">): string {
  const fields = [
    proof.proofVersion.toString(),
    proof.protocolVersion,
    proof.executionVersion,
    proof.inputHash,
    proof.decision,
    proof.primaryRisk,
    proof.reasoningFingerprint,
    JSON.stringify(sortKeys(proof.constraintMap)),
    proof.confidence.toString(),
    proof.sessionId.toString(),
    JSON.stringify(proof.replay.executionPath),
    JSON.stringify(sortKeys(proof.replay.modelParameters)),
    JSON.stringify(sortKeys(proof.replay.decisionStateSnapshot)),
  ];
  return createHash("sha256").update(fields.join("|")).digest("hex");
}

export function computeExecutionHashLegacy(proof: Omit<DecisionProofObject, "executionHash">): string {
  const fields = [
    proof.proofVersion.toString(),
    proof.protocolVersion,
    proof.executionVersion,
    proof.inputHash,
    proof.decision,
    proof.primaryRisk,
    proof.reasoningFingerprint,
    JSON.stringify(sortKeys(proof.constraintMap)),
    proof.confidence.toString(),
    proof.timestamp.toString(),
    proof.sessionId.toString(),
    JSON.stringify(proof.replay.executionPath),
    JSON.stringify(sortKeys(proof.replay.modelParameters)),
    JSON.stringify(sortKeys(proof.replay.decisionStateSnapshot)),
  ];
  return createHash("sha256").update(fields.join("|")).digest("hex");
}

export function computeSignature(executionHash: string): string {
  return createHmac("sha256", PROOF_HMAC_SECRET).update(executionHash).digest("hex");
}

export function verifySignature(executionHash: string, signature: string): boolean {
  const expected = computeSignature(executionHash);
  return expected === signature;
}

function sortKeys(obj: Record<string, unknown>): Record<string, unknown> {
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(obj).sort()) {
    const val = obj[key];
    if (val && typeof val === "object" && !Array.isArray(val)) {
      sorted[key] = sortKeys(val as Record<string, unknown>);
    } else {
      sorted[key] = val;
    }
  }
  return sorted;
}

export function generateDecisionProof(input: DecisionProofInput): DecisionProofObject {
  const inputHash = computeInputHash(input.input);
  const reasoningFingerprint = computeReasoningFingerprint(input.reasoning);
  const timestamp = Date.now();

  const core = {
    proofVersion: DECISION_PROOF_VERSION,
    protocolVersion: input.protocolVersion || "1.1",
    executionVersion: input.executionVersion || "legacy",
    inputHash,
    decision: input.decision,
    primaryRisk: input.primaryRisk,
    reasoningFingerprint,
    constraintMap: input.constraints,
    confidence: input.confidence,
    signature: "",
    timestamp,
    replay: {
      executionPath: input.executionPath,
      modelParameters: input.modelParameters,
      decisionStateSnapshot: input.decisionState,
      inputHash,
    },
    sessionId: input.sessionId,
    runId: `RUN-${input.sessionId.toString().padStart(5, "0")}`,
  };

  const executionHash = computeExecutionHash(core);
  const signature = computeSignature(executionHash);

  return { ...core, executionHash, signature };
}

export interface VerifyDecisionProofResult {
  valid: boolean;
  status: "VALID" | "INVALID";
  mismatches: string[];
  verifiedAt: string;
  proofVersion: number;
  legacyHashMatch?: boolean;
}

export function verifyDecisionProof(proof: DecisionProofObject): VerifyDecisionProofResult {
  const verifiedAt = new Date().toISOString();
  const mismatches: string[] = [];

  const { executionHash, signature, ...rest } = proof;
  const recomputedHash = computeExecutionHash(rest as Omit<DecisionProofObject, "executionHash">);

  let legacyHashMatch = false;
  if (recomputedHash !== executionHash) {
    const legacyHash = computeExecutionHashLegacy(rest as Omit<DecisionProofObject, "executionHash">);
    if (legacyHash === executionHash) {
      legacyHashMatch = true;
    } else {
      mismatches.push(`execution_hash: expected ${recomputedHash.slice(0, 16)}..., got ${executionHash.slice(0, 16)}...`);
    }
  }

  if (signature) {
    if (!verifySignature(executionHash, signature)) {
      mismatches.push("signature: HMAC signature verification failed — proof may be forged or tampered");
    }
  } else {
    mismatches.push("signature: missing — proof authenticity cannot be verified");
  }

  const recomputedInputHash = computeInputHash("");
  if (proof.inputHash === recomputedInputHash && proof.decision !== "") {
    mismatches.push("input_hash: appears to be empty input but decision is non-empty");
  }

  if (proof.replay.inputHash !== proof.inputHash) {
    mismatches.push(`replay.input_hash: does not match top-level input_hash (${proof.replay.inputHash.slice(0, 16)}... vs ${proof.inputHash.slice(0, 16)}...)`);
  }

  if (proof.confidence < 0 || proof.confidence > 100) {
    mismatches.push(`confidence: out of range (${proof.confidence})`);
  }

  if (proof.timestamp <= 0) {
    mismatches.push(`timestamp: invalid (${proof.timestamp})`);
  }

  const result: VerifyDecisionProofResult = {
    valid: mismatches.length === 0,
    status: mismatches.length === 0 ? "VALID" : "INVALID",
    mismatches,
    verifiedAt,
    proofVersion: proof.proofVersion,
  };

  if (legacyHashMatch) {
    result.legacyHashMatch = true;
  }

  return result;
}
