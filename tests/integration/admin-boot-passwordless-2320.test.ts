/**
 * Task #2320 — Require admin password on production boot.
 *
 * seedAdminAccount() (server/auth-routes.ts) previously created — or left in
 * place — a role=admin, email-verified account with a NULL password hash
 * whenever ADMIN_EMAIL was configured without ADMIN_PASSWORD, with no boot
 * failure. That is a production-reachable path to a passwordless
 * administrative account.
 *
 * This suite verifies, against the real DB-connected `storage` singleton:
 *   1. Boot fails (process.exit(1)) in production when ADMIN_EMAIL is set
 *      without ADMIN_PASSWORD and no override is present.
 *   2. Boot proceeds and logs a loud warning when the named override
 *      (ADMIN_ALLOW_PASSWORDLESS_BOOT=true) is set.
 *   3. An already-existing admin account with a null password hash triggers
 *      a warning (not a boot failure) the next time seeding runs.
 *   4. Development/test environments (NODE_ENV !== "production") are
 *      unaffected — the pre-existing passwordless-seed behavior is
 *      unchanged unless a test explicitly opts into NODE_ENV=production.
 *
 * NODE_ENV is flipped to "production" only inside individual test bodies
 * (never at module scope), and restored in a `finally` block. The
 * `tests/setup-integration.ts` NODE_ENV isolation guard only runs once in
 * `beforeAll`, before any test body executes, so this is safe.
 */
import { describe, it, expect, afterEach, afterAll, vi } from "vitest";
import { storage } from "../../server/storage";
import { db } from "../../server/db";
import { sql } from "drizzle-orm";
import {
  seedAdminAccount,
  ADMIN_ALLOW_PASSWORDLESS_BOOT_ENV,
} from "../../server/auth-routes";

const testEmails: string[] = [];

function uniqueAdminEmail(label: string): string {
  const email = `task2320-${label}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
  testEmails.push(email);
  return email;
}

const ORIGINAL_ENV = {
  NODE_ENV: process.env.NODE_ENV,
  ADMIN_EMAIL: process.env.ADMIN_EMAIL,
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD,
  OVERRIDE: process.env[ADMIN_ALLOW_PASSWORDLESS_BOOT_ENV],
};

function restoreEnv() {
  if (ORIGINAL_ENV.NODE_ENV === undefined) delete (process.env as any).NODE_ENV;
  else process.env.NODE_ENV = ORIGINAL_ENV.NODE_ENV;
  if (ORIGINAL_ENV.ADMIN_EMAIL === undefined) delete process.env.ADMIN_EMAIL;
  else process.env.ADMIN_EMAIL = ORIGINAL_ENV.ADMIN_EMAIL;
  if (ORIGINAL_ENV.ADMIN_PASSWORD === undefined) delete process.env.ADMIN_PASSWORD;
  else process.env.ADMIN_PASSWORD = ORIGINAL_ENV.ADMIN_PASSWORD;
  if (ORIGINAL_ENV.OVERRIDE === undefined) delete process.env[ADMIN_ALLOW_PASSWORDLESS_BOOT_ENV];
  else process.env[ADMIN_ALLOW_PASSWORDLESS_BOOT_ENV] = ORIGINAL_ENV.OVERRIDE;
}

afterEach(() => {
  restoreEnv();
  vi.restoreAllMocks();
});

afterAll(async () => {
  if (testEmails.length > 0) {
    await db.execute(
      sql`DELETE FROM accounts WHERE email IN (${sql.join(
        testEmails.map((e) => sql`${e.toLowerCase()}`),
        sql`, `,
      )})`,
    );
  }
});

describe("Task #2320 — admin boot fails on passwordless admin in production", () => {
  it("fails boot (process.exit(1)) when ADMIN_EMAIL is set without ADMIN_PASSWORD and no override is present", async () => {
    const email = uniqueAdminEmail("no-override");
    process.env.NODE_ENV = "production";
    process.env.ADMIN_EMAIL = email;
    delete process.env.ADMIN_PASSWORD;
    delete process.env[ADMIN_ALLOW_PASSWORDLESS_BOOT_ENV];

    const exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`PROCESS_EXIT_${code}`);
    }) as never);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(seedAdminAccount()).rejects.toThrow("PROCESS_EXIT_1");

    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(errorSpy.mock.calls.some((call) => String(call[0]).includes("admin_boot_refused_passwordless"))).toBe(true);

    const created = await storage.getAccountByEmail(email);
    expect(created).toBeUndefined();
  });

  it("proceeds and logs a loud warning when the override is set", async () => {
    const email = uniqueAdminEmail("with-override");
    process.env.NODE_ENV = "production";
    process.env.ADMIN_EMAIL = email;
    delete process.env.ADMIN_PASSWORD;
    process.env[ADMIN_ALLOW_PASSWORDLESS_BOOT_ENV] = "true";

    const exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`PROCESS_EXIT_${code}`);
    }) as never);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(seedAdminAccount()).resolves.toBeUndefined();

    expect(exitSpy).not.toHaveBeenCalled();
    expect(errorSpy.mock.calls.some((call) => String(call[0]).includes("admin_boot_passwordless_override_used"))).toBe(true);

    const created = await storage.getAccountByEmail(email);
    expect(created).toBeDefined();
    expect(created?.passwordHash).toBeNull();
    expect(created?.role).toBe("admin");
  });

  it("warns (without failing boot) when an already-existing admin account has a null password hash", async () => {
    const email = uniqueAdminEmail("existing-passwordless");
    await storage.createAccount({
      email: email.toLowerCase(),
      passwordHash: null,
      displayName: "Admin",
      role: "admin",
      emailVerified: true,
    });

    process.env.NODE_ENV = "production";
    process.env.ADMIN_EMAIL = email;
    delete process.env.ADMIN_PASSWORD;
    delete process.env[ADMIN_ALLOW_PASSWORDLESS_BOOT_ENV];

    const exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`PROCESS_EXIT_${code}`);
    }) as never);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(seedAdminAccount()).resolves.toBeUndefined();

    expect(exitSpy).not.toHaveBeenCalled();
    expect(errorSpy.mock.calls.some((call) => String(call[0]).includes("passwordless_admin_account_detected"))).toBe(true);
  });

  it("leaves development/test behavior unchanged (no warning, no exit) unless NODE_ENV is explicitly production", async () => {
    const email = uniqueAdminEmail("dev-unaffected");
    process.env.NODE_ENV = "test";
    process.env.ADMIN_EMAIL = email;
    delete process.env.ADMIN_PASSWORD;
    delete process.env[ADMIN_ALLOW_PASSWORDLESS_BOOT_ENV];

    const exitSpy = vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`PROCESS_EXIT_${code}`);
    }) as never);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(seedAdminAccount()).resolves.toBeUndefined();

    expect(exitSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();

    const created = await storage.getAccountByEmail(email);
    expect(created).toBeDefined();
    expect(created?.passwordHash).toBeNull();
  });
});
