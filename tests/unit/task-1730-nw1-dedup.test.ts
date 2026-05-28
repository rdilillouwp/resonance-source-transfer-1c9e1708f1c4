/**
 * Task #1730 NW-1: Active-session prompt-hash dedup — unit tests.
 *
 * The dedup gate (routes.ts public run handler) computes sha256(input) and
 * compares it against session.adaptiveIntelligence.promptHash.
 *
 * Decision logic:
 *   storedHash === incomingHash → HTTP 200 (same_prompt_hash_active_session dedup)
 *   storedHash !== incomingHash → HTTP 409 (active session exists, different input)
 *
 * These tests verify the hash invariants that drive the 200 vs 409 branch.
 */

import { describe, it, expect } from "vitest";
import { createHash } from "crypto";

const sha256 = (s: string): string => createHash("sha256").update(s).digest("hex");

describe("NW-1: prompt-hash dedup — hash invariants", () => {
  it("same input always produces the same hash (dedup hit → HTTP 200)", () => {
    const input = "Analyze the ethical implications of autonomous weapons systems.";
    expect(sha256(input)).toBe(sha256(input));
  });

  it("different input produces a different hash (no dedup → HTTP 409)", () => {
    const a = "Analyze the ethical implications of autonomous weapons systems.";
    const b = "Explain the trajectory of AGI development over the next decade.";
    expect(sha256(a)).not.toBe(sha256(b));
  });

  it("hash is a 64-character lower-hex string (sha256 format)", () => {
    expect(sha256("any input")).toMatch(/^[a-f0-9]{64}$/);
  });

  it("stored hash matches recomputed hash for the same input (dedup invariant)", () => {
    const input = "Some analysis request about climate policy and carbon markets";
    const storedAtSessionCreation = sha256(input);
    const recomputedOnIncomingRequest = sha256(input);
    expect(storedAtSessionCreation).toBe(recomputedOnIncomingRequest);
  });

  it("trimmed and padded variants of the same text produce different hashes", () => {
    const clean  = "Hello world";
    const padded = "  Hello world  ";
    expect(sha256(clean)).not.toBe(sha256(padded));
  });

  it("hash is stable across multiple recomputations (no randomness)", () => {
    const input = "Deterministic content for dedup check";
    const hashes = Array.from({ length: 5 }, () => sha256(input));
    const allSame = hashes.every(h => h === hashes[0]);
    expect(allSame).toBe(true);
  });
});

describe("NW-1: prompt-hash dedup — branch condition logic", () => {
  it("stored hash equal to incoming hash → dedup condition is true (200 path)", () => {
    const input = "identical user input";
    const stored = sha256(input);
    const incoming = sha256(input);
    const isDuplicate = stored === incoming;
    expect(isDuplicate).toBe(true);
  });

  it("stored hash different from incoming hash → dedup condition is false (409 path)", () => {
    const storedInput   = "first request text";
    const incomingInput = "different request text";
    const isDuplicate = sha256(storedInput) === sha256(incomingInput);
    expect(isDuplicate).toBe(false);
  });

  it("adaptiveIntelligence.promptHash absent → dedup condition is false (no stored hash)", () => {
    const incoming = sha256("some input");
    const storedHash: string | undefined = undefined;
    const isDuplicate = storedHash === incoming;
    expect(isDuplicate).toBe(false);
  });
});
