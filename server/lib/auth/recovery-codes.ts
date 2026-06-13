import { randomBytes, createHash } from "crypto";
import bcrypt from "bcrypt";

export function generateRecoveryCodes(): string[] {
  const codes: string[] = [];
  for (let i = 0; i < 10; i++) {
    codes.push(randomBytes(4).toString("hex").toUpperCase());
  }
  return codes;
}

/**
 * Hashes a recovery code using bcrypt (Task C6).
 * This replaces the legacy SHA-256 hashing.
 */
export async function hashRecoveryCode(code: string): Promise<string> {
  return bcrypt.hash(code.toUpperCase(), 12);
}

/**
 * Legacy SHA-256 hashing for backward compatibility.
 */
export function hashRecoveryCodeLegacy(code: string): string {
  return createHash("sha256").update(code.toUpperCase()).digest("hex");
}

/**
 * Compares a plain recovery code against a hashed one.
 * Supports both bcrypt (new) and SHA-256 (legacy) hashes.
 */
export async function compareRecoveryCode(plainCode: string, hashedCode: string): Promise<boolean> {
  // First try bcrypt
  const isBcrypt = await bcrypt.compare(plainCode.toUpperCase(), hashedCode).catch(() => false);
  if (isBcrypt) return true;

  // Fallback to legacy SHA-256
  const legacyHash = hashRecoveryCodeLegacy(plainCode);
  return legacyHash === hashedCode;
}
