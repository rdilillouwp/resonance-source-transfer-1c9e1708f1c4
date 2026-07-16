#!/usr/bin/env tsx
// Task #1631 — Watchdog raw-write static guard.
//
// Scans watchdog, orchestration-cap, and background worker files for raw
// sessions-table "failed" writes that bypass canonical delegation.
//
// Canonical-only paths allowed to contain status-failed writes:
//   markSessionFailedWithRetry  — uses .set(failureFields), not literal .set({ status:"failed" })
//   ensureCanonicalTerminalClosure — delegates to persistCanonicalTerminalState
//
// Detected violation patterns:
//   (a) db.update(sessions).set({ ..., status: "failed", ... }) — literal sessions write
//   (b) storage.updateSessionStatus(id, "failed", ...) / this.updateSessionStatus(...)
//       with literal "failed" as the status argument
//
// Targeted scan surfaces:
//   server/storage.ts         — cleanupStaleSessions function block
//   server/routes.ts          — runSequentialLoop function block
//   server/routes.ts          — stuck-session watchdog interval block
//   server/lib/background/*.ts — all background worker files
//
// Exit 0 = clean. Exit 1 = violations found.

import { readFileSync, readdirSync } from "fs";
import { resolve, join } from "path";
import { pathToFileURL } from "url";

const ROOT = resolve(import.meta.dirname, "..");

function detectViolation(code: string, label: string): string[] {
  const found: string[] = [];

  // (a) Direct sessions-table write with literal status:"failed" in .set() call.
  // Requires `sessions` specifically in db.update() — excludes phaseExecutions etc.
  // Uses [\s\S] to bridge whitespace/newlines between db.update() and .set().
  if (/db\.update\(\s*sessions\s*\)[\s\S]{0,400}?\.set\(\s*\{[^}]{0,300}?status\s*:\s*["']failed["']/.test(code)) {
    found.push(`${label}: raw db.update(sessions) with literal status="failed" in .set()`);
  }

  // (b) updateSessionStatus utility called with "failed" as the status argument.
  if (/updateSessionStatus\s*\([^)]{0,120}["']failed["']/.test(code)) {
    found.push(`${label}: updateSessionStatus(..., "failed") call — must route through markSessionFailedWithRetry`);
  }

  return found;
}

function extractFunctionBlock(src: string, fnName: string): string {
  // Match both `async function fnName(` and `async fnName(` (method shorthand).
  const candidates = [
    src.indexOf(`async function ${fnName}(`),
    src.indexOf(`async ${fnName}(`),
  ].filter(i => i !== -1);
  if (candidates.length === 0) return "";
  const startIdx = Math.min(...candidates);
  let depth = 0;
  let inBlock = false;
  let end = startIdx;
  for (let i = startIdx; i < src.length; i++) {
    if (src[i] === "{") { depth++; inBlock = true; }
    else if (src[i] === "}") { depth--; }
    if (inBlock && depth === 0) { end = i; break; }
  }
  return src.slice(startIdx, end + 1);
}

export function runWatchdogRawWriteScan(): string[] {
  const violations: string[] = [];

  // ── 1. server/storage.ts — cleanupStaleSessions block ──────────────────────
  const storageSrc = readFileSync(join(ROOT, "server/storage.ts"), "utf8");
  const cleanupBlock = extractFunctionBlock(storageSrc, "cleanupStaleSessions");
  if (cleanupBlock.length === 0) {
    violations.push("[MISSING] cleanupStaleSessions function block not found in server/storage.ts");
  } else {
    violations.push(...detectViolation(cleanupBlock, "cleanupStaleSessions"));
  }

  // ── 2. server/routes.ts — runSequentialLoop block ──────────────────────────
  const routesSrc = readFileSync(join(ROOT, "server/routes.ts"), "utf8");
  const seqLoopBlock = extractFunctionBlock(routesSrc, "runSequentialLoop");
  if (seqLoopBlock.length === 0) {
    violations.push("[MISSING] runSequentialLoop function block not found in server/routes.ts");
  } else {
    violations.push(...detectViolation(seqLoopBlock, "runSequentialLoop"));
  }

  // ── 3. server/routes.ts — stuck-session watchdog interval block ─────────────
  const WATCHDOG_MARKER = "PERIODIC: consolidated stuck session watchdog";
  const watchdogIdx = routesSrc.indexOf(WATCHDOG_MARKER);
  if (watchdogIdx === -1) {
    violations.push(`[MISSING] Stuck-session watchdog marker "${WATCHDOG_MARKER}" not found in server/routes.ts`);
  } else {
    const watchdogBlock = routesSrc.slice(watchdogIdx, watchdogIdx + 20000);
    violations.push(...detectViolation(watchdogBlock, "stuck-session-watchdog-interval"));
  }

  // ── 4. server/lib/background/*.ts — all background worker files ─────────────
  const bgDir = join(ROOT, "server/lib/background");
  const bgFiles = readdirSync(bgDir).filter(f => f.endsWith(".ts"));
  for (const f of bgFiles) {
    const src = readFileSync(join(bgDir, f), "utf8");
    violations.push(...detectViolation(src, `background/${f}`));
  }

  return violations;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const violations = runWatchdogRawWriteScan();
  if (violations.length === 0) {
    console.log("[PASS] check-watchdog-raw-writes: no raw session failed writes in any target file.");
    process.exit(0);
  } else {
    console.error(`[FAIL] check-watchdog-raw-writes: ${violations.length} violation(s):`);
    for (const v of violations) {
      console.error(`  • ${v}`);
    }
    process.exit(1);
  }
}
