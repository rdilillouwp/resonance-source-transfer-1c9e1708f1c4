#!/usr/bin/env -S npx tsx
// ═══════════════════════════════════════════════════════════════════════════
// VERIFY OUTPUT PIPELINE — Task #1169
//
// Layer 1 of the output-pipeline enforcement system. A fast (<5s) static
// guard that scans the repository for the structural drifts that
// re-introduced the session-13380 regression family. Six checks:
//
//   (1) Single-envelope-constant uniqueness
//       `PUBLIC_WITHHELD_ANSWER_PARTS` defined exactly once, in
//       `shared/terminal-outcome.ts`. Duplication anywhere else means
//       two builders can drift apart.
//
//   (2) Narrow withhold-builder allowlist
//       `buildWithheldFinalAnswer(` calls allowed ONLY in the
//       definition file (`shared/terminal-outcome.ts`) and the gate's
//       canonical builder (`shared/truth-integrity.ts`). Tests/scripts
//       are non-production fixtures and are exempted by prefix.
//
//   (3) Forbidden envelope literal outside the canonical source
//       The lead phrase "I can't release a reliable answer for this."
//       must live ONLY in `shared/terminal-outcome.ts`. Any other
//       production occurrence is a hand-authored copy of the canonical
//       envelope.
//
//   (4) Resolver finalAnswer writes are gate-derived
//       Inside `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts`,
//       every `finalAnswer:` field assignment must use one of the
//       allowed RHS expressions (gate body / canonical failure
//       envelope). Plain literals or fresh ad-hoc strings are
//       rejected, AND the file must contain at least one
//       `runIntegrityGate(` invocation.
//
//   (5) `synthesized_output` writes are scoped
//       `synthesizedOutput:` field writes inside a `.set({ ... })`
//       payload may appear ONLY in `server/storage.ts`. Canonical writes
//       must carry the chosen-source gate; a legacy/resumed compatibility
//       mirror must carry one narrowly-scoped documented allow marker and
//       remain fenced by canonical-publication authority.
//
//   (6) Immutable active-publication projection
//       Terminal resolution must invoke `runIntegrityGate(`. The public
//       view path must NOT re-run a mutable gate: it must resolve the one
//       active publication, require an exact deliverable tuple/receipt/hash,
//       and return only the sealed publication bytes.
//
// Per-line allow marker (use sparingly, with a documented reason):
//   // pipeline-verifier-allow:<reason>
// The marker on the same line as the hit, OR the line directly above,
// suppresses that single hit. Markers are honored on every path
// (production code may legitimately need to mention a forbidden token
// in a comment or diagnostic) but every use must carry a reason.
//
// Excluded paths (never scanned):
//   node_modules, .git, .local, attached_assets, artifacts, reports,
//   benchmarks/baseline, dist, build, coverage
//
// Run standalone:  npx tsx scripts/verify-output-pipeline.ts
// Exit code:       0 = clean, 2 = violations
// ═══════════════════════════════════════════════════════════════════════════

import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

interface Hit {
  file: string;
  line: number;
  excerpt: string;
}

interface Violation extends Hit {
  rule: string;
  hint: string;
}

const ROOT = resolve(import.meta.dirname, "..");

// Paths excluded from every scan. Mirrors the locked exclusion list in
// the task spec. `.local` and `attached_assets` host non-source artifacts;
// `artifacts` and `reports` are immutable/generated evidence trees and can
// contain whole historical source snapshots; `benchmarks/baseline` carries
// archived runs whose recorded bodies pre-date Task #1168 and would otherwise
// trigger the legacy-literal scan. None of these roots is executable source.
const EXCLUDED_GLOBS: string[] = [
  "node_modules",
  ".git",
  ".local",
  "attached_assets",
  "artifacts",
  "reports",
  "benchmarks/baseline",
  "dist",
  "build",
  "coverage",
];

// Per-line allow marker. Same shape as Task #1058's terminal-write-allow
// marker: a literal substring on the hit line OR on the immediately
// preceding line. The narrow two-line window keeps the marker scoped to
// a single call site so it cannot bleed into a sibling violation.
const ALLOW_MARKER_RE = /pipeline-verifier-allow\s*:/i;

function normalizePath(p: string): string {
  let n = p.trim();
  if (n.startsWith("./")) n = n.slice(2);
  const rootPrefix = ROOT.endsWith("/") ? ROOT : ROOT + "/";
  if (n.startsWith(rootPrefix)) n = n.slice(rootPrefix.length);
  if (n.startsWith("/")) n = n.slice(1);
  return n;
}

// Test-tree predicate. Recognizes both top-level test trees
// (`tests/...`, `scripts/...`) AND co-located test trees anywhere in
// the path (`server/__tests__/foo.test.ts`, `client/src/lib/__tests__/
// bar.spec.ts`). Used by every non-prod-prefix exemption check so a
// future co-located fixture does not silently trip the verifier.
function isInTestOrScriptTree(file: string, prodPrefixes: readonly string[]): boolean {
  for (const p of prodPrefixes) {
    if (file.startsWith(p)) return true;
  }
  if (file.includes("/__tests__/") || file.startsWith("__tests__/")) return true;
  return false;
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

function hasAllowMarker(filePath: string, lineNumber: number): boolean {
  const lines = readLines(filePath);
  if (!lines.length) return false;
  if (lineNumber - 1 >= 0 && lineNumber - 1 < lines.length) {
    if (ALLOW_MARKER_RE.test(lines[lineNumber - 1])) return true;
  }
  if (lineNumber - 2 >= 0 && lineNumber - 2 < lines.length) {
    if (ALLOW_MARKER_RE.test(lines[lineNumber - 2])) return true;
  }
  return false;
}

let _rgAvailable: boolean | null = null;
function rgAvailable(): boolean {
  if (_rgAvailable !== null) return _rgAvailable;
  try {
    execSync("which rg", { stdio: "ignore" });
    _rgAvailable = true;
  } catch {
    _rgAvailable = false;
  }
  return _rgAvailable;
}

function rgPattern(pattern: string): Hit[] {
  let stdout = "";
  const globArgs = EXCLUDED_GLOBS.map((g) => `-g '!${g}/**' -g '!${g}'`).join(" ");
  try {
    if (rgAvailable()) {
      stdout = execSync(
        `rg --no-heading --line-number ${globArgs} -e "${pattern}" -t ts -t js .`,
        { cwd: ROOT, encoding: "utf-8", maxBuffer: 16 * 1024 * 1024 },
      );
    } else {
      const excludes = EXCLUDED_GLOBS.map((g) => `--exclude-dir=${g}`).join(" ");
      stdout = execSync(
        `grep -rn ${excludes} --include="*.ts" --include="*.js" -E "${pattern}" .`,
        { cwd: ROOT, encoding: "utf-8", maxBuffer: 16 * 1024 * 1024 },
      );
    }
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string };
    if (e.status === 1) return [];
    if (typeof e.stdout === "string") stdout = e.stdout;
    else throw err;
  }
  const hits: Hit[] = [];
  for (const raw of stdout.split("\n")) {
    if (!raw.trim()) continue;
    const m = raw.match(/^([^:]+):(\d+):(.*)$/);
    if (!m) continue;
    hits.push({ file: normalizePath(m[1]), line: Number(m[2]), excerpt: m[3].trim() });
  }
  return hits;
}

// ─── Check (1): canonical envelope-constant uniqueness ──────────────────

const ENVELOPE_CONSTANT_DEFINITION_PATTERN =
  "(export\\s+const|const|let|var)\\s+PUBLIC_WITHHELD_ANSWER_PARTS\\b";
const ENVELOPE_CONSTANT_CANONICAL_FILE = "shared/terminal-outcome.ts";

function checkEnvelopeConstantUniqueness(): Violation[] {
  const hits = rgPattern(ENVELOPE_CONSTANT_DEFINITION_PATTERN);
  const violations: Violation[] = [];
  // (a) Cardinality — the canonical file must define the constant
  //     EXACTLY ONCE. Zero definitions means a rename/deletion broke
  //     the contract; multiple definitions in the canonical file means
  //     two siblings drifted within the same module.
  const canonicalHits = hits.filter((h) => h.file === ENVELOPE_CONSTANT_CANONICAL_FILE);
  if (canonicalHits.length !== 1) {
    violations.push({
      file: ENVELOPE_CONSTANT_CANONICAL_FILE,
      line: canonicalHits[0]?.line ?? 1,
      excerpt:
        canonicalHits.length === 0
          ? "(no PUBLIC_WITHHELD_ANSWER_PARTS definition found)"
          : `(found ${canonicalHits.length} definitions; expected exactly 1)`,
      rule: "envelope-constant-cardinality",
      hint:
        `PUBLIC_WITHHELD_ANSWER_PARTS must be defined exactly once in ` +
        `${ENVELOPE_CONSTANT_CANONICAL_FILE}. Restore the canonical ` +
        `definition (do not rename it without updating every sibling check).`,
    });
  }
  // (b) Off-canonical duplicates — every other definition is a drift
  //     vector that lets two builders disagree about the envelope text.
  for (const h of hits) {
    if (h.file === ENVELOPE_CONSTANT_CANONICAL_FILE) continue;
    if (hasAllowMarker(h.file, h.line)) continue;
    violations.push({
      ...h,
      rule: "duplicate-envelope-constant",
      hint:
        `PUBLIC_WITHHELD_ANSWER_PARTS may be defined only in ${ENVELOPE_CONSTANT_CANONICAL_FILE}. ` +
        `Import it from there instead of redefining it.`,
    });
  }
  return violations;
}

// ─── Check (2): narrow withhold-builder allowlist ───────────────────────

const BUILD_WITHHELD_CALL_PATTERN = "\\bbuildWithheldFinalAnswer\\(";
const BUILD_WITHHELD_ALLOWED_FILES = new Set<string>([
  "shared/terminal-outcome.ts", // function definition
  "shared/truth-integrity.ts",  // gate's canonical builder
]);
// Non-production paths exempted from the buildWithheldFinalAnswer
// allowlist. We honor both top-level prefixes (`tests/`, `scripts/`)
// and any `__tests__/` segment anywhere in the path (e.g.
// `server/__tests__/foo.test.ts`) so co-located test trees stay
// consistent with the top-level `tests/` directory.
const BUILD_WITHHELD_ALLOWED_NONPROD_PREFIXES = ["tests/", "scripts/"];

function checkBuildWithheldAllowlist(): Violation[] {
  const hits = rgPattern(BUILD_WITHHELD_CALL_PATTERN);
  const violations: Violation[] = [];
  for (const h of hits) {
    if (BUILD_WITHHELD_ALLOWED_FILES.has(h.file)) continue;
    if (isInTestOrScriptTree(h.file, BUILD_WITHHELD_ALLOWED_NONPROD_PREFIXES)) continue;
    if (hasAllowMarker(h.file, h.line)) continue;
    violations.push({
      ...h,
      rule: "off-allowlist-buildWithheldFinalAnswer",
      hint:
        `Call the truth-integrity gate (truthIntegrityGate / runIntegrityGate) and ` +
        `use gate.body. The gate is the only production code path that may ` +
        `invoke buildWithheldFinalAnswer; doing it elsewhere reintroduces ` +
        `dual-envelope drift.`,
    });
  }
  return violations;
}

// ─── Check (3): forbidden envelope literal outside canonical source ─────

const FORBIDDEN_ENVELOPE_LITERALS = [
  "I can't release a reliable answer for this\\.",
];
const FORBIDDEN_LITERAL_ALLOWED_FILES = new Set<string>([
  "shared/terminal-outcome.ts",
]);
const FORBIDDEN_LITERAL_ALLOWED_NONPROD_PREFIXES = ["tests/", "scripts/"];

function checkForbiddenEnvelopeLiteral(): Violation[] {
  const violations: Violation[] = [];
  for (const pat of FORBIDDEN_ENVELOPE_LITERALS) {
    for (const h of rgPattern(pat)) {
      if (FORBIDDEN_LITERAL_ALLOWED_FILES.has(h.file)) continue;
      if (isInTestOrScriptTree(h.file, FORBIDDEN_LITERAL_ALLOWED_NONPROD_PREFIXES)) continue;
      if (hasAllowMarker(h.file, h.line)) continue;
      violations.push({
        ...h,
        rule: "forbidden-envelope-literal",
        hint:
          `The withhold envelope text lives in shared/terminal-outcome.ts ` +
          `(PUBLIC_WITHHELD_ANSWER_PARTS / buildWithheldFinalAnswer). Import ` +
          `it; do not hand-author another copy.`,
      });
    }
  }
  return violations;
}

// ─── Check (4): resolver finalAnswer writes are gate-derived ────────────

const RESOLVER_FILE = "server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts";
const RESOLVER_FINAL_ANSWER_PATTERN = "\\bfinalAnswer\\s*:";
// Allowed right-hand-side expressions for `finalAnswer:` writes inside
// the resolver. Every value here is either a body produced by the
// truth-integrity gate (`gate.body`, `policyGate.body`, `publishedBody`,
// `advisoryBody`) or the canonical runtime-error envelope constant
// (`FAILURE_ENVELOPE_FINAL_ANSWER`). The `args.finalAnswer` shape
// covers `buildOutcome`'s passthrough, which receives one of the
// canonical RHS values from its caller. Any RHS not on this list is
// flagged.
const RESOLVER_FINAL_ANSWER_ALLOWED_RHS_REGEXES: RegExp[] = [
  /\bgate\.body\b/,
  /\bpolicyGate\.body\b/,
  /\bpublishedBody\b/,
  /\badvisoryBody\b/,
  /\bFAILURE_ENVELOPE_FINAL_ANSWER\b/,
  /\bsanitizePublicOutput\(\s*args\.finalAnswer\s*\)/,
];

function isTypeDeclLineForField(excerpt: string, field: string): boolean {
  // Skip TypeScript type/interface signatures like `field: string;` or
  // `field: string | null | undefined;`. Heuristic: the value side after
  // the colon starts with a TS-type keyword/identifier and ends with `;`
  // (or with a trailing union/array fragment that itself ends with `;`).
  const m = excerpt.match(new RegExp(`\\b${field}\\s*:\\s*(.+?)\\s*$`));
  if (!m) return false;
  const valueSide = m[1];
  if (/^(string|number|boolean|null|undefined|Date|Record\b|Array\b|Promise\b|any|unknown|void|never)\b/.test(valueSide)) {
    return /[;|>]\s*$/.test(valueSide);
  }
  // Pure type fragment terminating in `;` (e.g. `OptionalKind<T>;`).
  if (/[;|>]\s*$/.test(valueSide) && !/[,]\s*$/.test(valueSide)) return true;
  return false;
}

function checkResolverFinalAnswer(): Violation[] {
  const violations: Violation[] = [];
  // Resolver must invoke the gate at least once.
  if (existsSync(resolve(ROOT, RESOLVER_FILE))) {
    const lines = readLines(RESOLVER_FILE);
    const hasGateCall = lines.some(
      (l) => /\brunIntegrityGate\s*\(/.test(l) || /\btruthIntegrityGate\s*\(/.test(l),
    );
    if (!hasGateCall) {
      violations.push({
        file: RESOLVER_FILE,
        line: 1,
        excerpt: "(no runIntegrityGate / truthIntegrityGate call found)",
        rule: "resolver-missing-gate-call",
        hint:
          `The resolver must consult the truth-integrity gate and use ` +
          `gate.body for every published finalAnswer.`,
      });
    }
  }
  // Every `finalAnswer:` field write in the resolver must use a gate-
  // derived RHS. We scan the file directly (not via rg) so we have full
  // line context for the RHS check.
  const lines = readLines(RESOLVER_FILE);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!new RegExp(RESOLVER_FINAL_ANSWER_PATTERN).test(line)) continue;
    if (isTypeDeclLineForField(line, "finalAnswer")) continue;
    if (hasAllowMarker(RESOLVER_FILE, i + 1)) continue;
    const ok = RESOLVER_FINAL_ANSWER_ALLOWED_RHS_REGEXES.some((re) => re.test(line));
    if (ok) continue;
    violations.push({
      file: RESOLVER_FILE,
      line: i + 1,
      excerpt: line.trim(),
      rule: "ungated-resolver-finalAnswer-write",
      hint:
        `Inside the resolver every finalAnswer assignment must use a ` +
        `gate-derived value (gate.body, policyGate.body, publishedBody, ` +
        `advisoryBody, or FAILURE_ENVELOPE_FINAL_ANSWER). Add ` +
        `// pipeline-verifier-allow:<reason> on the line above only with a ` +
        `documented exception.`,
    });
  }
  return violations;
}

// ─── Check (5): scoped synthesized_output writes ────────────────────────

// We flag `synthesizedOutput:` assignments inside a `.set({ ... })`
// payload — the only shape that physically writes the column. Allowed
// path: `server/storage.ts`, where `persistTerminalTruthAtomic`
// implements the chosenSource === "synth" gate (Task #1168) and
// `updateSessionSynthesizedOutput` is the documented baseline writer.
const SYNTH_FIELD_PATTERN = "\\bsynthesizedOutput\\s*:";
const SYNTH_WRITE_ALLOWED_FILES = new Set<string>([
  "server/storage.ts",
]);
const SYNTH_WRITE_ALLOWED_NONPROD_PREFIXES = ["tests/", "scripts/"];

// Compute the bracket-balanced [start,end] line range of every
// `.set( ... )` call in `file`. A line falls "inside a set payload"
// when its line number lies within one of these ranges. The scanner
// honors string literals and line/block comments so payload boundaries
// match what the TypeScript parser would see.
const _setRangesCache = new Map<string, Array<[number, number]>>();
function setPayloadRanges(file: string): Array<[number, number]> {
  const cached = _setRangesCache.get(file);
  if (cached) return cached;
  const lines = readLines(file);
  const ranges: Array<[number, number]> = [];
  // Find every `.set(` start position (line, col-of-`(`).
  const starts: Array<{ line: number; col: number }> = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let idx = 0;
    while (true) {
      const found = line.indexOf(".set(", idx);
      if (found === -1) break;
      starts.push({ line: i, col: found + 4 }); // col of `(`
      idx = found + 5;
    }
  }
  for (const { line: startLine, col: startCol } of starts) {
    let depth = 0;
    let started = false;
    let inStr: string | null = null;
    let prev = "";
    let endLine = -1;
    outer: for (let i = startLine; i < lines.length; i++) {
      const line = lines[i];
      const jStart = i === startLine ? startCol : 0;
      for (let j = jStart; j < line.length; j++) {
        const c = line[j];
        if (inStr) {
          if (c === inStr && prev !== "\\") inStr = null;
          prev = c;
          continue;
        }
        if (c === "/" && line[j + 1] === "/") break;
        if (c === "/" && line[j + 1] === "*") {
          const close = line.indexOf("*/", j + 2);
          if (close === -1) { j = line.length; break; }
          j = close + 1; prev = "/"; continue;
        }
        if (c === '"' || c === "'" || c === "`") { inStr = c; prev = c; continue; }
        if (c === "(") { depth++; started = true; }
        else if (c === ")") {
          depth--;
          if (started && depth === 0) { endLine = i; break outer; }
        }
        prev = c;
      }
      prev = "";
    }
    if (started && endLine !== -1) ranges.push([startLine + 1, endLine + 1]);
  }
  _setRangesCache.set(file, ranges);
  return ranges;
}

function isInsideSetPayload(file: string, lineNumber: number): boolean {
  const ranges = setPayloadRanges(file);
  for (const [s, e] of ranges) {
    if (lineNumber >= s && lineNumber <= e) return true;
  }
  return false;
}

function checkScopedSynthesizedOutputWrites(): Violation[] {
  const hits = rgPattern(SYNTH_FIELD_PATTERN);
  const violations: Violation[] = [];
  for (const h of hits) {
    if (SYNTH_WRITE_ALLOWED_FILES.has(h.file)) continue;
    if (isInTestOrScriptTree(h.file, SYNTH_WRITE_ALLOWED_NONPROD_PREFIXES)) continue;
    if (hasAllowMarker(h.file, h.line)) continue;
    // Skip TS interface / type-signature lines (`synthesizedOutput: string;`).
    if (isTypeDeclLineForField(h.excerpt, "synthesizedOutput")) continue;
    // Property-name reference in a non-set context (read shape, type,
    // or argument-object passthrough) is fine — only flag when the hit
    // sits inside a `.set({ ... })` payload.
    if (!isInsideSetPayload(h.file, h.line)) continue;
    violations.push({
      ...h,
      rule: "ungated-synthesized-output-write",
      hint:
        `Direct synthesizedOutput column writes belong in server/storage.ts ` +
        `(persistTerminalTruthAtomic gates on chosenSource === "synth" / ` +
        `synthMode === "preserve_and_mark_stale"). Route through storage; ` +
        `do not write the column directly elsewhere.`,
    });
  }
  // ── (5b) Intra-storage gating semantics ─────────────────────────────
  // Inside server/storage.ts itself, every `.set({ synthesizedOutput: … })`
  // payload write must be guarded by — or carry an allow-marker
  // describing its scope of — one of the locked gating tokens that
  // express the Task #1168 invariant: `chosenSource`, `synthMode`,
  // `synthesizedOutputMode`, or `BASELINE-CONTRACT` (the documented
  // standardOutput→synthesizedOutput fallback). Look for the token
  // anywhere inside a small window around the hit (±10 lines), which
  // covers an enclosing `if`/`else` plus its preamble comment.
  const STORAGE_FILE = "server/storage.ts";
  const GATING_TOKEN_RE =
    /\b(chosenSource|synthMode|synthesizedOutputMode|BASELINE-CONTRACT)\b/;
  const storageLines = readLines(STORAGE_FILE);
  if (storageLines.length > 0) {
    for (const h of hits) {
      if (h.file !== STORAGE_FILE) continue;
      if (hasAllowMarker(h.file, h.line)) continue;
      if (isTypeDeclLineForField(h.excerpt, "synthesizedOutput")) continue;
      if (!isInsideSetPayload(h.file, h.line)) continue;
      const start = Math.max(0, h.line - 1 - 10);
      const end = Math.min(storageLines.length, h.line - 1 + 10 + 1);
      const window = storageLines.slice(start, end).join("\n");
      if (GATING_TOKEN_RE.test(window)) continue;
      violations.push({
        ...h,
        rule: "ungated-storage-synthesized-output-write",
        hint:
          `Every .set({ synthesizedOutput: … }) write in server/storage.ts ` +
          `must sit inside a Task #1168 gating branch (chosenSource / ` +
          `synthMode / synthesizedOutputMode / BASELINE-CONTRACT) so it ` +
          `cannot silently overwrite a non-synth body. Place the write ` +
          `inside the appropriate branch, or add ` +
          `// pipeline-verifier-allow:<reason> with a documented exception.`,
      });
    }
  }
  return violations;
}

// ─── Check (6): immutable active-publication public projection ──────────

const VIEW_PATH_FILE = "server/lib/runtime/output/public-response-for-session.ts";
const CANONICAL_DELIVERY_FILE = "server/lib/runtime/canonical-public-delivery.ts";

function checkGateCallExistence(): Violation[] {
  const violations: Violation[] = [];
  if (existsSync(resolve(ROOT, VIEW_PATH_FILE))) {
    const lines = readLines(VIEW_PATH_FILE);
    const source = lines.join("\n");
    const requiredProjectionTokens = [
      "storage.getActivePublicationRecord(sessionId)",
      "resolveCanonicalPublicDelivery(session, activePublication)",
      'delivery.kind !== "deliverable"',
      "answer: delivery.body",
    ];
    const missing = requiredProjectionTokens.filter((token) => !source.includes(token));
    const hasReadTimeGate = lines.some((l) => /\btruthIntegrityGate\s*\(/.test(l));
    if (missing.length > 0 || hasReadTimeGate) {
      violations.push({
        file: VIEW_PATH_FILE,
        line: 1,
        excerpt: hasReadTimeGate
          ? "(read-time truthIntegrityGate(...) call found)"
          : `(missing active-publication projection tokens: ${missing.join(", ")})`,
        rule: "view-path-not-active-publication-projection",
        hint:
          `The public view must load the active publication, pass it through ` +
          `resolveCanonicalPublicDelivery, reject non-deliverable results, and return ` +
          `only delivery.body. It must not re-run truthIntegrityGate at read time.`,
      });
    }
  }
  if (existsSync(resolve(ROOT, CANONICAL_DELIVERY_FILE))) {
    const source = readLines(CANONICAL_DELIVERY_FILE).join("\n");
    const requiredAuthorityTokens = [
      "isExactPositiveTuple(session)",
      "terminal_commit_receipt_incomplete",
      "publication_id_mismatch",
      "publication_rendered_hash_mismatch",
      "publication_internal_hash_mismatch",
      "terminal_body_hash_mismatch",
    ];
    const missing = requiredAuthorityTokens.filter((token) => !source.includes(token));
    if (missing.length > 0) {
      violations.push({
        file: CANONICAL_DELIVERY_FILE,
        line: 1,
        excerpt: `(missing canonical delivery authority tokens: ${missing.join(", ")})`,
        rule: "canonical-delivery-authority-incomplete",
        hint:
          `Canonical public delivery must bind the exact positive tuple, immutable ` +
          `terminal receipt, active publication identity, and all three body hashes.`,
      });
    }
  }
  return violations;
}

// ─── Driver ─────────────────────────────────────────────────────────────

function main(): number {
  const t0 = Date.now();
  console.log("[verify-output-pipeline] scanning…");

  const all: Violation[] = [
    ...checkEnvelopeConstantUniqueness(),
    ...checkBuildWithheldAllowlist(),
    ...checkForbiddenEnvelopeLiteral(),
    ...checkResolverFinalAnswer(),
    ...checkScopedSynthesizedOutputWrites(),
    ...checkGateCallExistence(),
  ];

  const elapsedMs = Date.now() - t0;

  if (all.length === 0) {
    console.log(`[verify-output-pipeline] OK — no pipeline drifts detected (${elapsedMs}ms).`);
    return 0;
  }

  console.error(
    `[verify-output-pipeline] FAIL — found ${all.length} pipeline drift${all.length === 1 ? "" : "s"} (${elapsedMs}ms):\n`,
  );
  // Group by rule for readability.
  const byRule = new Map<string, Violation[]>();
  for (const v of all) {
    const arr = byRule.get(v.rule) ?? [];
    arr.push(v);
    byRule.set(v.rule, arr);
  }
  for (const [rule, vs] of byRule) {
    console.error(`  [${rule}]  ${vs[0].hint}`);
    for (const v of vs) {
      console.error(`    ${v.file}:${v.line}  ${v.excerpt}`);
    }
    console.error("");
  }
  console.error(
    `Suppress a single hit (with a documented reason) by placing ` +
      `// pipeline-verifier-allow:<reason> on the same line or the line above.`,
  );
  return 2;
}

const invokedDirectly =
  typeof process.argv[1] === "string" &&
  process.argv[1].endsWith("verify-output-pipeline.ts");
if (invokedDirectly && existsSync(resolve(ROOT, "package.json"))) {
  process.exit(main());
}
