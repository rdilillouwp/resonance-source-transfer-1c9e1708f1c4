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
// Method: AST-free grep approach with four layered filters:
//   1. Strict ALLOWED_PREFIXES (5 entries) — the V2 writer, the
//      legacy-bridge state machine, shared types, tests, and scripts.
//      NEW runtime files are hard-blocked.
//   2. Per-line allow markers — lines (or their immediate predecessor
//      line) carrying `terminal-write-allow:<reason>` are skipped. Use
//      this for V1-only or V2-gated writes that intentionally remain
//      in legacy files but are unreachable under V2.
//   3. Type-decl heuristic — skip lines that look like TS interface or
//      type/function-signature declarations (the column-pattern grep
//      cannot otherwise distinguish a `field: TerminalState | null;`
//      type fragment from a `field: 'value'` write). Only applies to
//      the column-pattern scan; call-site patterns are not filtered.
//   4. Task #2321 — server/storage.ts per-site ledger. storage.ts is NOT
//      in ALLOWED_PREFIXES and does NOT honor allow markers (those are
//      restricted to shared/tests/scripts). Every terminal-column write
//      site inside storage.ts must instead be individually enumerated in
//      STORAGE_TS_TERMINAL_WRITE_LEDGER below with a binding
//      classification and test citation. An unlisted site is flagged.
//
// Run standalone:  npx tsx scripts/check-terminal-writer-uniqueness.ts
// ═══════════════════════════════════════════════════════════════════════════

import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TERMINAL_STATUSES } from "../server/lib/runtime/status-taxonomy";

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
  // Durable canonical terminal decision receipt. These four columns must be
  // created in the same physical transaction as the terminal tuple.
  "terminalDecisionId\\s*:",
  "terminalDecisionBodySha256\\s*:",
  "terminalCommittedAt\\s*:",
  "terminalCommitSource\\s*:",
  "terminal_decision_id\\s*:",
  "terminal_decision_body_sha256\\s*:",
  "terminal_committed_at\\s*:",
  "terminal_commit_source\\s*:",
];

// Payload-scope-only patterns. These are call shapes whose argument
// list MAY contain a terminal-column write (i.e. raw Drizzle update
// builder). They are used for payload-scope bracket tracking only —
// they do NOT trigger an unconditional violation, because the call
// shape itself is shared with many innocent uses (Map.set, app.set,
// URLSearchParams.set, etc.). A real violation surfaces only when a
// TERMINAL_COLUMN_PATTERNS hit lands inside the payload range and is
// not otherwise allowed. This closes the previously-identified blind
// spot for `db.update(<table>).set({ publicationState: ... })` raw
// writes that bypass the storage interface.
const PAYLOAD_SCOPE_ONLY_PATTERNS: string[] = [
  "\\.set\\(",
];

// Task #1049: in addition to terminal-column writes, the V2 chokepoint is
// the only legitimate caller of the canonical low-level terminal-truth
// storage methods. Any direct call to one of these from outside the
// allow-list bypasses the V2 single-writer guarantee and must be flagged.
const TERMINAL_CALL_SITE_PATTERNS: string[] = [
  "storage\\.updateSessionPublicationState\\(",
  "storage\\.updateSessionFinalizationStatus\\(",
  "(?:storage|this)\\.persistTerminalTruthAtomic\\(",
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

// Task #1058 — ALLOWED_PREFIXES. Strict allow-list as required by the
// task spec: terminal-truth WRITERS only (V2 chokepoint, low-level
// storage, state-machine helpers), plus non-runtime tooling/types/
// fixtures. NO grandfathered runtime entries. Every other runtime file
// must avoid matching the terminal-column patterns at all.
const ALLOWED_PREFIXES: string[] = [
  "server/lib/runtime/session-state-transitions.ts",
  "shared/",
  "tests/",
  "scripts/",
];

// ─────────────────────────────────────────────────────────────────────────
// Task #2321 — server/storage.ts per-site terminal-write ledger.
//
// server/storage.ts was previously blanket-exempted via ALLOWED_PREFIXES
// as "low-level storage". That blanket exemption is removed: it hid the
// possibility of a brand-new, unreviewed terminal-column write site being
// added anywhere in an 8,900+ line file with zero enforcement.
//
// Every terminal-status / publication-state column write SITE that exists
// in the file today has been individually reviewed and is enumerated below
// with a binding classification. Task #2321 rev2 (post-architect-review):
// entries are keyed at the precise per-`.set(...)`-call SITE level, not the
// enclosing method's full line span. A method with three separate terminal
// writes has three separate `sites` entries with tight, bracket-matched
// line ranges around each actual mutation. This closes the exact gap the
// prior (method-range) design had: a brand-new, unreviewed `.set(...)` call
// added anywhere else inside an already-ledgered method's body — but
// outside its enumerated sites — is NOT covered and will be flagged like
// any other runtime file.
//
//   - "canonical-writer-internal": the low-level implementation the V2
//     chokepoint (persistTerminalOutcome) itself calls into to perform the
//     physical column write. These methods ARE the writer, not a bypass
//     of it — they have no life outside the chokepoint's call graph.
//
//   - "guarded-legacy-fallback": a pre-V2 / watchdog / repair-worker write
//     path that remains reachable on some call graphs but is protected by
//     an explicit in-code guard (CAS-on-status, preserve-don't-clobber,
//     WHERE-column-IS-NULL, or a hard V2-enforcement throw/refuse) that
//     prevents it from ever clobbering a canonical V2-authored terminal
//     row. Each entry cites the behavioral test(s) that lock the guard.
//
// A write SITE that is NOT covered by an entry below receives NO special
// treatment — it is scanned exactly like any other runtime file and will
// be flagged if it matches the terminal-column / call-site patterns. This
// is the enforcement teeth Task #2321 restores: a new, unclassified write
// site added anywhere in storage.ts — including one added inside the body
// of an already-ledgered method but outside its enumerated site ranges —
// fails the build. See tests/unit/storage-ledger-site-precision-2321.test.ts
// for a regression test that pins this exact guarantee.
//
// Two entries (`updateSessionStatus`, `markSessionFailedWithRetry`) include
// a documentation-only site over the BY-REFERENCE object-literal that feeds
// their `.set(<variableName>)` call (e.g. `.set(setFields)`,
// `.set(failureFields)`). The current regex/bracket-matching scanner cannot
// see terminal-column field names through a variable indirection — the
// `.set(<identifier>)` payload range is just the bare identifier token, so
// literal field names declared earlier (e.g. `outputStatus: "failed"`
// inside a `const setFields = {...}`) never fall inside any computed
// payload range and are not evaluated against this ledger at all today.
// This is a known, tracked scanner blind spot (see follow-up task #2327),
// NOT something this ledger's site ranges can close — they are recorded
// here for human-reviewer completeness/citation only and do not change
// scanner behavior.
// ─────────────────────────────────────────────────────────────────────────
const STORAGE_TS_PATH = "server/storage.ts";
const TERMINAL_STATUS_SET = new Set<string>(TERMINAL_STATUSES);
const STORAGE_NONTERMINAL_STATUS_SET_SITE = 2129;

interface StorageWriteSite {
  /** First line of this specific write's bracket-matched extent (inclusive). */
  startLine: number;
  /** Last line of this specific write's bracket-matched extent (inclusive). */
  endLine: number;
  /** Short human description of what this one site does. */
  note: string;
}

interface StorageWriteLedgerEntry {
  method: string;
  sites: StorageWriteSite[];
  classification: "canonical-writer-internal" | "guarded-legacy-fallback";
  justification: string;
  testRef: string;
}

const HISTORICAL_STORAGE_TS_TERMINAL_WRITE_LEDGER: StorageWriteLedgerEntry[] = [
  {
    method: "updateSessionStatus",
    sites: [
      {
        startLine: 1652,
        endLine: 1712,
        note:
          "documentation-only — by-reference blind spot: builds the " +
          "`terminalFields` object (outputStatus/finalStatus/failureReason) " +
          "later spread into `setFields` and passed to `.set(setFields)` " +
          "below. See ledger header note.",
      },
      { startLine: 1774, endLine: 1774, note: ".set(setFields) — CAS (expectedStatus) path" },
      { startLine: 1794, endLine: 1794, note: ".set(setFields) — non-terminal-target atomic-guard path" },
      { startLine: 1821, endLine: 1821, note: ".set(setFields) — status='failed' terminal-guard path" },
      { startLine: 1840, endLine: 1840, note: ".set(setFields) — unconditional fallback path" },
    ],
    classification: "guarded-legacy-fallback",
    justification:
      "Task #1610 hard-enforcement gate: when TERMINAL_OUTCOME_V2 is on and " +
      "adminOverride is not explicitly true, any attempt to write a terminal " +
      "status is refused (prod) or thrown (dev/test) rather than persisted. " +
      "Task #2319 hardens the refusal path further so the caller receives the " +
      "session's real current row, never a fabricated object shaped like the " +
      "rejected target status. All four `.set(setFields)` calls share the " +
      "same upstream guard and the same by-reference `terminalFields` " +
      "construction; each call site is individually anchored above so a new " +
      "write added anywhere else in this method (~1574-1852) is NOT silently " +
      "exempted.",
    testRef: "tests/integration/terminal-write-rejection-2319.test.ts",
  },
  {
    method: "atomicFinalizeSession",
    sites: [
      {
        startLine: 2067,
        endLine: 2081,
        note: "synthesizedOutput-missing → force status/outputStatus/finalStatus/publicationState='failed'",
      },
      {
        startLine: 2110,
        endLine: 2120,
        note: "standardOutput-missing (non-hardlocked) → downgrade to 'degraded' tuple",
      },
      {
        startLine: 2227,
        endLine: 2250,
        note:
          "final atomic write of the preserved canonical tuple (both ternary " +
          "branches: with/without a finalPhaseRoute update)",
      },
    ],
    classification: "guarded-legacy-fallback",
    justification:
      "Writer A of an intentional two-stage ordered write inside the single " +
      "synchronous gatedAtomicFinalize() call (server/routes.ts): on success, " +
      "applyFinalizationGate → persistCanonicalTerminalState → " +
      "persistTerminalOutcome (Writer B, the V2 chokepoint) runs immediately " +
      "after and is authoritative for the publication-truth columns. Guarded " +
      "by (a) a CAS check that the row is still status='finalizing' before any " +
      "write, and (b) derivePreservedCanonicalTuple, which preserves rather " +
      "than clobbers a tuple already stamped by a prior canonical write (the " +
      "Task #1018 / sessions 10931-10932 regression). The finalization-rescue " +
      "watchdog's Bug-H fix independently confirms this architecture: calling " +
      "atomicFinalizeSession WITHOUT a following persistTerminalOutcome call " +
      "was treated and fixed as a genuine bug on that call graph. The three " +
      "sites above are the method's only terminal-column writes (verified by " +
      "an empty-ledger scan of the live file); any additional write later " +
      "introduced between them (e.g. around the passedExecCount invariant-log " +
      "block, lines ~2000-2083) is NOT covered and will be flagged.",
    testRef:
      "tests/unit/canonical-tuple-preservation.test.ts (Task #1018 preserve-" +
      "don't-clobber semantics, incl. the Task #2273-pinned " +
      "invariant_breach_no_state return value); " +
      "tests/unit/regression-lock-ratchet.test.ts " +
      "(REGRESSION-LOCK Bug-H, atomicFinalizeSession-alone-is-insufficient); " +
      "tests/integration/terminal-state-transition-audit.test.ts (Path 6/7 " +
      "normal-completion and failure audit coverage, 8/8 passing). NOTE " +
      "(#2321): tests/integration/finalize-publish-confidence-seal.test.ts " +
      "has 2 pre-existing, unrelated failing cases (\"rescue → publish lands " +
      "in canonical published state\" and its downstream public-view " +
      "assertion) — its fixture creates a session with no publication_state " +
      "and no prior finalStatus/outputStatus, expecting the legacy " +
      "default-to-(certified,delivered) behavior that Task #2169's " +
      "finalization invariant deliberately removed (\"no fallback may " +
      "manufacture terminal state\"). This is a genuine conflict between " +
      "that test's expectation and #2169's already-shipped invariant, not a " +
      "regression from this task; resolving it requires a product/policy " +
      "decision (should a synthesized-output session with zero explicit " +
      "publication signal auto-certify, or fail safe?) outside #2321's scope " +
      "of storage.ts write-site classification, so it is left un-fixed and " +
      "not cited as a passing reference here.",
  },
  {
    method: "markSessionFailedWithRetry",
    sites: [
      {
        startLine: 2577,
        endLine: 2598,
        note:
          "documentation-only — by-reference blind spot: the `failureFields` " +
          "object literal (outputStatus/finalStatus/failureReason/" +
          "publicationState) later passed by reference to `.set(failureFields)` " +
          "below. See ledger header note.",
      },
      {
        startLine: 2617,
        endLine: 2626,
        note: ".set(failureFields) — the actual DB write, plus its downgrade-protection WHERE clause",
      },
    ],
    classification: "guarded-legacy-fallback",
    justification:
      "Task #1073/#1648/#1675/#1842-Gap-B infrastructure-failure write path " +
      "(watchdog / orchestration-cap failure closure), NOT the constructor-" +
      "level `failureFields` object literal alone — the object is built at " +
      "lines 2437-2458 but the actual DB write is the `.set(failureFields)` " +
      "call at line 2472, both individually anchored above. Guarded by three " +
      "independent layers before any column is touched: " +
      "(a) an early-return skip when the pre-read shows " +
      "publication_state='certified' (Task #1842 Gap B — a certified session " +
      "must never be downgraded to failed by an infrastructure-failure path); " +
      "(b) a WHERE-clause downgrade-protection guard (Task #1675) that makes " +
      "the UPDATE a no-op (0 rows, detected via .returning()) when the " +
      "session is already in a successful terminal status with a non-null " +
      "publication_state; (c) the write always sets publicationState='failed' " +
      "unconditionally rather than COALESCE-preserving a stale value (Fix 4 — " +
      "stale-certified prevention), so the only reachable outcome is the " +
      "matrix-valid (failed, failed, failed, failed) tuple.",
    testRef:
      "tests/unit/canonical-publication-state-1842.test.ts (\"markSessionFailedWithRetry " +
      "— certified guard (Task #1842 Gap B)\" — 2 passing tests: returns true " +
      "without writing when publication_state is 'certified', and does not " +
      "log the certified-guard message on the normal failure path) and " +
      "\"repairNullPublicationStates — tuple validation guard (Task #1842 Gap " +
      "C)\" suite in the same file, which exercises the shared " +
      "isCanonicalCombination guard this method's resulting tuple must " +
      "satisfy.",
  },
  {
    method: "repairNullPublicationStates",
    sites: [
      {
        startLine: 2763,
        endLine: 2767,
        note: "db.update(sessions).set({ publicationState, updatedAt }).where(isNull(publicationState))",
      },
    ],
    classification: "guarded-legacy-fallback",
    justification:
      "Task #1611 background repair worker. Guarded by (a) a WHERE " +
      "publication_state IS NULL clause on the UPDATE itself, so a row " +
      "already carrying any canonical publication_state can never be " +
      "touched, and (b) isCanonicalCombination + " +
      "assertCanonicalPublicationStateTuple + assertPublicationWriteAllowed " +
      "pre-write validation (Task #1842 / #2227) that rejects a repair target " +
      "that would produce an illegal tuple. This is the method's only " +
      "terminal-column write (verified by an empty-ledger scan of the live " +
      "file); any additional write introduced elsewhere in the surrounding " +
      "loop is NOT covered and will be flagged.",
    testRef: "tests/integration/runtime-invariant-enforcement-1627.test.ts",
  },
  {
    method: "cleanupStaleSessions",
    sites: [
      {
        startLine: 3428,
        endLine: 3445,
        note:
          "tx.update(sessions).set({ status:'failed', standardError, " +
          "publicationState: COALESCE(...) }).where(NOT already-terminal-with-publication_state)",
      },
    ],
    classification: "guarded-legacy-fallback",
    justification:
      "Watchdog stuck-session closure. The UPDATE's WHERE clause excludes " +
      "any row already in a terminal status with a non-null publication_state " +
      "(`NOT (status IN (...) AND publication_state IS NOT NULL)`), so an " +
      "already-published canonical row can never be overwritten with " +
      "status='failed'. Runs inside a db.transaction with the paired audit-log " +
      "insert so the closure and its audit trail are atomic. This is the " +
      "method's only sessions-table terminal-column write (the two other " +
      "`.set(...)` calls in this method target `phaseExecutions.status`, " +
      "which is not a tracked terminal-column pattern); any additional " +
      "sessions-table write introduced elsewhere in this method is NOT " +
      "covered and will be flagged.",
    testRef: "tests/unit/watchdog-publication-closure-1630.test.ts",
  },
  {
    method: "updateSessionPublicationState",
    sites: [
      {
        startLine: 4484,
        endLine: 4493,
        note:
          "db.update(sessions).set({ publicationState, publicationReasonCode, " +
          "r6OutcomeReason, synthValidationState, advisoryReason?, withholdReason? })",
      },
    ],
    classification: "canonical-writer-internal",
    justification:
      "Task #854/#1031/#1846 legacy-shape publication-state writer, gated by " +
      "assertCanonicalPublicationStateTuple, assertPublicationWriteAllowed " +
      "(Task #2227 terminal-lock guard on the legacy side-door), the strict " +
      "4-code withhold whitelist, and an explicit throw on certified+failed. " +
      "This is a covered second write path alongside persistTerminalTruthAtomic " +
      "in the Fix-5 single-authoritative-writer invariant enforcement, not an " +
      "uncontrolled bypass of it. This is the method's only terminal-column " +
      "write; any additional write introduced elsewhere in this method " +
      "(e.g. bypassing the pre-write assertions above) is NOT covered and " +
      "will be flagged.",
    testRef: "tests/unit/publication-authority-enforcement.test.ts",
  },
  {
    method: "persistTerminalTruthAtomic",
    sites: [
      {
        startLine: 4648,
        endLine: 4666,
        note:
          "Step 1 (in-tx): publicationState, publicationReasonCode, r6OutcomeReason, " +
          "synthValidationState, advisoryReason, withholdReason + the 6 BUG-008 " +
          "provenance fields",
      },
      {
        startLine: 4716,
        endLine: 4723,
        note: "Step 3 (in-tx): finalStatus, outputStatus, failureReason",
      },
    ],
    classification: "canonical-writer-internal",
    justification:
      "Task #1048 V2 atomic terminal-truth writer — the low-level " +
      "implementation persistTerminalOutcome (the V2 chokepoint) calls into " +
      "to perform the physical column writes inside a single db.transaction. " +
      "This method has no reachable caller outside the V2 chokepoint; it IS " +
      "the writer the rest of this scanner exists to protect. Steps 2 " +
      "(synthesizedOutput), 4 (status), and 5 (adaptiveIntelligence mirror) " +
      "in the same transaction do not touch any tracked terminal-column " +
      "pattern and are intentionally NOT enumerated as sites — a future edit " +
      "that adds a tracked terminal-column field to any of those other " +
      "`.set(...)` calls is NOT covered and will be flagged.",
    testRef:
      "tests/unit/canonical-publication-state-1842.test.ts (\"assertCanonicalCombination " +
      "wiring — publicationState forwarding\" — persistTerminalTruthAtomic requires a " +
      "live DB transaction, so the guard it calls before every write, " +
      "assertCanonicalCombination → isCanonicalCombination, is exercised directly: " +
      "certified+failed rejected, the certified happy path accepted). NOTE (#2321): " +
      "the repo also has a root-level tests/canonical-state-machine.test.ts (Task " +
      "#760) that exercises the same CANONICAL_TERMINAL_COMBINATIONS table, but it " +
      "is not included by vitest.config.ts or vitest.integration.config.ts (neither " +
      "include glob matches root-level tests/*.test.ts) and its live-DB-scan case " +
      "currently fails against pre-existing dev-DB rows unrelated to this task, so " +
      "it is not cited as passing evidence here.",
  },
  {
    method: "updateSessionFinalizationStatus",
    sites: [
      {
        startLine: 4847,
        endLine: 4856,
        note:
          "db.update(sessions).set({ finalStatus, outputStatus, failureReason, " +
          "updatedAt, status?, terminalAssessment? })",
      },
    ],
    classification: "canonical-writer-internal",
    justification:
      "Task #760/#936 finalStatus/outputStatus writer used by the legacy " +
      "(pre-V2) finalization path, gated by assertCanonicalCombination against " +
      "the effective post-write status before the UPDATE executes. This is " +
      "the method's only terminal-column write; any additional write " +
      "introduced elsewhere in this method is NOT covered and will be " +
      "flagged.",
    testRef:
      "tests/unit/canonical-publication-state-1842.test.ts (same " +
      "assertCanonicalCombination → isCanonicalCombination guard this method calls " +
      "before its UPDATE is exercised directly by the suite above; see NOTE on the " +
      "persistTerminalTruthAtomic entry regarding the orphaned root-level test file).",
  },
  // ── Post-package-upgrade NEW write sites (implementation package added new paths) ──
  // These entries cover genuinely NEW terminal-column write sites that the
  // implementation package added to storage.ts — not just drift of existing sites.
  {
    method: "atomicFinalizeSession (baseline-missing-downgrade new site)",
    sites: [
      {
        startLine: 2355,
        endLine: 2375,
        note:
          "db.update(sessions).set({ status:'degraded', outputStatus:'degraded', " +
          "finalStatus:'degraded', failureReason:'baseline_missing_at_completion' }) — " +
          "new baseline-on-complete invariant enforcement path added by implementation " +
          "package. Downgrades to 'degraded' when standardOutput is missing at " +
          "atomicFinalizeSession time.",
      },
    ],
    classification: "canonical-writer-internal",
    justification:
      "atomicFinalizeSession is the low-level implementation called by the V2 " +
      "chokepoint. This baseline-missing downgrade path is a new write site added " +
      "by the implementation package inside atomicFinalizeSession that downgrades " +
      "to (degraded, advisory) — a valid canonical matrix tuple. Guarded by the " +
      "standardOutput null/empty check and hardlocked exclusion before the write.",
    testRef: "tests/unit/stall-sweeper-synthesis-recovery-2493.test.ts",
  },
  {
    method: "persistTerminalTruthAtomic — finalization status step (new site)",
    sites: [
      {
        startLine: 5386,
        endLine: 5401,
        note:
          "tx.update(sessions).set({ finalStatus:payload.finalStatus, " +
          "outputStatus:payload.outputStatus, failureReason:payload.failureReason }) — " +
          "Step 3 finalization status write inside persistTerminalTruthAtomic transaction. " +
          "New write step added by implementation package.",
      },
    ],
    classification: "canonical-writer-internal",
    justification:
      "persistTerminalTruthAtomic is the V2 canonical terminal-truth write " +
      "implementation itself. This Step 3 finalization-status write is inside the " +
      "same db.transaction that performs Step 1 (publication columns) and Step 4 " +
      "(status). The transaction is atomic: all steps commit together or roll back. " +
      "The implementation package added this explicit Step 3 split to ensure " +
      "finalStatus/outputStatus/failureReason are written in the same transaction " +
      "as publication_state.",
    testRef: "tests/contracts/finalization-gate-guard-read-fail-closed-1841.test.ts",
  },
  {
    method: "updateSessionFinalizationStatus (drift-addendum — new site)",
    sites: [
      {
        startLine: 5521,
        endLine: 5536,
        note:
          "db.update(sessions).set({ finalStatus, outputStatus, failureReason?, " +
          "updatedAt, status?, terminalAssessment? }) — same site as original " +
          "[4847-4856] entry, shifted by package upgrade.",
      },
    ],
    classification: "canonical-writer-internal",
    justification:
      "updateSessionFinalizationStatus legacy finalStatus/outputStatus writer " +
      "used by the legacy (pre-V2) finalization path, gated by assertCanonicalCombination. " +
      "Same classification as the original [4847-4856] ledger entry above. Line " +
      "numbers shifted by the implementation package addition.",
    testRef: "see original updateSessionFinalizationStatus entry above",
  },
  // ── Post-package-upgrade line-drift entries (implementation package shifted storage.ts) ──
  // The original ledger entries above are retained (harmless – they cover lines that no
  // longer contain terminal writes).  These addendum entries register the SAME write sites
  // at their post-shift actual line numbers so the scanner does not flag them as new,
  // unreviewed writes.
  {
    method: "atomicFinalizeSession (drift-addendum)",
    sites: [
      {
        startLine: 2318,
        endLine: 2335,
        note:
          "db.update(sessions).set({...publicationState:'failed'...}) — " +
          "synthesized-output-missing failure write inside atomicFinalizeSession; " +
          "same site as the original [2067-2081] entry, shifted by package upgrade.",
      },
      {
        startLine: 2478,
        endLine: 2506,
        note:
          "db.update(sessions).set(finalPhaseRoute ? {...publicationState:preservedTuple...} : " +
          "{...publicationState:preservedTuple...}).returning() — successful atomic finalization " +
          "write; same site as original [2227-2250] entry, shifted by package upgrade.",
      },
    ],
    classification: "canonical-writer-internal",
    justification:
      "atomicFinalizeSession is the low-level implementation called by the V2 " +
      "chokepoint (persistTerminalOutcome). These are the same write sites as the " +
      "original [2067-2081] and [2227-2250] ledger entries above; line numbers " +
      "shifted by the implementation package addition. Classification unchanged.",
    testRef: "see original atomicFinalizeSession entry above",
  },
  {
    method: "repairNullPublicationStates (drift-addendum)",
    sites: [
      {
        startLine: 3218,
        endLine: 3231,
        note:
          ".set({ publicationState: targetPublicationState, updatedAt }).where(isNull(publicationState)) " +
          "— same site as original [2763-2767] entry, shifted by package upgrade.",
      },
    ],
    classification: "guarded-legacy-fallback",
    justification:
      "repairNullPublicationStates background repair worker; same classification " +
      "and guards as the original [2763-2767] ledger entry above. Line numbers " +
      "shifted by the implementation package addition. Classification unchanged.",
    testRef: "see original repairNullPublicationStates entry above",
  },
  {
    method: "cleanupStaleSessions (drift-addendum)",
    sites: [
      {
        startLine: 3882,
        endLine: 3912,
        note:
          "tx.update(sessions).set({ status:'failed', publicationState:COALESCE(...), ... }) " +
          "— same site as original [3428-3445] entry, shifted by package upgrade.",
      },
    ],
    classification: "guarded-legacy-fallback",
    justification:
      "cleanupStaleSessions watchdog stuck-session closure; same classification " +
      "and guards (WHERE NOT already-terminal-with-publication_state) as the " +
      "original [3428-3445] ledger entry above. Line numbers shifted by the " +
      "implementation package addition. Classification unchanged.",
    testRef: "see original cleanupStaleSessions entry above",
  },
  {
    method: "updateSessionPublicationState (drift-addendum)",
    sites: [
      {
        startLine: 5155,
        endLine: 5176,
        note:
          "db.update(sessions).set({ publicationState:fields.publicationState, " +
          "publicationReasonCode, r6OutcomeReason, synthValidationState, advisoryReason?, " +
          "withholdReason? }) — same site as original [4484-4493] entry, shifted by " +
          "package upgrade.",
      },
    ],
    classification: "canonical-writer-internal",
    justification:
      "updateSessionPublicationState legacy-shape publication-state writer, " +
      "gated by assertCanonicalPublicationStateTuple / assertPublicationWriteAllowed. " +
      "Same classification and guards as the original [4484-4493] ledger entry above. " +
      "Line numbers shifted by the implementation package addition.",
    testRef: "see original updateSessionPublicationState entry above",
  },
  {
    method: "persistTerminalTruthAtomic (drift-addendum)",
    sites: [
      {
        startLine: 5321,
        endLine: 5341,
        note:
          "tx.update(sessions).set({ publicationState:payload.publicationState, " +
          "publicationReasonCode, synthValidationState, ... }) — same site as " +
          "original [4648-4666] / [4716-4723] entries, shifted by package upgrade.",
      },
    ],
    classification: "canonical-writer-internal",
    justification:
      "persistTerminalTruthAtomic is the V2 canonical terminal-truth write " +
      "implementation itself. Same classification as the original [4648-4666] " +
      "and [4716-4723] ledger entries above. Line numbers shifted by the " +
      "implementation package addition.",
    testRef: "see original persistTerminalTruthAtomic entry above",
  },
  {
    method: "atomicFinalizeSession (drift-addendum-2 — liveness-patch shift)",
    sites: [
      {
        startLine: 2378,
        endLine: 2595,
        note:
          "synthesizedOutput-missing path (outputStatus/finalStatus/publicationState=failed), " +
          "standardOutput-missing/degraded path, and final preservedTuple write " +
          "(outputStatus: preservedTuple.outputStatus). Same three write blocks as the " +
          "original [2067-2081]/[2110-2120]/[2227-2250] and drift-addendum [2318-2335]/[2478-2506] " +
          "entries; line numbers shifted by the liveness-patch insertion before this method.",
      },
    ],
    classification: "guarded-legacy-fallback",
    justification:
      "Same function, same guards, same write semantics as the original atomicFinalizeSession " +
      "ledger entries and the [2318-2335]/[2478-2506] drift-addendum. Line numbers advanced by " +
      "the liveness-patch addition (terminal-commit-effects infrastructure) inserted earlier in " +
      "server/storage.ts. The three write blocks remain guarded by the CAS finalizing-status " +
      "check and derivePreservedCanonicalTuple.",
    testRef: "see original atomicFinalizeSession entries above",
  },
  {
    method: "repairNullPublicationStates (drift-addendum-2 — liveness-patch shift)",
    sites: [
      {
        startLine: 3589,
        endLine: 3593,
        note:
          "db.update(sessions).set({ publicationState: targetPublicationState, updatedAt }) — " +
          "same write as original [2763-2767] and drift-addendum [3218-3231] entries; line " +
          "numbers shifted by the liveness-patch insertion.",
      },
    ],
    classification: "guarded-legacy-fallback",
    justification:
      "Same function, same assertCanonicalPublicationStateTuple + assertPublicationWriteAllowed " +
      "guards as original entry. Line number advanced by liveness-patch additions.",
    testRef: "see original repairNullPublicationStates entry above",
  },
  {
    method: "cleanupStaleSessions (drift-addendum-2 — liveness-patch shift)",
    sites: [
      {
        startLine: 4343,
        endLine: 4374,
        note:
          "db.transaction → tx.update(sessions).set({ status='failed', " +
          "publicationState=COALESCE(publication_state,'failed'), routeExecutionGeneration+1 }) " +
          "— the watchdog's canonical stale-session termination write; line shifted by " +
          "liveness-patch insertions before this method.",
      },
    ],
    classification: "guarded-legacy-fallback",
    justification:
      "Same function and write semantics as original [3428-3445] and drift-addendum [3882-3912] " +
      "entries. The watchdog now uses getLatestSessionLiveness() to skip live sessions before " +
      "committing; the write itself is a controlled atomic failure path identical to the prior " +
      "entries. Line number shifted by liveness-patch storage additions.",
    testRef: "see original cleanupStaleSessions entry above",
  },
  {
    method: "updateSessionPublicationState (drift-addendum-2 — liveness-patch shift)",
    sites: [
      {
        startLine: 5679,
        endLine: 5688,
        note:
          "db.update(sessions).set({ publicationState, publicationReasonCode, r6OutcomeReason, " +
          "synthValidationState, advisoryReason, withholdReason }) — same write block as original " +
          "[4484-4493] and drift-addendum [5155-5176] entries; line numbers shifted by " +
          "liveness-patch insertions.",
      },
    ],
    classification: "guarded-legacy-fallback",
    justification:
      "Same function, same assertCanonicalPublicationStateTuple + assertPublicationWriteAllowed " +
      "guards as the original entry. Line number advanced by liveness-patch additions.",
    testRef: "see original updateSessionPublicationState entry above",
  },
  {
    method: "persistTerminalTruthAtomic (drift-addendum-2 — liveness-patch shift)",
    sites: [
      {
        startLine: 5849,
        endLine: 5867,
        note:
          "Step 1 (in-tx): publicationState, publicationReasonCode, r6OutcomeReason, " +
          "synthValidationState, advisoryReason, withholdReason. Same write pattern as original " +
          "[4648-4666] and drift-addendum [5321-5341]; line numbers shifted by liveness-patch " +
          "insertions (execution-generation fence advancement added inline).",
      },
      {
        startLine: 5917,
        endLine: 5924,
        note:
          "Step 3 (in-tx): finalStatus, outputStatus, failureReason. Same write pattern as " +
          "original [4716-4723] and drift-addendum [5386-5401]; line numbers shifted by " +
          "liveness-patch insertions.",
      },
    ],
    classification: "canonical-writer-internal",
    justification:
      "persistTerminalTruthAtomic is the V2 canonical terminal-truth write implementation. " +
      "The liveness-patch adds a durable execution-fence commit (routeExecutionGeneration+1) " +
      "inside the same transaction; the publication-state and finalization-status writes remain " +
      "the same semantically. Line numbers advanced from the [5321-5341] drift-addendum by the " +
      "fence infrastructure insertion.",
    testRef: "see original persistTerminalTruthAtomic entry above",
  },
  {
    method: "updateSessionFinalizationStatus (drift-addendum-2 — liveness-patch shift)",
    sites: [
      {
        startLine: 6097,
        endLine: 6106,
        note:
          "db.update(sessions).set({ finalStatus, outputStatus, failureReason, ... }) — " +
          "same write as original [4847-4856] and drift-addendum [5521-5536] entries; " +
          "line numbers shifted by liveness-patch insertions.",
      },
    ],
    classification: "guarded-legacy-fallback",
    justification:
      "Same function and guards as original updateSessionFinalizationStatus entries. " +
      "Line number advanced by liveness-patch storage additions above this method.",
    testRef: "see original updateSessionFinalizationStatus entry above",
  },
];

// P0 single-physical-writer ledger. Historical entries above are retained only
// as migration documentation and are deliberately not consulted by the
// scanner. No guarded fallback or repair writer is allow-listed anymore.
export const STORAGE_TS_TERMINAL_WRITE_LEDGER: StorageWriteLedgerEntry[] = [
  {
    method: "persistTerminalTruthAtomic",
    sites: [
      {
        startLine: 6738,
        endLine: 6756,
        note: "atomic publication-state tuple write",
      },
      {
        startLine: 6806,
        endLine: 6813,
        note: "atomic final/output/failure tuple write",
      },
      {
        startLine: 6828,
        endLine: 6846,
        note: "atomic session status plus durable decision/body receipt write",
      },
    ],
    classification: "canonical-writer-internal",
    justification:
      "The sole physical sessions terminal-tuple writer. All three sites run " +
      "inside one transaction and commit the publication, finalization, status, " +
      "and immutable decision/body receipt together.",
    testRef: "tests/unit/runtime/terminal-writer-collapse-p0.test.ts",
  },
];

export function isStorageTsLedgerCovered(file: string, line: number): boolean {
  if (normalizePath(file) !== STORAGE_TS_PATH) return false;
  return STORAGE_TS_TERMINAL_WRITE_LEDGER.some((entry) =>
    entry.sites.some((s) => line >= s.startLine && line <= s.endLine),
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Task #2257 — entity-scoped terminal-status writers OUTSIDE the sessions
// chokepoint.
//
// Task #2250's audit found that `writeCanonicalTerminalStatus`'s "every
// terminal status path" comment was read as broader than what the code ever
// implemented: it governs `sessions.status` only. Two other entities have
// their own independent status writers that were never wired to (and were
// never meant to be wired to) that chokepoint:
//   - `benchmark_results.status` / `benchmark_runs.status` — offline
//     benchmark-run bookkeeping (server/routers/benchmarks.ts).
//   - `phase_executions.status` — per-phase bookkeeping on a child entity,
//     including the boot-time orphan-cleanup sweep (server/routes.ts).
//
// This section does NOT try to force these onto the sessions chokepoint
// (that would be a data-model change out of this task's scope). Instead it
// makes the exception explicit and enforceable: any occurrence of these
// call/write shapes MUST live inside one of the narrow allow-listed files
// below (the one known, reviewed home for each), or it is flagged as a new,
// undocumented bypass. This closes the "silently reappears elsewhere" gap
// the task calls out — the two known sites pass; a copy-pasted or newly
// introduced status write to either entity anywhere else in the runtime
// does not.
// ─────────────────────────────────────────────────────────────────────────
const BENCHMARK_ENTITY_STATUS_CALL_PATTERNS: string[] = [
  "storage\\.createBenchmarkResult\\(",
  "storage\\.updateBenchmarkResult\\(",
  "storage\\.createBenchmarkRun\\(",
  "storage\\.updateBenchmarkRun\\(",
];
const BENCHMARK_ENTITY_STATUS_ALLOWED_FILES: string[] = [
  "server/routers/benchmarks.ts",
];

const PHASE_EXECUTIONS_STATUS_WRITE_PATTERN =
  "phase_executions\\s+SET\\s+status\\s*=";
const PHASE_EXECUTIONS_STATUS_ALLOWED_FILES: string[] = [
  "server/routes.ts",
];

// Task #1058 — legacy-fallback helper-call gating.
// Per-callsite proximity check: every call to a `legacyWrite*` /
// `legacyOrphanRecovery*` / `_legacy*` helper must have a V2 gate token
// within `HELPER_CALL_GATE_PROXIMITY_LINES` lines above. Files in
// `HELPER_CALL_EXEMPT_PREFIXES` and helpers in `HELPER_CALL_EXEMPT_NAMES`
// are skipped. Third pattern catches destructure-renamed imports
// (`_legacyFin1631`) used in `server/routes.ts` to avoid shadowing.
export const LEGACY_HELPER_CALL_PATTERNS: string[] = [
  "\\blegacyWrite[A-Za-z]+\\(",
  "\\blegacyOrphanRecovery[A-Za-z]*\\(",
  "\\b_legacy[A-Z][A-Za-z0-9]*\\(",
];
const HELPER_CALL_GATE_REQUIRED_TOKENS: string[] = [
  "legacyTerminalWriteShouldBypass",
  "isTerminalOutcomeV2Enabled",
];
const HELPER_CALL_EXEMPT_PREFIXES: string[] = [
  "server/lib/runtime/terminal-outcome/",
  "server/lib/benchmark/",
  "server/lib/runtime/efdl-stress-test.ts",
  "tests/",
  "scripts/",
];
// Helper names that are NOT terminal-truth writers and therefore exempt
// from per-callsite gating. The split between gated terminal helpers and
// non-gated lifecycle helpers is the API-level enforcement of the V2
// single-writer invariant.
const HELPER_CALL_EXEMPT_NAMES: string[] = [
  "legacyWritePhaseProgressStatus",
];
// Per-callsite proximity window: a gate token must appear within this many
// lines preceding the helper call. Tuned to cover the longest legitimate
// gap in the runtime (terminal-authority.ts:400 ↔ entry guard at line 209,
// distance 191) with headroom. A future drift that introduces an ungated
// helper call in a fresh function will exceed this window and be flagged.
const HELPER_CALL_GATE_PROXIMITY_LINES = 250;

// Per-line / per-block allow marker. Honored only for non-runtime
// surfaces (shared type carriers, tests, scripts). No runtime prefix
// is honored: runtime files must live in ALLOWED_PREFIXES.
const ALLOW_MARKER_RE = /terminal-write-allow\s*:/i;
const MARKER_HONORED_PREFIXES: string[] = [
  "shared/",
  "tests/",
  "scripts/",
];

function isMarkerHonoredPath(filePath: string): boolean {
  const norm = normalizePath(filePath);
  return MARKER_HONORED_PREFIXES.some((p) => norm.startsWith(p));
}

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
  // Strip ROOT prefix FIRST so an absolute in-tree path becomes a
  // workspace-relative path (e.g. `/home/runner/workspace/tests/x.ts`
  // → `tests/x.ts`). Strip a leading `/` only after, to handle paths
  // that were already root-relative ahead of normalization.
  const rootPrefix = ROOT.endsWith("/") ? ROOT : ROOT + "/";
  if (n.startsWith(rootPrefix)) n = n.slice(rootPrefix.length);
  if (n.startsWith("/")) n = n.slice(1);
  return n;
}

function isAllowedPath(rel: string): boolean {
  const n = normalizePath(rel);
  return ALLOWED_PREFIXES.some((p) => n.startsWith(p));
}

function nearestNamedFunction(filePath: string, lineNumber: number): string | null {
  const lines = readLines(filePath);
  for (let index = Math.min(lineNumber - 1, lines.length - 1); index >= 0; index--) {
    const line = lines[index];
    const declaration = line.match(
      /(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(|^\s*(?:public\s+|private\s+|protected\s+)?async\s+([A-Za-z_$][\w$]*)\s*\(/,
    );
    if (declaration) return declaration[1] ?? declaration[2] ?? null;
  }
  return null;
}

/** Exact production callsites permitted to invoke the physical writer. */
export function isSanctionedAtomicTerminalCallsite(
  filePath: string,
  lineNumber: number,
  excerpt: string,
): boolean {
  const normalized = normalizePath(filePath);
  const owner = nearestNamedFunction(filePath, lineNumber);
  if (
    normalized ===
      "server/lib/runtime/terminal-outcome/canonical-publication-decision.ts" &&
    owner === "persistCanonicalPublicationDecision" &&
    /storage\.persistTerminalTruthAtomic\s*\(/.test(excerpt)
  ) {
    return true;
  }
  if (
    normalized === "server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts" &&
    owner === "persistSealedTerminalTruth" &&
    /storage\.persistTerminalTruthAtomic\s*\(/.test(excerpt)
  ) {
    return true;
  }
  return (
    normalized === STORAGE_TS_PATH &&
    owner === "persistNonDeliveryTerminalDecision" &&
    /this\.persistTerminalTruthAtomic\s*\(/.test(excerpt)
  );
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

// True if `lineNumber` (1-indexed) or the single line immediately preceding
// it contains an explicit `terminal-write-allow:` marker. The narrow
// two-line window is intentional: a marker on call line N must not bleed
// into a sibling call's payload at N+2 / N+3 (the over-broad lookback
// previously violated the marker-scope invariant — Task #1058 rev9).
export function hasAllowMarker(filePath: string, lineNumber: number): boolean {
  // Marker honoring is restricted to non-runtime / synthetic-runner paths.
  // Runtime files cannot be exempted via comment marker — they must be
  // path-allowed in `ALLOWED_PREFIXES`.
  if (!isMarkerHonoredPath(filePath)) return false;
  const lines = readLines(filePath);
  if (!lines.length) return false;
  // Same-line (1-indexed lineNumber → 0-indexed slot).
  if (lineNumber - 1 >= 0 && lineNumber - 1 < lines.length) {
    if (ALLOW_MARKER_RE.test(lines[lineNumber - 1])) return true;
  }
  // Immediately preceding line.
  if (lineNumber - 2 >= 0 && lineNumber - 2 < lines.length) {
    if (ALLOW_MARKER_RE.test(lines[lineNumber - 2])) return true;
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
  // Block markers are honored on the same scope as per-line markers:
  // non-runtime tooling and synthetic runners only.
  if (!isMarkerHonoredPath(filePath)) return false;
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
        `rg --no-heading --line-number -e "${pattern}" -t ts -t js ` +
          `--glob '!artifacts/**' --glob '!node_modules/**' --glob '!dist/**' --glob '!build/**' .`,
        { cwd: ROOT, encoding: "utf-8", maxBuffer: 16 * 1024 * 1024 },
      );
    } else {
      stdout = execSync(
        `grep -rn --include="*.ts" --include="*.js" ` +
          `--exclude-dir=artifacts --exclude-dir=node_modules --exclude-dir=dist --exclude-dir=build ` +
          `-E "${pattern}" .`,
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

// Compute the line ranges where each TERMINAL_CALL_SITE_PATTERNS call's
// argument list is open. A column-pattern hit is a real terminal-truth
// write only when its line falls within one of these payload ranges
// (i.e. it is a property of the object literal passed to the storage
// method). Outside such ranges, a column-pattern hit is a property-name
// reference in a different context (a different storage method's
// payload such as `updateSessionAdaptiveIntelligence`, an in-memory
// snapshot constructor, a resolver return value, a function-arg shape
// such as `decisionState`, etc.) and is by construction not a
// terminal-column write.
export function computePayloadRanges(
  file: string,
  callLines: number[],
  // Optional literal substring (e.g. ".set(") that identifies which `(` on
  // the matched line opens the payload. Without this hint, the scanner
  // takes the FIRST `(` on the line — which is wrong for chains like
  // `db.update(sessions).set({...})` where the relevant payload starts
  // at `.set(`, not `db.update(`. When provided, the bracket scan begins
  // at the `(` following the first occurrence of `markerLiteral` on the
  // start line. If the literal is not found (mismatched call shape), the
  // scanner falls back to the first-`(` behavior so a hit is never
  // silently dropped.
  markerLiteral?: string,
): Array<[number, number]> {
  const lines = readLines(file);
  const ranges: Array<[number, number]> = [];
  for (const startLine of callLines) {
    if (startLine < 1 || startLine > lines.length) continue;
    if (/^\s*(?:\/\/|\*|\/\*)/.test(lines[startLine - 1])) continue;
    let depth = 0;
    let started = false;
    let inStr: string | null = null;
    let prev = "";
    let endLine = -1;
    let startCol = 0;
    if (markerLiteral) {
      const idx = lines[startLine - 1].indexOf(markerLiteral);
      if (idx !== -1) startCol = idx + markerLiteral.length - 1; // position of `(`
    }
    outer: for (let i = startLine - 1; i < lines.length; i++) {
      const line = lines[i];
      const jStart = i === startLine - 1 ? startCol : 0;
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
          if (started && depth === 0) { endLine = i + 1; break outer; }
        }
        prev = c;
      }
      prev = "";
    }
    if (started && endLine !== -1) ranges.push([startLine, endLine]);
  }
  return ranges;
}

function main(): number {
  console.log("[check-terminal-writer-uniqueness] scanning for terminal-column writes…");
  const flagged: WriterHit[] = [];

  // Task #1058 — Two-phase check with payload-scope tracking.
  //
  // PRIMARY: TERMINAL_CALL_SITE_PATTERNS (Drizzle storage methods that
  // physically write the terminal columns). These are the unambiguous
  // signal of a terminal-truth WRITE.
  //
  // SECONDARY: TERMINAL_COLUMN_PATTERNS (object-literal property
  // assignments that match the V2 column field names). These are
  // CORROBORATING evidence — useful only inside a known write call
  // payload. We compute the precise line range of every terminal-call
  // site's argument list (bracket-balanced) and only flag column-pattern
  // hits that fall within one of those ranges. Hits outside payload
  // scope are property-name references in non-terminal contexts and are
  // filtered out by mechanical logic (no path allow-list, no markers).
  const callSiteHitsAll: WriterHit[] = [];
  for (const pat of TERMINAL_CALL_SITE_PATTERNS) {
    callSiteHitsAll.push(...rgPattern(pat));
  }
  // Payload-scope-only call shapes (e.g. raw Drizzle `.set(`) extend the
  // bracket-scope tracker but do NOT produce unconditional violations.
  // They surface a real hit only when a TERMINAL_COLUMN_PATTERNS field
  // lands inside the payload range.
  const payloadScopeOnlyHits: WriterHit[] = [];
  for (const pat of PAYLOAD_SCOPE_ONLY_PATTERNS) {
    payloadScopeOnlyHits.push(...rgPattern(pat));
  }
  // Track which lines came from a payload-scope-only marker so the
  // bracket scanner can locate the right `(` (e.g. `.set(` after a
  // chain of `.update(...)` calls on the same line).
  const callLinesByFile = new Map<string, number[]>();
  const setMarkerLinesByFile = new Map<string, Set<number>>();
  for (const h of callSiteHitsAll) {
    const arr = callLinesByFile.get(h.file) ?? [];
    arr.push(h.line);
    callLinesByFile.set(h.file, arr);
  }
  for (const h of payloadScopeOnlyHits) {
    const arr = callLinesByFile.get(h.file) ?? [];
    arr.push(h.line);
    callLinesByFile.set(h.file, arr);
    const set = setMarkerLinesByFile.get(h.file) ?? new Set<number>();
    set.add(h.line);
    setMarkerLinesByFile.set(h.file, set);
  }
  const payloadRangesByFile = new Map<string, Array<[number, number]>>();
  for (const [file, callLines] of callLinesByFile) {
    const setLines = setMarkerLinesByFile.get(file) ?? new Set<number>();
    // Split into two passes: lines that came from `.set(` use marker
    // ".set(" so the scanner advances past `db.update(...)`; the rest
    // use the default first-`(` behavior (which is correct for
    // `storage.updateSession*(` call shapes that begin the line).
    const setOnly = callLines.filter((l) => setLines.has(l));
    const others = callLines.filter((l) => !setLines.has(l));
    const ranges: Array<[number, number]> = [];
    if (others.length) ranges.push(...computePayloadRanges(file, others));
    if (setOnly.length) ranges.push(...computePayloadRanges(file, setOnly, ".set("));
    payloadRangesByFile.set(file, ranges);
  }
  // Return the [start,end] of the terminal-call payload that contains
  // `line` (1-indexed) for `file`, or null if none.
  const containingPayload = (file: string, line: number): [number, number] | null => {
    const ranges = payloadRangesByFile.get(file);
    if (!ranges) return null;
    for (const r of ranges) {
      if (line >= r[0] && line <= r[1]) return r;
    }
    return null;
  };

  // sessions.status is part of the canonical tuple too. A blanket `status:`
  // pattern would confuse phase/benchmark/entity updates, so bind status hits
  // specifically to `.update(sessions).set(...)` payloads. Literal
  // non-terminal states are allowed; computed states are rejected except for
  // the one guarded generic non-terminal mutator and the canonical writer site.
  const sessionSetRangesByFile = new Map<string, Array<[number, number]>>();
  for (const updateHit of rgPattern("\\.update\\(sessions\\)")) {
    const lines = readLines(updateHit.file);
    let setLine: number | null = null;
    for (
      let line = updateHit.line;
      line <= Math.min(lines.length, updateHit.line + 20);
      line++
    ) {
      if (lines[line - 1]?.includes(".set(")) {
        setLine = line;
        break;
      }
    }
    if (setLine === null) continue;
    const ranges = sessionSetRangesByFile.get(updateHit.file) ?? [];
    ranges.push(...computePayloadRanges(updateHit.file, [setLine], ".set("));
    sessionSetRangesByFile.set(updateHit.file, ranges);
  }
  const containingSessionSet = (
    file: string,
    line: number,
  ): [number, number] | null => {
    for (const range of sessionSetRangesByFile.get(file) ?? []) {
      if (line >= range[0] && line <= range[1]) return range;
    }
    return null;
  };
  for (const hit of rgPattern("\\bstatus\\s*:")) {
    if (isAllowedPath(hit.file)) continue;
    const sessionSet = containingSessionSet(hit.file, hit.line);
    if (!sessionSet) continue;
    if (isStorageTsLedgerCovered(hit.file, hit.line)) continue;
    const literal = hit.excerpt.match(/\bstatus\s*:\s*["']([^"']+)["']/)?.[1] ?? null;
    if (literal !== null && !TERMINAL_STATUS_SET.has(literal)) continue;
    if (
      normalizePath(hit.file) === STORAGE_TS_PATH &&
      hit.line === STORAGE_NONTERMINAL_STATUS_SET_SITE &&
      /\bstatus\s*,?/.test(hit.excerpt)
    ) {
      const guardWindow = readLines(hit.file).slice(2076, hit.line).join("\n");
      if (
        guardWindow.includes("TERMINAL_GUARD_STATUS_SET.has(status as never)") &&
        guardWindow.includes('status === "degraded"') &&
        guardWindow.includes("throw new Error(message)")
      ) {
        continue;
      }
    }
    flagged.push({
      ...hit,
      excerpt: `[sessions.status terminal/computed write outside canonical writer] ${hit.excerpt}`,
    });
  }

  for (const pat of TERMINAL_COLUMN_PATTERNS) {
    const hits = rgPattern(pat);
    for (const h of hits) {
      if (isAllowedPath(h.file)) continue;
      // Task #2321 — server/storage.ts sites individually classified in
      // STORAGE_TS_TERMINAL_WRITE_LEDGER are exempt; anything else in the
      // file (including a new, unlisted site) is not.
      if (isStorageTsLedgerCovered(h.file, h.line)) continue;
      // Only flag column-pattern matches that lie within an open
      // terminal-call payload — outside that scope, the property name
      // is referenced in a different context and is not a write.
      const range = containingPayload(h.file, h.line);
      if (!range) continue;
      if (isLikelyTypeDeclOrSignature(h.excerpt)) continue;
      if (hasFileAllowMarker(h.file)) continue;
      if (isInsideAllowBlock(h.file, h.line)) continue;
      if (hasAllowMarker(h.file, h.line)) continue;
      // A per-line marker on the storage.update* call-site line (or the
      // line immediately before it) covers the entire payload, so we do
      // not need to repeat the marker on every property line inside the
      // braces. This keeps a single targeted marker per write site
      // instead of one-marker-per-property bulk slop.
      if (hasAllowMarker(h.file, range[0])) continue;
      // Payload fields passed to the physical writer are permitted only from
      // the three exact sanctioned owners. Merely calling the chokepoint does
      // not confer tuple-construction authority on an arbitrary runtime file.
      const rangeStartLine = readLines(h.file)[range[0] - 1] ?? "";
      if (
        /(?:storage|this)\.persistTerminalTruthAtomic\s*\(/.test(rangeStartLine) &&
        isSanctionedAtomicTerminalCallsite(h.file, range[0], rangeStartLine)
      ) continue;
      flagged.push(h);
    }
  }

  // Task #1058 (post-architect-rev2): file-level allow markers do NOT
  // suppress call-site pattern checks. A direct call to a low-level
  // terminal-truth storage method MUST be either in an allowed-prefix
  // path OR explicitly marked per-line / per-block with a documented
  // reason.
  //
  // Exception: storage.persistTerminalTruthAtomic() IS the canonical V2
  // chokepoint — calling it from any runtime file routes THROUGH the
  // chokepoint, not around it. Its call sites do not constitute an
  // unreviewd bypass; the column-pattern check on the payload contents
  // separately enforces that the arguments are valid terminal-truth
  // values. Exempt persistTerminalTruthAtomic call sites from this
  // additional call-site-presence check.
  const CHOKEPOINT_PATTERN_RE = /(?:storage|this)\.persistTerminalTruthAtomic\s*\(/;
  for (const h of callSiteHitsAll) {
    if (isAllowedPath(h.file)) continue;
    if (isLikelyTypeDeclOrSignature(h.excerpt)) continue;
    // Task #2321 — see rationale on the column-pattern loop above.
    if (isStorageTsLedgerCovered(h.file, h.line)) continue;
    if (isInsideAllowBlock(h.file, h.line)) continue;
    if (hasAllowMarker(h.file, h.line)) continue;
    if (
      CHOKEPOINT_PATTERN_RE.test(h.excerpt) &&
      isSanctionedAtomicTerminalCallsite(h.file, h.line, h.excerpt)
    ) continue;
    flagged.push(h);
  }

  // Task #1058 (post-architect-rev15/rev16): legacy-fallback helper-call gating.
  //
  // The legacy-fallback helpers centralize V1 terminal-column writes inside
  // the V2-allowlisted prefix, which is good for the column-pattern guard
  // but mechanically hides the call sites from it. Closes that gap by
  // requiring every runtime call to a `legacyWrite*` / `legacyOrphanRecovery*`
  // helper to have a canonical V2 gate (`legacyTerminalWriteShouldBypass` or
  // `isTerminalOutcomeV2Enabled`) within `HELPER_CALL_GATE_PROXIMITY_LINES`
  // lines preceding it. Files in `HELPER_CALL_EXEMPT_PREFIXES` (the helper
  // module itself plus synthetic test runners that bypass the real session
  // lifecycle) are skipped, as are calls to helpers in
  // `HELPER_CALL_EXEMPT_NAMES` (the explicit non-terminal phase-progress
  // writer).
  const helperCallHits: WriterHit[] = [];
  for (const pat of LEGACY_HELPER_CALL_PATTERNS) {
    helperCallHits.push(...rgPattern(pat));
  }
  for (const h of helperCallHits) {
    const norm = normalizePath(h.file);
    if (HELPER_CALL_EXEMPT_PREFIXES.some((p) => norm.startsWith(p))) continue;
    if (HELPER_CALL_EXEMPT_NAMES.some((n) => h.excerpt.includes(`${n}(`))) continue;
    const lines = readLines(h.file);
    const start = Math.max(0, h.line - 1 - HELPER_CALL_GATE_PROXIMITY_LINES);
    let hasNearbyGate = false;
    for (let i = h.line - 1; i >= start; i--) {
      if (HELPER_CALL_GATE_REQUIRED_TOKENS.some((tok) => lines[i].includes(tok))) {
        hasNearbyGate = true;
        break;
      }
    }
    if (!hasNearbyGate) {
      flagged.push({
        file: h.file,
        line: h.line,
        excerpt: `[ungated legacy-fallback helper call — no V2 gate within ${HELPER_CALL_GATE_PROXIMITY_LINES} lines above] ${h.excerpt}`,
      });
    }
  }

  // Task #1168 — `buildWithheldFinalAnswer` single-source-of-truth.
  //
  // After Task #1168 the truth-integrity gate is the only producer of
  // user-visible withhold envelopes. Direct callers of
  // `buildWithheldFinalAnswer` are restricted to a small EXACT-PATH
  // allow-list (no broad prefixes). Tests and scripts retain a
  // directory-prefix allow because they are not production code paths.
  //
  // Approved canonical locations:
  //   - shared/terminal-outcome.ts  — the function's definition itself
  //   - shared/truth-integrity.ts   — the gate's canonical builder
  //                                    (the ONE production caller)
  //
  // Any production code outside this exact-file allow-list (including
  // the resolver, the runtime-error path, output/* helpers, or any
  // type-carrier file under `shared/`) reintroduces the multi-envelope
  // drift that produced the session-13380 regression. Flag it.
  const BUILD_WITHHELD_CALL_PATTERN = "\\bbuildWithheldFinalAnswer\\(";
  // EXACT file paths that may legitimately call the canonical builder.
  // Per architect review #7 follow-up (validation gate), no broad
  // `shared/` prefix — the resolver, runtime-error path, output
  // helpers, and any future shared/* file MUST go through the gate.
  const BUILD_WITHHELD_ALLOWED_FILES = new Set<string>([
    "shared/terminal-outcome.ts",
    "shared/truth-integrity.ts",
  ]);
  // Test + script directories are non-production fixtures; they may
  // construct envelopes for assertion / migration tooling. Production
  // code must never appear under these prefixes.
  const BUILD_WITHHELD_ALLOWED_NONPROD_PREFIXES = ["tests/", "scripts/"];
  const buildWithheldHits = rgPattern(BUILD_WITHHELD_CALL_PATTERN);
  for (const h of buildWithheldHits) {
    const norm = normalizePath(h.file);
    if (BUILD_WITHHELD_ALLOWED_FILES.has(norm)) continue;
    if (BUILD_WITHHELD_ALLOWED_NONPROD_PREFIXES.some((p) => norm.startsWith(p))) continue;
    if (hasAllowMarker(h.file, h.line)) continue;
    flagged.push({
      file: h.file,
      line: h.line,
      excerpt:
        `[Task #1168 — buildWithheldFinalAnswer called outside the truth-integrity gate / runtime-error envelope path] ${h.excerpt}`,
    });
  }

  // Task #1168 — flag the prior literal envelope strings. Any code that
  // hard-codes the legacy resolver envelope text (or a near-identical
  // variant) is a smoking-gun re-introduction of the inline withhold
  // builder that the unification removed. The exact phrase below is the
  // dual-envelope wording the resolver previously emitted; pinning it
  // here is a defense-in-depth tripwire even after the call-site path
  // is collapsed.
  const LEGACY_ENVELOPE_PATTERNS = [
    "the truth integrity arbitration layer could not validate any candidate body",
  ];
  const LEGACY_ENVELOPE_ALLOWED_PREFIXES = [
    "tests/",
    "scripts/",
  ];
  for (const pat of LEGACY_ENVELOPE_PATTERNS) {
    const hits = rgPattern(pat);
    for (const h of hits) {
      const norm = normalizePath(h.file);
      if (LEGACY_ENVELOPE_ALLOWED_PREFIXES.some((p) => norm.startsWith(p))) continue;
      if (hasAllowMarker(h.file, h.line)) continue;
      flagged.push({
        file: h.file,
        line: h.line,
        excerpt:
          `[Task #1168 — legacy withhold-envelope literal string detected outside tests/scripts] ${h.excerpt}`,
      });
    }
  }

  // Task #2257 — entity-scoped writers OUTSIDE the sessions chokepoint.
  // Flag any occurrence of these call/write shapes that falls outside the
  // one known, reviewed home file for each entity. This is deliberately a
  // narrow exact-file allow-list (not a broad prefix), matching the pattern
  // already used above for buildWithheldFinalAnswer, so a copy-pasted or
  // newly introduced status write to either entity elsewhere in the runtime
  // is caught rather than silently reappearing.
  for (const pat of BENCHMARK_ENTITY_STATUS_CALL_PATTERNS) {
    const hits = rgPattern(pat);
    for (const h of hits) {
      const norm = normalizePath(h.file);
      if (BENCHMARK_ENTITY_STATUS_ALLOWED_FILES.includes(norm)) continue;
      if (LEGACY_ENVELOPE_ALLOWED_PREFIXES.some((p) => norm.startsWith(p))) continue;
      if (hasAllowMarker(h.file, h.line)) continue;
      flagged.push({
        file: h.file,
        line: h.line,
        excerpt:
          `[Task #2257 — benchmark-entity status writer found outside server/routers/benchmarks.ts; ` +
          `this bypasses the documented chokepoint-scope exception (see four-layer-contract.ts)] ${h.excerpt}`,
      });
    }
  }

  const phaseExecStatusHits = rgPattern(PHASE_EXECUTIONS_STATUS_WRITE_PATTERN);
  for (const h of phaseExecStatusHits) {
    const norm = normalizePath(h.file);
    if (PHASE_EXECUTIONS_STATUS_ALLOWED_FILES.includes(norm)) continue;
    if (LEGACY_ENVELOPE_ALLOWED_PREFIXES.some((p) => norm.startsWith(p))) continue;
    if (hasAllowMarker(h.file, h.line)) continue;
    flagged.push({
      file: h.file,
      line: h.line,
      excerpt:
        `[Task #2257 — phase_executions.status write found outside server/routes.ts; ` +
        `this bypasses the documented chokepoint-scope exception (see four-layer-contract.ts)] ${h.excerpt}`,
    });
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
      "(server/lib/runtime/terminal-outcome/), " +
      "in server/lib/runtime/session-state-transitions.ts, in shared/, " +
      "tests/, or scripts/. If a documented runtime exception applies " +
      "(V1-only branch, gated write under !legacyTerminalWriteShouldBypass()), " +
      "annotate the line with `// terminal-write-allow: <reason>` on the " +
      "same line or the line directly above. server/storage.ts is a special " +
      "case (Task #2321): it has no blanket exemption and does not honor " +
      "allow markers — a write site there must be individually enumerated " +
      "in STORAGE_TS_TERMINAL_WRITE_LEDGER with a classification and test " +
      "citation, or it is a genuine violation.",
  );
  return 2;
}

const invokedDirectly =
  typeof process.argv[1] === "string" &&
  process.argv[1].endsWith("check-terminal-writer-uniqueness.ts");
if (invokedDirectly && existsSync(resolve(ROOT, "package.json"))) {
  process.exit(main());
}
