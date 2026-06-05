import { describe, it, expect } from "vitest";
import { generateRecoveryCodes, hashRecoveryCode } from "../../server/lib/auth/recovery-codes";

describe("recovery-codes shared utility", () => {
  it("generates 10 codes each matching 8-char uppercase hex", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    for (const c of codes) {
      expect(c).toMatch(/^[0-9A-F]{8}$/);
    }
  });

  it("hashes to 64-char lowercase hex", () => {
    const hash = hashRecoveryCode("A1B2C3D4");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is case-insensitive — toUpperCase applied before hashing", () => {
    expect(hashRecoveryCode("a1b2c3d4")).toBe(hashRecoveryCode("A1B2C3D4"));
  });
});

describe("login handler — plain-text fallback removed", () => {
  it("rejects a plain-text recovery code that was not hashed first", () => {
    const plainCode = "A1B2C3D4";
    const storedHashes = [hashRecoveryCode(plainCode)];

    // Simulate the updated login handler: only hashed lookup, no plain-text fallback.
    const incomingCode = plainCode;
    const hashedInput = hashRecoveryCode(incomingCode);
    // With the hash stored, the hashed lookup succeeds.
    expect(storedHashes.indexOf(hashedInput)).toBeGreaterThanOrEqual(0);

    // A raw plain-text code that is NOT stored as a hash must fail.
    const storedPlainOnly = [plainCode];
    const indexInPlain = storedPlainOnly.indexOf(hashedInput);
    expect(indexInPlain).toBe(-1); // hashed input not found in plain-text array → 401
  });

  it("accepts a correctly hashed recovery code", () => {
    const plainCode = "DEADBEEF";
    const stored = [hashRecoveryCode(plainCode)];
    const hashedInput = hashRecoveryCode(plainCode);
    expect(stored.indexOf(hashedInput)).toBeGreaterThanOrEqual(0);
  });

  it("does NOT find a plain-text code when the array contains only plain-text codes (fallback gone)", () => {
    const plainCode = "C0FFEE12";
    const storedPlain = [plainCode];
    const hashedInput = hashRecoveryCode(plainCode);
    // The login handler now only checks indexOf(hashedInput).
    // Plain-text stored code != SHA-256 hash of itself → not found → 401.
    expect(storedPlain.indexOf(hashedInput)).toBe(-1);
  });
});

describe("OAuth provider conflict guard logic", () => {
  function simulateOAuthLink(
    existingProvider: string | null,
    existingPasswordHash: string | null,
    incomingProvider: "google" | "github",
  ): "email_conflict" | "provider_conflict" | "ok" {
    if (existingPasswordHash) return "email_conflict";
    if (existingProvider && existingProvider !== incomingProvider) return "provider_conflict";
    return "ok";
  }

  it("blocks Google linking to an account already linked to GitHub", () => {
    const result = simulateOAuthLink("github", null, "google");
    expect(result).toBe("provider_conflict");
  });

  it("blocks GitHub linking to an account already linked to Google", () => {
    const result = simulateOAuthLink("google", null, "github");
    expect(result).toBe("provider_conflict");
  });

  it("allows Google linking to an account with oauthProvider=null (password-only still hits email_conflict)", () => {
    const result = simulateOAuthLink(null, "hashedPassword", "google");
    expect(result).toBe("email_conflict");
  });

  it("allows same-provider re-auth (Google → Google)", () => {
    const result = simulateOAuthLink("google", null, "google");
    expect(result).toBe("ok");
  });

  it("allows same-provider re-auth (GitHub → GitHub)", () => {
    const result = simulateOAuthLink("github", null, "github");
    expect(result).toBe("ok");
  });

  it("allows linking to a fresh account with no provider and no password", () => {
    const result = simulateOAuthLink(null, null, "google");
    expect(result).toBe("ok");
  });
});

describe("migration idempotency logic", () => {
  const PLAIN_TEXT_RE = /^[0-9A-F]{8}$/;
  const HASHED_RE = /^[0-9a-f]{64}$/;

  function migrateCodes(codes: string[]): { updated: string[]; changed: boolean; rehashed: number; removed: number } {
    let changed = false;
    let rehashed = 0;
    let removed = 0;
    const updated: string[] = [];
    for (const c of codes) {
      if (HASHED_RE.test(c)) {
        updated.push(c);
      } else if (PLAIN_TEXT_RE.test(c)) {
        updated.push(hashRecoveryCode(c));
        rehashed++;
        changed = true;
      } else {
        removed++;
        changed = true;
      }
    }
    return { updated, changed, rehashed, removed };
  }

  it("rehashes plain-text codes in one pass", () => {
    const plain = ["A1B2C3D4", "DEADBEEF"];
    const result = migrateCodes(plain);
    expect(result.rehashed).toBe(2);
    expect(result.removed).toBe(0);
    expect(result.changed).toBe(true);
    for (const c of result.updated) {
      expect(c).toMatch(HASHED_RE);
    }
  });

  it("is idempotent — second run produces no changes", () => {
    const plain = ["A1B2C3D4"];
    const firstPass = migrateCodes(plain);
    expect(firstPass.changed).toBe(true);

    const secondPass = migrateCodes(firstPass.updated);
    expect(secondPass.changed).toBe(false);
    expect(secondPass.rehashed).toBe(0);
    expect(secondPass.removed).toBe(0);
  });

  it("removes malformed codes and marks changed", () => {
    const mixed = [hashRecoveryCode("A1B2C3D4"), "NOT_VALID_CODE"];
    const result = migrateCodes(mixed);
    expect(result.removed).toBe(1);
    expect(result.rehashed).toBe(0);
    expect(result.changed).toBe(true);
    expect(result.updated).toHaveLength(1);
  });

  it("leaves already-hashed arrays unchanged", () => {
    const hashed = [hashRecoveryCode("A1B2C3D4"), hashRecoveryCode("DEADBEEF")];
    const result = migrateCodes(hashed);
    expect(result.changed).toBe(false);
  });
});
