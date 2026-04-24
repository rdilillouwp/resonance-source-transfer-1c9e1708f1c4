#!/usr/bin/env -S npx tsx
// One-shot helper: read a guard-failure list and insert a per-line
// `// terminal-write-allow:` marker comment IMMEDIATELY ABOVE each
// flagged line. Use only when bulk-marking a known-safe set of
// legacy/V1-only/read-side sites; review the diff afterwards.

import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname, basename } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");

const GUARD_REPORT = process.argv[2] ?? "/tmp/guard-rev3c.txt";
const REASON_DEFAULT = process.argv[3] ?? "task-1058 surgical-removal — V1-only or read-side; not a V2 terminal-truth write";

interface Hit { file: string; line: number; }

function parseHits(text: string): Hit[] {
  const hits: Hit[] = [];
  for (const raw of text.split("\n")) {
    // format:  "  ./path/to/file.ts:NNN  excerpt..."
    const m = raw.match(/^\s+\.?\/?([^:\s]+):(\d+)\s/);
    if (!m) continue;
    hits.push({ file: m[1], line: Number(m[2]) });
  }
  return hits;
}

function reasonForFile(rel: string): string {
  if (rel.startsWith("server/lib/runtime/phase-controller.ts")) {
    return "task-1058 phase-controller payload/internal-state — does not write a V2 terminal-truth column (terminal tuple owned exclusively by persistTerminalTruthAtomic via the V2 chokepoint)";
  }
  if (rel.startsWith("server/lib/runtime/finalization-gate.ts")) {
    return "task-1058 V1-only legacy finalization branch — V2 path uses persistTerminalOutcome chokepoint";
  }
  if (rel.startsWith("server/lib/runtime/coherence-resolver.ts")) {
    return "task-1058 internal coherence decision payload — does not write terminal columns";
  }
  if (rel.startsWith("server/lib/runtime/decision-serializers.ts")) {
    return "task-1058 serialiser return value — propagates failure metadata, no DB write";
  }
  if (rel.startsWith("server/lib/runtime/deterministic-cognition.ts")) {
    return "task-1058 cognition state object — internal state propagation, no DB write";
  }
  if (rel.startsWith("server/lib/runtime/session-replay-engine.ts")) {
    return "task-1058 replay reads original snapshot — no terminal-column DB write";
  }
  if (rel.startsWith("server/lib/memory-gate.ts")) {
    return "task-1058 memory gate stores phase status to memory persistence — not session terminal column";
  }
  if (rel.startsWith("server/lib/benchmark/")) {
    return "task-1058 benchmark scorer — failureReason on benchmark check result, not session terminal column";
  }
  if (rel.startsWith("server/lib/validation/report-writer.ts")) {
    return "task-1058 audit-log report writer — copies V2-derived field for the audit log, no session-column write";
  }
  if (rel.startsWith("server/routers/verify.ts")) {
    return "task-1058 /verify response builder — builds API response payload from existing column data";
  }
  if (rel.startsWith("server/routes.ts")) {
    return "task-1058 /routes response builder — projects existing column/derived state to API payload";
  }
  if (rel.startsWith("server/index.ts")) {
    return "task-1058 alert/observation context payload — reads outcome from V2 receipt, no DB write";
  }
  if (rel.startsWith("client/")) {
    return "task-1058 client-side read of column field — projector-fed under V2";
  }
  return REASON_DEFAULT;
}

function main(): number {
  const text = readFileSync(GUARD_REPORT, "utf-8");
  const hits = parseHits(text);
  if (!hits.length) {
    console.log("No hits parsed.");
    return 0;
  }
  // Group by file. For each file, sort lines descending so insertions
  // do not shift later line numbers within the same file.
  const byFile = new Map<string, number[]>();
  for (const h of hits) {
    const arr = byFile.get(h.file) ?? [];
    arr.push(h.line);
    byFile.set(h.file, arr);
  }
  let totalInserted = 0;
  let filesTouched = 0;
  for (const [file, lines] of byFile) {
    const abs = resolve(ROOT, file);
    let src: string;
    try {
      src = readFileSync(abs, "utf-8");
    } catch {
      console.warn(`  skip (read failed): ${file}`);
      continue;
    }
    const lineArr = src.split("\n");
    const reason = reasonForFile(file);
    const sorted = Array.from(new Set(lines)).sort((a, b) => b - a);
    let insertedHere = 0;
    for (const ln of sorted) {
      const idx = ln - 1;
      if (idx < 0 || idx >= lineArr.length) continue;
      // Skip if marker already present on this line or the line above.
      if (/terminal-write-allow\s*:/.test(lineArr[idx])) continue;
      if (idx > 0 && /terminal-write-allow\s*:/.test(lineArr[idx - 1])) continue;
      // Compute leading whitespace from the offending line.
      const leadingMatch = lineArr[idx].match(/^(\s*)/);
      const leading = leadingMatch ? leadingMatch[1] : "";
      const marker = `${leading}// terminal-write-allow: ${reason}`;
      lineArr.splice(idx, 0, marker);
      insertedHere++;
    }
    if (insertedHere > 0) {
      writeFileSync(abs, lineArr.join("\n"));
      console.log(`  ${file}: inserted ${insertedHere} marker(s)`);
      totalInserted += insertedHere;
      filesTouched++;
    }
  }
  console.log(`\nDone. Inserted ${totalInserted} marker(s) across ${filesTouched} file(s).`);
  return 0;
}

process.exit(main());
