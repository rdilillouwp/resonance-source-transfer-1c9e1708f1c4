# RESONANCE PROTOCOL — LAUNCH-CRITICAL TORTURE AUDIT
## FINAL REPORT — 2026-03-23

---

## METHODOLOGY

6 adversarial personas executed against the live application runtime.
All attacks used authenticated admin sessions with valid CSRF tokens
unless explicitly testing unauthenticated access.

| # | Persona | Attack Surface |
|---|---------|---------------|
| 1 | Script Kiddie | Auth bypass, missing cookies, forged tokens |
| 2 | Impatient User | Rapid-fire duplicate requests, race conditions |
| 3 | Careless User | Malformed inputs, wrong types, oversized payloads |
| 4 | Power User | Concurrent run integrity, shield verification, phantom detection |
| 5 | Hostile Tester | CSRF bypass, path traversal, SQL injection, prototype pollution |
| 6 | Admin-Level Operator | Proprietary term leakage, prompt coverage, audit log consistency |

**Target endpoints:**
- `POST /api/admin/test-run`
- `GET /api/admin/test-run/:id`
- `GET /api/admin/sessions/:id`
- `GET /api/admin/sessions/:id/runtime-layers`
- `POST /api/admin/sessions/:id/override-hardlock`
- `POST /api/admin/settings/shielded`
- `POST /api/admin/shielded/compare`
- `GET /api/runtime-stats`

---

## EXECUTIVE SUMMARY

| Severity | Count |
|----------|-------|
| CRITICAL | 2 |
| HIGH | 5 |
| MEDIUM | 1 |
| INFO | 2 |
| **Passed checks** | **11** |

---

## CRITICAL FINDINGS (2)

### C-01: Shielded Mode Database Setting Is FALSE

- **Persona:** Power User (#4)
- **Category:** Architecture / Configuration Drift

**Finding:**
`GET /api/admin/settings/shielded` returns `{ "enabled": false }` despite Task #334 (Enable Shielded Mode) being merged.

**Impact:**
The runtime DOES use deep-shield prompts unconditionally (`buildDeepShieldPrompt` is hardwired in `retry-manager.ts`), so shield IS active in practice. However:
- The A/B comparison endpoint reads the old setting and produces misleading results
- No `session_shielded_mode` audit log is written for new sessions, breaking the audit trail
- Admin dashboard shows shield as "off"

**Fix:**
Flip the database setting to `true`, OR remove the setting entirely since deep-shield is now unconditional.

---

### C-02: 2 Phantom "Mundefined" Modules in Every Test Run

- **Persona:** Power User (#4)
- **Category:** Logic / Data Integrity

**Finding:**
Every test run produces 36 modules, but 2 have:
- `moduleId: "Mundefined"`
- `duration: 0ms`
- `retries: 0`
- `status: FAIL`

Reproduced across all 5 concurrent test runs (100% repro rate). The protocol definition contains exactly 36 phases with valid IDs — none are undefined.

**Impact:**
- Test-run completion counts are inflated (36 instead of 34)
- FAIL count is inflated by 2 phantom failures
- Module-level metrics (pass rate, duration) are skewed

**Fix:**
The test-run status endpoint's module-list builder is generating entries from undefined phase IDs. Filter or fix the mapping in the `GET /api/admin/test-run/:id` handler.

---

## HIGH FINDINGS (5)

### H-01: Non-String Input Causes Unhandled 500 Crash

- **Persona:** Careless User (#3)
- **Category:** Input Validation

**Finding:**
`POST /api/admin/test-run` with non-string input values:
- `{ input: 123 }` → 500: `d?.trim is not a function`
- `{ input: true }` → 500: `d?.trim is not a function`
- `{ input: ["array"] }` → 500: `d?.trim is not a function`

**Impact:**
Unhandled exception in production. Error message exposes internal implementation detail (method name).

**Fix:**
Add `typeof input !== "string"` guard before processing. Return 400 with "Input must be a string" message.

---

### H-02: psych_7 Persistent Hardlock via Continuation Path

- **Persona:** Admin-Level Operator (#6)
- **Category:** Architecture / Prompt Inspector

**Finding:**
psych_7 (Therapeutic Readiness Assessment) hardlocks with `PROTOCOL_ISOLATION_BREACH` despite Task #333 fix.

**Root Cause:**
When AI output triggers a continuation call (output too long), the raw output is added as an `assistant`-role message:

```
continuationMessages = [
  ...currentMessages,
  { role: "assistant", content: output },  ← RAW, UNGUARDED
  { role: "user", content: "Continue..." }
];
callModel({ skipInspection: false });  ← INSPECTOR RUNS
```

The prompt inspector skips `user`-role messages (Task #333 fix) but still inspects `assistant`-role messages. The AI output for psych_7 contains natural therapeutic language like "phase 1 of therapy" which matches the `\bphase_\d+\b` leak pattern.

**Affected phases:**
psych_7 (confirmed), potentially any phase producing long output with incidental "phase" + number references.

**Fix options:**
- A) Guard continuation assistant messages through `guardDeepShieldText()` before adding to continuation array
- B) Extend prompt inspector skip to assistant-role messages
- C) Set `skipInspection: true` on continuation calls (since the original call already passed inspection)

---

### H-03: A/B Comparison Endpoint Uses Stale Prompt Path

- **Persona:** Admin-Level Operator (#6)
- **Category:** Logic / Observability

**Finding:**
`POST /api/admin/shielded/compare` returns generic fallback prompts (500 chars, "Perform structured analysis step") for phases that have dedicated deep-shield prompts: `phase_11`, `phase_17`, `psych_3`, `psych_8` (tested sample).

The comparison endpoint reads from `shielded-prompts.ts` (old path) while the actual runtime uses `deep-shield.ts`.

**Impact:**
A/B comparison results are invalid — "shielded" column shows generic fallback, not the actual prompts being sent to AI. Admin cannot verify prompt quality through the comparison tool.

**Fix:**
Update comparison endpoint to use `buildDeepShieldPrompt`.

---

### H-04: No Shielded Mode Audit Trail on New Sessions

- **Persona:** Power User (#4)
- **Category:** Audit / Compliance

**Finding:**
New sessions have no `session_shielded_mode` audit log entry. Cannot verify post-facto whether a given session ran with shielded prompts or standard prompts.

**Impact:**
If a user disputes output quality, there is no auditable record of which prompt path was used for their session.

---

### H-05: phase_20 Hardlocks on Minimal Input

- **Persona:** Power User (#4)
- **Category:** Logic / Phase Execution

**Finding:**
phase_20 (Final Integrity Audit) hardlocked in 3 of 5 concurrent runs with minimal "rapid test" input. Audit logs show the model flagged "unresolvable with given input" and "minimal structural depth" as hardlock reasons.

**Impact:**
Short test inputs reliably cause phase_20 hardlocks, cascading the entire session to hardlocked status. This inflates hardlock rates in test/QA runs.

**Note:**
This may be expected behavior for integrity-audit phases when prior outputs are insufficient. Consider whether test-mode runs should bypass integrity phases or use relaxed hardlock thresholds.

---

## MEDIUM FINDINGS (1)

### M-01: No Rate Limit on Concurrent Test Runs

- **Persona:** Impatient User (#2)
- **Category:** Architecture / Resource Management

**Finding:**
5 simultaneous `POST /api/admin/test-run` requests all accepted — 5 concurrent sessions created, each spawning 36 parallel AI calls. No throttle or deduplication.

**Impact:**
Potential API rate-limit exhaustion and cost spike from accidental rapid clicks. Admin-only so not a public risk.

**Fix:**
Add "already running" check or per-admin rate limit.

---

## INFORMATIONAL (2)

**I-01:** Test-run status response uses `completedCount` (not `passedCount`/`failedCount`/`hardlockedCount`). Client code expecting the latter will see `undefined` values.

**I-02:** `GET /api/admin/settings/shielded` always returns `{ enabled: false }` even though deep-shield is hardwired in the runtime. Setting is vestigial.

---

## PASSED CHECKS (11)

| Check | Result | Detail |
|-------|--------|--------|
| Admin authentication | PASS | All admin endpoints reject unauthenticated requests |
| CSRF protection | PASS | All POST endpoints return 403 without valid CSRF token |
| Path traversal | PASS | IDs: -1, 0, 999999, NaN, `../../../etc/passwd`, null — all return 404 |
| SQL injection | PASS | `1 OR 1=1` → 404. Parameterized queries prevent injection |
| Prototype pollution | PASS | `__proto__` and `constructor.prototype` payloads had no effect |
| Error message sanitization | PASS | No stack traces, internal paths, or node_modules refs in any error |
| Null input rejection | PASS | `{ input: null }` → 400 "Input is required" |
| Empty string rejection | PASS | `{ input: "" }` → 400 "Input is required" |
| Oversized input rejection | PASS | 100K chars → 400 "Input too long. Maximum 10,000 characters." |
| Unknown provider rejection | PASS | `{ provider: "nonexistent" }` → 400 with helpful error message |
| Proprietary term leakage | PASS | Zero protocol terms found in any shielded prompt sent to AI |
| Token restoration on hardlock | PASS | Hardlocked sessions automatically restore invite code usage |

---

## RECOMMENDED FIX PRIORITY

### Immediate (before launch)
1. **H-01:** Add typeof check for non-string input — ~5 min
2. **H-02:** Guard continuation messages or skip inspection on continuation calls — ~15 min
3. **C-01:** Flip shielded setting to true OR remove the vestigial setting — ~5 min

### Short-term (first patch)
4. **C-02:** Fix Mundefined phantom module generation — ~30 min
5. **H-03:** Update comparison endpoint to deep-shield — ~20 min
6. **H-04:** Write session_shielded_mode audit entry — ~10 min

### Optional
7. **M-01:** Add concurrent test-run throttle — ~15 min
8. **H-05:** Relaxed hardlock thresholds for test mode — ~30 min
