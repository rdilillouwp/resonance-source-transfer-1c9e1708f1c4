import { createHash } from "node:crypto";

/**
 * Immutable identity for one user task across phases, retries, cache lookups,
 * semantic verification and synthesis.  It intentionally excludes generated
 * model text: only owner-supplied/runtime-authoritative values participate.
 */
export interface SealedTaskIdentity {
  version: 1;
  sessionId: number;
  originalInputSha256: string;
  normalizedInputSha256: string;
  routeFamily: string | null;
  routeProfile: string | null;
  collectivePlanId: string | null;
  executionGeneration: number;
  identityHash: string;
  sealedAt: string;
}

export interface TaskIdentityInput {
  sessionId: number;
  originalInput: string;
  routeFamily?: string | null;
  routeProfile?: string | null;
  collectivePlanId?: string | null;
  executionGeneration: number;
  sealedAt?: string;
}

export function normalizeTaskInput(input: string): string {
  return input.normalize("NFKC").replace(/\s+/g, " ").trim();
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function createSealedTaskIdentity(input: TaskIdentityInput): SealedTaskIdentity {
  const sealedAt = input.sealedAt ?? new Date().toISOString();
  const normalized = normalizeTaskInput(input.originalInput);
  const originalInputSha256 = sha256(input.originalInput);
  const normalizedInputSha256 = sha256(normalized);
  // The task identity hash contains only task-immutable values.  Plan IDs and
  // execution generations are recorded as seal-time provenance but are allowed
  // to advance through an explicitly authorised plan extension / worker handoff
  // without changing what the user's task *is*.
  const immutableCanonical = {
    version: 1 as const,
    sessionId: input.sessionId,
    originalInputSha256,
    normalizedInputSha256,
    routeFamily: input.routeFamily ?? null,
    routeProfile: input.routeProfile ?? null,
  };
  return {
    ...immutableCanonical,
    collectivePlanId: input.collectivePlanId ?? null,
    executionGeneration: input.executionGeneration,
    identityHash: sha256(JSON.stringify(immutableCanonical)),
    sealedAt,
  };
}

export function verifySealedTaskIdentity(
  identity: SealedTaskIdentity | null | undefined,
  input: TaskIdentityInput,
): { valid: boolean; errors: string[] } {
  if (!identity) return { valid: false, errors: ["task identity is missing"] };
  const expected = createSealedTaskIdentity({ ...input, sealedAt: identity.sealedAt });
  const errors: string[] = [];
  if (identity.version !== 1) errors.push(`unsupported version=${String(identity.version)}`);
  if (identity.sessionId !== expected.sessionId) errors.push("sessionId mismatch");
  if (identity.originalInputSha256 !== expected.originalInputSha256) errors.push("original input hash mismatch");
  if (identity.normalizedInputSha256 !== expected.normalizedInputSha256) errors.push("normalized input hash mismatch");
  if (identity.routeFamily !== expected.routeFamily) errors.push("routeFamily mismatch");
  if (identity.routeProfile !== expected.routeProfile) errors.push("routeProfile mismatch");
  // collectivePlanId and executionGeneration are provenance-at-seal.  They are
  // deliberately not task-identity equality conditions because a legitimate
  // runtime materiality extension advances both while preserving the same task.
  if (identity.identityHash !== expected.identityHash) errors.push("identityHash mismatch");
  return { valid: errors.length === 0, errors };
}

/**
 * Clean-room corruption retry input.  This deliberately excludes prior model
 * outputs and continuation prose.  The immutable identity remains visible to
 * the model as an integrity instruction but no generated content is trusted.
 */
export function buildCleanRoomCorruptionRetryInput(args: {
  identity: SealedTaskIdentity;
  originalUserInput: string;
  phaseId: string;
  corruptionReasons: readonly { category?: string; reason?: string }[];
  attempt: number;
}): string {
  const reasons = args.corruptionReasons
    .map(reason => `- ${reason.category ?? "unknown"}: ${reason.reason ?? "unspecified"}`)
    .join("\n");
  return [
    "TASK-IDENTITY CLEAN-ROOM RECOVERY",
    `Task identity: ${args.identity.identityHash}`,
    `Session: ${args.identity.sessionId}`,
    `Plan: ${args.identity.collectivePlanId ?? "none"}`,
    `Phase: ${args.phaseId}`,
    `Recovery attempt: ${args.attempt}`,
    "",
    "The prior attempt was discarded and MUST NOT be continued, summarized, or imitated.",
    "Use only the immutable original request below and the current phase definition.",
    "Do not infer a music/media task unless the original request explicitly contains one.",
    "Detected corruption:",
    reasons || "- unspecified task/domain mismatch",
    "",
    "ORIGINAL USER REQUEST (AUTHORITATIVE):",
    args.originalUserInput,
  ].join("\n");
}
