import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { setupFixtures, cleanupFixtures, clearRateLimits } from "./fixtures";
import { printInventoryTable } from "./phase-a-inventory";
import { verifyFixtures } from "./phase-b-harness";
import { runSecurityTests } from "./phase-c-security";
import { runRuntimeTests } from "./phase-d-runtime";
import { runConcurrencyTests } from "./phase-e-concurrency";
import { runFailureTests } from "./phase-f-failure";
import { runRestartTests } from "./phase-g-restart";
import { runFixLoopTests } from "./phase-h-fixloop";
import { runAdminViewAsUserTests } from "./phase-i-admin-view-as-user";

interface TestResult {
  name: string;
  passed: boolean;
  detail: string;
}

const PC_PATH = join(process.cwd(), "server/lib/runtime/phase-controller.ts");
let _pcCleanSnapshot = "";

const FAILPOINT_BLOCK = `  // AUDIT_FAILPOINT: file-based crash hook for failure injection testing (Phase F)
  // Consumed atomically: file is read and deleted in one step
  let _auditFailpoint = "";
  try {
    const { readFileSync, unlinkSync } = await import("fs");
    _auditFailpoint = readFileSync("/tmp/audit_failpoint", "utf-8").trim();
    unlinkSync("/tmp/audit_failpoint");
  } catch { /* no failpoint file = normal operation */ }

  if (_auditFailpoint === "pre_phase" && currentPhaseIndex === 0) {
    throw new Error("AUDIT_FAILPOINT:pre_phase — simulated crash before first phase execution");
  }

  // Execute the phase
  const result = await executePhase(ctx);

  if (_auditFailpoint === "post_phase" && result.status === "passed") {
    throw new Error("AUDIT_FAILPOINT:post_phase — simulated crash after phase pass, before status update");
  }

  // After a phase passes`;

const CLEAN_BLOCK = `  // Execute the phase
  const result = await executePhase(ctx);

  // After a phase passes`;

function injectFailpointHooks(): void {
  const content = readFileSync(PC_PATH, "utf-8");
  if (content.includes("AUDIT_FAILPOINT")) {
    console.log("  ✓ Failpoint hooks already present");
    _pcCleanSnapshot = content.replace(FAILPOINT_BLOCK, CLEAN_BLOCK);
    return;
  }
  _pcCleanSnapshot = content;
  const injected = content.replace(CLEAN_BLOCK, FAILPOINT_BLOCK);
  if (injected === content) {
    console.log("  ⚠ Could not find injection point — skipping failpoint injection");
    return;
  }
  writeFileSync(PC_PATH, injected);
  console.log("  ✓ Failpoint hooks injected into phase-controller.ts");
}

function removeFailpointHooks(): void {
  if (_pcCleanSnapshot) {
    writeFileSync(PC_PATH, _pcCleanSnapshot);
    console.log("  ✓ Failpoint hooks removed — phase-controller.ts restored to clean snapshot");
  } else {
    const content = readFileSync(PC_PATH, "utf-8");
    const cleaned = content.replace(FAILPOINT_BLOCK, CLEAN_BLOCK);
    if (cleaned !== content) {
      writeFileSync(PC_PATH, cleaned);
      console.log("  ✓ Failpoint hooks removed via pattern replacement");
    } else {
      console.log("  ✓ No failpoint hooks found (already clean)");
    }
  }
  const verify = readFileSync(PC_PATH, "utf-8");
  if (!verify.includes("executePhase(ctx)")) {
    console.log("  ⚠ CRITICAL: executePhase(ctx) missing after cleanup — this should not happen");
  }
}

function printResults(phase: string, results: TestResult[]): void {
  console.log(`\n${"=".repeat(60)}`);
  console.log(`  ${phase}`);
  console.log(`${"=".repeat(60)}`);
  for (const r of results) {
    const icon = r.passed ? "✓" : "✗";
    console.log(`  ${icon} ${r.name}`);
    console.log(`    → ${r.detail}`);
  }
  const passed = results.filter(r => r.passed).length;
  console.log(`\n  ${passed}/${results.length} passed`);
}

async function main() {
  console.log("╔══════════════════════════════════════════════════════════╗");
  console.log("║  Urban Wolf Protocol: Resonance — Adversarial Audit    ║");
  console.log("║  Phases A–I                                            ║");
  console.log("╚══════════════════════════════════════════════════════════╝");

  printInventoryTable();

  console.log("\n[Setup] Clearing rate limits...");
  await clearRateLimits();
  console.log("\n[Setup] Creating audit fixtures...");
  const fixtures = await setupFixtures();
  console.log("[Setup] Fixtures ready.");
  console.log(`  CODE1: ${fixtures.CODE1.code} (inviteCodeId=${fixtures.CODE1.id})`);
  console.log(`  CODE2: ${fixtures.CODE2.code} (inviteCodeId=${fixtures.CODE2.id})`);
  console.log(`  RACE1: ${fixtures.RACE1.code} (inviteCodeId=${fixtures.RACE1.id}, maxUses=1)`);
  console.log(`  TOKEN_A: ${fixtures.TOKEN_A.slice(0, 8)}... (bound to CODE1)`);
  console.log(`  TOKEN_B: ${fixtures.TOKEN_B.slice(0, 8)}... (bound to CODE2)`);

  const allResults: TestResult[] = [];

  try {
    console.log("\n[Phase B] Verifying fixture correctness...");
    const bResults = verifyFixtures(fixtures);
    allResults.push(...bResults);
    printResults("Phase B — Harness & Fixture Verification", bResults);

    console.log("\n[Phase C] Running security verification...");
    const secResults = await runSecurityTests(fixtures);
    allResults.push(...secResults);
    printResults("Phase C — Security Verification + IDOR Probes", secResults);

    console.log("\n[Phase D] Running runtime integrity checks...");
    const rtResults = await runRuntimeTests(fixtures);
    allResults.push(...rtResults);
    printResults("Phase D — Runtime Integrity & Prompt Security", rtResults);

    await clearRateLimits();
    console.log("\n[Phase E] Running concurrency tests...");
    const concResults = await runConcurrencyTests(fixtures);
    allResults.push(...concResults);
    printResults("Phase E — Concurrency & Stress", concResults);

    console.log("\n[Phase F setup] Injecting AUDIT_FAILPOINT hooks into phase-controller.ts...");
    injectFailpointHooks();

    console.log("\n[Phase F] Running failure injection verification...");
    const failResults = await runFailureTests(fixtures);
    allResults.push(...failResults);
    printResults("Phase F — Failure Injection", failResults);

    console.log("\n[Phase F cleanup] Removing AUDIT_FAILPOINT hooks from phase-controller.ts...");
    removeFailpointHooks();

    console.log("\n[Phase G] Running restart proof verification...");
    const restartResults = await runRestartTests(fixtures);
    allResults.push(...restartResults);
    printResults("Phase G — Proof & Integrity After Restart", restartResults);

    await clearRateLimits();
    console.log("\n[Phase H] Running fix loop regression...");
    const fixResults = await runFixLoopTests(fixtures);
    allResults.push(...fixResults);
    printResults("Phase H — Final Fix Loop Regression", fixResults);

    console.log("\n[Phase I] Running admin view-as-user integration tests...");
    const adminViewResults = await runAdminViewAsUserTests(fixtures);
    allResults.push(...adminViewResults);
    printResults("Phase I — Admin View-As-User / forcePublic Boundary", adminViewResults);

  } finally {
    removeFailpointHooks();
    console.log("\n[Cleanup] Removing audit fixtures...");
    await cleanupFixtures(fixtures);
  }

  console.log(`\n${"=".repeat(60)}`);
  console.log("  FINAL SUMMARY");
  console.log(`${"=".repeat(60)}`);
  const totalPassed = allResults.filter(r => r.passed).length;
  const totalFailed = allResults.filter(r => !r.passed).length;
  console.log(`  Total: ${allResults.length}  Passed: ${totalPassed}  Failed: ${totalFailed}`);

  if (totalFailed > 0) {
    console.log("\n  FAILED TESTS:");
    for (const r of allResults.filter(r => !r.passed)) {
      console.log(`    ✗ ${r.name}: ${r.detail}`);
    }
    process.exit(1);
  } else {
    console.log("\n  ✓ ALL TESTS PASSED");
    process.exit(0);
  }
}

main().catch((err) => {
  console.error("Audit runner crashed:", err);
  process.exit(1);
});
