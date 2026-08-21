import type { Express, Request, Response } from "express";
import { storage } from "./storage";
import { db } from "./db";
import { sql } from "drizzle-orm";
import { z } from "zod";
import bcrypt from "bcrypt";
import { randomUUID, randomBytes } from "crypto";
import { generateRecoveryCodes, hashRecoveryCode, compareRecoveryCode } from "./lib/auth/recovery-codes";
import { TOTP, Secret } from "otpauth";
import QRCode from "qrcode";
import { encryptTotpSecret, decryptTotpSecret } from "./lib/crypto/totp-encryption";
import { getTransporter, getFromAddress } from "./lib/email-service";
import { sendMailWithTimeout } from "./lib/email-send-with-timeout";
import { fetchWithTimeout } from "./lib/runtime/fetch-with-timeout";

// Task #1104 — every external network call from the auth surface now
// has a hard wall-clock ceiling. OAuth providers and SMTP servers can
// (and do) hang in production; without a ceiling, an unresponsive
// upstream pinned the inbound HTTP request for the lifetime of the
// connection. SMTP gets one bounded retry inside sendMailWithTimeout;
// OAuth fetches do NOT retry (idempotency + side-effect risk).
const OAUTH_FETCH_TIMEOUT_MS = 10_000;
const SMTP_SEND_TIMEOUT_MS = 10_000;

const BCRYPT_ROUNDS = 12;

const AUTH_COOKIE = "resonance_auth";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: SESSION_TTL_MS,
};

const LOGIN_MAX_ATTEMPTS = 5;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const EMAIL_ACTION_MAX_ATTEMPTS = 5;
const EMAIL_ACTION_WINDOW_MS = 15 * 60 * 1000;
// Tighter per-email limit for password reset: max 5 emails per hour per address.
const EMAIL_RESET_PER_EMAIL_MAX_ATTEMPTS = 5;
const EMAIL_RESET_PER_EMAIL_WINDOW_MS = 60 * 60 * 1000;
async function checkLoginRateLimit(key: string): Promise<{ allowed: boolean; retryAfterMs?: number }> {
  const result = await storage.checkAndIncrementRateLimit(key, LOGIN_MAX_ATTEMPTS, LOGIN_WINDOW_MS);
  if (!result.allowed) {
    const retryAfterMs = Math.max(0, result.resetAt.getTime() - Date.now());
    return { allowed: false, retryAfterMs };
  }
  return { allowed: true };
}
async function checkEmailActionRateLimit(key: string): Promise<{ allowed: boolean; retryAfterMs?: number }> {
  const result = await storage.checkAndIncrementRateLimit(key, EMAIL_ACTION_MAX_ATTEMPTS, EMAIL_ACTION_WINDOW_MS);
  if (!result.allowed) {
    const retryAfterMs = Math.max(0, result.resetAt.getTime() - Date.now());
    return { allowed: false, retryAfterMs };
  }
  return { allowed: true };
}
async function checkEmailResetPerEmailRateLimit(key: string): Promise<{ allowed: boolean; retryAfterMs?: number }> {
  const result = await storage.checkAndIncrementRateLimit(key, EMAIL_RESET_PER_EMAIL_MAX_ATTEMPTS, EMAIL_RESET_PER_EMAIL_WINDOW_MS);
  if (!result.allowed) {
    const retryAfterMs = Math.max(0, result.resetAt.getTime() - Date.now());
    return { allowed: false, retryAfterMs };
  }
  return { allowed: true };
}

async function clearLoginAttempts(key: string): Promise<void> {
  await storage.clearRateLimit(key);
}

const OAUTH_STATE_COOKIE = "resonance_oauth_state";
const OAUTH_STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 10 * 60 * 1000,
};

function getCookies(req: Request): Record<string, string | undefined> {
  return req.cookies || {};
}

function getAuthToken(req: Request): string | undefined {
  return getCookies(req).resonance_auth;
}

async function createAuthSession(accountId: number): Promise<string> {
  const token = randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.execute(sql`INSERT INTO auth_sessions (token, account_id, expires_at) VALUES (${token}, ${accountId}, ${expiresAt})`);
  return token;
}

export async function deleteAuthSession(token: string): Promise<void> {
  await db.execute(sql`DELETE FROM auth_sessions WHERE token = ${token}`);
}

const SESSION_IDLE_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000; // 7 days idle = expired

async function getSessionAccountId(token: string): Promise<number | null> {
  const result = await db.execute(
    sql`SELECT account_id, last_active_at FROM auth_sessions WHERE token = ${token} AND expires_at > NOW()`
  );
  const rows = result.rows as { account_id: number; last_active_at: string | null }[];
  if (!rows.length) return null;

  const lastActive = rows[0].last_active_at ? new Date(rows[0].last_active_at).getTime() : 0;
  if (lastActive > 0 && Date.now() - lastActive > SESSION_IDLE_EXPIRY_MS) {
    return null;
  }

  db.execute(sql`UPDATE auth_sessions SET last_active_at = NOW() WHERE token = ${token}`)
    .catch((err: unknown) => {
      console.error("[auth] Failed to update last_active_at:", err instanceof Error ? err.message : String(err));
    });

  return rows[0].account_id;
}

type AuthAccountInfo = {
  id: number;
  email: string;
  displayName: string | null;
  role: string;
  emailVerified: boolean;
  totpEnabled: boolean;
  oauthProvider: string | null;
  inviteCodeId: number | null;
};

export async function getAuthenticatedAccount(req: Request): Promise<AuthAccountInfo | null> {
  const token = getAuthToken(req);
  if (!token) return null;
  const accountId = await getSessionAccountId(token);
  if (!accountId) return null;
  const account = await storage.getAccountById(accountId);
  if (!account) {
    await deleteAuthSession(token);
    return null;
  }
  return {
    id: account.id,
    email: account.email,
    displayName: account.displayName,
    role: account.role,
    emailVerified: account.emailVerified,
    totpEnabled: account.totpEnabled,
    oauthProvider: account.oauthProvider,
    inviteCodeId: account.inviteCodeId,
  };
}

export async function requireAuthAccount(req: Request, res: Response): Promise<AuthAccountInfo | null> {
  const account = await getAuthenticatedAccount(req);
  if (!account) {
    res.status(401).json({ message: "Authentication required." });
    return null;
  }
  return account;
}

export async function requireAdminAccount(req: Request, res: Response): Promise<boolean> {
  const account = await getAuthenticatedAccount(req);
  if (!account || account.role !== "admin") {
    res.status(404).end();
    return false;
  }
  return true;
}

export async function checkIsAdmin(req: Request): Promise<boolean> {
  const account = await getAuthenticatedAccount(req);
  return account?.role === "admin";
}

function getAppUrl(): string {
  const domain = process.env.REPLIT_DOMAINS?.split(",")[0] || process.env.REPLIT_DEV_DOMAIN || "localhost:5000";
  const protocol = domain.includes("localhost") ? "http" : "https";
  return `${protocol}://${domain}`;
}

async function sendVerificationEmail(email: string, token: string): Promise<boolean> {
  const transporter = getTransporter();
  if (!transporter) {
    console.log(`[auth] Verification email skipped (SMTP not configured).`);
    return false;
  }
  const url = `${getAppUrl()}/api/auth/verify-email?token=${token}`;
  try {
    await sendMailWithTimeout(transporter, {
      from: getFromAddress(),
      to: email,
      subject: "Verify your RESONANCE account",
      html: `<p>Click the link below to verify your email address:</p><p><a href="${url}">${url}</a></p><p>This link expires in 24 hours.</p>`,
    }, { timeoutMs: SMTP_SEND_TIMEOUT_MS });
    return true;
  } catch (err) {
    console.error("[auth] Failed to send verification email:", err);
    return false;
  }
}

async function sendPasswordResetEmail(email: string, token: string): Promise<boolean> {
  const transporter = getTransporter();
  if (!transporter) {
    console.log(`[auth] Password reset email skipped (SMTP not configured).`);
    return false;
  }
  const url = `${getAppUrl()}/reset-password?token=${token}`;
  try {
    await sendMailWithTimeout(transporter, {
      from: getFromAddress(),
      to: email,
      subject: "Reset your RESONANCE password",
      html: `<p>Click the link below to reset your password:</p><p><a href="${url}">${url}</a></p><p>This link expires in 1 hour. If you did not request this, you can ignore this email.</p>`,
    }, { timeoutMs: SMTP_SEND_TIMEOUT_MS });
    return true;
  } catch (err) {
    console.error("[auth] Failed to send reset email:", err);
    return false;
  }
}

async function sendSensitiveOpChallengeEmail(email: string, token: string): Promise<boolean> {
  const transporter = getTransporter();
  if (!transporter) {
    console.log(`[auth] Sensitive-op challenge email skipped (SMTP not configured). Token: ${token}`);
    return false;
  }
  try {
    await sendMailWithTimeout(transporter, {
      from: getFromAddress(),
      to: email,
      subject: "RESONANCE security verification",
      html: `<p>A security-sensitive change was requested on your account. Use the verification token below to confirm this action:</p><p style="font-family:monospace;font-size:1.1em;letter-spacing:0.05em;">${token}</p><p>This token expires in 10 minutes. If you did not initiate this action, your session may be compromised — change your password immediately.</p>`,
    }, { timeoutMs: SMTP_SEND_TIMEOUT_MS });
    return true;
  } catch (err) {
    console.error("[auth] Failed to send sensitive-op challenge email:", err);
    return false;
  }
}


export async function ensureAccountTables(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS accounts (
      id SERIAL PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      display_name TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      email_verified BOOLEAN NOT NULL DEFAULT false,
      email_verification_token TEXT,
      email_verification_expires TIMESTAMP,
      oauth_provider TEXT,
      oauth_provider_id TEXT,
      totp_secret TEXT,
      totp_enabled BOOLEAN NOT NULL DEFAULT false,
      recovery_codes JSONB,
      invite_code_id INTEGER REFERENCES invite_codes(id),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `).catch(err => console.error("[auth] Failed to create accounts table:", err));

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS password_reset_tokens (
      id SERIAL PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES accounts(id),
      token TEXT NOT NULL UNIQUE,
      expires_at TIMESTAMP NOT NULL,
      used_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `).catch(err => console.error("[auth] Failed to create password_reset_tokens table:", err));

  await db.execute(sql`
    ALTER TABLE sessions ADD COLUMN IF NOT EXISTS account_id INTEGER REFERENCES accounts(id)
  `).catch(err => console.error("[auth] Failed to add account_id to sessions:", err));

  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS idx_sessions_account_id ON sessions(account_id) WHERE account_id IS NOT NULL
  `).catch((e: unknown) => console.warn("[auth] idx_sessions_account_id creation skipped:", (e instanceof Error ? e.message : String(e))));

  await db.execute(sql`
    ALTER TABLE user_sessions ADD COLUMN IF NOT EXISTS account_id INTEGER REFERENCES accounts(id)
  `).catch(err => console.error("[auth] Failed to add account_id to user_sessions:", err));

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS auth_sessions (
      id SERIAL PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      account_id INTEGER NOT NULL REFERENCES accounts(id),
      expires_at TIMESTAMP NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `).catch(err => console.error("[auth] Failed to create auth_sessions table:", err));

  await db.execute(sql`
    ALTER TABLE invite_codes ADD COLUMN IF NOT EXISTS referral_slug TEXT UNIQUE
  `).catch((e: unknown) => console.warn("[auth] invite_codes.referral_slug migration skipped:", (e instanceof Error ? e.message : String(e))));

  await db.execute(sql`
    ALTER TABLE access_requests ADD COLUMN IF NOT EXISTS referred_by TEXT
  `).catch((e: unknown) => console.warn("[auth] access_requests.referred_by migration skipped:", (e instanceof Error ? e.message : String(e))));

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS rewards_claimed (
      id SERIAL PRIMARY KEY,
      invite_code_id INTEGER NOT NULL REFERENCES invite_codes(id),
      reward_type TEXT NOT NULL,
      metadata JSONB,
      granted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL,
      UNIQUE(invite_code_id, reward_type)
    )
  `).catch(err => console.error("[auth] Failed to create rewards_claimed table:", err));

  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS referrals (
      id SERIAL PRIMARY KEY,
      referrer_invite_code_id INTEGER NOT NULL REFERENCES invite_codes(id),
      referred_access_request_id INTEGER REFERENCES access_requests(id),
      referred_invite_code_id INTEGER REFERENCES invite_codes(id),
      referred_completed_run BOOLEAN NOT NULL DEFAULT false,
      reward_granted BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL
    )
  `).catch(err => console.error("[auth] Failed to create referrals table:", err));
}

// Task #2320 — named override that lets an operator explicitly accept the
// risk of booting production with a passwordless admin account. Truthy value
// is the literal string "true"; anything else (including unset) is treated
// as "not overridden". Gated purely on NODE_ENV === "production" so
// development/test environments are unaffected unless they explicitly set
// NODE_ENV to "production" themselves (i.e. opt into production-like
// enforcement).
export const ADMIN_ALLOW_PASSWORDLESS_BOOT_ENV = "ADMIN_ALLOW_PASSWORDLESS_BOOT";

export async function seedAdminAccount(): Promise<void> {
  const adminEmail = process.env.ADMIN_EMAIL;
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminEmail) return;

  const isProduction = process.env.NODE_ENV === "production";

  const existing = await storage.getAccountByEmail(adminEmail);
  if (existing) {
    if (existing.role !== "admin") {
      await storage.updateAccount(existing.id, { role: "admin" });
      console.log(`[auth] Updated existing account ${adminEmail} to admin role.`);
    }
    // Step 3: an admin account created before this fix (or created via the
    // passwordless override) may already carry a null password hash. Detect
    // and warn loudly rather than silently leaving a passwordless admin in
    // place. This does not block boot — it is informational only.
    if (isProduction && !existing.passwordHash) {
      console.error(
        `[SECURITY] WARNING: passwordless_admin_account_detected — existing admin account (${adminEmail}) ` +
        `has NO password hash set. This account cannot authenticate via password login until ADMIN_PASSWORD ` +
        `is set and the account is updated (or another auth mechanism is configured). This is a security risk.`,
      );
    }
    return;
  }

  if (isProduction && !adminPassword) {
    if (process.env[ADMIN_ALLOW_PASSWORDLESS_BOOT_ENV] !== "true") {
      console.error(
        `[SECURITY] FATAL: admin_boot_refused_passwordless — ADMIN_EMAIL is configured (${adminEmail}) but ` +
        `ADMIN_PASSWORD is not set. Refusing to boot in production and create a passwordless admin account. ` +
        `Set ADMIN_PASSWORD, or set ${ADMIN_ALLOW_PASSWORDLESS_BOOT_ENV}=true to explicitly override this ` +
        `check (NOT recommended — this creates an administrative account with no password).`,
      );
      process.exit(1);
      return;
    }
    console.error(
      `[SECURITY] WARNING: admin_boot_passwordless_override_used — ${ADMIN_ALLOW_PASSWORDLESS_BOOT_ENV} is ` +
      `set. Booting in PRODUCTION and creating a PASSWORDLESS admin account (${adminEmail}, role=admin, ` +
      `email-verified). This is a significant security risk and should be resolved immediately by setting ` +
      `ADMIN_PASSWORD.`,
    );
  }

  const passwordHash = adminPassword ? await bcrypt.hash(adminPassword, BCRYPT_ROUNDS) : null;
  await storage.createAccount({
    email: adminEmail.toLowerCase(),
    passwordHash,
    displayName: "Admin",
    role: "admin",
    emailVerified: true,
  });
  console.log(`[auth] Seeded admin account: ${adminEmail}`);
}

export async function registerAuthRoutes(app: Express): Promise<void> {
  const registerSchema = z.object({
    email: z.string().email(),
    password: z.string().min(8),
    displayName: z.string().min(1).max(100),
  });

  app.post("/api/auth/register", async (req: Request, res: Response) => {
    try {
      const ip = req.ip || req.socket.remoteAddress || "unknown";
      const ipRateCheck = await checkLoginRateLimit(`register:${ip}`);
      if (!ipRateCheck.allowed) {
        return res.status(429).json({
          message: "Too many registration attempts. Please try again later.",
          retryAfterMs: ipRateCheck.retryAfterMs,
        });
      }
      const parsed = registerSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid input.", errors: parsed.error.flatten().fieldErrors });
      }
      const { email, password, displayName: rawDisplayName } = parsed.data;
      const displayName = rawDisplayName.replace(/<[^>]*>/g, "").trim();
      if (!displayName) {
        return res.status(400).json({ message: "Invalid input.", errors: { displayName: ["Display name cannot be empty after sanitization."] } });
      }
      const normalizedEmail = email.toLowerCase();

      const existing = await storage.getAccountByEmail(normalizedEmail);
      if (existing) {
        return res.status(409).json({ message: "An account with this email already exists." });
      }

      const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
      const verificationToken = randomUUID();
      const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);

      const account = await storage.createAccount({
        email: normalizedEmail,
        passwordHash,
        displayName,
        emailVerificationToken: verificationToken,
        emailVerificationExpires: verificationExpires,
      });

      await sendVerificationEmail(normalizedEmail, verificationToken);

      const authToken = await createAuthSession(account.id);
      res.cookie(AUTH_COOKIE, authToken, AUTH_COOKIE_OPTIONS);

      const sessionToken = getCookies(req).resonance_session;
      if (sessionToken) {
        const userSession = await storage.getUserSessionByToken(sessionToken);
        if (userSession) {
          await db.execute(sql`UPDATE user_sessions SET account_id = ${account.id} WHERE session_token = ${sessionToken} AND account_id IS NULL`);
          await db.execute(sql`UPDATE sessions SET account_id = ${account.id} WHERE user_session_id = ${userSession.id} AND account_id IS NULL`);
          if (!account.inviteCodeId) {
            await storage.updateAccount(account.id, { inviteCodeId: userSession.inviteCodeId });
          }
        }
      }

      res.status(201).json({
        id: account.id,
        email: account.email,
        displayName: account.displayName,
        role: account.role,
        emailVerified: account.emailVerified,
        totpEnabled: account.totpEnabled,
      });
    } catch (err: any) {
      console.error("[auth] Register error:", err);
      res.status(500).json({ message: "Registration failed." });
    }
  });

  const loginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
    totpCode: z.string().optional(),
  });

  app.post("/api/auth/login", async (req: Request, res: Response) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid input." });
      }
      const { email, password, totpCode } = parsed.data;
      const normalizedEmail = email.toLowerCase();

      const ip = req.ip || req.socket.remoteAddress || "unknown";
      const rateLimitKey = `${ip}:${normalizedEmail}`;
      const rateCheck = await checkLoginRateLimit(rateLimitKey);
      if (!rateCheck.allowed) {
        const retryMinutes = Math.ceil((rateCheck.retryAfterMs || 0) / 60000);
        return res.status(429).json({ message: `Too many login attempts. Please try again in ${retryMinutes} ${retryMinutes === 1 ? "minute" : "minutes"}.` });
      }

      const account = await storage.getAccountByEmail(normalizedEmail);
      if (!account || !account.passwordHash) {
        storage.createAuditLog({ sessionId: null, action: "auth_fail", details: { reason: "invalid_credentials", ip } }).catch(() => {});
        return res.status(401).json({ message: "Invalid email or password." });
      }

      const valid = await bcrypt.compare(password, account.passwordHash);
      if (!valid) {
        storage.createAuditLog({ sessionId: null, action: "auth_fail", details: { reason: "invalid_credentials", ip } }).catch(() => {});
        return res.status(401).json({ message: "Invalid email or password." });
      }

      if (account.totpEnabled && account.totpSecret) {
        if (!totpCode) {
          return res.status(200).json({ requires2FA: true });
        }

        const totp = new TOTP({
          issuer: "RESONANCE",
          label: account.email,
          algorithm: "SHA1",
          digits: 6,
          period: 30,
          secret: Secret.fromBase32(decryptTotpSecret(account.totpSecret)),
        });

        const delta = totp.validate({ token: totpCode, window: 1 });
        if (delta === null) {
          const recoveryResult = await storage.consumeRecoveryCode(account.id, totpCode);
          if (recoveryResult !== "consumed") {
            storage.createAuditLog({ sessionId: null, action: "auth_fail", details: { reason: "invalid_2fa", ip, accountId: account.id } }).catch(() => {});
            return res.status(401).json({ message: "Invalid 2FA code." });
          }
        }
      }

      await clearLoginAttempts(rateLimitKey);
      const authToken = await createAuthSession(account.id);
      res.cookie(AUTH_COOKIE, authToken, AUTH_COOKIE_OPTIONS);

      const sessionToken = getCookies(req).resonance_session;
      if (sessionToken) {
        const userSession = await storage.getUserSessionByToken(sessionToken);
        if (userSession) {
          await db.execute(sql`UPDATE user_sessions SET account_id = ${account.id} WHERE session_token = ${sessionToken} AND account_id IS NULL`);
          await db.execute(sql`UPDATE sessions SET account_id = ${account.id} WHERE user_session_id = ${userSession.id} AND account_id IS NULL`);
          if (!account.inviteCodeId) {
            await storage.updateAccount(account.id, { inviteCodeId: userSession.inviteCodeId });
          }
        }
      }

      res.json({
        id: account.id,
        email: account.email,
        displayName: account.displayName,
        role: account.role,
        emailVerified: account.emailVerified,
        totpEnabled: account.totpEnabled,
      });
    } catch (err: any) {
      console.error("[auth] Login error:", err);
      res.status(500).json({ message: "Login failed." });
    }
  });

  app.post("/api/auth/logout", async (req: Request, res: Response) => {
    const token = getAuthToken(req);
    if (token) {
      await deleteAuthSession(token);
    }
    res.clearCookie(AUTH_COOKIE, { path: "/" });
    res.json({ ok: true });
  });

  app.get("/api/auth/me", async (req: Request, res: Response) => {
    const account = await getAuthenticatedAccount(req);
    if (!account) {
      return res.status(401).json({ message: "Not authenticated." });
    }
    const fullAccount = await storage.getAccountById(account.id);
    const hasPassword = !!fullAccount?.passwordHash;
    const requires2FASetup = account.role === "admin" && !account.totpEnabled;
    res.json({
      ...account,
      hasPassword,
      requires2FASetup,
    });
  });

  app.get("/api/auth/verify-email", async (req: Request, res: Response) => {
    const token = req.query.token as string;
    if (!token) {
      return res.status(400).json({ message: "Missing token." });
    }

    try {
      const result = await db.execute(sql`
        SELECT id, email_verification_expires FROM accounts
        WHERE email_verification_token = ${token}
        LIMIT 1
      `);
      const rows = result.rows as { id: number; email_verification_expires: string | null }[];
      const row = rows[0];
      if (!row) {
        return res.status(400).json({ message: "Invalid or expired verification token." });
      }
      if (row.email_verification_expires && new Date(row.email_verification_expires) < new Date()) {
        return res.status(400).json({ message: "Verification token has expired." });
      }

      await storage.updateAccount(row.id, {
        emailVerified: true,
        emailVerificationToken: null,
        emailVerificationExpires: null,
      });

      try {
        const account = await storage.getAccountById(row.id);
        if (account?.inviteCodeId) {
          const { grantReward } = await import("./lib/rewards");
          await grantReward(account.inviteCodeId, "verified_profile", {
            accountId: account.id,
            email: account.email,
          });
        }
      } catch (rewardErr) {
        console.error("[auth] Failed to grant verified_profile reward:", rewardErr);
      }

      res.redirect("/?verified=true");
    } catch (err: any) {
      console.error("[auth] Email verification error:", err);
      res.status(500).json({ message: "Verification failed." });
    }
  });

  app.post("/api/auth/resend-verification", async (req: Request, res: Response) => {
    const account = await requireAuthAccount(req, res);
    if (!account) return;

    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const rateLimitKey = `resend-verify:${ip}`;
    const rateCheck = await checkEmailActionRateLimit(rateLimitKey);
    if (!rateCheck.allowed) {
      const retryMinutes = Math.ceil((rateCheck.retryAfterMs || 0) / 60000);
      return res.status(429).json({ message: `Too many requests. Please try again in ${retryMinutes} ${retryMinutes === 1 ? "minute" : "minutes"}.` });
    }

    if (account.emailVerified) {
      return res.json({ message: "Email is already verified." });
    }

    const verificationToken = randomUUID();
    const verificationExpires = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await storage.updateAccount(account.id, {
      emailVerificationToken: verificationToken,
      emailVerificationExpires: verificationExpires,
    });

    await sendVerificationEmail(account.email, verificationToken);
    res.json({ message: "Verification email sent." });
  });

  app.post("/api/auth/forgot-password", async (req: Request, res: Response) => {
    const { email } = req.body;
    if (!email || typeof email !== "string") {
      return res.status(400).json({ message: "Email is required." });
    }

    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const ipRateLimitKey = `forgot-pw:ip:${ip}`;
    const ipRateCheck = await checkEmailActionRateLimit(ipRateLimitKey);
    if (!ipRateCheck.allowed) {
      const retryMinutes = Math.ceil((ipRateCheck.retryAfterMs || 0) / 60000);
      return res.status(429).json({ message: `Too many requests. Please try again in ${retryMinutes} ${retryMinutes === 1 ? "minute" : "minutes"}.` });
    }

    if (email && typeof email === "string") {
      const emailRateLimitKey = `forgot-pw:email:${email.toLowerCase().trim()}`;
      const emailRateCheck = await checkEmailResetPerEmailRateLimit(emailRateLimitKey);
      if (!emailRateCheck.allowed) {
        const retryMinutes = Math.ceil((emailRateCheck.retryAfterMs || 0) / 60000);
        return res.status(429).json({ message: `Too many requests. Please try again in ${retryMinutes} ${retryMinutes === 1 ? "minute" : "minutes"}.` });
      }
    }

    const account = await storage.getAccountByEmail(email.toLowerCase());
    res.json({ message: "If an account with that email exists, a reset link has been sent." });

    if (account) {
      await storage.invalidatePasswordResetTokensByAccountId(account.id);
      const token = randomUUID();
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      await storage.createPasswordResetToken({
        accountId: account.id,
        token,
        expiresAt,
      });
      await sendPasswordResetEmail(account.email, token);
    }
  });

  const resetPasswordSchema = z.object({
    token: z.string(),
    password: z.string().min(8),
  });

  app.post("/api/auth/reset-password", async (req: Request, res: Response) => {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Invalid input." });
    }

    const { token, password } = parsed.data;
    const resetToken = await storage.consumePasswordResetToken(token);
    if (!resetToken) {
      return res.status(400).json({ message: "Invalid or expired reset token." });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await storage.updateAccount(resetToken.accountId, { passwordHash });

    await db.execute(sql`DELETE FROM auth_sessions WHERE account_id = ${resetToken.accountId}`);
    // updateAccount revokes bearer tokens in place. Debit receipts retain the
    // referenced user_session principal as immutable financial authority.

    res.json({ message: "Password reset successfully. All active sessions have been signed out." });
  });

  app.post("/api/auth/sensitive-op-challenge", async (req: Request, res: Response) => {
    const account = await requireAuthAccount(req, res);
    if (!account) return;

    const rlKey = `sensitive-op-challenge:${account.id}`;
    const rlResult = await storage.checkAndIncrementRateLimit(rlKey, 3, 10 * 60 * 1000);
    if (!rlResult.allowed) {
      return res.status(429).json({ message: "Too many requests. Please wait before requesting another verification code." });
    }

    const token = randomUUID();
    const expires = new Date(Date.now() + 10 * 60 * 1000);
    await storage.setSensitiveOpChallenge(account.id, token, expires);
    await sendSensitiveOpChallengeEmail(account.email, token);

    res.json({ message: "A verification code has been sent to your email address." });
  });

  const setPasswordSchema = z.object({
    password: z.string().min(8),
    code: z.string().optional(),
    challengeToken: z.string().optional(),
  });

  app.post("/api/auth/set-password", async (req: Request, res: Response) => {
    const account = await requireAuthAccount(req, res);
    if (!account) return;

    const parsed = setPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ message: "Password must be at least 8 characters." });
    }

    const fullAccount = await storage.getAccountById(account.id);
    if (fullAccount?.passwordHash) {
      return res.status(400).json({ message: "Account already has a password. Use forgot password to change it." });
    }

    if (fullAccount?.totpEnabled && fullAccount.totpSecret) {
      const { code } = parsed.data;
      if (!code) {
        return res.status(403).json({ message: "Your account has 2FA enabled. Provide your current authenticator code to set a password.", requiresTotp: true });
      }
      const rlKey = `set-password-2fa:${account.id}`;
      const rlResult = await storage.checkAndIncrementRateLimit(rlKey, 5, 15 * 60 * 1000);
      if (!rlResult.allowed) {
        return res.status(429).json({ message: "Too many attempts. Please wait before retrying." });
      }
      const totp = new TOTP({
        issuer: "RESONANCE",
        label: account.email,
        algorithm: "SHA1",
        digits: 6,
        period: 30,
        secret: Secret.fromBase32(decryptTotpSecret(fullAccount.totpSecret)),
      });
      const delta = totp.validate({ token: code, window: 1 });
      if (delta === null) {
        return res.status(401).json({ message: "Invalid authenticator code." });
      }
    } else {
      const { challengeToken } = parsed.data;
      if (!challengeToken) {
        return res.status(403).json({ message: "Email verification required. Request a verification code first.", requiresChallenge: true });
      }
      const rlKey = `set-password-challenge:${account.id}`;
      const rlResult = await storage.checkAndIncrementRateLimit(rlKey, 5, 15 * 60 * 1000);
      if (!rlResult.allowed) {
        return res.status(429).json({ message: "Too many attempts. Please wait before retrying." });
      }
      const consumed = await storage.consumeSensitiveOpChallenge(account.id, challengeToken);
      if (!consumed) {
        return res.status(401).json({ message: "Invalid or expired verification code." });
      }
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, BCRYPT_ROUNDS);
    await storage.updateAccount(account.id, { passwordHash });

    res.json({ message: "Password set successfully." });
  });

  app.post("/api/auth/link-sessions", async (req: Request, res: Response) => {
    const account = await requireAuthAccount(req, res);
    if (!account) return;

    const sessionToken = getCookies(req).resonance_session;
    if (!sessionToken) {
      return res.status(200).json({ linked: false, reason: "no_active_invite_session" });
    }

    const userSession = await storage.getUserSessionByToken(sessionToken);
    if (!userSession) {
      return res.status(400).json({ message: "Invalid session token." });
    }

    await db.execute(sql`UPDATE user_sessions SET account_id = ${account.id} WHERE session_token = ${sessionToken} AND account_id IS NULL`);
    await db.execute(sql`UPDATE sessions SET account_id = ${account.id} WHERE user_session_id = ${userSession.id} AND account_id IS NULL`);

    if (!account.inviteCodeId) {
      await storage.updateAccount(account.id, { inviteCodeId: userSession.inviteCodeId });
    }

    res.json({ message: "Sessions linked to your account." });
  });

  app.post("/api/auth/session-token", async (req: Request, res: Response) => {
    try {
      const account = await getAuthenticatedAccount(req);
      if (!account) {
        return res.status(401).json({ message: "Authentication required." });
      }

      const existingSessionToken = getCookies(req).resonance_session;
      // This marker is display-only and never authorizes admin APIs; those
      // continue to check account.role server-side. It must nevertheless
      // reflect the canonical account role so an administrator is not rendered
      // as a standard invite user by the public application.
      const isAdmin = account.role === "admin";
      if (existingSessionToken) {
        const existingSession = await storage.getUserSessionByToken(existingSessionToken);
        if (existingSession) {
          if (existingSession.isAdmin !== isAdmin) {
            await db.execute(sql`
              UPDATE user_sessions
              SET is_admin = ${isAdmin}
              WHERE id = ${existingSession.id}
            `);
          }
          return res.json({
            token: existingSessionToken,
            isAdmin,
          });
        }
      }

      let inviteCodeId = account.inviteCodeId;
      if (!inviteCodeId) {
        const systemCode = "__ACCOUNT_" + account.id + "__";
        let systemInvite = await storage.getInviteCodeByCode(systemCode);
        if (!systemInvite) {
          systemInvite = await storage.createInviteCode(
            `Account #${account.id} auto-access`,
            9999,
            systemCode
          );
        }
        inviteCodeId = systemInvite.id;
        await storage.updateAccount(account.id, { inviteCodeId: systemInvite.id });
      }

      const token = randomUUID();
      await db.execute(
        sql`INSERT INTO user_sessions (invite_code_id, account_id, session_token, terms_accepted_at, is_admin)
            VALUES (${inviteCodeId}, ${account.id}, ${token}, NOW(), ${isAdmin})`
      );

      const RESONANCE_COOKIE_OPTIONS = {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict" as const,
        path: "/",
        maxAge: 7 * 24 * 60 * 60 * 1000,
      };
      res.cookie("resonance_session", token, RESONANCE_COOKIE_OPTIONS);

      return res.json({
        token,
        isAdmin,
      });
    } catch (err: any) {
      console.error("[auth] session-token error:", err);
      return res.status(500).json({ message: "Failed to create session." });
    }
  });

  app.get("/api/auth/oauth/google", (req: Request, res: Response) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    const redirectUri = `${getAppUrl()}/api/auth/oauth/google/callback`;
    if (!clientId) {
      return res.status(503).json({ message: "Google OAuth is not configured." });
    }
    const state = randomBytes(16).toString("hex");
    res.cookie(OAUTH_STATE_COOKIE, state, OAUTH_STATE_COOKIE_OPTIONS);
    const url = `https://accounts.google.com/o/oauth2/v2/auth?` +
      `client_id=${encodeURIComponent(clientId)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&response_type=code` +
      `&scope=${encodeURIComponent("openid email profile")}` +
      `&access_type=offline` +
      `&state=${encodeURIComponent(state)}`;
    res.redirect(url);
  });

  app.get("/api/auth/oauth/google/callback", async (req: Request, res: Response) => {
    const code = req.query.code as string;
    const state = req.query.state as string;
    const cookieState = getCookies(req)[OAUTH_STATE_COOKIE];
    res.clearCookie(OAUTH_STATE_COOKIE, { path: "/" });
    if (!code || !state || !cookieState || state !== cookieState) return res.redirect("/login?error=oauth_failed");

    const clientId = process.env.GOOGLE_CLIENT_ID;
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
    const redirectUri = `${getAppUrl()}/api/auth/oauth/google/callback`;

    if (!clientId || !clientSecret) return res.redirect("/login?error=oauth_not_configured");

    try {
      const tokenRes = await fetchWithTimeout("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code, client_id: clientId, client_secret: clientSecret,
          redirect_uri: redirectUri, grant_type: "authorization_code",
        }),
      }, { timeoutMs: OAUTH_FETCH_TIMEOUT_MS, label: "google-oauth:token" });
      const tokenData = await tokenRes.json() as Record<string, string>;
      if (!tokenData.access_token) return res.redirect("/login?error=oauth_failed");

      const userRes = await fetchWithTimeout("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      }, { timeoutMs: OAUTH_FETCH_TIMEOUT_MS, label: "google-oauth:userinfo" });
      const userData = await userRes.json() as { email?: string; id?: string; name?: string; verified_email?: boolean };
      if (!userData.email || !userData.verified_email) return res.redirect("/login?error=oauth_failed");

      let account = await storage.getAccountByOAuth("google", userData.id || "");
      if (!account) {
        account = await storage.getAccountByEmail(userData.email.toLowerCase());
        if (account) {
          if (!account.oauthProvider) {
            // A password-protected account already owns this email. Refuse auto-linking
            // without explicit authentication to prevent account takeover.
            return res.redirect("/login?error=oauth_email_conflict");
          }
          if (account.oauthProvider !== "google") {
            // Account is already linked to a different OAuth provider. Refuse cross-provider
            // linkage to prevent account takeover via a different OAuth identity.
            return res.redirect("/login?error=oauth_provider_conflict");
          }
          await storage.updateAccount(account.id, {
            oauthProvider: "google",
            oauthProviderId: userData.id,
          });
        } else {
          account = await storage.createAccount({
            email: userData.email.toLowerCase(),
            displayName: userData.name || userData.email,
            oauthProvider: "google",
            oauthProviderId: userData.id,
            emailVerified: true,
          });
        }
      }

      const authToken = await createAuthSession(account!.id);
      res.cookie(AUTH_COOKIE, authToken, AUTH_COOKIE_OPTIONS);

      const sessionToken = getCookies(req).resonance_session;
      if (sessionToken) {
        const userSession = await storage.getUserSessionByToken(sessionToken);
        if (userSession) {
          await db.execute(sql`UPDATE user_sessions SET account_id = ${account!.id} WHERE session_token = ${sessionToken} AND account_id IS NULL`);
          await db.execute(sql`UPDATE sessions SET account_id = ${account!.id} WHERE user_session_id = ${userSession.id} AND account_id IS NULL`);
          if (!account!.inviteCodeId) {
            await storage.updateAccount(account!.id, { inviteCodeId: userSession.inviteCodeId });
          }
        }
      }

      res.redirect("/");
    } catch (err) {
      console.error("[auth] Google OAuth error:", err);
      res.redirect("/login?error=oauth_failed");
    }
  });

  app.get("/api/auth/oauth/github", (req: Request, res: Response) => {
    const clientId = process.env.GITHUB_CLIENT_ID;
    const redirectUri = `${getAppUrl()}/api/auth/oauth/github/callback`;
    if (!clientId) {
      return res.status(503).json({ message: "GitHub OAuth is not configured." });
    }
    const state = randomBytes(16).toString("hex");
    res.cookie(OAUTH_STATE_COOKIE, state, OAUTH_STATE_COOKIE_OPTIONS);
    const url = `https://github.com/login/oauth/authorize?` +
      `client_id=${encodeURIComponent(clientId)}` +
      `&redirect_uri=${encodeURIComponent(redirectUri)}` +
      `&scope=${encodeURIComponent("read:user user:email")}` +
      `&state=${encodeURIComponent(state)}`;
    res.redirect(url);
  });

  app.get("/api/auth/oauth/github/callback", async (req: Request, res: Response) => {
    const code = req.query.code as string;
    const state = req.query.state as string;
    const cookieState = getCookies(req)[OAUTH_STATE_COOKIE];
    res.clearCookie(OAUTH_STATE_COOKIE, { path: "/" });
    if (!code || !state || !cookieState || state !== cookieState) return res.redirect("/login?error=oauth_failed");

    const clientId = process.env.GITHUB_CLIENT_ID;
    const clientSecret = process.env.GITHUB_CLIENT_SECRET;

    if (!clientId || !clientSecret) return res.redirect("/login?error=oauth_not_configured");

    try {
      const tokenRes = await fetchWithTimeout("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code }),
      }, { timeoutMs: OAUTH_FETCH_TIMEOUT_MS, label: "github-oauth:token" });
      const tokenData = await tokenRes.json() as Record<string, string>;
      if (!tokenData.access_token) return res.redirect("/login?error=oauth_failed");

      const userRes = await fetchWithTimeout("https://api.github.com/user", {
        headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: "application/json" },
      }, { timeoutMs: OAUTH_FETCH_TIMEOUT_MS, label: "github-oauth:user" });
      const userData = await userRes.json() as { id?: number; email?: string; name?: string; login?: string };

      const emailsRes = await fetchWithTimeout("https://api.github.com/user/emails", {
        headers: { Authorization: `Bearer ${tokenData.access_token}`, Accept: "application/json" },
      }, { timeoutMs: OAUTH_FETCH_TIMEOUT_MS, label: "github-oauth:emails" });
      const emails = await emailsRes.json() as { email: string; primary: boolean; verified: boolean }[];
      const verifiedPrimary = emails.find(e => e.primary && e.verified);
      const email = verifiedPrimary?.email;
      if (!email) return res.redirect("/login?error=oauth_failed");

      let account = await storage.getAccountByOAuth("github", String(userData.id));
      if (!account) {
        account = await storage.getAccountByEmail(email.toLowerCase());
        if (account) {
          if (!account.oauthProvider) {
            // A password-protected account already owns this email. Refuse auto-linking
            // without explicit authentication to prevent account takeover.
            return res.redirect("/login?error=oauth_email_conflict");
          }
          if (account.oauthProvider !== "github") {
            // Account is already linked to a different OAuth provider. Refuse cross-provider
            // linkage to prevent account takeover via a different OAuth identity.
            return res.redirect("/login?error=oauth_provider_conflict");
          }
          await storage.updateAccount(account.id, {
            oauthProvider: "github",
            oauthProviderId: String(userData.id),
          });
        } else {
          account = await storage.createAccount({
            email: email.toLowerCase(),
            displayName: userData.name || userData.login || email,
            oauthProvider: "github",
            oauthProviderId: String(userData.id),
            emailVerified: true,
          });
        }
      }

      const authToken = await createAuthSession(account!.id);
      res.cookie(AUTH_COOKIE, authToken, AUTH_COOKIE_OPTIONS);

      const sessionToken = getCookies(req).resonance_session;
      if (sessionToken) {
        const userSession = await storage.getUserSessionByToken(sessionToken);
        if (userSession) {
          await db.execute(sql`UPDATE user_sessions SET account_id = ${account!.id} WHERE session_token = ${sessionToken} AND account_id IS NULL`);
          await db.execute(sql`UPDATE sessions SET account_id = ${account!.id} WHERE user_session_id = ${userSession.id} AND account_id IS NULL`);
          if (!account!.inviteCodeId) {
            await storage.updateAccount(account!.id, { inviteCodeId: userSession.inviteCodeId });
          }
        }
      }

      res.redirect("/");
    } catch (err) {
      console.error("[auth] GitHub OAuth error:", err);
      res.redirect("/login?error=oauth_failed");
    }
  });

  app.post("/api/auth/2fa/setup", async (req: Request, res: Response) => {
    const account = await requireAuthAccount(req, res);
    if (!account) return;

    try {
      const fullAccount = await storage.getAccountById(account.id);

      if (fullAccount?.totpEnabled && fullAccount.totpSecret) {
        const { code } = req.body as { code?: string };
        if (!code || typeof code !== "string") {
          return res.status(403).json({ message: "2FA is already enabled. Provide your current authenticator code to replace it.", requiresTotp: true });
        }
        const rlSetupKey = `2fa-setup-replace:${account.id}`;
        const rlSetupResult = await storage.checkAndIncrementRateLimit(rlSetupKey, 5, 15 * 60 * 1000);
        if (!rlSetupResult.allowed) {
          return res.status(429).json({ message: "Too many attempts. Please wait before retrying." });
        }
        const existingTotp = new TOTP({
          issuer: "RESONANCE",
          label: account.email,
          algorithm: "SHA1",
          digits: 6,
          period: 30,
          secret: Secret.fromBase32(decryptTotpSecret(fullAccount.totpSecret)),
        });
        const delta = existingTotp.validate({ token: code, window: 1 });
        if (delta === null) {
          return res.status(401).json({ message: "Invalid authenticator code." });
        }
      } else {
        const { challengeToken } = req.body as { challengeToken?: string };
        if (!challengeToken || typeof challengeToken !== "string") {
          return res.status(403).json({ message: "Email verification required before enrolling 2FA. Request a verification code first.", requiresChallenge: true });
        }
        const rl2faSetupKey = `2fa-setup-initial:${account.id}`;
        const rl2faSetupResult = await storage.checkAndIncrementRateLimit(rl2faSetupKey, 5, 15 * 60 * 1000);
        if (!rl2faSetupResult.allowed) {
          return res.status(429).json({ message: "Too many attempts. Please wait before retrying." });
        }
        const consumed = await storage.consumeSensitiveOpChallenge(account.id, challengeToken);
        if (!consumed) {
          return res.status(401).json({ message: "Invalid or expired verification code." });
        }
      }

      const secret = new Secret({ size: 20 });
      const totp = new TOTP({
        issuer: "RESONANCE",
        label: account.email,
        algorithm: "SHA1",
        digits: 6,
        period: 30,
        secret,
      });

      const uri = totp.toString();
      const qrCode = await QRCode.toDataURL(uri);

      await storage.updateAccount(account.id, {
        totpSecret: encryptTotpSecret(secret.base32),
      });

      res.json({
        secret: secret.base32,
        qrCode,
        uri,
      });
    } catch (err: any) {
      console.error("[auth] 2FA setup error:", err);
      res.status(500).json({ message: "Failed to set up 2FA." });
    }
  });

  app.post("/api/auth/2fa/verify", async (req: Request, res: Response) => {
    const account = await requireAuthAccount(req, res);
    if (!account) return;

    const { code } = req.body;
    if (!code || typeof code !== "string") {
      return res.status(400).json({ message: "TOTP code is required." });
    }

    try {
      const rl2faKey = `2fa-verify:${account.id}`;
      const rl2faResult = await storage.checkAndIncrementRateLimit(rl2faKey, 5, 15 * 60 * 1000);
      if (!rl2faResult.allowed) {
        return res.status(429).json({ message: "Too many attempts. Please wait before retrying." });
      }
      const fullAccount = await storage.getAccountById(account.id);
      if (!fullAccount?.totpSecret) {
        return res.status(400).json({ message: "2FA setup not initiated. Please set up first." });
      }

      const totp = new TOTP({
        issuer: "RESONANCE",
        label: account.email,
        algorithm: "SHA1",
        digits: 6,
        period: 30,
        secret: Secret.fromBase32(decryptTotpSecret(fullAccount.totpSecret)),
      });

      const delta = totp.validate({ token: code, window: 1 });
      if (delta === null) {
        return res.status(400).json({ message: "Invalid TOTP code." });
      }

      const plainCodes = generateRecoveryCodes();
      const hashedCodes = await Promise.all(plainCodes.map(hashRecoveryCode));
      await storage.updateAccount(account.id, {
        totpEnabled: true,
        recoveryCodes: hashedCodes,
      });

      res.json({
        enabled: true,
        recoveryCodes: plainCodes,
      });
    } catch (err: any) {
      console.error("[auth] 2FA verify error:", err);
      res.status(500).json({ message: "Failed to verify 2FA." });
    }
  });

  app.post("/api/auth/2fa/disable", async (req: Request, res: Response) => {
    const account = await requireAuthAccount(req, res);
    if (!account) return;

    const { code } = req.body;
    if (!code || typeof code !== "string") {
      return res.status(400).json({ message: "TOTP code or recovery code is required." });
    }

    try {
      const rl2faDisableKey = `2fa-disable:${account.id}`;
      const rl2faDisableResult = await storage.checkAndIncrementRateLimit(rl2faDisableKey, 5, 15 * 60 * 1000);
      if (!rl2faDisableResult.allowed) {
        return res.status(429).json({ message: "Too many attempts. Please wait before retrying." });
      }
      const fullAccount = await storage.getAccountById(account.id);
      if (!fullAccount?.totpEnabled || !fullAccount.totpSecret) {
        return res.status(400).json({ message: "2FA is not enabled." });
      }

      const totp = new TOTP({
        issuer: "RESONANCE",
        label: account.email,
        algorithm: "SHA1",
        digits: 6,
        period: 30,
        secret: Secret.fromBase32(decryptTotpSecret(fullAccount.totpSecret)),
      });

      const delta = totp.validate({ token: code, window: 1 });
      if (delta === null) {
        const recoveryCodes: string[] = (fullAccount.recoveryCodes as string[]) || [];
        let found = false;
        for (const hashedCode of recoveryCodes) {
          if (await compareRecoveryCode(code, hashedCode)) {
            found = true;
            break;
          }
        }
        
        if (!found) {
          return res.status(401).json({ message: "Invalid code." });
        }
      }

      await storage.updateAccount(account.id, {
        totpEnabled: false,
        totpSecret: null,
        recoveryCodes: null,
      });

      res.json({ disabled: true });
    } catch (err: any) {
      console.error("[auth] 2FA disable error:", err);
      res.status(500).json({ message: "Failed to disable 2FA." });
    }
  });

  app.get("/api/auth/oauth-providers", (_req: Request, res: Response) => {
    res.json({
      google: !!process.env.GOOGLE_CLIENT_ID,
      github: !!process.env.GITHUB_CLIENT_ID,
    });
  });

  app.post("/api/admin/report/verify-password", async (req: Request, res: Response) => {
    try {
      const account = await getAuthenticatedAccount(req);
      if (!account || account.role !== "admin") {
        return res.status(404).end();
      }
      const { password } = req.body;
      if (!password || typeof password !== "string" || !password.trim()) {
        return res.status(400).json({ message: "Password is required." });
      }
      const ip = req.ip || req.socket.remoteAddress || "unknown";
      const rlKey = `admin-report-verify:${ip}:${account.id}`;
      const rateCheck = await storage.checkAndIncrementRateLimit(rlKey, 5, 5 * 60 * 1000);
      if (!rateCheck.allowed) {
        return res.status(429).json({ message: "Too many attempts. Please wait before retrying." });
      }
      const fullAccount = await storage.getAccountById(account.id);
      if (!fullAccount || !fullAccount.passwordHash) {
        return res.status(400).json({ message: "Account does not have a password set." });
      }
      const valid = await bcrypt.compare(password, fullAccount.passwordHash);
      if (!valid) {
        return res.status(401).json({ message: "Incorrect password." });
      }
      await storage.clearRateLimit(rlKey);
      return res.json({ verified: true });
    } catch (err) {
      console.error("[auth] Admin report verify-password error:", err);
      res.status(500).json({ message: "Verification failed." });
    }
  });

  await ensureAccountTables();
  await seedAdminAccount();
}
