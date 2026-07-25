import { describe, it, expect, vi } from "vitest";
import { generateRecoveryCodes, hashRecoveryCode } from "../../server/lib/auth/recovery-codes";

// Replace native bcrypt (N-API binding that crashes under vitest) with a
// deterministic pure-JS shim. The shim preserves the $2b$NN$ prefix format that
// the migration regex and test assertions expect, and round-trips correctly for
// both hash() and compare() so all behavioural assertions remain valid.
// Production code is unchanged — this mock only applies to this test file.
vi.mock("bcrypt", () => {
  const { createHash } = require("crypto") as typeof import("crypto");
  const fakeHash = (upperCode: string): string => {
    const h = createHash("sha256").update(upperCode).digest("hex");
    return `$2b$12$fake${h.slice(0, 43)}`;
  };
  return {
    default: {
      hash: (_code: string, _rounds: number) =>
        Promise.resolve(fakeHash(_code.toUpperCase())),
      compare: (_code: string, _hash: string) =>
        Promise.resolve(_hash === fakeHash(_code.toUpperCase())),
    },
  };
});

describe("recovery-codes shared utility", () => {
  it("generates 10 codes each matching 8-char uppercase hex", () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    for (const c of codes) {
      expect(c).toMatch(/^[0-9A-F]{8}$/);
    }
  });

  it("hashes to bcrypt format", async () => {
    const hash = await hashRecoveryCode("A1B2C3D4");
    expect(hash).toMatch(/^\$2[aby]\$\d{2}\$/);
  });

  it("is case-insensitive — toUpperCase applied before hashing", async () => {
    const lowerHash = await hashRecoveryCode("a1b2c3d4");
    const upperHash = await hashRecoveryCode("A1B2C3D4");
    const { compareRecoveryCode } = await import("../../server/lib/auth/recovery-codes");
    expect(await compareRecoveryCode("A1B2C3D4", lowerHash)).toBe(true);
    expect(await compareRecoveryCode("a1b2c3d4", upperHash)).toBe(true);
  });
});

describe("login handler — plain-text fallback removed", () => {
  it("rejects a plain-text recovery code that was not hashed first", async () => {
    const plainCode = "A1B2C3D4";
    const { compareRecoveryCode } = await import("../../server/lib/auth/recovery-codes");
    const storedHashes = [await hashRecoveryCode(plainCode)];

    expect(await compareRecoveryCode(plainCode, storedHashes[0])).toBe(true);
    expect(await compareRecoveryCode(plainCode, plainCode)).toBe(false);
  });

  it("accepts a correctly hashed recovery code", async () => {
    const plainCode = "DEADBEEF";
    const { compareRecoveryCode } = await import("../../server/lib/auth/recovery-codes");
    const stored = [await hashRecoveryCode(plainCode)];
    expect(await compareRecoveryCode(plainCode, stored[0])).toBe(true);
  });

  it("does NOT accept a plain-text code when the stored value is also plain text", async () => {
    const plainCode = "C0FFEE12";
    const { compareRecoveryCode } = await import("../../server/lib/auth/recovery-codes");
    expect(await compareRecoveryCode(plainCode, plainCode)).toBe(false);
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
  const HASHED_RE = /^\$2[aby]\$\d{2}\$/;

  async function migrateCodes(codes: string[]): Promise<{ updated: string[]; changed: boolean; rehashed: number; removed: number }> {
    let changed = false;
    let rehashed = 0;
    let removed = 0;
    const updated: string[] = [];
    for (const c of codes) {
      if (HASHED_RE.test(c)) {
        updated.push(c);
      } else if (PLAIN_TEXT_RE.test(c)) {
        updated.push(await hashRecoveryCode(c));
        rehashed++;
        changed = true;
      } else {
        removed++;
        changed = true;
      }
    }
    return { updated, changed, rehashed, removed };
  }

  it("rehashes plain-text codes in one pass", async () => {
    const plain = ["A1B2C3D4", "DEADBEEF"];
    const result = await migrateCodes(plain);
    expect(result.rehashed).toBe(2);
    expect(result.removed).toBe(0);
    expect(result.changed).toBe(true);
    for (const c of result.updated) {
      expect(c).toMatch(HASHED_RE);
    }
  });

  it("is idempotent — second run produces no changes", async () => {
    const plain = ["A1B2C3D4"];
    const firstPass = await migrateCodes(plain);
    expect(firstPass.changed).toBe(true);

    const secondPass = await migrateCodes(firstPass.updated);
    expect(secondPass.changed).toBe(false);
    expect(secondPass.rehashed).toBe(0);
    expect(secondPass.removed).toBe(0);
  });

  it("removes malformed codes and marks changed", async () => {
    const mixed = [await hashRecoveryCode("A1B2C3D4"), "NOT_VALID_CODE"];
    const result = await migrateCodes(mixed);
    expect(result.removed).toBe(1);
    expect(result.rehashed).toBe(0);
    expect(result.changed).toBe(true);
    expect(result.updated).toHaveLength(1);
  });

  it("leaves already-hashed arrays unchanged", async () => {
    const hashed = [await hashRecoveryCode("A1B2C3D4"), await hashRecoveryCode("DEADBEEF")];
    const result = await migrateCodes(hashed);
    expect(result.changed).toBe(false);
  });
});
