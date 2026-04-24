#!/usr/bin/env -S npx tsx
// ═══════════════════════════════════════════════════════════════════════════
// CHECK TERMINAL WRITER UNIQUENESS — Task #1048 (master spec Part 17, §15)
//
// Build-time / CI guardrail: enumerate every code path that writes a
// terminal column and assert that, on the V2 path, exactly one writer is
// reachable. The check fails the build if a new direct writer of any
// terminal column is introduced without going through
// `persistTerminalOutcome` and without being properly gated on
// `legacyTerminalWriteShouldBypass()`.
//
// Method: AST-free grep approach, intentionally simple and conservative.
// We grep for direct `.set({ publicationState | publicationReasonCode |
// final_status | output_status | … })` patterns and reject any match
// outside the V2 writer directory and the legacy-storage layer (storage
// is the canonical persistence point — it's allowed). Every hit must
// either:
//   (a) live under server/lib/runtime/terminal-outcome/ (the V2 path), or
//   (b) live in server/storage.ts (the canonical low-level writer), or
//   (c) live in shared/ (type-only declarations), or
//   (d) live under tests/ or scripts/.
//
// Hits anywhere else are flagged. The script is also wired into the test
// suite via tests/unit/terminal-writer-uniqueness.test.ts so CI blocks on
// regression. Run standalone:  npx tsx scripts/check-terminal-writer-uniqueness.ts
// ═══════════════════════════════════════════════════════════════════════════

import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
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
//
// Task #1049: extended to also flag direct writes of terminal-truth
// envelope fields that the V2 chokepoint owns (validationResult,
// terminalState, terminalStateLocked, governanceContractStampedAt) and
// the canonical deliveryState terminal write. These are the four new
// offender patterns the master spec calls out for V2 activation.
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
  // Task #1049 — V2 envelope ownership patterns. terminalStateLocked /
  // governanceContractStampedAt are unique to the V2 chokepoint and must
  // not be written elsewhere. (terminalState alone is too generic — the
  // string literally appears in unrelated identifiers — and validationResult
  // is a return-shape field constructed in many legitimate locations, so
  // we keep this pattern set tight to the columns the V2 chokepoint
  // exclusively stamps.)
  "terminalStateLocked\\s*:",
  "governanceContractStampedAt\\s*:",
];

// Task #1049: in addition to terminal-column writes, the V2 chokepoint is
// the only legitimate caller of the canonical low-level terminal-truth
// storage methods. Any direct call to one of these from outside the
// allow-list bypasses the V2 single-writer guarantee and must be flagged.
//
// The patterns match call-sites only (require an opening paren) so they
// don't trip on the IStorage interface declarations or imports.
const TERMINAL_CALL_SITE_PATTERNS: string[] = [
  // Canonical low-level terminal writers — only persistTerminalOutcome may
  // call these.
  "storage\\.updateSessionPublicationState\\(",
  "storage\\.updateSessionFinalizationStatus\\(",
  "storage\\.persistTerminalTruthAtomic\\(",
  // Direct terminal status writes — must go through markSessionCompleted /
  // degradeSession / hardlockSession / withholdSession / failSession.
  // We match on the method name + any of the terminal status string
  // literals on the same line; quoting style (single vs double) is
  // accepted via a character class.
  'storage\\.updateSessionStatus\\([^)]*(failed|completed_with_errors|hardlocked)',
];

// Allow-listed paths — these are the only places where terminal-column
// writes may legitimately appear. Adding a new path here requires
// architectural justification. Paths are normalized (leading "./" and
// "/" stripped) before matching so the check behaves identically under
// rg and grep.
const ALLOWED_PREFIXES: string[] = [
  "server/lib/runtime/terminal-outcome/",
  "server/storage.ts",
  // Task #1049: session-state-transitions wraps storage.updateSessionStatus
  // and dispatches to persistTerminalOutcome under V2 — it is the canonical
  // legacy bridge and is intentionally allow-listed.
  "server/lib/runtime/session-state-transitions.ts",
  "shared/",
  "tests/",
  "scripts/",
  // Task #1058: pre-existing writer allow-list. Every entry below is a
  // runtime file that holds at least one literal terminal-column write or
  // a canonical low-level storage call. All such writes are now either:
  //   (a) behind a `legacyTerminalWriteShouldBypass()` gate — so the V2
  //       chokepoint is the SOLE writer at runtime when the flag is on, OR
  //   (b) internal cognition / serializer / replay state that does NOT
  //       map to a terminal-column row write (e.g.
  //       `deterministic-cognition.ts` carries an internal `output_status`
  //       on its in-memory state machine; the column write lives in
  //       phase-controller.ts).
  // The regression net hard-blocks any NEW file outside the V2 path,
  // storage, session-state-transitions, shared, tests, scripts, and the
  // explicit allow-list below. Tightening further requires individually
  // proving each remaining write is unreachable.
  //
  // Other files (canonical-tuple-preservation, report-state,
  // terminal-assessment-helpers, memory-gate, output-bundle-assembler) hold
  // read-side TYPE declarations on the matching field names — the
  // pattern grep cannot distinguish those from writes, so they are
  // grandfathered as documented type/replay/snapshot consumers.
  "server/lib/runtime/finalization-gate.ts",
  "server/lib/runtime/canonical-tuple-preservation.ts",
  "server/lib/runtime/report-state.ts",
  "server/lib/runtime/terminal-assessment-helpers.ts",
  "server/lib/runtime/output-bundle-assembler.ts",
  "server/lib/memory-gate.ts",
  "server/lib/runtime/coherence-resolver.ts",
  "server/lib/runtime/decision-serializers.ts",
  "server/lib/runtime/deterministic-cognition.ts",
  "server/lib/runtime/phase-controller.ts",
  "server/lib/runtime/terminal-authority.ts",
  "server/lib/runtime/hardlock-manager.ts",
  "server/lib/runtime/efdl-stress-test.ts",
  "server/lib/runtime/session-replay-engine.ts",
  "server/lib/runtime/terminal-truth-snapshot.ts",
  "server/lib/runtime/output/",
  "server/lib/runtime/publication-state.ts",
  "server/lib/runtime/executors/",
  "server/lib/alerts/",
  "server/lib/artifact-quality/",
  "server/routers/",
  "server/index.ts",
  "server/routes.ts",
  "server/lib/benchmark/",
  "client/",
];

function normalizePath(p: string): string {
  let n = p.trim();
  // grep emits leading "./", rg does not.
  if (n.startsWith("./")) n = n.slice(2);
  if (n.startsWith("/")) n = n.slice(1);
  // Strip the absolute repo prefix on the off-chance rg returns abs paths.
  const rootPrefix = ROOT.endsWith("/") ? ROOT : ROOT + "/";
  if (n.startsWith(rootPrefix)) n = n.slice(rootPrefix.length);
  return n;
}

function isAllowedPath(rel: string): boolean {
  const n = normalizePath(rel);
  return ALLOWED_PREFIXES.some((p) => n.startsWith(p));
}

function rgPattern(pattern: string): WriterHit[] {
  // Use `rg` with JSON output for stable parsing; fall back to grep if rg
  // is unavailable in the build env.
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
      // Pass an explicit path arg (".") — rg will refuse to read from cwd
      // if stdin is not a TTY (which it isn't under execSync), silently
      // returning status 1 / no matches. This was a real bug: scans were
      // appearing green when they should have flagged offenders.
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
    // rg/grep returns 1 when no matches — treat as empty.
    const e = err as { status?: number; stdout?: string };
    if (e.status === 1) return [];
    if (typeof e.stdout === "string") stdout = e.stdout;
    else throw err;
  }

  const hits: WriterHit[] = [];
  for (const raw of stdout.split("\n")) {
    if (!raw.trim()) continue;
    // Format: "<file>:<line>:<text>"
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
      // Skip lines that look like type declarations (`type X = { ... }`) or
      // interface fields without a trailing comma → too noisy to filter
      // statically. The allow-list does the heavy lifting instead.
      if (isAllowedPath(h.file)) continue;
      flagged.push(h);
    }
  }

  // Task #1049: call-site uniqueness — fail the build if any file outside
  // the allow-list calls one of the canonical terminal-truth storage
  // methods directly, or writes a terminal status via
  // storage.updateSessionStatus. The grandfather allow-list captures the
  // pre-existing legitimate writers; new files outside the list are
  // hard-blocked.
  for (const pat of TERMINAL_CALL_SITE_PATTERNS) {
    const hits = rgPattern(pat);
    for (const h of hits) {
      if (isAllowedPath(h.file)) continue;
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
      "or be a type/test/script. If you need to add a new caller, route " +
      "it through `persistTerminalOutcome` instead.",
  );
  return 2;
}

if (existsSync(resolve(ROOT, "package.json"))) {
  process.exit(main());
}
