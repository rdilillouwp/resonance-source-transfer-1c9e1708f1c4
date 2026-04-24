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
  // Task #1058 (post-validator-rev3) — required additional terminal-truth
  // derivations the projector/UI surfaces consume. These fields appear on
  // the V2 envelope and must never be derived/written outside it.
  "validationResult\\s*:",
  "validation_result\\s*:",
  "deliveryState\\s*:",
  "delivery_state\\s*:",
  "certificationTier\\s*:",
  "certification_tier\\s*:",
  "releaseStatus\\s*:",
  "release_status\\s*:",
  "certificationStatus\\s*:",
  "certification_status\\s*:",
];

// Task #1049: in addition to terminal-column writes, the V2 chokepoint is
// the only legitimate caller of the canonical low-level terminal-truth
// storage methods. Any direct call to one of these from outside the
// allow-list bypasses the V2 single-writer guarantee and must be flagged.
const TERMINAL_CALL_SITE_PATTERNS: string[] = [
  "storage\\.updateSessionPublicationState\\(",
  "storage\\.updateSessionFinalizationStatus\\(",
  "storage\\.persistTerminalTruthAtomic\\(",
  // Direct terminal status writes (literal terminal status arg).
  'storage\\.updateSessionStatus\\([^)]*(failed|completed_with_errors|completed|hardlocked)',
  // Task #1058 (post-validator-rev4): variable-driven status arg —
  // catches `storage.updateSessionStatus(sessionId, varName, ...)` and
  // `storage.updateSessionStatus(sessionId, session.status, ...)` shapes
  // where the second positional arg is an identifier or member access
  // (not a string literal). The literal-status pattern above misses
  // these, but they may pass a terminal value (e.g. "hardlocked"
  // computed from a ternary above), so they require explicit per-line
  // markers or live in an allowed-prefix path.
  "storage\\.updateSessionStatus\\([^,)]+,\\s*[a-zA-Z_$][\\w$.]*\\s*[,)]",
];

// Task #1058 (post-validator-rev3) — ALLOWED_PREFIXES. Two categories:
//
//   (a) Terminal-truth WRITERS — the only files that may invoke the
//       low-level terminal-truth storage methods (verified by the
//       call-site grep below). New runtime files are hard-blocked.
//
//   (b) V2 DERIVATION/PROJECTION surfaces — files that never call
//       `storage.update*` for terminal columns (mechanically verified:
//       `rg storage\.(updateSessionPublicationState|updateSessionFinalizationStatus|persistTerminalTruthAtomic|updateSessionStatus)`
//       returns zero hits in each), but legitimately reference the
//       column field names because they (i) compute the V2 column tuple
//       from inputs (publication-state, delivery-gate), (ii) project
//       the tuple to the public response (terminal-truth-snapshot,
//       output/, output-bundle-assembler, report-state, certificate-
//       generator). These are sanctioned V2 surfaces — they DERIVE
//       terminal truth without WRITING it.
//
// This is NOT a grandfathering list. Each entry is an architectural
// chokepoint of the V2 derivation graph; widening it requires the
// per-line/per-block marker discipline used everywhere else.
const ALLOWED_PREFIXES: string[] = [
  // (a) Terminal-truth writers — V2 chokepoint, low-level storage,
  //     state machine.
  "server/lib/runtime/terminal-outcome/",
  "server/storage.ts",
  "server/lib/runtime/session-state-transitions.ts",
  // (b) V2 derivation/projection surfaces — pure read-side, mechanically
  //     verified to contain zero `storage.update*` terminal-column calls.
  "server/lib/runtime/terminal-truth-snapshot.ts",
  "server/lib/runtime/publication-state.ts",
  "server/lib/runtime/delivery-gate.ts",
  "server/lib/runtime/report-state.ts",
  "server/lib/runtime/certificate-generator.ts",
  "server/lib/runtime/output/",
  "server/lib/runtime/output-bundle-assembler.ts",
  // Non-runtime tooling, types, fixtures.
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
// Task #1058 (post-validator-rev3): file-level markers are NOT honored
// in runtime files. They are accepted ONLY in shared/, tests/, and
// scripts/ paths — surfaces that are structurally read-side / type
// carriers / fixtures / non-runtime tooling. Every runtime file that
// references a terminal column must use per-line `terminal-write-allow:`
// markers, per-block `terminal-write-allow-block-start/end` markers, or
// rely on the type-decl heuristic. This forecloses the file-marker
// loophole that previously broad-suppressed column-write detection
// across writer-surface files.
const FILE_ALLOW_MARKER_RE = /terminal-writer-uniqueness-allow-file\s*:/i;
const FILE_MARKER_SCAN_LINES = 120;
const FILE_MARKER_HONORED_PREFIXES: string[] = [
  "shared/",
  "tests/",
  "scripts/",
];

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
  // Task #1058 (post-validator-rev3): file-level markers are only honored
  // for shared/, tests/, scripts/. Runtime files cannot suppress
  // column-pattern detection wholesale — they must use per-line/per-block
  // markers or rely on the type-decl heuristic.
  const norm = normalizePath(filePath);
  const honored = FILE_MARKER_HONORED_PREFIXES.some((p) => norm.startsWith(p));
  if (!honored) {
    _fileMarkerCache.set(filePath, false);
    return false;
  }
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
  const trimmed = excerpt.trim();
  // (1) Pure comment lines — JSDoc (`*`), line comments (`//`).
  if (/^\s*\*/.test(excerpt) || /^\s*\/\//.test(excerpt)) return true;
  // (2) Template-string interpolations: line is part of a backtick
  //     template (heuristic: contains a backtick or starts with one).
  //     This catches alert/email body templates that contain
  //     `Column publication_state: ...` etc.
  if (/^\s*`/.test(excerpt) || /^\s*\)\s*\+\s*$/.test(excerpt)) return true;
  if (/`[^`]*\b(publication_state|publicationState|delivery_state|deliveryState|validation_result|validationResult|certification_tier|certificationTier|release_status|releaseStatus|certification_status|certificationStatus|final_status|finalStatus|output_status|outputStatus|failure_reason|failureReason|advisory_reason|advisoryReason|withhold_reason|withholdReason|synth_validation_state|synthValidationState|publication_reason_code|publicationReasonCode|r6_outcome_reason|r6OutcomeReason|terminal_state_locked|terminalStateLocked|governance_contract_stamped_at|governanceContractStampedAt)\s*:/.test(excerpt)) {
    return true;
  }
  // (3) `const|let|var <name>: <TYPE-EXPR> = ...` — type annotation on
  //     a binding, not an object literal field write.
  if (/^\s*(const|let|var)\s+\w+\s*:\s*/.test(excerpt)) return true;
  // (4) Function return-type signature: `): { foo: ...; bar: ... } {` or
  //     `): { ... }` form on the line.
  if (/^\s*\)\s*:\s*\{/.test(excerpt)) return true;
  // (5) `<name>: <TYPE-EXPR> =` (object destructuring with type or var
  //     declaration on a previously-trimmed line shape).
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
