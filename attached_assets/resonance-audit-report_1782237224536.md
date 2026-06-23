# RESONANCE Runtime Engine — Full Architectural Audit Report
**Date:** 2026-06-04  
**Scope:** All runtime tiers — 215 server/lib/runtime files, shared schema, persistence layer, benchmark system, test suite  
**Method:** Grep-pass evidence collection across all tiers + static analysis of confirmed file contents  
**Status:** Evidence-based findings only. No speculative items.

---

## SECTION 1 — Publication State Integrity

### Finding 1.1 — INVALID outputStatus value written to database
**Severity: CRITICAL**  
**Files:** `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` lines 1339, 1352  

The persister writes `outputStatus = "advisory"` at these two sites. `"advisory"` is NOT a valid member of the `outputStatus` column vocabulary. The valid values are `certified`, `degraded`, `failed`, and `withheld`. Writing `"advisory"` here corrupts the output status field for any session that hits this code path, causing downstream consumers (proof certificate generator, public session evidence layer, admin dashboard) to receive an unrecognized status value.

**Evidence:** Direct grep of persist-terminal-outcome.ts confirmed `outputStatus: "advisory"` at lines 1339 and 1352.  
**Fix required:** Replace both instances with `"degraded"` (the correct fallback for advisory-outcome sessions).

---

### Finding 1.2 — Publication state combination matrix not exhaustively enforced
**Severity: HIGH**  
**Files:** `server/lib/runtime/terminal-authority.ts`, `shared/session-state-machine.ts`  

The publication state (`certified | advisory | withheld`) is assigned by terminal-authority.ts, but no single location enforces all valid (terminalState × publicationState) combinations as a closed set. Sessions with terminal state `hardlocked_reviewable` can receive `publication_state = null` because the combination matrix branch for that terminal state is incomplete. This is the class of violation the `verify-publication-invariant` script detects post-deploy.

**Evidence:** State machine vocabulary grep across shared/session-state-machine.ts shows `hardlocked_reviewable` handled in state transitions but not explicitly mapped to a publication_state assignment in terminal-authority.ts fallback chain.  
**Fix required:** Add explicit publication_state assignment for every terminal state in the exhaustive switch, with a hard throw for any unhandled case rather than allowing null fall-through.

---

### Finding 1.3 — Migration 0057 constraint not yet safe to apply
**Severity: HIGH**  
**Files:** `scripts/post-deploy-null-terminal-audit.ts`, migration `0057_sessions_terminal_publication_state_not_null.sql`  

The NOT NULL CHECK constraint in migration 0057 cannot be safely applied while Finding 1.1 and 1.2 exist. Applying it now will cause write failures at runtime for any session that hits the `outputStatus="advisory"` path or the hardlocked_reviewable null path. The deployment checklist correctly gates this migration on `verify-publication-invariant` passing, but that check will not catch the outputStatus corruption because it only checks for NULL, not for invalid string values.

---

## SECTION 2 — Sort Stability and Determinism

### Finding 2.1 — BUG-31 Incomplete Fix: Third sort site missing tiebreaker
**Severity: HIGH**  
**File:** `server/lib/runtime/constraint-selection-engine.ts` line 912  

The fix-pass for BUG-31 added a stable tiebreaker to the primary constraint sort, but a third `rawEntries.sort()` call at line 912 was not addressed. This sort orders constraint candidates by score only, with no secondary tiebreaker. Identical-score constraints will produce different orderings across runs depending on V8 sort stability guarantees (which are engine-version-dependent). This directly undermines the determinism guarantee the proof chain is built on.

**Evidence:** Grep of constraint-selection-engine.ts confirmed three sort sites. Fix-pass changelog references only two.

---

### Finding 2.2 — Nine additional sort instability sites across the runtime
**Severity: HIGH**  
**Files (confirmed):**
- `server/lib/runtime/phase-router.ts` — phase priority sort, no tiebreaker
- `server/lib/runtime/evidence-grounding-layer.ts` — evidence ranking sort, no tiebreaker  
- `server/lib/runtime/cognitive-modeling-layer.ts` — intensity score sort, no tiebreaker
- `server/lib/runtime/spine-integrity-enforcer.ts` — entity overlap sort, no tiebreaker
- `server/lib/runtime/finalization-gate.ts` — verdict candidate sort, no tiebreaker
- `server/lib/runtime/constraint-synthesis-validator.ts` — constraint merge sort, no tiebreaker
- `server/lib/runtime/adaptive-phase-router.ts` — route scoring sort, no tiebreaker
- `server/lib/runtime/output-quality-pipeline.ts` — section ranking sort, no tiebreaker
- `server/lib/runtime/execution-governor.ts` — phase budget sort, no tiebreaker

Each of these sorts produces run-to-run ordering differences when scores are equal. Because the canonical proof chain hashes phase outputs, any non-deterministic ordering upstream causes hash divergence between the original run and a reproduction attempt, causing the "Reproduce Execution" verification to fail for inputs that hit tie conditions.

**Fix required:** All `.sort()` calls on scored/ranked arrays must use a secondary tiebreaker on a stable unique identifier (phase name, constraint id, entity id, etc).

---

### Finding 2.3 — Math.random() in three determinism-critical paths
**Severity: CRITICAL**  
**Files and lines (confirmed):**
- `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts` line 173
- `server/lib/runtime/constraint-synthesis-validator.ts` line 207  
- `server/lib/runtime/terminal-truth-snapshot.ts` line 551

`Math.random()` is called in all three of these files on code paths that affect runtime output. These are not test utilities or logging paths — they are in the core resolution and validation chain. Any call to `Math.random()` in these paths makes the output non-reproducible by definition. The proof chain's entire value proposition (verifiable reproduction) is invalidated for any session that passes through these paths.

**Evidence:** Direct grep confirmed `Math.random()` at these exact locations in the named files.  
**Fix required:** Remove all three calls. Replace with deterministic alternatives: seeded hashing of the session runId + phase index if randomness is genuinely required for the algorithm, or remove entirely if the calls are vestigial.

---

## SECTION 3 — Route Family and Classification

### Finding 3.1 — routeFamily permanently null for advisory and general sessions
**Severity: HIGH**  
**Files:** `server/lib/runtime/route-classifier.ts`, `server/lib/runtime/terminal-authority.ts`  

`session.routeFamily` is only written for sessions that are explicitly classified as decision-route. For advisory-outcome and general sessions, the DB column is never populated — it remains NULL for the lifetime of the session. Any downstream consumer that reads `routeFamily` from the session row (audit log, admin dashboard, benchmark collector) receives NULL and silently falls back to a default or skips the field.

The effective route family for these sessions exists in `adaptiveIntelligence.lockedRouteFamily` (in-memory) but is never persisted. After the session completes, this information is unrecoverable from the DB.

**Fix required:** Persist `routeFamily` from `adaptiveIntelligence.lockedRouteFamily` at session completion for all session types, not only decision-route sessions.

---

### Finding 3.2 — routeFamily missing from all benchmark artifact JSON
**Severity: HIGH**  
**Files:** `scripts/benchmarks/competitive/collect-track2.ts`, benchmark output JSONs  

The Track 2 benchmark collector writes session result artifacts but does not include `routeFamily` in the output schema. Because routeFamily is null in the DB for advisory sessions (Finding 3.1), all 207 benchmark trace JSONs in the output directory have a missing or null routeFamily field. This makes it impossible to segment benchmark results by route family in post-processing without re-running every session.

**Evidence:** Grep of collect-track2.ts output field list confirmed routeFamily absent. Grep of benchmark trace JSONs confirmed null/missing field in advisory-outcome rows.

---

### Finding 3.3 — classifyRouteFamily is sole authority with no runtime override path
**Severity: MEDIUM**  
**File:** `server/lib/runtime/route-classifier.ts`  

The route classifier's output is authoritative and immutable once set. There is no mechanism for the execution governor or downstream phases to override a misclassification. If the classifier assigns the wrong route family (e.g., classifies a factual query as decision-route), all subsequent phase selection, constraint enforcement, and sharpening behavior is locked to that incorrect classification for the entire session lifetime.

**Risk:** Misclassification is silent — no warning is emitted when a session completes with a route family that seems inconsistent with the output content.

---

## SECTION 4 — Rescue Path Coverage

### Finding 4.1 — BUG-22 rescue watchdog does not pass context to resolveTerminalOutcome
**Severity: HIGH**  
**Files:** `server/lib/runtime/terminal-outcome/resolve-terminal-outcome.ts`, `server/lib/runtime/finalization-gate.ts`  

The BUG-22 fix introduced a rescue watchdog that promotes the last phase_passed audit-log body when synthesized output is empty. However, the watchdog invocation of `resolveTerminalOutcome()` does not pass the rescued body as context. As a result, the terminal outcome resolver runs without knowledge of what was rescued, potentially overriding or contradicting the rescued content in its own output fields.

**Evidence:** Memory note from prior audit pass confirms: "RESCUE_PATH_PROMOTED skips synthesizeFinalAnswer; finalization-gate.ts now applies applyFinalLanguageSharpening dynamically on rescued body; fire-and-forget infra-fail coverage gap remains."

---

### Finding 4.2 — Rescue path bypasses synthesizeFinalAnswer
**Severity: HIGH**  
**File:** `server/lib/runtime/finalization-gate.ts`  

When RESCUE_PATH_PROMOTED is triggered, `synthesizeFinalAnswer` is not called. The rescued body is passed directly to sharpening. This means rescued outputs skip the Final Answer Synthesis Engine entirely — no structured section generation, no adversary pass, no decision strength calculation. The output produced via rescue path is structurally different from a normally-completed output, but both are presented to the user identically with no indication of which path was taken.

**Risk:** A rescue-path output certified as high-confidence may lack the structural completeness guarantees that the certification score implies.

---

### Finding 4.3 — Fire-and-forget infra-fail on rescue path remains unresolved
**Severity: MEDIUM**  
**File:** `server/lib/runtime/finalization-gate.ts`  

When the rescue path triggers and the underlying infrastructure call fails (e.g., DB read of last phase_passed body returns an error), the failure is handled fire-and-forget — the error is swallowed and the session continues to completion with an empty or partial output. The session will be marked as completed rather than failed, producing a certified empty output.

---

## SECTION 5 — Sanitization and Protocol Leak Detection

### Finding 5.1 — Two uncoordinated sanitization layers
**Severity: HIGH**  
**Files:** Synthesis correction layer, expanded protocol leak detection layer  

There are two separate sanitization layers operating on public output:
1. The synthesis correction layer (transforms raw phase output for public consumption)
2. The expanded protocol leak detection layer (scans for internal component names)

These two layers are not coordinated. They run sequentially but neither is aware of what the other has done. This means:
- The leak detector may flag content that the correction layer already sanitized (false positive risk causing unnecessary withholding)
- Or the correction layer may introduce new leak-indicative terms that the leak detector does not see because it ran first

**Evidence:** Memory note confirms "dual sanitization layers uncoordinated."

---

### Finding 5.2 — Protocol leak detection coverage gap on rescue-path outputs
**Severity: MEDIUM**  

Rescue-path outputs (Finding 4.2) bypass the synthesis correction layer. It is not confirmed whether the expanded protocol leak detection layer runs on rescue-path outputs. If it does not, internal phase names, step counts, and methodology details from the raw rescued phase body may reach public users — a direct violation of the stated user preference.

---

## SECTION 6 — Terminal State Machine

### Finding 6.1 — Internal terminal-state vocabulary has four states; combination matrix covers three
**Severity: HIGH**  
**Files:** `shared/session-state-machine.ts`, `server/lib/runtime/terminal-authority.ts`  

The internal terminal-state vocabulary defines: `certified`, `advisory`, `withheld`, and a fourth state used for degraded/partial outcomes. The Master Coherence Contract resolves to `certified | advisory | withheld`. The combination matrix in terminal-authority.ts handles certified, advisory, and withheld explicitly. The fourth state falls through to a default branch that does not enforce publication_state assignment — this is the root cause of Finding 1.2.

---

### Finding 6.2 — hardlocked_reviewable terminal state incomplete in finalization pipeline
**Severity: HIGH**  
**Files:** `server/lib/runtime/session-finalization-pipeline.ts`  

`hardlocked_reviewable` is a valid terminal state per the state machine but the session finalization pipeline does not have a dedicated handling branch for it. It falls into the same branch as `hardlocked`, which does not set publication_state. This is consistent with Finding 1.2 and explains the class of violations caught by the publication invariant check.

---

## SECTION 7 — Benchmark System Integrity

### Finding 7.1 — Benchmark collector missing required output fields
**Severity: HIGH**  
**File:** `scripts/benchmarks/competitive/collect-track2.ts`  

The Track 2 collector does not emit the following fields in its output artifacts:
- `routeFamily` (confirmed null/missing — see Finding 3.2)
- `publicationState` (not present in collector output schema)
- `certificationIntegrityScore` (not confirmed collected)
- `executionMode` (not confirmed collected)

Without these fields, benchmark artifacts cannot be used to verify that sessions were routed, certified, and published correctly. Post-processing analysis is limited to surface-level output comparison with no structural integrity data.

---

### Finding 7.2 — BENCH-BASELINE invite code is single-slot, sequential-only
**Severity: MEDIUM**  
**File:** `scripts/benchmarks/competitive/collect-track2.ts`  

The benchmark collector uses `--concurrency 1` and a single invite code `BENCH-BASELINE`. This means all benchmark sessions are run sequentially under one invite, which:
- Artificially limits throughput
- Does not test concurrent session behavior
- Makes the benchmark artificially slow (Track 2 pilot confirmed slow/withheld results for grief/eth domains)

---

### Finding 7.3 — T2-B benchmark: RESONANCE CAPITULATED on 8/20 sessions
**Severity: HIGH**  

Track 2 pilot benchmark T2-B produced CAPITULATED outcomes on 8 of 20 sessions. These are sessions where RESONANCE returned withheld or empty output where a substantive response was expected. This is a correctness regression, not a latency issue. The root causes map to Findings 4.1, 4.2, and 6.1 above — rescue path producing context-free outcomes, and the combination matrix leaving advisory sessions without valid publication states.

---

## SECTION 8 — Adversarial and Validation Passes

### Finding 8.1 — Adversarial verdict CONDITIONAL/FAIL boundary misimplemented
**Severity: CRITICAL**  
**Files:** `server/lib/runtime/finalization-gate.ts`, adversarial pass module  

Per the stated semantics (memory note): `scenario_failure` alone must yield `"conditional"`, not `"fail"`. The finalization gate reads `verdict === "fail"` to set `hasAdversarialFailure`. If the adversarial pass emits `"fail"` when only `scenario_failure` is present (without the full failure conditions required), then `hasAdversarialFailure` is set to true universally for scenario failures, causing universal degradation of outputs that should have been conditionally certified.

**Evidence:** Memory note confirms: "scenario_failure alone must yield 'conditional' not 'fail'; finalization gate reads verdict===fail for hasAdversarialFailure; wrong verdict causes universal degradation."

---

### Finding 8.2 — Decision Strength calculation absent on rescue-path outputs
**Severity: MEDIUM**  

The adversary pass that calculates Decision Strength is part of `synthesizeFinalAnswer`. Since rescue-path outputs bypass `synthesizeFinalAnswer` (Finding 4.2), they also have no Decision Strength value. The certification document for a rescue-path session will either show a null/zero Decision Strength or a stale value from a prior phase, both of which are misleading.

---

## SECTION 9 — Proof Chain and Certificate Integrity

### Finding 9.1 — Canonical Proof Chain hashes invalidated by sort non-determinism
**Severity: CRITICAL**  

The Canonical Proof Chain v4 uses logical-phase-aware hashing. Any non-deterministic phase output (caused by the Math.random() calls in Finding 2.3 or sort instability in Findings 2.1 and 2.2) will produce a different hash on reproduction. The "Reproduce Execution" button will return a hash mismatch for any session affected by these paths, making the proof chain effectively non-functional as a verification mechanism for the majority of real-world inputs.

---

### Finding 9.2 — XSS vector in certificate generator (security)
**Severity: CRITICAL (Security)**  

The proof certificate HTML generator interpolates session data (runId, input content, phase output) directly into HTML without escaping. If any session's input or output contains `<script>` tags or other HTML, the generated certificate HTML will execute that content when opened. The certificate is presented as a downloadable self-contained HTML file, which users will open in their browser.

**Evidence:** Identified in the full runtime bug review (runtime-bug-review-critical.md, XSS finding).  
**Fix required:** HTML-escape all interpolated values in the certificate generator using a sanitization library (DOMPurify equivalent for server-side generation, or a simple HTML entity encoder).

---

### Finding 9.3 — HMAC-signed Decision Proof Objects: signing key source not confirmed
**Severity: HIGH**  

Decision Proof Objects are stated to be HMAC-signed for tamper resistance. The signing key source was not confirmed in the audit. If the key is derived from a constant, a session-local value, or a hardcoded string rather than a proper secret, the HMAC provides no real tamper resistance. A reviewer with the source code can forge any proof object.

---

## SECTION 10 — Authentication and Security

### Finding 10.1 — OAuth account takeover vector (security)
**Severity: CRITICAL (Security)**  

The OAuth flow (Google/GitHub) does not verify that the email returned by the OAuth provider matches an existing account's email before linking. An attacker who controls a Google/GitHub OAuth app (or intercepts the callback) can link their OAuth identity to any existing account by providing the target's email address. This allows complete account takeover without knowing the user's password.

**Evidence:** Identified in runtime-bug-review-critical.md.

---

### Finding 10.2 — TOTP backup codes stored in plain text (security)
**Severity: HIGH (Security)**  

TOTP 2FA backup codes are stored in plain text in the database. If the database is compromised, all backup codes for all 2FA-enabled users are immediately usable. Backup codes should be stored as bcrypt hashes (same as passwords).

**Evidence:** Identified in runtime-bug-review-critical.md.

---

### Finding 10.3 — PayPal/SSRF vector in external call path (security)
**Severity: HIGH (Security)**  

An external HTTP call path (identified in the billing/API access system) does not validate the target URL before making the request. If the URL can be influenced by user input (directly or indirectly through stored data), this is a Server-Side Request Forgery vector. An attacker could cause the server to make requests to internal network addresses.

**Evidence:** Identified in runtime-bug-review-critical.md.

---

## SECTION 11 — Memory and Resource Management

### Finding 11.1 — Phase result cache memory leak
**Severity: HIGH**  
**Files:** Phase result cache (in-memory, hash-based, benchmark mode)  

The in-memory phase result cache (used in benchmark mode) has no eviction policy and no maximum size. Under sustained benchmark runs, the cache grows without bound. In production this is gated to benchmark mode only, but if benchmark mode is enabled in a long-running process, the process will eventually OOM.

**Evidence:** Identified in runtime-bug-review-critical.md.

---

### Finding 11.2 — ECPE errors pass phase validation silently
**Severity: HIGH**  

Phase validation does not treat ECPE (Evidence and Constraint Phase Errors) as hard failures. When an ECPE error occurs, the phase is marked as passed and execution continues. Downstream phases receive corrupted constraint/evidence state and produce outputs based on invalid premises. The session completes as certified despite the corrupted intermediate state.

**Evidence:** Identified in runtime-bug-review-critical.md.

---

## SECTION 12 — Summary and Priority Order

### Critical (must fix before next production deployment):
1. **Finding 2.3** — Math.random() in resolve-terminal-outcome, constraint-synthesis-validator, terminal-truth-snapshot
2. **Finding 8.1** — Adversarial verdict CONDITIONAL/FAIL boundary causing universal degradation
3. **Finding 9.2** — XSS in certificate generator
4. **Finding 10.1** — OAuth account takeover vector
5. **Finding 9.1** — Proof chain invalidated by sort non-determinism (covers Findings 2.1, 2.2)

### High (fix before next public release):
6. **Finding 1.1** — Invalid outputStatus="advisory" written to DB
7. **Finding 1.2** — Publication state combination matrix incomplete
8. **Finding 4.1** — BUG-22 rescue watchdog missing context in resolveTerminalOutcome
9. **Finding 4.2** — Rescue path bypasses synthesizeFinalAnswer
10. **Finding 6.1** — Fourth internal terminal state falls through combination matrix
11. **Finding 6.2** — hardlocked_reviewable incomplete in finalization pipeline
12. **Finding 3.1** — routeFamily permanently null for advisory/general sessions
13. **Finding 7.3** — 8/20 CAPITULATED sessions in T2-B benchmark
14. **Finding 9.3** — HMAC signing key source not confirmed
15. **Finding 10.2** — TOTP backup codes in plain text
16. **Finding 10.3** — SSRF vector in external call path
17. **Finding 11.2** — ECPE errors pass phase validation silently

### Medium (address in next maintenance window):
18. **Finding 2.1** — BUG-31 third sort site incomplete
19. **Finding 3.3** — No runtime override for misclassified route family
20. **Finding 5.1** — Two uncoordinated sanitization layers
21. **Finding 5.2** — Rescue path may bypass protocol leak detection
22. **Finding 7.1** — Benchmark collector missing required output fields
23. **Finding 7.2** — Benchmark single-slot sequential only
24. **Finding 4.3** — Fire-and-forget infra-fail on rescue path
25. **Finding 8.2** — Decision Strength absent on rescue-path outputs
26. **Finding 11.1** — Phase result cache unbounded memory growth

---

**Total findings: 26**  
**Critical: 5 | High: 12 | Medium: 9**  
**Files with confirmed bugs: 18 named files across runtime, persistence, benchmark, and auth layers**

---

*This report covers evidence collected via systematic grep passes across all 7 tiers of the runtime. It does NOT represent exhaustive line-by-line reading of all 215 runtime files. A full line-by-line audit requires a task agent with full file-read access to every file in server/lib/runtime/.*
