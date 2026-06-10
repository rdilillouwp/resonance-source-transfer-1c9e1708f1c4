// Task #907 — Request identity / fingerprinting for in-flight coalescing.
//
// A robust fingerprint determines when two provider requests are "truly
// identical" for the purposes of coalescing. Two requests share a
// fingerprint only when their provider, model, message content, sampling
// params, and (when present) phase/subcall context are byte-identical
// after canonical JSON serialization.
//
// Core invariant — if two calls are not materially identical, they MUST
// NOT collide on the same fingerprint. The fingerprint INCLUDES every
// dimension whose value would legally cause the upstream model to return
// a different response. It does NOT include process-local fields such as
// AbortSignal, timing, or per-request retry counters.

import { createHash } from "node:crypto";
import type { ModelMessage, ContentBlock } from "./openai";

export interface FingerprintInput {
  provider: string;
  model: string;
  maxTokens?: number;
  messages: ModelMessage[];
  /** Optional phase id for the per-phase coalescing class (Task #907 §4). */
  phaseId?: string;
  /** Optional subcall purpose (e.g. "synthesis_prep", "repair"). */
  subcallType?: string;
  /**
   * Task #907 — credential scope. The coalescer is process-global, so two
   * concurrent BYOK requests for different end-users with byte-identical
   * prompts MUST NOT share an upstream execution: that would leak one
   * user's quota / API key context into another user's response path and
   * break per-tenant accounting + auth isolation. We pin the fingerprint
   * to a stable, non-reversible hash of the effective credential identity
   * (server-key sentinel for shared-server calls, sha256 of the user key
   * material for BYOK calls). The raw key MUST NOT be passed through —
   * only its hash.
   */
  credentialScope: string;
  /**
   * Task #907 — explicit attempt index. Retry attempts that share the
   * same prompt (e.g. transparent transient-failure retry) MUST NOT be
   * coalesced across attempts: each attempt is an independent sample of
   * the upstream model. The retry-manager passes the current attempt
   * counter; one-off callers default to 0.
   */
  attempt?: number;
  /**
   * Task #1924 — governor complexity tier. Included in the fingerprint
   * because tier can alter the upstream request body (e.g. Anthropic
   * extended-thinking block is added for HIGH, absent for MEDIUM/LOW).
   * Two calls with identical prompts but different tiers MUST NOT
   * coalesce — they will produce materially different request bodies.
   */
  governorTier?: string;
}

export interface ProviderRequestFingerprint {
  provider_key: string;
  model_key: string;
  phase_id?: string;
  subcall_type?: string;
  credential_scope: string;
  attempt: number;
  prompt_hash: string;
  /** Canonical hash of the full fingerprint object (used as map key). */
  hash: string;
}

/**
 * Task #907 — derive a stable, non-reversible scope token for a request's
 * effective credential.
 *
 * Contract:
 *   - Pass `undefined` (or empty string) when no credential material is
 *     available at the call site → returns the server sentinel
 *     `server:<provider>`. Use this only when you do not know the
 *     effective key (e.g. mocked tests, fingerprint-only utilities).
 *   - Pass any non-empty key material — server key OR BYOK key — to
 *     bind the fingerprint to that exact credential identity. The
 *     output is `byok:<provider>:<sha256(key)>`. The `byok:` prefix
 *     is a historical label meaning "key-bound scope"; it does NOT
 *     imply the key originated from an end user. The raw key is
 *     never returned or logged.
 *
 * Production callers (`callModel`) pass `effectiveServerKey ?? userApiKey`
 * so that BOTH server-keyed and BYOK calls hash the actual key in use.
 * This prevents cross-tenant collapse and gives distinct shared-server
 * deployments distinct scopes if their keys differ.
 */
export function deriveCredentialScope(
  provider: string,
  apiKey: string | undefined,
): string {
  if (!apiKey) return `server:${provider}`;
  return `byok:${provider}:${sha256Hex(apiKey)}`;
}

function normalizeContent(content: string | ContentBlock[]): unknown {
  if (typeof content === "string") return { t: "s", v: content };
  return {
    t: "b",
    v: content.map((b) => {
      if (b.type === "text") return ["text", b.text];
      if (b.type === "image_url") return ["image_url", b.image_url.url];
      return ["unknown"];
    }),
  };
}

function canonicalMessages(messages: ModelMessage[]): unknown[] {
  return messages.map((m) => [m.role, normalizeContent(m.content)]);
}

function sha256Hex(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

/**
 * Compute a fingerprint that is stable across identical calls and unique
 * across calls that differ in any output-affecting dimension.
 */
export function computeRequestFingerprint(
  input: FingerprintInput,
): ProviderRequestFingerprint {
  const promptCanonical = JSON.stringify(canonicalMessages(input.messages));
  const promptHash = sha256Hex(promptCanonical);
  const attempt = input.attempt ?? 0;
  const compositeCanonical = JSON.stringify({
    p: input.provider,
    m: input.model,
    mt: input.maxTokens ?? null,
    ph: input.phaseId ?? null,
    sc: input.subcallType ?? null,
    cs: input.credentialScope,
    a: attempt,
    // Task #1924 — tier alters the upstream request body for some providers
    // (Anthropic thinking block, o3 substitution). Include it so calls
    // with differing tiers but identical prompts get distinct fingerprints
    // and are never coalesced into the wrong-tier response.
    gt: input.governorTier ?? null,
    h: promptHash,
  });
  const hash = sha256Hex(compositeCanonical);
  return {
    provider_key: input.provider,
    model_key: input.model,
    phase_id: input.phaseId,
    subcall_type: input.subcallType,
    credential_scope: input.credentialScope,
    attempt,
    prompt_hash: promptHash,
    hash,
  };
}
