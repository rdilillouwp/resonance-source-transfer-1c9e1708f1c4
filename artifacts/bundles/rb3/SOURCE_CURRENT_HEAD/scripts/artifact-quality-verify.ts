#!/usr/bin/env -S tsx
// ═══════════════════════════════════════════════════════════════════════════
// ARTIFACT QUALITY VERIFY — Task #960
//
// Single developer verification command. Runs the artifact-quality test
// suite via vitest, regenerates the local fixture files into
// `test-output/artifact-quality/`, and prints a pass/fail summary plus the
// list of generated paths.
//
// Usage:
//   npx tsx scripts/artifact-quality-verify.ts
// ═══════════════════════════════════════════════════════════════════════════

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

const OUT_DIR = path.resolve(process.cwd(), "test-output/artifact-quality");

function bold(s: string): string { return `\x1b[1m${s}\x1b[0m`; }
function green(s: string): string { return `\x1b[32m${s}\x1b[0m`; }
function red(s: string): string { return `\x1b[31m${s}\x1b[0m`; }

console.log(bold("\n[artifact-quality] running tests + regenerating fixtures…\n"));

fs.mkdirSync(OUT_DIR, { recursive: true });

const result = spawnSync(
  "npx",
  ["vitest", "run", "tests/unit/artifact-quality", "--reporter=default"],
  { stdio: "inherit", env: { ...process.env, FORCE_COLOR: "1" } },
);

const passed = result.status === 0;

console.log("");
console.log(bold("[artifact-quality] generated fixtures:"));
if (fs.existsSync(OUT_DIR)) {
  const files = fs.readdirSync(OUT_DIR).sort();
  for (const f of files) {
    const p = path.join(OUT_DIR, f);
    const size = fs.statSync(p).size;
    console.log(`  ${p}  (${size} bytes)`);
  }
  if (files.length === 0) {
    console.log(red("  (no files generated — tests may have crashed early)"));
  }
} else {
  console.log(red(`  ${OUT_DIR} does not exist`));
}

console.log("");
if (passed) {
  console.log(green(bold("[artifact-quality] PASS — artifact contract holds, fixtures written.")));
  process.exit(0);
} else {
  console.log(red(bold("[artifact-quality] FAIL — see vitest output above.")));
  process.exit(result.status ?? 1);
}
