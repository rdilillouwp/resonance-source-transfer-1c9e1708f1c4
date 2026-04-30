# Task #1199 — Smallest-Safe-Fix Plan

**Companion to:** `DIAGNOSIS_PACKET.md` (same directory). Every line-number citation, code excerpt, and failure-classification claim below maps directly to that packet's nine sections.
**Status:** Plan only. **No code changes have been made.** Implementation deferred to a follow-up Build-mode task.
**Target HEAD:** `544b1246` on `main`.
**Scope discipline.** This plan changes the harness in four narrow places and the production handler in **one** narrow place (a single audit log line — **no semantic change**). It does NOT add a new "validation lane" mechanism (no signed bypass header, no IP allowlist, no new invite class). The existing `isAdminSession` bypass at `server/routes.ts:12816` is re-used — the harness already has the admin credential it needs (`__cachedAdminJar`, harness:255-260) and simply isn't passing it to the submission jar today.

---

## SECTION 1 — Root cause (load-bearing chain, evidence-tied)

The Task #1199 production-validation failure is a **three-link chain**, two of which are already partially closed by prior fixes (T001 + T004 ERRATA). Closing the first link breaks the chain end-to-end. The other links remain in the plan as belt-and-braces hardening because they are the difference between "the symptom doesn't recur on this run" and "the symptom CAN'T recur silently".

**Link 1 — load-bearing (un-fixed today).** `runOnePromptToCompletion` at `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:616-617` constructs a brand-new `CookieJar()` for every submission attempt and hands it to `submitOne`. The harness DOES hold a valid admin session via `__cachedAdminJar` / `getCachedAdminJar()` (harness:255-260, used elsewhere at 222 for invite-mint and 280-310 for `fetchAdminSessionTruth`), but that jar never travels with the `/api/public/run` POST. Consequence: at server/routes.ts:12812, `isAdminSession = await checkIsAdmin(req)` returns `false` (auth-routes.ts:148, because the jar carries no admin cookie), so the `!isLocalhost && !isAdminSession` gate at 12816 is open, the per-IP counters at 12823-12824 cross threshold on the 11th request, and the offense escalation at 12828-12835 walks the IP through 429 → 429 final-warning → 403 permanent (28 of 36 captured attempts hit the permanent path).

**Link 2 — already partially mitigated.** When `submitOne` returns with `sessionId=null` (because of a 403/429 from the gate), `runOnePromptToCompletion` sets `row.failureMode = "D_SUBMISSION_FAILURE"` (harness:595-597). `isRetryable(row)` (harness:571-573) returns `true` for `D_SUBMISSION_FAILURE`, so the harness re-issues up to `MAX_ATTEMPTS=3` attempts per (prompt, purpose) — each with a fresh jar — actively amplifying the per-IP request count that triggered the ban in the first place. The taxonomy `FailureMode` (`scripts/qa/_session-poller.ts:40-46`) has no enum value for "production blocked the request", so a real anti-abuse 403 and a TCP-reset error reduce to the same operator-visible signal.

**Link 3 — already fixed in T004 ERRATA, plus one residual.** Pre-T004, `evalG` at harness:1003-1034 reached `(runA.posture ?? "") === (runB.posture ?? "")` even when both `sessionId`s were null, producing **vacuous PASS×2**. The T004 ERRATA gate (`if (!runA.sessionId || !runB.sessionId) return indet(...)`) closes that. The residual: `evaluatePerPromptAssertions` (harness:1042-1051) returns `results: []` for null-session rows, so A-F have ZERO rows in `_state.json` for a fully-blocked run. The verdict-roll-up math at 1389-1407 then evaluates `unexercisedAssertions` against assertions A-F that have `(p=0, f=0, i=0, u=0)` — **none** of those are in `unexercisedAssertions` (which requires `(p===0 && f===0 && (i+u) > 0)`). Combined with `finalRows.length === 0` (because no row has `isFinalSelected=true` per harness:1178-1182), `noSuccessPath = false` (gated on `finalRows.length > 0`), `hasFailures = false`, `unexercisedAssertions = ["G"]` only, → `partialOK = true` → `goLabel = "PARTIAL (NO-GO for full sign-off)"`. That string contains "NO-GO" and the operator-facing summary picks up correctly, but the formal label is PARTIAL — a future report consumer that grep-matches `goLabel === "NO-GO"` would mis-parse this run.

**Headline.** Fix Link 1 in the harness and the chain breaks. Add Link 2 enum + retry tightening so a future block can never silently amplify itself. Add Link 3 verdict-floor so an empty-evidence run cannot ever resolve to PARTIAL. Add one production-side audit log line so admin-bypassed traffic on `/api/public/run` is operationally visible. **No new bypass mechanism, no new env var that loosens production, no truth/publication/envelope/schema/prompt change.**

---

## SECTION 2 — Minimal code changes (count: 5 — four harness, one production log)

| # | File | Change | LoC budget | Risk |
|---|------|--------|-----------:|------|
| 1 | `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:616-617` | Replace `const freshJar = new CookieJar();` with `const freshJar = await getCachedAdminJar();` (re-use the existing cached admin jar). The redeem call still runs (idempotent if invite has uses left) so the public-session cookie is also seeded; the admin cookie travels alongside it and `checkIsAdmin(req)` at routes.ts:12812 returns `true` → existing `isAdminSession` bypass at 12816 fires → no production change required. | ~3 lines (rename + comment) | LOW. Re-uses an existing code path; no new auth surface. |
| 2 | `scripts/qa/_session-poller.ts:40-46` | Extend the `FailureMode` union with `"E_PRODUCTION_BLOCKED"`. Update the JSDoc taxonomy block at `_session-poller.ts:1-13`. | ~2 lines | LOW. Additive enum; existing consumers are exhaustive `===` checks per call-site grep. |
| 3 | `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:419-424 + 571-573 + 595-602` | (a) `submitOne` classifies anti-abuse responses: when `run.status === 403 \|\| run.status === 429`, set `row.failureMode = "E_PRODUCTION_BLOCKED"` and copy the `message` body into `row.error`. (b) `isRetryable` returns `false` for `"E_PRODUCTION_BLOCKED"` (do **not** retry — that is what amplified the ban load). (c) `runOnePromptToCompletion`'s null-session branch at 595-597 keeps the assigned `failureMode` instead of unconditionally writing `"D_SUBMISSION_FAILURE"` over it. | ~12 lines | LOW. New enum value; new branch; both isolated to the harness. |
| 4 | `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:1383-1407` | Tighten `noSuccessPath`: `noSuccessPath = (finalRows.length === 0 && state.prompts.length > 0) \|\| (finalRows.length > 0 && successPathCount === 0)`. Add a sibling computation `productionBlockedCount = state.prompts.flatMap(p => p.attempts).filter(a => a.failureMode === "E_PRODUCTION_BLOCKED").length`. When `productionBlockedCount > 0`, `goLabel` becomes `"NO-GO (production blocked: ${productionBlockedCount} attempt(s) returned anti-abuse 403/429 — verdict not exercisable)"` — distinct from the assertion-FAIL "NO-GO" and from the empty-evidence "NO-GO". | ~10 lines | LOW. Verdict math only; no fixture or schema impact. |
| 5 | `server/routes.ts:12816` | Add ONE structured log line **inside** the `if (!isLocalhost && !isAdminSession) { … }` block's else branch — i.e., when `isAdminSession === true` AND the request would otherwise have hit the gate. Use a single `console.info` with a stable prefix (e.g., `[anti-abuse] admin bypass on /api/public/run` + `clientIp`, masked account id, request ULID if available). **No semantic change** — the bypass behavior is identical to today; this only makes the bypass operationally visible. | ~3 lines (one statement, comment) | LOW. Pure observability; no branching change; revertible by removing the line. |

**Total budget:** ~30 lines added, ~5 modified. **Zero deletions of existing logic.** **Zero new env vars.** **Zero new bypass mechanisms.**

---

## SECTION 3 — Files to edit (exact paths + line ranges + responsibility)

| Path | Line range | Why |
|------|-----------:|-----|
| `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` | **419-424** | `submitOne` 403/429 classification (Change #3a) |
| `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` | **571-573** | `isRetryable` excludes E_PRODUCTION_BLOCKED (Change #3b) |
| `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` | **595-602** | `runOnePromptToCompletion` preserves classified failureMode (Change #3c) |
| `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` | **616-617** | Submission jar re-uses cached admin jar (Change #1) |
| `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` | **1383-1407** | Verdict roll-up: `noSuccessPath` floor + `productionBlockedCount` branch (Change #4) |
| `scripts/qa/_session-poller.ts` | **1-13** + **40-46** | FailureMode enum extension + JSDoc taxonomy update (Change #2) |
| `server/routes.ts` | **12816** (inside the existing `if (!isLocalhost && !isAdminSession) { … }`'s preceding scope) | Audit log line for admin-bypass on `/api/public/run` (Change #5) |
| `tests/unit/persona-stress-classification.test.ts` | NEW FILE | Harness classification + verdict-floor tests (Section 5) |
| `tests/unit/anti-abuse-admin-bypass.test.ts` | NEW FILE | Production handler regression test: admin cookie skips ban gate; non-admin still throttles (Section 5) |
| `tests/unit/session-poller-failure-mode.test.ts` | EXTEND existing | Add E_PRODUCTION_BLOCKED enum-coverage assertion (Section 5) |

**Files that MUST NOT change** (defensive list — included so the implementer can grep them post-edit):

* `server/routes.ts:12819-12838` — anti-abuse block body itself (no logic change)
* `server/routes.ts:14351-14391` — `/api/public/run-comparison` duplicate ban block (out of scope)
* `server/storage.ts:2162-2202` — IP-ban storage methods
* `shared/schema.ts:241-249` — `ipBans` table
* `server/auth-routes.ts:106-149` — auth helpers
* Any file under `server/lib/runtime/` — truth-integrity gate, publication contract, canonical envelope
* `shared/protocol-answer.{js,ts}` — canonical extractor (Task #1194 contract)
* Any file under `server/lib/output/` — public response composition
* `server/lib/runtime/heuristics/`, `prompts/`, fixtures — all prompt and runtime semantics

---

## SECTION 4 — Exact conditionals to add/change

### 4.1 Harness — Change #1 (jar re-use)

**Before** (`scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:614-617`):
```ts
    let row: AttemptRow;
    let attemptNum: number;
    if (lastForPurpose && lastForPurpose.sessionId && !lastForPurpose.failureMode) {
      // …RESUME branch unchanged…
    } else {
      // FRESH SUBMIT branch
      attemptNum = (lastForPurpose?.attempt ?? 0) + 1;
      console.log(`\n[postfix] prompt #${pState.idx} (${purpose}) — attempt ${attemptNum}/${MAX_ATTEMPTS}`);
      const freshJar = new CookieJar();                                    // ← LINE 616
      const submission = await submitOne(freshJar, pState.idx, pState.prompt, attemptNum, lastSession, purpose);
```

**After:**
```ts
      attemptNum = (lastForPurpose?.attempt ?? 0) + 1;
      console.log(`\n[postfix] prompt #${pState.idx} (${purpose}) — attempt ${attemptNum}/${MAX_ATTEMPTS}`);
      // Re-use the cached admin jar so /api/public/run sees isAdminSession=true
      // (server/routes.ts:12812) and the existing !isLocalhost && !isAdminSession
      // gate at routes.ts:12816 lets the request through. The redeem call inside
      // submitOne still runs and seeds the public-session cookie alongside the
      // admin cookie — both travel on the same jar.
      const freshJar = await getCachedAdminJar();
      const submission = await submitOne(freshJar, pState.idx, pState.prompt, attemptNum, lastSession, purpose);
```

### 4.2 Poller — Change #2 (enum extension)

**Before** (`scripts/qa/_session-poller.ts:40-46`):
```ts
export type FailureMode =
  | "A_PROGRESSING_TERMINAL"
  | "B_STALE_WATCHDOG"
  | "C_TERMINAL_MISSED"
  | "D_SUBMISSION_FAILURE";
```

**After:**
```ts
export type FailureMode =
  | "A_PROGRESSING_TERMINAL"
  | "B_STALE_WATCHDOG"
  | "C_TERMINAL_MISSED"
  | "D_SUBMISSION_FAILURE"
  | "E_PRODUCTION_BLOCKED";  // anti-abuse 403/429 from /api/public/run — distinct from D
```

The JSDoc at `_session-poller.ts:8-13` gets one line added: `*   E_PRODUCTION_BLOCKED   — server returned anti-abuse 403/429 (rate-limit, ban, final warning)`

### 4.3 Harness — Change #3a (classify 403/429 in `submitOne`)

**Before** (`scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:419-424`):
```ts
    const run = await apiRequest<{ sessionId?: number }>(jar, "POST", "/api/public/run", { input: promptText, provider: "openai" });
    if (run.status !== 200 || !run.json || typeof run.json !== "object" || !("sessionId" in run.json)) {
      base.error = `run ${run.status}: ${JSON.stringify(run.json).slice(0, 240)}`;
      return { row: base, jar };
    }
```

**After:**
```ts
    const run = await apiRequest<{ sessionId?: number }>(jar, "POST", "/api/public/run", { input: promptText, provider: "openai" });
    if (run.status !== 200 || !run.json || typeof run.json !== "object" || !("sessionId" in run.json)) {
      base.error = `run ${run.status}: ${JSON.stringify(run.json).slice(0, 240)}`;
      // Anti-abuse signals from server/routes.ts:12819 / 12830 / 12833 / 12835 are
      // production-blocked, not submission failures. They MUST NOT be retried (that
      // amplifies the per-IP offense counter — see DIAGNOSIS_PACKET.md §1 Link 1/2).
      if (run.status === 403 || run.status === 429) {
        base.failureMode = "E_PRODUCTION_BLOCKED";
      }
      return { row: base, jar };
    }
```

### 4.4 Harness — Change #3b (`isRetryable`)

**Before** (`scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:571-573`):
```ts
function isRetryable(row: AttemptRow): boolean {
  return row.failureMode === "B_STALE_WATCHDOG" || row.failureMode === "D_SUBMISSION_FAILURE";
}
```

**After:**
```ts
function isRetryable(row: AttemptRow): boolean {
  // E_PRODUCTION_BLOCKED is intentionally NOT retryable: retrying issues another
  // POST against the same egress IP and walks the offense counter further down
  // the escalation ladder (server/storage.ts:2181-2196). Bail to the verdict
  // roll-up which will emit a distinct, operator-visible NO-GO label.
  return row.failureMode === "B_STALE_WATCHDOG" || row.failureMode === "D_SUBMISSION_FAILURE";
}
```
*(No code change to the function body — but the comment makes the contract explicit. The `D` vs `E` distinction is sufficient.)*

### 4.5 Harness — Change #3c (preserve classified failureMode)

**Before** (`scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:595-597`):
```ts
      if (!row.sessionId) {
        row.failureMode = "D_SUBMISSION_FAILURE";
      }
```

**After:**
```ts
      if (!row.sessionId && !row.failureMode) {
        // submitOne may have classified this row as E_PRODUCTION_BLOCKED already
        // (anti-abuse 403/429). Only fall back to D_SUBMISSION_FAILURE when
        // submitOne did NOT assign a more specific code (e.g., network error,
        // exception, redeem failure with non-403/429 status).
        row.failureMode = "D_SUBMISSION_FAILURE";
      }
```

### 4.6 Harness — Change #4 (verdict floor + production-blocked branch)

**Before** (`scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:1389-1407`):
```ts
  const successPathCount = successPathSessions.length;
  const noSuccessPath = finalRows.length > 0 && successPathCount === 0;

  const hasFailures = failures.length > 0;
  const overallPass =
    !hasFailures && unexercisedAssertions.length === 0 && !noSuccessPath;
  const partialOK =
    !hasFailures && (unexercisedAssertions.length > 0 || finalRows.length === 0) && !noSuccessPath;
  // NO-GO covers: any FAIL, or zero success-path sessions when ≥1 session was captured.
  const verdictLabel = overallPass ? "PASS" : partialOK ? "PARTIAL" : "FAIL";
  const goLabel = overallPass
    ? "GO"
    : noSuccessPath && !hasFailures
      ? "NO-GO (zero success-path sessions captured)"
      : hasFailures
        ? "NO-GO"
        : "PARTIAL (NO-GO for full sign-off)";
```

**After:**
```ts
  const successPathCount = successPathSessions.length;
  // VERDICT FLOOR: an empty finalRows on a non-empty prompt list cannot ever
  // be PARTIAL — there is literally no captured evidence to support a
  // qualified pass. This closes the residual vacuous-pass surface flagged in
  // DIAGNOSIS_PACKET.md §5 row 4 / §9 Open Question 3.
  const noSuccessPath =
    (state.prompts.length > 0 && finalRows.length === 0) ||
    (finalRows.length > 0 && successPathCount === 0);

  // PRODUCTION-BLOCKED detection: any attempt classified E_PRODUCTION_BLOCKED
  // means the verdict was not exercisable — distinct from "exercisable and
  // failed" (FAIL) and from "exercisable but unobservable" (PARTIAL).
  const productionBlockedCount = state.prompts
    .flatMap((p) => p.attempts)
    .filter((a) => a.failureMode === "E_PRODUCTION_BLOCKED").length;

  const hasFailures = failures.length > 0;
  const overallPass =
    !hasFailures && unexercisedAssertions.length === 0 && !noSuccessPath && productionBlockedCount === 0;
  const partialOK =
    !hasFailures && unexercisedAssertions.length > 0 && !noSuccessPath && productionBlockedCount === 0;
  const verdictLabel = overallPass ? "PASS" : partialOK ? "PARTIAL" : "FAIL";
  const goLabel = overallPass
    ? "GO"
    : productionBlockedCount > 0
      ? `NO-GO (production blocked: ${productionBlockedCount} attempt(s) returned anti-abuse 403/429 — verdict not exercisable)`
      : noSuccessPath && !hasFailures
        ? "NO-GO (zero success-path sessions captured)"
        : hasFailures
          ? "NO-GO"
          : "PARTIAL (NO-GO for full sign-off)";
```

Three behavioral guarantees from this change, in plain English:
1. An empty `finalRows` on a non-empty prompt set **always** yields NO-GO — never PARTIAL.
2. Any E_PRODUCTION_BLOCKED attempt **always** yields NO-GO with a distinct, machine-grep-able label string (`"production blocked"`).
3. PASS / PARTIAL paths are unchanged for any run that captures real terminal sessions.

### 4.7 Production — Change #5 (audit log only — no semantic change)

**Before** (`server/routes.ts:12810-12818`):
```ts
      const runToken = getSessionToken(req);
      const runUserSession = runToken ? await storage.getUserSessionByToken(runToken) : undefined;
      const isAdminSession = await checkIsAdmin(req);
      const clientIp = getClientIp(req);
      const isLocalhost = clientIp === "127.0.0.1" || clientIp === "::1";

      if (!isLocalhost && !isAdminSession) {
        const existingBan = await storage.getIpBan(clientIp);
        if (existingBan?.isPermanent) {
```

**After:**
```ts
      const runToken = getSessionToken(req);
      const runUserSession = runToken ? await storage.getUserSessionByToken(runToken) : undefined;
      const isAdminSession = await checkIsAdmin(req);
      const clientIp = getClientIp(req);
      const isLocalhost = clientIp === "127.0.0.1" || clientIp === "::1";

      if (!isLocalhost && !isAdminSession) {
        const existingBan = await storage.getIpBan(clientIp);
        if (existingBan?.isPermanent) {
          // …existing 403 unchanged…
        }
        // …existing count check + offense escalation unchanged…
      } else if (isAdminSession && !isLocalhost) {
        // Audit-log every admin-bypass on /api/public/run so any abuse of the
        // existing admin role bypass is operationally visible. NO semantic
        // change — control flow is identical to today (no return, no branch
        // alteration). Removable in one line for rollback.
        console.info(
          `[anti-abuse] admin bypass on /api/public/run clientIp=${clientIp} userSessionToken=${runToken ? "present" : "absent"} timestamp=${new Date().toISOString()}`
        );
      }
```

**No control flow change.** The `else if` branch only logs; it never returns, never alters `req`/`res`, never touches the session pipeline. If the audit log statement is removed, behavior is byte-identical to today.

---

## SECTION 5 — Tests to add

### 5.1 New file: `tests/unit/persona-stress-classification.test.ts`

| Test | Setup | Expected |
|------|-------|----------|
| `submitOne classifies 403 anti-abuse as E_PRODUCTION_BLOCKED` | Mock `apiRequest` to return `{status: 403, json: {message: "You've been permanently banned. Go find somewhere else to be."}}` for `/api/public/run` | Return value's `row.failureMode === "E_PRODUCTION_BLOCKED"`, `row.sessionId === null`, `row.error` contains "permanently banned" |
| `submitOne classifies 429 final-warning as E_PRODUCTION_BLOCKED` | Mock 429 body `{message: "Final warning: …"}` | Same shape; `failureMode === "E_PRODUCTION_BLOCKED"` |
| `submitOne classifies 429 too-many-requests as E_PRODUCTION_BLOCKED` | Mock 429 body `{message: "Too many requests. …"}` | Same |
| `submitOne classifies 500 as D_SUBMISSION_FAILURE (not E)` | Mock 500 with arbitrary error body | `row.failureMode` is `undefined` (assigned to D in `runOnePromptToCompletion`); `row.error` populated |
| `submitOne classifies network exception as D_SUBMISSION_FAILURE` | `apiRequest` throws `Error("ECONNRESET")` | Same |
| `submitOne preserves redeem 429 as redeem error (not E)` | Mock redeem `{status: 429, json: {message: "Too many attempts. …"}}` | `row.error` starts with `"redeem 429:"`; `row.failureMode === undefined` (downstream code resolves to D) |
| `isRetryable returns false for E_PRODUCTION_BLOCKED` | `isRetryable({failureMode: "E_PRODUCTION_BLOCKED"})` | `false` |
| `isRetryable returns true for B/D (regression)` | both modes | `true` |
| `runOnePromptToCompletion does not retry E_PRODUCTION_BLOCKED` | Stub `submitOne` to always return E-classified row | Loop exits after 1 iteration, NOT 3 |
| `runOnePromptToCompletion preserves classified failureMode` | Stub `submitOne` to return E-classified row with `sessionId=null` | After call, `row.failureMode === "E_PRODUCTION_BLOCKED"` (NOT overwritten to D) |

### 5.2 New file: `tests/unit/persona-stress-verdict-floor.test.ts`

| Test | Setup | Expected |
|------|-------|----------|
| `verdict NO-GO when finalRows empty AND prompts non-empty` | `state.prompts.length === 10`, every `attempts[].isFinalSelected === false` | `goLabel.startsWith("NO-GO")`, `verdictLabel === "FAIL"` (NOT `"PARTIAL"`) |
| `verdict NO-GO with productionBlockedCount > 0` | One attempt classified `E_PRODUCTION_BLOCKED`, no PASS, no FAIL | `goLabel.includes("production blocked")`, `goLabel.startsWith("NO-GO")` |
| `verdict NO-GO label distinct: production-blocked vs zero-success vs assertion-fail` | three setups | three distinct `goLabel` strings — assert by substring on each |
| `verdict PASS unchanged when all assertions pass and finalRows non-empty` | All A-G PASS, `finalRows.length > 0`, `productionBlockedCount === 0` | `goLabel === "GO"`, `verdictLabel === "PASS"` |
| `verdict PARTIAL still possible with UNOBSERVABLE rows + populated finalRows` | A-E pass, F has UNOBSERVABLE rows, G pass | `verdictLabel === "PARTIAL"`, `goLabel === "PARTIAL (NO-GO for full sign-off)"` |
| `verdict NO-GO supersedes PARTIAL when productionBlockedCount > 0` | Mix UNOBSERVABLE + 1× E_PRODUCTION_BLOCKED | `goLabel.includes("production blocked")` (production-block has priority) |

### 5.3 New file: `tests/unit/anti-abuse-admin-bypass.test.ts`

| Test | Setup | Expected |
|------|-------|----------|
| `non-admin request still throttles after recentCount >= 10` (regression) | Mock `storage.countRecentSessionsByIp` → 10; mock `checkIsAdmin` → `false`; mock `storage.recordIpOffense` → `{offenseCount: 1, isPermanent: false}` | Response status 429, body `{message: "Too many requests. Please wait before submitting again."}` — **proves the fix does not weaken anti-abuse for normal users** |
| `non-admin permanent ban still 403s` (regression) | Mock `storage.getIpBan` → `{isPermanent: true}`; `checkIsAdmin` → `false` | 403, body `{message: "You've been permanently banned. Go find somewhere else to be."}` |
| `admin bypass skips ban check (existing behavior)` | `checkIsAdmin` → `true`; `storage.getIpBan` → undefined; storage methods stubbed but assert NOT called | Request proceeds past the ban gate; `storage.getIpBan` may be called early but `recordIpOffense` is **never** called; `console.info` called with prefix `[anti-abuse] admin bypass on /api/public/run` |
| `admin bypass emits audit log` | `checkIsAdmin` → `true`, non-localhost IP | `console.info` called once with substring `[anti-abuse] admin bypass on /api/public/run`, includes the `clientIp` value |
| `localhost bypass does NOT emit audit log` | `clientIp === "127.0.0.1"`, `checkIsAdmin` → `false` | `console.info` NOT called with the audit prefix (preserves existing localhost behavior) |
| `audit log does not alter response shape` | admin call that would have proceeded normally | Response identical to without the log line (compare body, status, headers) |

### 5.4 Extend: `tests/unit/session-poller-failure-mode.test.ts` (or equivalent existing file — check `rg "FailureMode" tests/`)

| Test | Expected |
|------|----------|
| `FailureMode union exhaustively covers 5 values` | Exhaustive type-level check via a `satisfies Record<FailureMode, true>` helper (compile-time) |
| `B/D/E modes serialize correctly to _state.json` | Round-trip serialize/deserialize an `AttemptRow` for each mode |

### 5.5 No new integration / e2e tests proposed

The architectural choice to use the existing `isAdminSession` bypass means no new HTTP-level surface area was added — every behavior we care about is exercised by either (a) the existing handler tests (regression coverage above) or (b) the next `task-1199-prod-run` ad-hoc workflow that validates the harness end-to-end against production. **No automated production HTTP tests are proposed** because none are run today and adding them is out of scope for "smallest safe fix".

---

## SECTION 6 — Regression assertions

These are properties an implementer MUST verify post-change (manually or via CI). Numbered for traceability in code review.

**RA-1.** `git diff server/` after the change touches **only** `server/routes.ts` and **only** within lines 12810-12835 (one new `else if` block). Verified by:
```sh
git diff --stat origin/main -- server/ | grep -v 'routes.ts'   # must produce no output
git diff origin/main -- server/routes.ts | wc -l               # ≤ 12 lines added, 0 removed
```

**RA-2.** `git diff` touches **zero** files under `server/lib/runtime/`, `server/lib/output/`, `shared/`, `prompts/`, or any fixture directory. Verified by:
```sh
git diff --name-only origin/main | grep -E '^(server/lib/(runtime|output)/|shared/|prompts/|fixtures/)' | wc -l
# expected: 0
```

**RA-3.** No new `process.env.*` reads anywhere in the diff. Verified by:
```sh
git diff origin/main | grep '+' | grep 'process\.env\.' | wc -l
# expected: 0
```

**RA-4.** `npm run check` (typecheck workflow) passes. Both the new `E_PRODUCTION_BLOCKED` enum value and the new harness branches must be exhaustively typed.

**RA-5.** All existing test workflows pass without modification: `test`, `test:contracts`, `test:dom`, `test:unit`, `verify-migrations`, `verify-pipeline`. (No existing test should need to be deleted or weakened.)

**RA-6.** `bench-capture` workflow output is byte-identical to a baseline run captured before the change (the changes do not touch any code path that bench-capture exercises). Verified by:
```sh
diff -r benchmarks/baseline benchmarks/baseline.before-fix-1199
# expected: no differences
```

**RA-7.** Production handler at `server/routes.ts:12819-12838` is **unchanged in body**. The only addition is the `else if` log block at 12816 — assertable by `git blame` on the 12819-12838 range still showing pre-change SHAs.

**RA-8.** Truth-integrity gate / publication contract / canonical envelope are demonstrably untouched. Verified by:
```sh
git diff --name-only origin/main | xargs -I {} grep -l 'truthIntegrity\|publicationState\|canonicalEnvelope\|extractProtocolAnswer' {} 2>/dev/null
# expected: no output
```

**RA-9.** A re-run of `LIVE_BASE_URL=https://urbanwolfprotocol.com BENCH_INVITE_CODE=BETA35 npx tsx scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` produces:
- ≥ 1 `finalRows` row with `sessionId !== null` (proves the harness now reaches the production runtime)
- `productionBlockedCount === 0` in the new verdict block (proves the admin bypass is active)
- A new `_state.json` whose attempts have `failureMode` populated for any non-success row, with `D_SUBMISSION_FAILURE` and `E_PRODUCTION_BLOCKED` as distinct values where applicable
- An `audit-log` line in production logs of the form `[anti-abuse] admin bypass on /api/public/run clientIp=…` for every prompt submission

**RA-10.** A regression run with `__cachedAdminJar` deliberately broken (e.g., env var stub) reproduces the OLD failure mode but with the NEW classification: the verdict label becomes `NO-GO (production blocked: N attempt(s) returned anti-abuse 403/429 …)` instead of the prior `PARTIAL (NO-GO for full sign-off)`. This proves Link 2 + Link 3 hardening are independently active.

---

## SECTION 7 — Rollback plan

The fix is partitioned into two independently-revertible commits so any subset can be rolled back without the others.

### Commit A — harness only (low blast radius)

* Files: `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts`, `scripts/qa/_session-poller.ts`, three test files.
* Rollback: `git revert <commit-A>`. **Production runtime is unaffected** because Commit A touches no `server/`, `shared/`, or fixture files. Reverting reproduces the original null-jar-per-attempt behavior; the recurring failure chain returns. No cleanup of database state is required (no schema, no migration, no env var).
* Trigger conditions for rollback: post-change typecheck or test failure attributable to harness changes; harness produces a verdict shape that breaks downstream report consumers.

### Commit B — production audit log only (zero blast radius)

* File: `server/routes.ts` (one `else if` block, ~6 lines).
* Rollback: `git revert <commit-B>`. **Behavioral change:** none — the line was log-only. Removing it stops the `[anti-abuse] admin bypass …` log entries; no request flow changes.
* Trigger conditions for rollback: log-line noise in production logs (extremely unlikely — admin requests on `/api/public/run` are rare); a future log-format standardization that requires re-doing this line.

### Combined rollback

* Both commits can be reverted in either order. There are no inter-commit dependencies.
* `npm run check` and the seven other validation workflows (`test`, `test:contracts`, `test:dom`, `test:unit`, `verify-migrations`, `verify-pipeline`, `bench-capture`) must pass on each rolled-back state — so a partial revert is recoverable.

### Operational pause without rollback

The Phase-2 follow-up (sanctioned validation lane with signed bypass header / IP allowlist / dedicated test-invite class — captured in T005 of the prior session plan) is **explicitly out of scope** for this fix. If concerns about the existing admin-bypass surface emerge before that follow-up lands, the operational mitigation is **revoke the harness operator's admin role** (existing user-management surface, not part of this plan) — which closes the bypass without any code change.

---

## SECTION 8 — Why this does not create a downstream failure

This section maps each fix-plan element to the constraint set the user specified. Each line is a positive proof, not a "we'll be careful".

| User constraint | How this plan complies |
|-----------------|------------------------|
| "Do not weaken production anti-abuse for normal users" | Production change is ONE log statement inside an `else if (isAdminSession && !isLocalhost)` branch (Section 4.7). The non-admin code path (`!isLocalhost && !isAdminSession`) is character-for-character unchanged. **RA-7** asserts this. The new audit log fires only when the existing admin bypass would have fired anyway — the bypass behavior pre-existed at routes.ts:12812-12816 and is left intact. Tests in 5.3 (`non-admin request still throttles after recentCount >= 10`, `non-admin permanent ban still 403s`) verify regression. |
| "Do not bypass truth-integrity gate" | `isAdminSession` already short-circuits ONLY the per-IP ban gate at routes.ts:12816. Every downstream code path — input validation (12839+), atomic-bypass classifier, governor invocation, route classification, session creation, phase scheduler, truth-integrity scoring, publication-state assignment, canonical envelope construction — runs identically for admin and non-admin requests. Verified by **RA-8** grep over the diff. |
| "Do not bypass publication contracts" | Same as above — publication state is computed downstream of the ban gate; the bypass does not change it. The harness's verdict roll-up still consumes `publication_state ∈ {published, advisory, certified}` as the success-path signal (harness:1385) and `{withheld, failed}` as the withhold signal (existing constant). No change to the publication contract is in this plan. |
| "Do not alter canonical envelope behavior" | No file under `server/lib/output/` or `shared/protocol-answer.{js,ts}` is in the diff (Section 3 forbidden-files list; **RA-2** asserts). The harness consumes the canonical extractor at harness:69-72 unchanged. |
| "Do not change prompts, schema, or production runtime semantics" | No file under `prompts/`, `fixtures/`, or `shared/schema.ts` is in the diff (**RA-2**). No new env vars (**RA-3**). No DB migration (**RA-6** confirms `bench-capture` baseline unchanged). |
| "Validation lane must be off by default" | There is no new validation lane. The plan re-uses the existing `isAdminSession` bypass which is already off-by-default (requires admin authentication, which 99.99%+ of production traffic does not have). |
| "Validation lane must be audit-logged" | Section 4.7 adds `console.info("[anti-abuse] admin bypass on /api/public/run clientIp=… …")` for every admin-bypassed call. Verified by Section 5.3 test `admin bypass emits audit log`. |
| "Validation lane must be revocable" | Revocable in two independent ways: (a) revert Commit A (harness reverts to fresh-jar behavior — admin cookie no longer travels); (b) revoke the harness operator's admin role via existing user-management — closes the bypass without any code change. Section 7 documents both. |
| "Validation lane must be narrowly scoped" | Scope is exactly `/api/public/run` and exactly `isAdminSession === true`. The duplicate `/api/public/run-comparison` block at routes.ts:14351 is intentionally untouched (out of scope for the harness). The rate-limit on `/api/public/invite/redeem` (routes.ts:10146-10162) is also untouched — admin role does not bypass redeem throttling, so the harness's redeem load is still subject to the 30/60s and 10/15min limits (mitigation: admin-jar reuse means redeem is called less often per attempt, not more). |
| "Harness must classify production-block / app-failure / harness-failure / missing-evidence separately" | Section 4.3-4.5 add `E_PRODUCTION_BLOCKED` and route 403/429 to it; `D_SUBMISSION_FAILURE` continues to cover network errors and 500s; `B_STALE_WATCHDOG` continues to cover heartbeat stalls; `INDETERMINATE` / `UNOBSERVABLE` quad-states continue to cover missing evidence. Section 5.1 tests verify each path. |
| "No null/empty/vacuous PASS behavior anywhere" | Section 4.6 tightens `noSuccessPath` so an empty `finalRows` always implies NO-GO (closes Open Question 3 from the diagnosis packet). evalG already gates on `runA.sessionId && runB.sessionId` (T004 ERRATA — preserved). evaluatePerPromptAssertions already returns `[]` for null-session rows (preserved). The new `productionBlockedCount` branch ensures even a fully-blocked run cannot resolve to PASS or PARTIAL. Section 5.2 tests cover all three paths. |

**Why this is the smallest fix.** The diagnosis packet shows the production code already has the correct bypass for admin-authenticated traffic (routes.ts:12812-12816). The reason the harness hit the gate is that it never sent admin credentials on the gated call. The minimal fix is therefore harness-side. The single-line production audit-log addition is the smallest possible enforcement of the user's "audit-logged" constraint. Any additional production change (signed-bypass header, dedicated invite class, IP allowlist) is a Phase-2 enhancement — not a precondition for breaking the failure chain — and is intentionally NOT in this plan to honor "smallest safe fix".

**Why no downstream failure is introduced.**
* The harness change is internal to an out-of-band script that does not run in any production code path or CI workflow. Reverting is `git revert` — no migration, no state cleanup.
* The production change is observability-only. By construction (`else if`, single `console.info`), it cannot alter response status, body, headers, or latency in any measurable way.
* The new failure-mode taxonomy (`E_PRODUCTION_BLOCKED`) is additive to a TypeScript union type; existing exhaustive `===` comparisons (`isRetryable`, the `if (!row.sessionId)` branch) are all read-and-correct after the change. No existing call site needs to change to handle the new value.
* The new verdict floor (`noSuccessPath` includes the `finalRows.length === 0 && state.prompts.length > 0` case) is strictly **more conservative** than today — it can only convert a PASS/PARTIAL into a NO-GO, never the reverse. Any consumer of the verdict label that treats PARTIAL/NO-GO equivalently is unaffected.

---

**End of fix plan.** All claims are evidence-tied to `DIAGNOSIS_PACKET.md` (same directory) and to the captured artifacts under `exports/persona-stress-postfix-validation-production-2026-04-30T01-20-00Z/`. No implementation has been performed; this plan is ready for hand-off to a Build-mode task.
