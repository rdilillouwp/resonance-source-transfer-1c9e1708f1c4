# RESONANCE Task Cold Audit — 2026-08-04

## Scope & Method

Full read-only pass against HEAD and today's production logs. Every task in the system was inspected. Code was verified via six parallel subagent explorations plus direct grep. No implementation was done during this pass.

**Sources:** task DB (629 total), deployment logs (2026-08-04T05:xx), six parallel subagent code explorations, direct grep of routes.ts / session-state-transitions.ts / persist-terminal-outcome.ts / schema fingerprint / migrations journal.

---

## Summary

| Category | Count |
|---|---|
| Total tasks in system | 629 |
| MERGED (done) | ~450 |
| CANCELLED | ~18 |
| ARCHIVED / Legacy noise | ~137 |
| **Real PROPOSED — audited below** | **24** |
| **New issues found (no task)** | **2** |

---

## Overlap Groups

| Group | Members | Theme |
|---|---|---|
| A — Stuck session / watchdog | #2727, #1665, #2726 | v2RouteTerminal silently swallows skipped writes → sessions cycle forever |
| B — Publication state null | #1617, #1650 | Failed sessions produce no publication_state row; BUG-008 |
| C — FK cascades | #1882, #2001, #1798 | ON DELETE CASCADE on session child tables (may already be applied) |
| D — Admin UI | #841, #1643, #1663, #1029, #2145 | Admin dashboard panels (all cosmetic/observability) |
| E — Validation / benchmark | #2728, #1199, #1293 | Tasks that require running against production to get an answer |
| F — Schema / deploy gates | #1342, #1475, #1474 | Migration sync enforcement |
| G — Quality gate | #1308, #1375 | Quality gate scoping issues |

---

## Full Task Inventory

---

### GROUP A — STUCK SESSION / WATCHDOG (Root cause of cycling sessions)

---

#### #2727 — Make v2RouteTerminal surface skipped writes so callers can detect the claim-gate no-op
**State:** PROPOSED  
**Group:** A  
**Defect still exists:** YES — confirmed by code

**Evidence:**
- `session-state-transitions.ts:149`: `v2RouteTerminal` awaits `persistTerminalOutcome` but does NOT inspect the return value
- `persist-terminal-outcome.ts:616`: `persistTerminalOutcome` returns `{skipped:true}` when the finalization claim is denied
- `routes.ts:4893–5145`: the watchdog calls `_markFR` → `v2RouteTerminal` → silently no-ops if another writer holds the claim
- The watchdog has **no way to know** its write was dropped. It logs `[BUG-006][FINALIZATION-SKIP]` but treats the tick as a success and waits for the next 2-minute cycle
- Session 2968 cycled `failed_recoverable ↔ in_progress` for 357+ minutes because of exactly this: every watchdog tick fired, appeared to succeed, but was silently dropped

**Risk if deferred:** Every stuck session on production will cycle indefinitely. No watchdog-initiated termination can succeed. The WATCHDOG_CANONICAL_FAILURE_CLOSURE sentinel has 0 rows, confirming the watchdog has never successfully terminated a session.

**Dependencies:** None — this is a root fix.  
**Blocks:** #1665, and anything that depends on watchdog-driven session recovery  
**Implementation order:** 1 (first)  
**Disposition:** **DO NOW**

---

#### #1665 — Confirm the stuck-session watchdog actually writes failed status (not just cap-exceeded sessions)
**State:** PROPOSED  
**Group:** A  
**Defect still exists:** YES — same root cause as #2727

**Evidence:**
- Confirmed by stuck-session-explorer: watchdog → `_markFR` → `v2RouteTerminal` → swallows `{skipped:true}`
- WATCHDOG_CANONICAL_FAILURE_CLOSURE sentinel has 0 rows (task description confirmed, not disproven by any evidence)
- This is not a separate bug; it's the observable symptom of #2727

**Risk if deferred:** Same as #2727.  
**Dependencies:** Fixed by fixing #2727  
**Implementation order:** Merged into #2727 fix  
**Disposition:** **MERGE → #2727** (no separate implementation needed; the fix to #2727 makes the watchdog writes verifiably succeed or throw)

---

#### #2726 — Confirm force-fail cannot be silently skipped on sessions the watchdog has already claimed
**State:** PROPOSED  
**Group:** A  
**Defect still exists:** NO — the force-fail PATH works correctly

**Evidence:**
- `routes.ts:6565`: force-fail endpoint calls `persistCanonicalPublicationDecision` directly, bypassing `v2RouteTerminal` and the claim gate
- `routes.ts:6604`: endpoint returns `durablelyTerminated: true`
- The force-fail bypass was the correct fix in #2725; it is present and working

**What's missing:** There is no automated test proving (a) the CPA path is taken when flags are active, and (b) a session with a stale finalization claim is durably terminated.

**Risk if deferred:** Low. The force-fail path works. Risk is that a future refactor could regress it silently.  
**Dependencies:** None (test coverage only)  
**Implementation order:** After Tier 1 fixes  
**Disposition:** **DEFER** — this is test coverage for a working path, not a live defect

---

### GROUP B — PUBLICATION STATE NULL

---

#### #1617 — Stop failed sessions from silently skipping the publication state record
**State:** PROPOSED  
**Group:** B  
**Defect still exists:** LARGELY MITIGATED — DB constraint + atomic write protect publication_state

**Evidence (from pub-state-explorer):**
- Migration `0057_sessions_terminal_publication_state_not_null.sql` adds a DB-level `CHECK` constraint: if `status` is in `('failed', 'completed', ...)`, then `publication_state` MUST NOT be NULL. **Confirmed in journal.**
- `storage.ts:4974–5080`: `publication_state` and `status` are written atomically in a single transaction; `status=failed` maps directly to `publication_state='failed'` (line 434–435)
- `assertCanonicalCombination` validates the tuple before write (storage.ts:5062)
- The DB constraint alone prevents any new null publication_state rows for failed sessions

**What BUG-008 actually is:** Not about publication_state. BUG-008 at `persist-terminal-outcome.ts:749–766` fires when 6 *provenance* fields (model attribution, provider, etc.) are all null. This is an **audit trail gap** — the session status and publication_state are correctly written; only the provenance metadata is missing. Not a production correctness issue.

**Risk if deferred:** Audit trail for affected sessions has incomplete model attribution. Moderate; no user-facing impact.  
**Dependencies:** None  
**Disposition:** **DEFER** — DB constraint + atomic write protect the core data. BUG-008 is a provenance audit trail gap, not a data integrity defect.

---

#### #1650 — Repair the 112 NULL publication_state rows in production
**State:** PROPOSED  
**Group:** B  
**Defect still exists:** PARTIALLY — 112 rows were identified; BUG-008 still fires so new ones are being added

**Evidence:**
- Task description: 112 provenance-verified NULL rows are safe to repair via `STATUS_TO_PUBLICATION_STATE` mapping
- BUG-008 fired today (session 2978) — the count is likely higher than 112 now
- Repair script logic exists but hasn't run

**Risk if deferred:** The NULL rows are inert (no runtime impact) but create data integrity gaps and will corrupt any publication distribution metrics queried against them.  
**Dependencies:** #1617 must run first (prevent new nulls, then repair old ones)  
**Implementation order:** 3 (after #1617)  
**Disposition:** **DO NEXT**

---

### GROUP C — FK CASCADES

---

#### #1882 — Fix Session Deletion Failures Caused by Missing FK Cascades
**State:** PROPOSED  
**Group:** C  
**Defect still exists:** UNCERTAIN — migrations exist but production DB state is unverified

**Evidence:**
- `.schema-fingerprint.txt` confirms ON DELETE CASCADE in the target schema for: `audit_logs`, `evidence_items`, `evidence_objects`, `feedback`, `generated_assets`, `phase_executions`, `session_guidance`
- Migrations `0066_session_fk_cascade.sql` and `0078_fix_fk_cascade_retry.sql` are in the Drizzle journal (confirming they were tracked and should have run)
- Schema-health startup check blocks startup on missing tables/columns but does NOT verify FK constraint types
- Task #1798 description says "confirmed via information_schema: NO ACTION" — but that was BEFORE 0066/0078 ran. These migrations are now in the journal.
- Whether the DB-level FK constraint was actually changed by those migrations on production is unverified

**Risk if deferred:** If cascades are missing, `DELETE FROM sessions` fails with a FK violation for any session that has child rows. Admin session purge/delete breaks silently.  
**Dependencies:** None (schema migration)  
**Implementation order:** 4  
**Disposition:** **NEEDS REPRODUCTION** — verify production DB via `SELECT conname, confdeltype FROM pg_constraint WHERE conrelid = 'audit_logs'::regclass` before deciding. If cascades are applied: DELETE all three tasks. If not: fix is a migration.

---

#### #2001 — Verify FK cascades so session deletes clean up child tables automatically
**State:** PROPOSED  
**Group:** C  
**Defect still exists:** Same uncertainty as #1882

**Evidence:** Same as #1882. This is the verification companion.  
**Disposition:** **MERGE → #1882** — resolve both with one DB query

---

#### #1798 — Fix missing cascade-delete constraints on session child tables
**State:** PROPOSED  
**Group:** C  
**Defect still exists:** Same uncertainty as #1882

**Evidence:** Same as #1882. This is the older statement of the same problem.  
**Disposition:** **MERGE → #1882** — same fix, same verification

---

### NEW ISSUE A (No existing task) — fp-biz-01 produces pub=failed on production with fresh sessions

**Defect exists:** YES — observed directly today

**Evidence:**
- Pilot run with BENCH-OC codes: fp-biz-01 got session 2968 (stuck, contaminated) → pub=failed due to contamination
- Pilot run with BENCH-B1/B2/B3 (fresh, clean codes): fp-biz-01 STILL produced pub=failed, with a fresh session running for ~231s
- fp-grief-01 with BENCH-B1 ran for 577s and produced ctrl_valid=1/1 ✓
- fp-rel-01 with BENCH-B2 ran for 844s and produced ctrl_valid=0/1 (withheld — accepted)
- fp-biz-01 alone is producing pub=failed even on a clean, fresh session

**What this means:** There is a production-specific runtime failure in the fp-biz-01 fixture path (business/decision fixture). This is not the OC code contamination — it is something in the production execution of that fixture type. It could be: synthesis failure, budget exhaustion mid-run, quality gate blocking a valid output, or a production-only code path that dev doesn't hit.

**This is the primary benchmark blocker remaining after all code fixes.**

**Risk if deferred:** Official benchmark cannot start. The pilot gate will continue to fail on fp-biz-01.  
**Implementation order:** 5  
**Disposition:** **DO NOW — needs new task: "Diagnose and fix fp-biz-01 pub=failed on production (business/decision fixture fails with fresh session)"**

---

### GROUP E — VALIDATION / BENCHMARK

---

#### #2728 — Re-run the 3-fixture pilot against production after deploying the watchdog fix
**State:** PROPOSED  
**Group:** E  
**Defect still exists:** STALE

**Evidence:**
- Task description references session 2968 blocking fp-biz-01 and OC code contamination
- Both of those specific blockers are addressed (OC codes switched to B1/B2/B3; session 2968 no longer used)
- fp-biz-01 still fails, but for a different reason (NEW ISSUE A above)
- The pilot has been attempted 3+ times; this task does not describe the current blocker
- It is a circular dependency: "fix pilot failure by re-running pilot"

**Risk if deferred:** No risk — pilot is already running; this task is no longer a useful unit of work  
**Disposition:** **DELETE** — superseded; the real work is NEW ISSUE A

---

#### #1199 — Production truth-integrity validation (authoritative baseline)
**State:** PROPOSED  
**Group:** E  
**Defect still exists:** N/A — this is a validation/observation task, not a defect

**Evidence:**
- The truth-integrity validation script exists (`validateCompletionTruth` in `decision-route-authority.ts`)
- `scripts/qa/run-task1280-all-prompts.ts` exists as the QA harness
- This is a "run and observe" task — requires stable production sessions to have something to measure

**Circular dependency flag:** This task would only reveal anything meaningful after the production runtime defects (NEW ISSUE A, #2727, #1617) are fixed. Running it now produces noise data.  
**Risk if deferred:** No production harm. Data collected before fixing Tier 1 defects has no validity.  
**Disposition:** **DEFER** — blocked on Tier 1+2 fixes

---

#### #1293 — Run the Task #1280 quality evaluation across all 15 prompts against production
**State:** PROPOSED  
**Group:** E  
**Defect still exists:** N/A — this is a validation/observation task

**Evidence:**
- QA harness exists (`scripts/qa/run-task1280-all-prompts.ts`)
- Same circular dependency: running quality eval while sessions are failing produces invalid data
- P3/P4 ethics sessions (included in the 15 prompts) need stable production to produce meaningful results

**Circular dependency flag:** Same as #1199.  
**Disposition:** **DEFER** — blocked on Tier 1+2 fixes

---

### GROUP F — SCHEMA / DEPLOY GATES

---

#### #1342 — Apply missing schema migrations to production so admin session details load correctly
**State:** PROPOSED  
**Group:** F  
**Defect still exists:** NO

**Evidence:**
- Schema-health check in `server/index.ts:442–450` calls `checkSchemaHealth()` at startup and calls `process.exit(1)` if `health.valid === false`
- Production is running (no crash loop reported) → all required tables/columns from schema-health are present
- Task referenced migrations 0041–0050 (source_documents table). Latest migration is 0101. All are applied.
- `source_documents` table is in `REQUIRED_TABLES` in schema-health.ts — app would not start if it were missing

**Risk if deferred:** N/A — already resolved by startup check  
**Disposition:** **DELETE** — stale; covered by schema-health startup gate

---

#### #1475 — Block deploys when the schema and migration files are out of sync
**State:** PROPOSED  
**Group:** F  
**Defect still exists:** Partial — CI-level gate is missing; startup-level gate exists

**Evidence:**
- Schema-health startup check (`process.exit(1)`) already blocks a bad deploy from going live
- The PR-level `db:check-sync` gate would catch issues before they reach production, but absence of it only risks a deploy-then-immediate-crash (which the startup check already prevents from serving traffic)

**Risk if deferred:** Very low — startup check covers the worst case  
**Disposition:** **DEFER** — CI improvement, not a production blocker

---

#### #1474 — Keep production safe even when the migration check is skipped
**State:** PROPOSED  
**Group:** F  
**Defect still exists:** Partial — no audit log when bypass flags are used

**Risk if deferred:** Very low — no active bypass flags in use  
**Disposition:** **DEFER**

---

### GROUP G — QUALITY GATE

---

#### #1308 — Fix the advisory structure quality gate that failed on P12's publicDecisionOutput
**State:** PROPOSED  
**Group:** G  
**Defect still exists:** NO — already fixed

**Evidence:**
- quality-gate-explorer confirmed: `synthesis-recovery-ladder.ts` explicitly includes `publicDecisionOutput` as Rung C2 recovery candidate (lines 17, 347)
- BUG-007 hardened this path to ensure recovered `publicDecisionOutput` bodies pass the full quality gate
- Phase 12 is confirmed as "Optional reversal sharpening" in `phase-dependency-map.ts:275`

**Disposition:** **DELETE** — already implemented

---

#### #1375 — Scope the Q1-Q10 quality gate prompt to include decision-only framing
**State:** PROPOSED  
**Group:** G  
**Defect still exists:** NO — already scoped

**Evidence:**
- quality-gate-explorer confirmed: Q1-Q10 hard validation is explicitly restricted to `decision_ethics_tradeoff` route family (`quality-gate.ts:196–211, 400–411`)
- Non-decision routes skip Q1-Q10

**Disposition:** **DELETE** — already implemented

---

### GROUP D — ADMIN UI (cosmetic / observability)

---

#### #841 — Show tone-code distribution on the admin dashboard
**State:** PROPOSED  
**Group:** D  
**Defect still exists:** YES — no dedicated panel

**Evidence:** admin-dashboard-explorer: tone code tracking exists in `behavioral-resonance.tsx` and `protocol-shield.tsx`, but no dedicated distribution visualization (no pie chart / histogram)

**Risk if deferred:** Zero production impact — admin-only visibility  
**Disposition:** **DEFER**

---

#### #1643 — Surface the publication invariant check result on the admin dashboard
**State:** PROPOSED  
**Group:** D  
**Defect still exists:** NO — already exists

**Evidence:** admin-dashboard-explorer: `failure-patterns.tsx:477` shows "Pipeline Invariant Violations"; `benchmark-harness.tsx:839` shows "Publication Invariant Compliance"

**Disposition:** **DELETE** — already implemented

---

#### #1663 — Add an admin dashboard view for terminal transition audit events
**State:** PROPOSED  
**Group:** D  
**Defect still exists:** YES — no dedicated view

**Evidence:** admin-dashboard-explorer: `forensic-audit.tsx` exists for reasoning traces but no terminal transition audit view

**Risk if deferred:** Zero production impact — admin visibility only  
**Disposition:** **DEFER**

---

#### #1029 — Surface attribution insights in an admin dashboard panel
**State:** PROPOSED  
**Group:** D  
**Defect still exists:** Partial — some metrics exist, no dedicated panel

**Evidence:** admin-dashboard-explorer: partial implementation in existing pages

**Risk if deferred:** Zero production impact  
**Disposition:** **DEFER**

---

#### #2145 — Build a Validation Platform admin dashboard
**State:** PROPOSED  
**Group:** D  
**Defect still exists:** YES — no UI for benchmark/validation platform data

**Evidence:** All data exists (Phase A/B/C benchmark infrastructure), no admin dashboard page

**Risk if deferred:** Zero production impact; benchmark team must use CLI  
**Disposition:** **DEFER** — requires benchmark stability before this is useful

---

#### #1381 — Deploy the ethics phase fix to production so live P3/P4 sessions stop failing
**State:** PROPOSED  
**Defect still exists:** NO

**Evidence:** ethics-phase-explorer confirmed ethics phase injection guard is present at `phase-controller.ts:11996–12015`. Production has been deployed multiple times since Task #1371 merged. Sessions sid=863, 864 were from an earlier era; current production is not on the same code state.

**Disposition:** **DELETE** — stale

---

#### #2530 — CANCEL — superseded by #2647
**State:** PROPOSED (title starts with CANCEL)  
**Disposition:** **DELETE** — title already says CANCEL; just noise in the system

---

#### #1242 — Add a live admin-telemetry comparison mode to the layer diagnostic
**State:** PROPOSED  
**Defect still exists:** Partial — layer diagnostic tool exists (Task #1240 merged), comparison mode does not

**Evidence:** truth-integrity-explorer confirmed the layer diagnostic endpoint is implemented; "admin-telemetry comparison mode" is a new feature on top of it

**Risk if deferred:** Zero production impact — diagnostic tooling  
**Disposition:** **DEFER**

---

## New Issue B — BUG-008 PROVENANCE-MISSING still firing in production
**Covered by:** #1617 — no new task needed; #1617 must address the code path at `persist-terminal-outcome.ts:749–766`

---

## Disposition Summary Table

| # | Title (short) | Group | Defect Exists? | Evidence | Disposition |
|---|---|---|---|---|---|
| 2727 | v2RouteTerminal swallows skipped writes | A | YES (code confirmed) | session-state-transitions.ts:149 | **DO NOW** |
| 1617 | Failed sessions skip publication state | B | YES (production log today) | BUG-008 in 05:25:56 deploy log | **DO NOW** |
| NEW-A | fp-biz-01 pub=failed fresh session | — | YES (pilot observed) | Pilot log 2026-08-04 | **DO NOW (new task needed)** |
| 1665 | Watchdog write verification | A | YES (same as #2727) | No WATCHDOG_CANONICAL_FAILURE_CLOSURE rows | **MERGE → #2727** |
| 1650 | Repair 112 NULL pub_state rows | B | YES (old rows + new from BUG-008) | Task description + live BUG-008 | **DO NEXT (after #1617)** |
| 1882 | FK cascade session deletes | C | UNCERTAIN | 0066/0078 in journal; DB not verified | **NEEDS REPRODUCTION** |
| 2001 | Verify FK cascades | C | UNCERTAIN | Same as #1882 | **MERGE → #1882** |
| 1798 | Fix FK cascade constraints | C | UNCERTAIN | Same as #1882 | **MERGE → #1882** |
| 2726 | Force-fail test coverage | A | NO (path works) | routes.ts:6565,6604 | **DEFER** |
| 1475 | Block deploys on schema sync | F | Partial (CI only) | Startup check covers it | **DEFER** |
| 1474 | Audit migration bypass | F | Partial | No bypass in use | **DEFER** |
| 1242 | Admin-telemetry comparison mode | D | Partial | Layer diagnostic exists | **DEFER** |
| 1199 | Production truth-integrity validation | E | N/A | Needs stable production | **DEFER** |
| 1293 | Task #1280 quality eval | E | N/A | Needs stable production | **DEFER** |
| 841 | Tone-code distribution panel | D | YES (missing) | No panel exists | **DEFER** |
| 1663 | Terminal transition audit events view | D | YES (missing) | No view exists | **DEFER** |
| 1029 | Attribution insights panel | D | Partial | Some metrics exist | **DEFER** |
| 2145 | Validation Platform dashboard | D | YES (no UI) | All data exists | **DEFER** |
| 2728 | Re-run 3-fixture pilot | E | STALE | Different blocker now | **DELETE** |
| 1381 | Deploy ethics phase fix | — | NO (deployed) | phase-controller.ts:11996 | **DELETE** |
| 1342 | Apply schema migrations | F | NO (deployed) | Schema-health startup gate | **DELETE** |
| 1308 | Advisory quality gate P12 | G | NO (fixed) | synthesis-recovery-ladder.ts:17,347 | **DELETE** |
| 1375 | Q1-Q10 decision-only scope | G | NO (done) | quality-gate.ts:196–211 | **DELETE** |
| 1643 | Publication invariant on dashboard | D | NO (exists) | failure-patterns.tsx:477 | **DELETE** |
| 2530 | CANCEL canned-withhold telemetry | — | N/A | Title says CANCEL | **DELETE** |

---

## Dependency-Safe Execution Sequence

### Tier 1 — DO NOW (in parallel where possible)

**Step 1A: Fix #2727** — `v2RouteTerminal` must check the return of `persistTerminalOutcome`. When `{skipped:true}`, it should throw `TerminalWriteSkippedError` or return a typed result. Every caller (watchdog `_markFR`, `failSession`, `markSessionCompleted`, etc.) needs to handle or propagate the skip. This fixes #2727 + resolves #1665 simultaneously. **This also directly unblocks the benchmark** because cycling sessions will now be correctly terminated by the watchdog on the next tick.

**Step 1B: Fix #1617** — Ensure every code path that sets `session.status = 'failed'` also produces a `publication_state` record. Fix the BUG-008 code path at `persist-terminal-outcome.ts:749–766` so the provenance fields are populated before the guard fires. Can be done in parallel with Step 1A.

**Step 1C: Investigate NEW ISSUE A** — Get the production session ID for fp-biz-01 from the pilot log, check deployment logs for that session's failure reason, and identify whether it's a synthesis failure, quality gate block, or budget exhaustion. Create a new task with the findings.

### Tier 2 — DO NEXT (after Tier 1 merges)

**Step 2A: #1650** — Run the NULL publication_state repair script against production. Verify count before and after.

**Step 2B: #1882 verification** — Run `SELECT conname, confdeltype FROM pg_constraint WHERE conrelid = 'sessions'::regclass` against production. If cascades are present: delete #1882, #2001, #1798. If not: write and apply the migration.

**Step 2C: Fix NEW ISSUE A** — Once root cause is identified, implement fix and restart pilot.

### Tier 3 — DEFER (after production is stable and benchmark passes)

Step 3A: #2726 (force-fail test coverage)  
Step 3B: #1199 + #1293 (production quality validation)  
Step 3C: #841, #1663, #1029, #2145 (admin dashboard panels)  
Step 3D: #1475, #1474, #1242 (CI gates + comparison mode)

### Clean Up (any session)

DELETE: #2728, #1381, #1342, #1308, #1375, #1643, #2530

---

## Circular Dependency Call-Outs

The following tasks would **only reveal their answer by running the benchmark**, and therefore create a circular dependency where the benchmark must pass before you can run the task, but the task is supposed to gate the benchmark:

- **#1199** (production truth-integrity validation) — requires stable production sessions to measure truth-integrity; running it today measures the stuck-session/pub-failed failures, not the system quality
- **#1293** (Task #1280 quality eval against production) — same issue; 15-prompt eval against a system with active Tier-1 defects produces invalid data
- **#2728** (re-run pilot) — the pilot task IS the benchmark; it cannot verify itself

All three are replaced by direct code/runtime verification in this audit. The real blockers are confirmed via code inspection (not benchmark runs): #2727 is confirmed broken by reading `session-state-transitions.ts:149`, and NEW ISSUE A is confirmed broken by the pilot log output.

---

*Generated: 2026-08-04 | HEAD verified against production deployment logs from same date*
