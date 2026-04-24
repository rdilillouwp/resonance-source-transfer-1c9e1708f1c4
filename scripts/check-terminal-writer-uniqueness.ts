#!/usr/bin/env -S npx tsx
// ═══════════════════════════════════════════════════════════════════════════
// CHECK TERMINAL WRITER UNIQUENESS — Task #1048 + Task #1058
//
// Build-time / CI guardrail: enumerate every code path that writes a
// terminal column and assert that, on the V2 path, exactly one writer is
// reachable. The check fails the build if a new direct writer of any
// terminal column is introduced without going through
// `persistTerminalOutcome` and without being properly gated on
// `legacyTerminalWriteShouldBypass()`.
//
// Method: AST-free grep approach with three layered filters:
//   1. Strict ALLOWED_PREFIXES (6 entries) — the V2 writer, low-level
//      storage, the legacy-bridge state machine, shared types, tests,
//      and scripts. NEW runtime files are hard-blocked.
//   2. Per-line allow markers — lines (or their immediate predecessor
//      line) carrying `terminal-write-allow:<reason>` are skipped. Use
//      this for V1-only or V2-gated writes that intentionally remain
//      in legacy files but are unreachable under V2.
//   3. Type-decl heuristic — skip lines that look like TS interface or
//      type/function-signature declarations (the column-pattern grep
//      cannot otherwise distinguish a `field: TerminalState | null;`
//      type fragment from a `field: 'value'` write). Only applies to
//      the column-pattern scan; call-site patterns are not filtered.
//
// Run standalone:  npx tsx scripts/check-terminal-writer-uniqueness.ts
// ═══════════════════════════════════════════════════════════════════════════

import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

interface WriterHit {
  file: string;
  line: number;
  excerpt: string;
}

const ROOT = resolve(import.meta.dirname, "..");

// Patterns that, when found in a `.set({ ... })` call, indicate a
// terminal-column write. We use literal column names so the check is
// resilient to whitespace and to chained `.set` callsites. Cover both
// the camelCase Drizzle field aliases AND the snake_case DB column
// names so the regression net catches raw SQL writes too.
const TERMINAL_COLUMN_PATTERNS: string[] = [
  "publicationState\\s*:",
  "publicationReasonCode\\s*:",
  "publication_state\\s*:",
  "publication_reason_code\\s*:",
  "synthValidationState\\s*:",
  "synth_validation_state\\s*:",
  "advisoryReason\\s*:",
  "withholdReason\\s*:",
  "advisory_reason\\s*:",
  "withhold_reason\\s*:",
  "finalStatus\\s*:",
  "outputStatus\\s*:",
  "final_status\\s*:",
  "output_status\\s*:",
  "failureReason\\s*:",
  "failure_reason\\s*:",
  "r6OutcomeReason\\s*:",
  "r6_outcome_reason\\s*:",
  // Task #1049 — V2 envelope ownership patterns.
  "terminalStateLocked\\s*:",
  "governanceContractStampedAt\\s*:",
];

// Task #1049: in addition to terminal-column writes, the V2 chokepoint is
// the only legitimate caller of the canonical low-level terminal-truth
// storage methods. Any direct call to one of these from outside the
// allow-list bypasses the V2 single-writer guarantee and must be flagged.
const TERMINAL_CALL_SITE_PATTERNS: string[] = [
  "storage\\.updateSessionPublicationState\\(",
  "storage\\.updateSessionFinalizationStatus\\(",
  "storage\\.persistTerminalTruthAtomic\\(",
  // Direct terminal status writes — must go through V2 envelope.
  'storage\\.updateSessionStatus\\([^)]*(failed|completed_with_errors|hardlocked)',
];

// Task #1058 — STRICT ALLOWED_PREFIXES. The validator REJECTED the broad
// grandfather list. Only six paths may legitimately house terminal-truth
// writes; everything else relies on per-line `terminal-write-allow:` markers
// or the type-decl heuristic.
const ALLOWED_PREFIXES: string[] = [
  "server/lib/runtime/terminal-outcome/",
  "server/storage.ts",
  "server/lib/runtime/session-state-transitions.ts",
  "shared/",
  "tests/",
  "scripts/",
];

// Per-line allow marker. Place on the matching line OR the line directly
// above; the rest of the line/comment is freeform reason text. The marker
// is the contract for surgical-removal exceptions: a documented runtime
// site where a terminal-column field appears but does NOT amount to a
// V2-violating write at runtime (V1-only branch, type carrier, etc.).
const ALLOW_MARKER_RE = /terminal-write-allow\s*:/i;

// File-level allow marker. Place anywhere in the first 120 lines of a
// file (typically as a top-of-file banner with a documented reason).
// This grandfathers all matches in that file. Use sparingly — it should
// only apply to files that are STRUCTURALLY read-side/type-carrier/V1-only
// (e.g. legacy serializers, replay engines, benchmark scorers, client
// view components). Files that contain ANY active V2-writable terminal
// column write must use per-line markers + V2 gates instead.
const FILE_ALLOW_MARKER_RE = /terminal-writer-uniqueness-allow-file\s*:/i;
const FILE_MARKER_SCAN_LINES = 120;

function normalizePath(p: string): string {
  let n = p.trim();
  if (n.startsWith("./")) n = n.slice(2);
  if (n.startsWith("/")) n = n.slice(1);
  const rootPrefix = ROOT.endsWith("/") ? ROOT : ROOT + "/";
  if (n.startsWith(rootPrefix)) n = n.slice(rootPrefix.length);
  return n;
}

function isAllowedPath(rel: string): boolean {
  const n = normalizePath(rel);
  return ALLOWED_PREFIXES.some((p) => n.startsWith(p));
}

const _fileCache = new Map<string, string[]>();
function readLines(filePath: string): string[] {
  const abs = resolve(ROOT, filePath);
  const cached = _fileCache.get(abs);
  if (cached) return cached;
  try {
    const lines = readFileSync(abs, "utf-8").split("\n");
    _fileCache.set(abs, lines);
    return lines;
  } catch {
    return [];
  }
}

// True if `lineNumber` (1-indexed) or any of the up-to-3 lines immediately
// preceding it contains an explicit `terminal-write-allow:` marker. This is
// the surgical-removal escape hatch for documented runtime exceptions.
function hasAllowMarker(filePath: string, lineNumber: number): boolean {
  const lines = readLines(filePath);
  if (!lines.length) return false;
  const start = Math.max(0, lineNumber - 4);
  const end = Math.min(lines.length, lineNumber);
  for (let i = start; i < end; i++) {
    if (ALLOW_MARKER_RE.test(lines[i])) return true;
  }
  return false;
}

const _fileMarkerCache = new Map<string, boolean>();
function hasFileAllowMarker(filePath: string): boolean {
  const cached = _fileMarkerCache.get(filePath);
  if (cached !== undefined) return cached;
  const lines = readLines(filePath);
  let found = false;
  const scanEnd = Math.min(lines.length, FILE_MARKER_SCAN_LINES);
  for (let i = 0; i < scanEnd; i++) {
    if (FILE_ALLOW_MARKER_RE.test(lines[i])) {
      found = true;
      break;
    }
  }
  _fileMarkerCache.set(filePath, found);
  return found;
}

// Block-form allow marker. Wraps a region of code in
//   // terminal-write-allow-block-start: <reason>
//   ...lines...
//   // terminal-write-allow-block-end
// All matches inside the block are skipped. Use this when an object literal
// or function spans many matching lines (e.g. a /view response constructor
// listing every terminal-truth field). Blocks must be balanced; an unclosed
// block is treated as covering until end-of-file.
const BLOCK_START_RE = /terminal-write-allow-block-start\s*:/i;
const BLOCK_END_RE = /terminal-write-allow-block-end/i;

const _blockRangesCache = new Map<string, Array<[number, number]>>();
function getBlockRanges(filePath: string): Array<[number, number]> {
  const cached = _blockRangesCache.get(filePath);
  if (cached) return cached;
  const lines = readLines(filePath);
  const ranges: Array<[number, number]> = [];
  let openAt: number | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (openAt === null) {
      if (BLOCK_START_RE.test(lines[i])) openAt = i + 1; // 1-indexed
    } else {
      if (BLOCK_END_RE.test(lines[i])) {
        ranges.push([openAt, i + 1]);
        openAt = null;
      }
    }
  }
  if (openAt !== null) ranges.push([openAt, lines.length]);
  _blockRangesCache.set(filePath, ranges);
  return ranges;
}

function isInsideAllowBlock(filePath: string, lineNumber: number): boolean {
  const ranges = getBlockRanges(filePath);
  for (const [start, end] of ranges) {
    if (lineNumber >= start && lineNumber <= end) return true;
  }
  return false;
}

// Heuristic: distinguish TYPE/SIGNATURE/RETURN-SHAPE lines from real WRITES.
// The column-pattern grep matches both. This filter rules out lines whose
// value-side is a TS type expression (PascalCase identifier, builtin keyword,
// generic, union, semicolon-terminated). It is intentionally conservative —
// when in doubt, the line is left as-is and falls through to the per-line
// marker / allow-list checks. Only applied to the column-pattern scan.
function isLikelyTypeDeclOrSignature(excerpt: string): boolean {
  // Trim leading whitespace, then look for a `<key>: <value>` shape.
  const m = excerpt.match(/[\w?]+\s*:\s*(.+?)\s*$/);
  if (!m) return false;
  const valueSide = m[1];
  // Empty value (e.g. `field:` followed by newline-continued type) → skip.
  if (!valueSide) return true;
  // Trailing `;` `|` `>` strongly suggests TS type fragment.
  if (/[;|>]\s*$/.test(valueSide)) return true;
  // Bare TS-type keyword/identifier at start of value side.
  if (
    /^(string|number|boolean|null|undefined|Date|Record\b|Array\b|Promise\b|any|unknown|void|never|symbol|bigint|object)\b/.test(
      valueSide,
    )
  ) {
    return true;
  }
  // PascalCase TS type ref alone (e.g. `TerminalOutcomePublicationState`).
  // Must NOT be followed by `(` (that would be a function call) or `.`
  // (member access) — but plain alone, optionally followed by `,`/`;`/`|`/end.
  if (/^[A-Z][A-Za-z0-9_]*(\s*[<,;|>}]|\s*$)/.test(valueSide)) return true;
  // `z.<...>` zod schema definitions are pure type carriers.
  if (/^z\./.test(valueSide)) return true;
  // Inline TS object-type `{ ... }` followed by `;` or `}` indicating a
  // nested type field, not a value object. (Conservative: catch when the
  // value-side is an object literal that ends with `;` or `>`.)
  if (/^\{.*\}\s*[;|>]/.test(valueSide)) return true;
  return false;
}

function rgPattern(pattern: string): WriterHit[] {
  const useRg = (() => {
    try {
      execSync("which rg", { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  })();

  let stdout = "";
  try {
    if (useRg) {
      stdout = execSync(
        `rg --no-heading --line-number -e "${pattern}" -t ts -t js .`,
        { cwd: ROOT, encoding: "utf-8", maxBuffer: 16 * 1024 * 1024 },
      );
    } else {
      stdout = execSync(
        `grep -rn --include="*.ts" --include="*.js" -E "${pattern}" .`,
        { cwd: ROOT, encoding: "utf-8", maxBuffer: 16 * 1024 * 1024 },
      );
    }
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string };
    if (e.status === 1) return [];
    if (typeof e.stdout === "string") stdout = e.stdout;
    else throw err;
  }

  const hits: WriterHit[] = [];
  for (const raw of stdout.split("\n")) {
    if (!raw.trim()) continue;
    const m = raw.match(/^([^:]+):(\d+):(.*)$/);
    if (!m) continue;
    hits.push({ file: m[1], line: Number(m[2]), excerpt: m[3].trim() });
  }
  return hits;
}

function main(): number {
  console.log("[check-terminal-writer-uniqueness] scanning for terminal-column writes…");
  const flagged: WriterHit[] = [];

  for (const pat of TERMINAL_COLUMN_PATTERNS) {
    const hits = rgPattern(pat);
    for (const h of hits) {
      if (isAllowedPath(h.file)) continue;
      if (isLikelyTypeDeclOrSignature(h.excerpt)) continue;
      if (hasFileAllowMarker(h.file)) continue;
      if (isInsideAllowBlock(h.file, h.line)) continue;
      if (hasAllowMarker(h.file, h.line)) continue;
      flagged.push(h);
    }
  }

  // Task #1058 (post-architect-rev2): file-level allow markers do NOT
  // suppress call-site pattern checks. The file-level marker exists ONLY
  // to suppress column-pattern false positives (type declarations, response
  // shapes, audit-log JSON, drizzle SELECTs). A direct call to a low-level
  // terminal-truth storage method MUST be either in an allowed-prefix path
  // OR explicitly marked per-line / per-block with a documented reason.
  for (const pat of TERMINAL_CALL_SITE_PATTERNS) {
    const hits = rgPattern(pat);
    for (const h of hits) {
      if (isAllowedPath(h.file)) continue;
      if (isInsideAllowBlock(h.file, h.line)) continue;
      if (hasAllowMarker(h.file, h.line)) continue;
      flagged.push(h);
    }
  }

  if (flagged.length === 0) {
    console.log("[check-terminal-writer-uniqueness] OK — no off-path terminal writers detected.");
    return 0;
  }

  console.error("[check-terminal-writer-uniqueness] FAIL — found terminal-column writes outside the allow-list:");
  for (const h of flagged) {
    console.error(`  ${h.file}:${h.line}  ${h.excerpt}`);
  }
  console.error(
    "\nEvery terminal-column write must either live in the V2 path " +
      "(server/lib/runtime/terminal-outcome/), in server/storage.ts, " +
      "in server/lib/runtime/session-state-transitions.ts, in shared/, " +
      "tests/, or scripts/. If a documented runtime exception applies " +
      "(V1-only branch, gated write under !legacyTerminalWriteShouldBypass()), " +
      "annotate the line with `// terminal-write-allow: <reason>` on the " +
      "same line or the line directly above.",
  );
  return 2;
}

if (existsSync(resolve(ROOT, "package.json"))) {
  process.exit(main());
}
