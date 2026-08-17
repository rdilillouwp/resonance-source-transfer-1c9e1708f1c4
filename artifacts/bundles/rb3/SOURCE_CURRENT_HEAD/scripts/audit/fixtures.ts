import { db } from "../../server/db";
import { inviteCodes, userSessions, appSettings, adminAuthAttempts } from "@shared/schema";
import { eq, sql } from "drizzle-orm";
import { randomUUID, randomBytes } from "crypto";

export interface AuditFixtures {
  CODE1: { code: string; id: number };
  CODE2: { code: string; id: number };
  RACE1: { code: string; id: number };
  TOKEN_A: string;
  TOKEN_B: string;
  ADMIN_TOKEN: string;
  ADMIN_PASSWORD: string;
  _originalAdminPassword: string | null;
}

function generateCode(): string {
  return randomBytes(6).toString("hex").toUpperCase();
}

export async function setupFixtures(): Promise<AuditFixtures> {
  const code1Str = `AUDIT-${generateCode()}`;
  const race1Str = `RACE-${generateCode()}`;

  const [code1] = await db.insert(inviteCodes).values({
    code: code1Str.toUpperCase(),
    label: "Audit CODE1",
    maxUses: 10,
    useCount: 0,
  }).returning();

  const [race1] = await db.insert(inviteCodes).values({
    code: race1Str.toUpperCase(),
    label: "Audit RACE1",
    maxUses: 1,
    useCount: 0,
  }).returning();

  const code2Str = `AUDIT2-${generateCode()}`;
  const [code2] = await db.insert(inviteCodes).values({
    code: code2Str.toUpperCase(),
    label: "Audit CODE2 (for TOKEN_B)",
    maxUses: 10,
    useCount: 0,
  }).returning();

  const tokenA = randomUUID();
  const tokenB = randomUUID();

  await db.insert(userSessions).values({
    inviteCodeId: code1.id,
    sessionToken: tokenA,
    termsAcceptedAt: new Date(),
  });

  await db.insert(userSessions).values({
    inviteCodeId: code2.id,
    sessionToken: tokenB,
    termsAcceptedAt: new Date(),
  });

  const [existingPwRow] = await db.select().from(appSettings).where(eq(appSettings.key, "admin_password"));
  const originalAdminPassword = existingPwRow?.value || null;

  const adminPassword = process.env.ADMIN_PASSWORD || `audit-admin-${randomUUID().slice(0, 8)}`;
  await db.insert(appSettings).values({
    key: "admin_password",
    value: adminPassword,
  }).onConflictDoUpdate({
    target: [appSettings.key],
    set: { value: adminPassword },
  });

  const BASE_URL = process.env.AUDIT_BASE_URL || "http://localhost:5000";
  const adminAuthRes = await fetch(`${BASE_URL}/api/admin/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password: adminPassword }),
  });
  let adminToken = "";
  if (adminAuthRes.ok) {
    const body: Record<string, unknown> = await adminAuthRes.json() as Record<string, unknown>;
    if (typeof body.token === "string") {
      adminToken = body.token;
    }
  }

  return {
    CODE1: { code: code1Str.toUpperCase(), id: code1.id },
    CODE2: { code: code2Str.toUpperCase(), id: code2.id },
    RACE1: { code: race1Str.toUpperCase(), id: race1.id },
    TOKEN_A: tokenA,
    TOKEN_B: tokenB,
    ADMIN_TOKEN: adminToken,
    ADMIN_PASSWORD: adminPassword,
    _originalAdminPassword: originalAdminPassword,
  };
}

export async function clearRateLimits(): Promise<void> {
  try {
    await db.delete(adminAuthAttempts);
  } catch {}
}

export async function cleanupFixtures(fixtures: AuditFixtures): Promise<void> {
  try {
    await db.delete(userSessions).where(eq(userSessions.sessionToken, fixtures.TOKEN_A));
    await db.delete(userSessions).where(eq(userSessions.sessionToken, fixtures.TOKEN_B));
    await db.delete(inviteCodes).where(eq(inviteCodes.id, fixtures.CODE1.id));
    await db.delete(inviteCodes).where(eq(inviteCodes.id, fixtures.CODE2.id));
    await db.delete(inviteCodes).where(eq(inviteCodes.id, fixtures.RACE1.id));
    if (fixtures._originalAdminPassword !== null) {
      await db.insert(appSettings).values({ key: "admin_password", value: fixtures._originalAdminPassword })
        .onConflictDoUpdate({ target: [appSettings.key], set: { value: fixtures._originalAdminPassword } });
    }
  } catch {}
}
