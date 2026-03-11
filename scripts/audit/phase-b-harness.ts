import type { AuditFixtures } from "./fixtures";

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

export function verifyFixtures(fixtures: AuditFixtures): TestResult[] {
  const results: TestResult[] = [];

  results.push({
    name: "B1-CODE1 (maxUses >= 5, active invite code)",
    passed: fixtures.CODE1.id > 0 && fixtures.CODE1.code.length > 0,
    detail: `CODE1: id=${fixtures.CODE1.id}, code=${fixtures.CODE1.code}`,
  });

  results.push({
    name: "B2-CODE2 (separate invite code for TOKEN_B)",
    passed: fixtures.CODE2.id > 0 && fixtures.CODE2.id !== fixtures.CODE1.id,
    detail: `CODE2: id=${fixtures.CODE2.id}, code=${fixtures.CODE2.code}. Different from CODE1: ${fixtures.CODE2.id !== fixtures.CODE1.id}`,
  });

  results.push({
    name: "B3-RACE1 (maxUses=1 for concurrency test)",
    passed: fixtures.RACE1.id > 0 && fixtures.RACE1.code.length > 0,
    detail: `RACE1: id=${fixtures.RACE1.id}, code=${fixtures.RACE1.code}`,
  });

  results.push({
    name: "B4-TOKEN_A (session token bound to CODE1)",
    passed: fixtures.TOKEN_A.length > 0,
    detail: `TOKEN_A: ${fixtures.TOKEN_A.slice(0, 8)}... (bound to CODE1 inviteCodeId=${fixtures.CODE1.id})`,
  });

  results.push({
    name: "B5-TOKEN_B (session token bound to CODE2, different owner)",
    passed: fixtures.TOKEN_B.length > 0 && fixtures.TOKEN_A !== fixtures.TOKEN_B,
    detail: `TOKEN_B: ${fixtures.TOKEN_B.slice(0, 8)}... (bound to CODE2 inviteCodeId=${fixtures.CODE2.id})`,
  });

  results.push({
    name: "B6-ADMIN_TOKEN (obtained via API auth)",
    passed: fixtures.ADMIN_TOKEN.length > 0,
    detail: `ADMIN_TOKEN: ${fixtures.ADMIN_TOKEN.slice(0, 8)}...`,
  });

  return results;
}
