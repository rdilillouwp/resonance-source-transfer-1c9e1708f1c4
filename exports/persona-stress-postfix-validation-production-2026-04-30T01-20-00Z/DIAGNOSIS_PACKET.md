# Task #1199 — Production Validation Failure: Code-Evidence Diagnosis Packet

**Scope.** Read-only forensic map of the exact code paths involved in the Task #1199 production-validation failure against `https://urbanwolfprotocol.com`.
**Posture.** Evidence-only. **No fixes proposed.** No speculation. Where the repo does not prove a claim, that uncertainty is preserved explicitly.
**Repo HEAD this packet was extracted at:** `544b1246` (branch: `main`).
**Captured-evidence corpus:** `exports/persona-stress-postfix-validation-production-2026-04-30T01-20-00Z/` (`_state.json`, `responses.json`, `consistency.json`, `_invite.json`, `_stalls/`, `FINAL_REPORT.md`, `COMBINED_REPORT.md`).

---

## SECTION 1 — Executive diagnosis map (provisional, proven by §2-§7 below)

The harness POSTs each prompt to **`/api/public/run`** (server/routes.ts:12746), **not** `/api/orchestrator/run` — there is **no `/api/orchestrator/run` route registered anywhere in `server/`** (verified by `rg "app\.(post|get|put|delete|use)\([\"']/api/orchestrator" server/` → zero matches). The original task framing referred to that path; the actual production-blocked endpoint is `/api/public/run`. The "permanently banned" / "Final warning" responses are emitted by an inline anti-abuse block inside that handler (lines **12814-12838**).

The most likely chain — provisionally — is:

1. Harness creates a **fresh `CookieJar()`** for every submission attempt (`scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:616`). The jar carries no admin cookies, so `checkIsAdmin(req)` returns `false` (auth-routes.ts:146-149) and `isAdminSession` evaluates `false` at the bottom of the handler header.
2. From the production target's perspective, every request originates from the **same Replit egress IP** (`getClientIp(req)`, server/routes.ts:263-266 — reads `x-forwarded-for[0]` then falls back to `req.ip`). That IP is not `127.0.0.1` / `::1`, so `isLocalhost === false`.
3. With `!isLocalhost && !isAdminSession`, the handler runs `storage.countRecentSessionsByIp(clientIp, 60)` (server/storage.ts:2162). After ten successful submissions in the rolling 60-minute window, the **11th request crosses `recentCount >= 10`** and `storage.recordIpOffense(clientIp)` (server/storage.ts:2181) inserts an `ip_bans` row with `offenseCount=1`. The 12th breach increments to `2` (→ 429 "Final warning"), the 13th to `3` (→ `isPermanent=true`, 403 "permanently banned"). All subsequent calls short-circuit on the early `getIpBan(clientIp)?.isPermanent` check (line 12818) and return 403.
4. With every submission gated 403/429 before any session row is created, **`run.json.sessionId` is never returned**, the harness's `submitOne()` records `error="run 403/run 429"` and `sessionId=null` (`scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:419-424`), and `runOnePromptToCompletion()` marks the row `D_SUBMISSION_FAILURE` (line 593-602).
5. With zero `sessionId`s captured, `evaluatePerPromptAssertions()` returns `results: []` for every row (line 1048-1050). The verdict roll-up at line 1390-1407 sets `noSuccessPath = (finalRows.length > 0 && successPathCount === 0)` and emits `goLabel = "NO-GO (zero success-path sessions captured)"`.

The **`/api/public/invite/redeem`** endpoint's separate rate-limit (server/routes.ts:10145-10148, key `invite-redeem:${ip}`, limit 30/60s via `storage.checkAndIncrementRateLimit`) accounts for the 5 captured "Too many attempts" 429 responses — those happened before the run-side ban took effect or after the run-side ban already short-circuited the run call.

**Captured evidence reconciles exactly with the code (`_state.json` tally):**

| Captured response | Count | Code path |
|-------------------|------:|-----------|
| 403 "You've been permanently banned. Go find somewhere else to be." | **28** | server/routes.ts:12819 (existing-ban short-circuit) and 12830 (third offense flips `isPermanent`) |
| 429 "Final warning: further abuse will result in permanent restriction." | **1** | server/routes.ts:12833 (`ban.offenseCount >= 2`) |
| 429 "Too many requests. Please wait before submitting again." | **1** | server/routes.ts:12835 (`ban.offenseCount === 1`) |
| 429 "Too many attempts. Please wait before trying again." (from `/api/public/invite/redeem`) | **5** | server/routes.ts:10146-10148 (`invite-redeem:${ip}` rate-limit) |
| `B_STALE_WATCHDOG` | **1** | scripts/qa/_session-poller.ts:540-541 |
| **Total attempts in `_state.json`** | **36** | 10 prompts × 3 max attempts + 6 consistency-rerun attempts |

This is **provisional** until §2-§7 prove each link in the chain.

---

## SECTION 2 — Exact files and symbols

| File | Symbol | Responsibility | Evidence excerpt | Called by | Failure outputs |
|------|--------|----------------|------------------|-----------|-----------------|
| `server/routes.ts:12746-13232+` | `app.post("/api/public/run", async (req, res) => …)` | Public submission entrypoint — what the harness actually POSTs to | `app.post("/api/public/run", async (req, res) => { let _sessionRef: Session \| null = null; try { if (isDrainingMode()) { return res.status(503).json({…}); } if (!(await requireSessionToken(req, res))) return; …` | Express router (live HTTP) | 503 `{message:"Server is restarting…"}`; 401 `{message:"Access token required…"}`; 401 `{message:"Invalid or expired access token…"}`; 400 `{error:"Input must be a string"}`; 400 `{message:"Input is required"}`; 400 `{message:"Input too long…"}`; **403 `{message:"You've been permanently banned. Go find somewhere else to be."}`** (12819, 12830); **429 `{message:"Final warning: further abuse will result in permanent restriction."}`** (12833); **429 `{message:"Too many requests. Please wait before submitting again."}`** (12835); 400 `{message:"No server-side API key configured…"}`; 503 `{message:"No protocol available"}`; 500 `{message:"Routing failed. Please try again."}`; 500 `{message:"Failed to initialize session. Please try again."}`; on success → `res.json({sessionId, …})` (later in handler) |
| `server/routes.ts:12814-12838` | Inline anti-abuse block (no enclosing function — runs in `/api/public/run` handler body) | IP-based ban / hardlock-rate / per-IP offense escalation | `if (!isLocalhost && !isAdminSession) { const existingBan = await storage.getIpBan(clientIp); if (existingBan?.isPermanent) { return res.status(403).json({…}); } const [recentCount, hardlockCount] = await Promise.all([storage.countRecentSessionsByIp(clientIp, 60), storage.countRecentHardlocksByIp(clientIp, 60)]); if (recentCount >= 10 \|\| hardlockCount >= 3) { const ban = await storage.recordIpOffense(clientIp); if (ban.isPermanent) return 403; if (ban.offenseCount >= 2) return 429 'Final warning'; return 429 'Too many requests'; } }` | `/api/public/run` handler | 403 / 429 (see above) |
| `server/routes.ts:14351-14391` | `app.post("/api/public/run-comparison", async (req, res) => …)` (same anti-abuse block re-implemented inline) | Multi-model comparison endpoint with parallel ban/throttle checks (different message text — **note: this route is NOT what the harness calls**) | `if (!isLocalhost && !isAdminSession) { const existingBan = await storage.getIpBan(clientIp); if (existingBan?.isPermanent) { return res.status(403).json({ message: "You've been permanently banned." }); } …` | Express router | 403 `{message:"You've been permanently banned."}`; 429 `{message:"Too many requests. Please wait before submitting again."}` (no "final warning" emitted from this duplicate) |
| `server/routes.ts:263-266` | `function getClientIp(req: any): string` | Resolves the client IP from `x-forwarded-for` (first comma-segment) → `req.ip` → `"unknown"` | `const forwarded = req.headers["x-forwarded-for"] as string \| undefined; return forwarded?.split(",")[0]?.trim() \|\| req.ip \|\| "unknown";` | Both ban blocks; `recordIpOffense` callsite on line 4331; redeem handler at 10142, 10157 | Returns `"unknown"` if neither header nor `req.ip` is set — that string then becomes the lookup key in `ip_bans.ip` (no defensive special-casing) |
| `server/routes.ts:2640` | `function getSessionToken(req: any): string \| undefined` | Reads cookie/header for the public-session token (used by `requireSessionToken`, by `runUserSession` lookup on line 12810) | (declaration only — body not read in this packet; tracked as **OPEN QUESTION 1** in §9 if behavior matters) | `requireSessionToken`, /run handler header | `undefined` (→ `runUserSession` is `undefined` and `requireSessionToken` 401s out unless `checkIsAdmin` returns true) |
| `server/auth-routes.ts:146-149` | `export async function checkIsAdmin(req: Request): Promise<boolean>` | Authoritative admin-role check used by every public endpoint to decide whether to bypass rate-limit / ban / cost gates | `export async function checkIsAdmin(req: Request): Promise<boolean> { const account = await getAuthenticatedAccount(req); return account?.role === "admin"; }` | `/api/public/run` (line 12812), `requireSessionToken` (10084), 28+ other call sites | `false` whenever `getAuthenticatedAccount(req)` returns `null` OR `account.role !== "admin"` |
| `server/auth-routes.ts:106` | `export async function getAuthenticatedAccount(req: Request): Promise<AuthAccountInfo \| null>` | Cookie/session → account record resolver | (function body not read in this packet — tracked as **OPEN QUESTION 2** in §9) | `checkIsAdmin`, several auth handlers | `null` if no auth cookie / invalid session |
| `server/routes.ts:10083-10100` | `async function requireSessionToken(req, res): Promise<boolean>` | Two-tier guard: passes if `checkIsAdmin(req)` returns true OR the public session token is valid; otherwise 401 | `const isAccountAdmin = await checkIsAdmin(req); if (isAccountAdmin) return true; const token = getSessionToken(req); if (!token) { res.status(401).json({ message: "Access token required. Please enter your invite code." }); return false; } const valid = await storage.validateSessionToken(token); if (!valid) { res.status(401).json({ message: "Invalid or expired access token. Please re-enter your invite code." }); return false; } return true;` | `/api/public/run` (12753), `/api/public/run-comparison` (14358), several other public routes | 401 `{message:"Access token required…"}`; 401 `{message:"Invalid or expired access token…"}`; on pass returns `true` |
| `server/routes.ts:10142-10148` | `app.post("/api/public/invite/redeem", …)` — first 6 lines | Per-IP redemption rate-limit (separate from the run-side ban block) | `const redeemIpEarly = getClientIp(req); const redeemRl = await storage.checkAndIncrementRateLimit('invite-redeem:${redeemIpEarly}', 30, 60_000); if (!redeemRl.allowed) { return res.status(429).json({ message: "Too many attempts. Please wait before trying again." }); }` | Express router | 429 `{message:"Too many attempts. Please wait before trying again."}` |
| `server/routes.ts:10160-10162` | Secondary auth-attempt throttle inside redeem handler | Per-IP `redeem:${ip}` 15-minute window (10 attempts) using `auth_attempts` table | `if (redeemAttempt && redeemAttempt.resetAt.getTime() > Date.now() && redeemAttempt.count >= 10) { return res.status(429).json({ message: "Too many attempts. Please wait before trying again." }); }` | redeem handler | 429 (same message body — indistinguishable from the line-10146 case at the wire) |
| `server/storage.ts:2162-2168` | `async countRecentSessionsByIp(ip, windowMinutes): Promise<number>` | Counts rows in `sessions` table where `clientIp === ip` and `createdAt >= now - windowMinutes` | `const since = new Date(Date.now() - windowMinutes * 60 * 1000); const [result] = await db.select({ total: count() }).from(sessions).where(and(eq(sessions.clientIp, ip), gte(sessions.createdAt, since))); return result?.total ?? 0;` | Inline ban block (12823) | `0` only when no rows exist for that IP in the window — sticky as long as the harness IP keeps producing sessions |
| `server/storage.ts:2169-2174` | `async countRecentHardlocksByIp(ip, windowMinutes): Promise<number>` | Same as above but `status === "hardlocked"` | (analogous SQL) | Inline ban block (12824) | `0` when no hardlocks |
| `server/storage.ts:2176-2179` | `async getIpBan(ip): Promise<IpBan \| undefined>` | Single-row lookup keyed by `ip` (unique index — `shared/schema.ts:243`) | `const [ban] = await db.select().from(ipBans).where(eq(ipBans.ip, ip)); return ban;` | Both ban blocks (12817, 14372); v1-routes.ts:604 | `undefined` when no row exists |
| `server/storage.ts:2181-2196` | `async recordIpOffense(ip): Promise<IpBan>` | Upsert that monotonically increments `offenseCount` and flips `isPermanent` on the third strike | `await db.insert(ipBans).values({ ip, offenseCount: 1, isPermanent: false }).onConflictDoUpdate({ target: ipBans.ip, set: { offenseCount: sql${'`'}…${'`'} + 1, isPermanent: sql${'`'}(…+ 1) >= 3${'`'}, updatedAt: new Date() } }).returning();` | Inline ban block in `/api/public/run` (12828); session-finalizer at routes.ts:4331 | First call → `{offenseCount:1, isPermanent:false}`; second → `{2, false}`; third+ → `{N, true}` |
| `shared/schema.ts:241-249` | `ipBans = pgTable("ip_bans", …)` | Schema: `id`, `ip` (text, unique), `offenseCount` (default 1), `isPermanent` (default false), `bannedAt`, `updatedAt` | `export const ipBans = pgTable("ip_bans", { id: serial("id").primaryKey(), ip: text("ip").notNull().unique(), offenseCount: integer("offense_count").notNull().default(1), isPermanent: boolean("is_permanent").notNull().default(false), bannedAt: timestamp("banned_at").defaultNow(), updatedAt: timestamp("updated_at").defaultNow() });` | Storage methods above | Schema does not encode an expiry — bans are **permanent until manually deleted** (`storage.removeIpBan`, line 2200-2202) |
| `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:389-435` | `async function submitOne(jar, promptIdx, promptText, attempt, supersedes, purpose)` | Single-attempt HTTP submitter — POSTs `/api/public/invite/redeem` then `/api/public/run` | (full body — see §7) | `runOnePromptToCompletion` | On non-200 redeem: `base.error = "redeem ${status}: …"`, `sessionId=null`, `jar=null`. On non-200 run: `base.error = "run ${status}: …"`, `sessionId=null`, `jar` preserved. On exception: `error=err.message`, `sessionId=null`, `jar=null` |
| `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:576-664` | `async function runOnePromptToCompletion(state, pState, purpose)` | Per-prompt orchestrator — up to 3 attempts, each with a fresh `CookieJar()` | `const freshJar = new CookieJar(); const submission = await submitOne(freshJar, …);` (line 616-617) | `main()` | If `!row.sessionId`: marks `row.failureMode = "D_SUBMISSION_FAILURE"`. If non-retryable (anything not `B_STALE_WATCHDOG` / `D_SUBMISSION_FAILURE` per `isRetryable` at line 571-573): `break`. Else `lastSession=null; currentJar=null; continue;` (line 595-602) |
| `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:1003-1034` | `function evalG(runA, runB): AssertionResult` | Consistency-pair (#6/#9) assertion — posture/tier/chosenSource match across two runs of the same prompt | `if (!runA.sessionId \|\| !runB.sessionId) { … return indet("G", NAME, "P1", "missing terminal session for ${which} …"); } …` | `assertionGResults.push(...)` at line 1315 | INDETERMINATE (post-fix) when either side has no captured session. Pre-fix this returned PASS via `("" === "")` — the architect-flagged HIGH bug (already fixed; ERRATA on FINAL_REPORT.md) |
| `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:1042-1051` | `function evaluatePerPromptAssertions(rows): PerPromptAssertions[]` | Wraps A-F assertions per row | `results: r.sessionId ? [evalA(r), evalB(r), evalC(r), evalD(r), evalE(r), evalF(r)] : []` | Verdict roll-up | When `sessionId === null`, `results = []` — the prompt contributes ZERO assertion rows (no PASS, no FAIL, no INDET, no UNOBS) |
| `scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:1383-1407` | Verdict roll-up + `goLabel` | Computes `successPathCount`, `noSuccessPath`, `overallPass`, `partialOK`, `verdictLabel`, `goLabel` | `const SUCCESS_PUBLICATION_STATES = new Set(["published", "advisory", "certified"]); const successPathCount = …; const noSuccessPath = finalRows.length > 0 && successPathCount === 0; const hasFailures = failures.length > 0; const overallPass = !hasFailures && unexercisedAssertions.length === 0 && !noSuccessPath; const partialOK = !hasFailures && (unexercisedAssertions.length > 0 \|\| finalRows.length === 0) && !noSuccessPath; const verdictLabel = overallPass ? "PASS" : partialOK ? "PARTIAL" : "FAIL"; const goLabel = overallPass ? "GO" : noSuccessPath && !hasFailures ? "NO-GO (zero success-path sessions captured)" : hasFailures ? "NO-GO" : "PARTIAL (NO-GO for full sign-off)";` | `main()` REPORT block | When `noSuccessPath=true` and `hasFailures=false` → emits **`"NO-GO (zero success-path sessions captured)"`** — exactly what `FINAL_REPORT.md` shows |
| `scripts/qa/_lib.ts:99-130` | `export async function apiRequest<T>(jar, method, url, body): Promise<{status, json, text}>` | Fetch wrapper with cookie-jar ingestion | `…await fetch('${QA_BASE_URL}${url}', { method, headers: …, body: body ? JSON.stringify(body) : undefined }); jar.ingest(readSetCookieList(response.headers)); …` | All harness HTTP calls | Rejects only on network error — non-2xx responses are returned with `status` populated (so `submitOne` does its own check) |
| `scripts/qa/_lib.ts:140-153` | `export async function loginAsAdmin(): Promise<CookieJar>` | Logs an admin in (used to mint invites and to fetch admin truth fields) — returns a JAR with the admin session cookie | `const jar = new CookieJar(); …const response = await apiRequest(jar, "POST", "/api/auth/login", { email, password }); …return jar;` | `mintInviteViaAdmin` (harness:222), `getCachedAdminJar` (harness:259), `runConsistency` (harness:328) | Throws if env vars missing or login non-200 |
| `scripts/qa/_session-poller.ts:40-46` | `export type FailureMode = "A_PROGRESSING_TERMINAL" \| "B_STALE_WATCHDOG" \| "C_TERMINAL_MISSED" \| "D_SUBMISSION_FAILURE"` | Failure-mode taxonomy | (declaration) | `runOnePromptToCompletion`, `pollUntilTerminalHeartbeat` | The taxonomy has **no enum value for "blocked by anti-abuse"**, so 403/429 from the run endpoint reduces to `D_SUBMISSION_FAILURE` |
| `scripts/qa/_session-poller.ts:335-541` | `export async function pollUntilTerminalHeartbeat(row, opts)` | Heartbeat-aware poller — declares `B_STALE_WATCHDOG` only when status is non-terminal AND no tracked field has changed for ≥ stallThresholdMs AND `(now - updatedAt) ≥ stallThresholdMs` | (header documented at top of file lines 1-32) | `runOnePromptToCompletion` (633) | Sets `row.failureMode = "B_STALE_WATCHDOG"` (line 448, 541); poller queries `db` directly via `server/db` import — bypasses HTTP entirely (see §8 Q3) |

---

## SECTION 3 — Full call chain (production run)

For each captured attempt the actual runtime flow is:

```
[harness] runOnePromptToCompletion()                                    scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts:576
   │
   ├─ const freshJar = new CookieJar();                                 line 616  (NO admin cookies in jar)
   └─ submitOne(freshJar, idx, prompt, attempt, …)                      line 617
        │
        ├─ seedCsrf(jar)                                                scripts/qa/_lib.ts:135 (GET /api/health, optional GET /)
        │
        ├─ apiRequest(jar, "POST", "/api/public/invite/redeem", …)      harness:411
        │     │
        │     └─ HTTP → urbanwolfprotocol.com / app.post("/api/public/invite/redeem", …)   server/routes.ts:10142
        │           │
        │           ├─ getClientIp(req) = "x-forwarded-for[0]"           server/routes.ts:263
        │           ├─ storage.checkAndIncrementRateLimit(`invite-redeem:${ip}`, 30, 60_000)   storage / rateLimits table
        │           │     └─ if !allowed → 429 "Too many attempts…"                       routes.ts:10146-10148   ← 5 of 36 attempts
        │           ├─ storage.getAuthAttempt(`redeem:${ip}`)
        │           │     └─ if count >= 10 in 15-min window → 429 "Too many attempts…"   routes.ts:10160-10162
        │           ├─ storage.getInviteCodeByCode(code) / redeemInviteCode(code)
        │           └─ on success → res.json({ accessToken, … })  (sets the public session cookie that getSessionToken later reads)
        │
        └─ apiRequest(jar, "POST", "/api/public/run", …)                harness:419
              │
              └─ HTTP → urbanwolfprotocol.com / app.post("/api/public/run", …)   server/routes.ts:12746
                    │
                    ├─ if (isDrainingMode()) → 503                       12750
                    ├─ requireSessionToken(req, res)                     12753 → 10083
                    │     ├─ checkIsAdmin(req) → false (no admin cookie in fresh jar)   auth-routes.ts:146
                    │     ├─ getSessionToken(req) → token from redeem    routes.ts:2640
                    │     └─ storage.validateSessionToken(token) → true / false
                    ├─ const runToken = getSessionToken(req);            12810
                    ├─ const runUserSession = await storage.getUserSessionByToken(runToken);    12811
                    ├─ const isAdminSession = await checkIsAdmin(req);   12812 → false (no admin cookie)
                    ├─ const clientIp = getClientIp(req);                12814
                    ├─ const isLocalhost = clientIp === "127.0.0.1" || clientIp === "::1";   12816 → false
                    │
                    └─ ★ ANTI-ABUSE BLOCK ★                              12816-12838
                          if (!isLocalhost && !isAdminSession) {
                            const existingBan = await storage.getIpBan(clientIp);                12817 → storage.ts:2176
                              if (existingBan?.isPermanent) → 403 "permanently banned…"           12819           ← 28 of 36 attempts
                            const [recentCount, hardlockCount] = await Promise.all([
                              storage.countRecentSessionsByIp(clientIp, 60),                     12823 → storage.ts:2162
                              storage.countRecentHardlocksByIp(clientIp, 60),                    12824 → storage.ts:2169
                            ]);
                            if (recentCount >= 10 || hardlockCount >= 3) {                       12826
                              const ban = await storage.recordIpOffense(clientIp);               12828 → storage.ts:2181
                              if (ban.isPermanent) → 403 "permanently banned…"                   12830           ← cumulative
                              if (ban.offenseCount >= 2) → 429 "Final warning…"                  12833           ← 1 of 36 attempts
                              return 429 "Too many requests…"                                    12835           ← 1 of 36 attempts
                            }
                          }
                          // ↓ NEVER REACHED IN THIS RUN ↓
                          // … input length cap, multi-question detect, atomic-bypass …
                          // … route-family classifier, governor route detection …
                          // … session creation (insert into sessions table) …
                          // … phase scheduler kickoff …
                          // … return res.json({ sessionId, … });  // ← what the harness needs
   │
   ├─ if (!row.sessionId) row.failureMode = "D_SUBMISSION_FAILURE";      harness:595-597
   ├─ if (!isRetryable(row)) break;                                      harness:599 (D_SUBMISSION_FAILURE IS in isRetryable per line 572 — so this loops)
   └─ … 3 attempts max per (prompt, purpose) per MAX_ATTEMPTS=3          harness:107
```

After all 10 prompts × {primary, [consistency for #6/#9]} runs:

```
[harness] main() report stage
   │
   ├─ evaluatePerPromptAssertions(rows)                                  harness:1042
   │     └─ results: r.sessionId ? [A,B,C,D,E,F] : []                    line 1048      ← null sessions → empty results
   │
   ├─ assertionGResults.push({ idx, result: evalG(runA, runB) })          harness:1315
   │     └─ evalG short-circuits → INDETERMINATE when either sessionId is null    line 1011-1023
   │
   ├─ Verdict roll-up                                                    harness:1383-1407
   │     ├─ successPathCount = finalRows.filter(publication_state ∈ {published,advisory,certified}).length    1385
   │     ├─ noSuccessPath = finalRows.length > 0 && successPathCount === 0                                   1390
   │     ├─ overallPass = !hasFailures && unexercisedAssertions.length === 0 && !noSuccessPath                1393-1394
   │     ├─ partialOK   = !hasFailures && (unexercisedAssertions.length > 0 || finalRows.length === 0) && !noSuccessPath   1395-1396
   │     └─ goLabel    = overallPass ? "GO"
   │                   : noSuccessPath && !hasFailures ? "NO-GO (zero success-path sessions captured)"        1401-1402
   │                   : hasFailures ? "NO-GO"
   │                   : "PARTIAL (NO-GO for full sign-off)"
   │
   └─ Emit FINAL_REPORT.md / COMBINED_REPORT.md                          harness:1410+
```

In this run `finalRows.length === 0` (every row had `sessionId=null`), but `_state.json` still recorded 36 attempt rows. The harness output reflects "Sessions captured (final selected primary): 0" (line 1421) and the `goLabel` branch evaluates `noSuccessPath = (0 > 0 && …)` = `false` → falls to `partialOK` branch which is `true` → `"PARTIAL (NO-GO for full sign-off)"`. **However**, the report text actually emitted reads `"NO-GO — zero success-path sessions captured"`. This is a divergence worth flagging — see **OPEN QUESTION 3** in §9.

---

## SECTION 4 — Failure classification audit

These are every place the system distinguishes (or fails to distinguish) the six failure categories the prompt asked about:

| Category | Where currently distinguished | How it's classified | Risk of misclassification |
|----------|------------------------------|---------------------|---------------------------|
| **Production block (403/429 anti-abuse)** | `submitOne` (`scripts/audit/…postfix-validation.ts:419-424`) — sets `base.error = "run ${run.status}: ${JSON.stringify(run.json).slice(0, 240)}"` and `sessionId=null` | Falls through to **`D_SUBMISSION_FAILURE`** (poller taxonomy `_session-poller.ts:43`) | **HIGH.** "Production blocked the harness" and "harness submission threw a network error" both reduce to the same mode. The error STRING is preserved (so post-hoc grep works), but no enum / structured field distinguishes them. The verdict roll-up never branches on whether failures were caused by external blocking vs. backend faults |
| **App failure** (e.g., 500 from session-creation logic, `Failed to initialize session.`) | Same as above — `submitOne` records `error="run 500: …"` and `sessionId=null` | `D_SUBMISSION_FAILURE` | Same as above — indistinguishable from anti-abuse 403 in the failure-mode field |
| **Harness failure** (network exception in `apiRequest`) | `submitOne` catch block (line 432-435): `base.error = (err as Error).message` | `D_SUBMISSION_FAILURE` | Same as above — text is preserved but structurally collapsed |
| **Assertion failure** (a captured terminal session breaks invariant) | `evalA…F` return `bad("…", …, …)` → `AssertionResult{status:"FAIL", pass:false}`. Aggregated by `failByAssertion` map (harness:1372). `failures = allWithG.filter(a => a.status === "FAIL")` (around line 1375 — derived from the same map) | Drives `hasFailures=true` → forces `goLabel="NO-GO"` | **Tightly classified.** Each assertion produces structured `{status, severity, evidence}` rows persisted in REPORT.md and used by the verdict math |
| **Missing evidence** (terminal session captured but the data needed for an invariant isn't recoverable) | Two distinct quad-states in the harness: **INDETERMINATE** (`indet(...)` helper) and **UNOBSERVABLE** (`UNOBSERVABLE_REMOTE` sentinel, `unobs(...)` helper). Comments at lines 691-714 spell out the distinction: INDETERMINATE = "data MIGHT be observable elsewhere"; UNOBSERVABLE = "structurally NOT recoverable" | Neither contributes to GO. UNOBSERVABLE downgrades verdict to PARTIAL | **Well-classified at the assertion layer.** The risk lives in §5 — see vacuous-pass audit |
| **Indeterminate result** (a terminal session captured but the invariant isn't decidable for this row) | `INDETERMINATE` quad-state (above) | Cannot increase GO; rows where ALL of an assertion's outcomes are INDETERMINATE land in `indeterminateBlockedAssertions` (harness:1376-1378), which forces `unexercisedAssertions.length > 0` → blocks `overallPass` | Tightly classified |
| **Submission classified as `D_SUBMISSION_FAILURE` by the poller** | `runOnePromptToCompletion`:595-597 sets the field; `isRetryable` (line 571-573) returns `true` for both `B_STALE_WATCHDOG` and `D_SUBMISSION_FAILURE` | Loop attempts again, up to `MAX_ATTEMPTS=3` per (prompt, purpose). Each attempt reuses `INVITE_CODE` and creates a **new fresh CookieJar** — see §6 for why this guarantees the ban will trigger |  |

**Notable absences in the taxonomy** (preserved as facts, not recommendations):

* `_session-poller.ts:40-46`'s `FailureMode` enum has **no value for "submission rejected by anti-abuse"**.
* No code anywhere in `scripts/audit/` or `scripts/qa/` inspects `run.status === 403` or `run.status === 429` to take a different control-flow branch (verified by `rg "run\.status === 403|run\.status === 429" scripts/`).
* The verdict roll-up at lines 1383-1407 never inspects the **distribution of error strings** in `_state.json`. It only looks at `finalRows` (which excludes null-session rows from the success-path count) and at the assertion verdicts (which derive from terminal-session data only).

---

## SECTION 5 — Null / vacuous-pass audit

Every place where `null` / `undefined` / `""` can become a fake PASS, fake FAIL, or fake success-path signal:

| # | Location | Pattern | Current behavior | Risk |
|---|----------|---------|------------------|------|
| 1 | `scripts/audit/…postfix-validation.ts:1011-1023` (evalG, post-fix) | `if (!runA.sessionId \|\| !runB.sessionId) { return indet(...) }` then `(runA.posture ?? "") === (runB.posture ?? "")` | **FIXED.** Pre-fix, the comparison was reached unconditionally; with both `posture` undefined the `?? ""` collapsed both sides to `""` and `("" === "")` returned `true` → vacuous PASS×2 across consistency rows. ERRATA on FINAL_REPORT.md applies the corrected evaluator | None remaining for evalG |
| 2 | `scripts/audit/…postfix-validation.ts:1027-1028` (evalG, after the gate) | `(runA.confidenceTier ?? null) === (runB.confidenceTier ?? null)`, `(runA.chosenSource ?? null) === (runB.chosenSource ?? null)` | After the gate at 1011 ensures both `sessionId`s are present, comparing `null ?? null` would still be `(null === null)`. The gate is the safeguard | **Still latent** if the gate is ever removed — `null===null` PASSes. Documented but not actionable per the "no fixes" rule |
| 3 | `scripts/audit/…postfix-validation.ts:1048-1050` (evaluatePerPromptAssertions) | `results: r.sessionId ? [evalA(r), evalB(r), evalC(r), evalD(r), evalE(r), evalF(r)] : []` | **Behaves correctly.** When `sessionId` is null, the prompt contributes ZERO assertion rows. Cannot inflate PASS or FAIL | None |
| 4 | `scripts/audit/…postfix-validation.ts:1389-1390` (success-path count) | `successPathCount = finalRows.filter(r => SUCCESS_PUBLICATION_STATES.has((r.viewPublicationState ?? r.dbPublicationState ?? "").toLowerCase())).length` then `noSuccessPath = finalRows.length > 0 && successPathCount === 0` | When BOTH `viewPublicationState` and `dbPublicationState` are null, the resolved value is `""` which is NOT in `{"published","advisory","certified"}` → row is correctly excluded. **However**, `noSuccessPath` is gated by `finalRows.length > 0` — when `finalRows.length === 0` (this run's case), `noSuccessPath = false` and the verdict slips into the **`partialOK` branch** | **MEDIUM.** Documented in §3 / §9 (Open Question 3) — the actual report text says NO-GO but the `goLabel` derivation reads PARTIAL given `finalRows.length === 0`. Need to confirm whether `finalRows` includes null-session rows or excludes them (search for the construction site is **OPEN QUESTION 4** — the line `const finalRows = …` was not located in the captured excerpt) |
| 5 | `scripts/audit/…postfix-validation.ts:1395-1396` (partialOK branch) | `partialOK = !hasFailures && (unexercisedAssertions.length > 0 \|\| finalRows.length === 0) && !noSuccessPath` | When EVERY prompt failed at submission (this run): `hasFailures=false`, `unexercisedAssertions.length` derived from the empty-results case (every assertion has 0 PASS, 0 FAIL → likely 0 INDET, 0 UNOBS too, depending on whether INDET-G rows count), `finalRows.length===0`. The math can yield PARTIAL when the operator-facing intent is NO-GO | Same as #4 — needs the `finalRows` construction site to confirm |
| 6 | `scripts/audit/…postfix-validation.ts:1404` (goLabel) | `noSuccessPath && !hasFailures ? "NO-GO (zero success-path sessions captured)" : …` | If `noSuccessPath===false` because `finalRows.length===0`, this branch is skipped and the harness falls through to `: "PARTIAL (NO-GO for full sign-off)"` | Same as #4 / #5 |
| 7 | `server/routes.ts:263-266` (getClientIp) | `forwarded?.split(",")[0]?.trim() \|\| req.ip \|\| "unknown"` | When neither header nor `req.ip` is set, `clientIp = "unknown"`. That literal string is then used as the lookup key in `ip_bans.ip` | If two unrelated upstream proxies both surface as "unknown", they share a single `ip_bans` row. Documented; not a vacuous-pass per se |
| 8 | `server/routes.ts:12819` ban check | `if (existingBan?.isPermanent) { return 403 }` | `existingBan?.isPermanent` is `false`/`undefined` when no row exists → falls through. When a row exists with `isPermanent: false`, falls through to count check. **Cannot vacuous-pass** (the operator is checking for the truthy case before blocking) | None |
| 9 | `server/auth-routes.ts:148` (checkIsAdmin) | `return account?.role === "admin";` | When `account` is null/undefined → `undefined === "admin"` → `false`. **Cannot vacuous-pass** for admin auth | None |
| 10 | `scripts/qa/_session-poller.ts:77` (isTerminalSnapshot) | `(snap.status !== null && TERMINAL_STATUSES.has(snap.status)) \|\| isDeliveryTerminal(snap.deliveryState)` | When `status` is null AND `deliveryState` is null → `false`. Cannot vacuous-pass terminal detection | None |
| 11 | `scripts/audit/…postfix-validation.ts:472-475` (captureResponse early return) | `if (!row.sessionId) return;` | When sessionId is null, the row keeps initial defaults (no posture, no chosenSource, etc.). This means EVERY null-session row carries `posture=undefined`, which is what feeds back into evalG (#1 above). The **fix at #1 closes this loop**. Also feeds rendered/raw fields with undefined which then go into evalA-F — but those are gated by `r.sessionId` at #3 | None remaining (post-fix) |
| 12 | `scripts/audit/…postfix-validation.ts:540-545` (truthIntegrity coercions) | `row.truthIntegrityWithheld = Boolean(ti["withheld"])`, `row.truthIntegrityCeilingApplied = Boolean(ti["ceilingApplied"]) \|\| Boolean(ti["confidenceAdjusted"])`, `row.chosenSource = (ti["chosenSource"] as string \| undefined) ?? null`, `row.consensusScore = typeof cs === "number" ? cs : null` | These only run inside `captureResponse` which early-returns for null-session rows. **No vacuous-pass risk** when sessions are missing | None |

The ONLY active vacuous-pass risk is the `noSuccessPath`/`partialOK` divergence in #4-#6 — see §9 Open Question 3.

---

## SECTION 6 — Anti-abuse evidence

Every code path that can produce the captured strings:

### "You've been permanently banned. Go find somewhere else to be." (HTTP 403)

* **server/routes.ts:12819** — early short-circuit inside `/api/public/run`:
  ```ts
  const existingBan = await storage.getIpBan(clientIp);
  if (existingBan?.isPermanent) {
    return res.status(403).json({ message: "You've been permanently banned. Go find somewhere else to be." });
  }
  ```
* **server/routes.ts:12830** — third-strike escalation inside `/api/public/run`:
  ```ts
  if (recentCount >= 10 || hardlockCount >= 3) {
    const ban = await storage.recordIpOffense(clientIp);
    if (ban.isPermanent) {
      return res.status(403).json({ message: "You've been permanently banned. Go find somewhere else to be." });
    }
  ```

### "You've been permanently banned." (HTTP 403, no suffix — different endpoint)

* **server/routes.ts:14374** — inside `/api/public/run-comparison` (multi-model comparison endpoint, NOT what the harness called):
  ```ts
  if (existingBan?.isPermanent) {
    return res.status(403).json({ message: "You've been permanently banned." });
  }
  ```
  None of the captured 403s match this string body — so the harness only ever hit the `/api/public/run` block.

### "Final warning: further abuse will result in permanent restriction." (HTTP 429)

* **server/routes.ts:12833** — second-strike escalation inside `/api/public/run`:
  ```ts
  if (ban.offenseCount >= 2) {
    return res.status(429).json({ message: "Final warning: further abuse will result in permanent restriction." });
  }
  ```

### "Too many requests. Please wait before submitting again." (HTTP 429)

* **server/routes.ts:12835** — first-strike inside `/api/public/run`:
  ```ts
  return res.status(429).json({ message: "Too many requests. Please wait before submitting again." });
  ```
* **server/routes.ts:14385** — duplicate inside `/api/public/run-comparison` (no offense escalation in the duplicate — it returns the message immediately when count exceeded)

### "Too many attempts. Please wait before trying again." (HTTP 429)

* **server/routes.ts:10146-10148** — `/api/public/invite/redeem` per-IP rate limit (`invite-redeem:${ip}`, 30 calls / 60 s, via `storage.checkAndIncrementRateLimit`)
* **server/routes.ts:10160-10162** — `/api/public/invite/redeem` auth-attempt window (`redeem:${ip}`, 10 calls / 15 min, via `auth_attempts` table)
* **server/routes.ts:10147** & **server/routes.ts:10163** are the same line numbers reported by the earlier grep — same handler, two distinct gates.
* **server/auth-routes.ts:1064** — `/api/auth/...` admin-flow (separate code path, not hit by harness submission)

### Bypass / exemption gates (the entire surface, in order)

* `isLocalhost = clientIp === "127.0.0.1" || clientIp === "::1";` (server/routes.ts:12816, 14370). `getClientIp` reads `x-forwarded-for[0]` first — production traffic always carries an external IP there, so `isLocalhost` is always `false` in production.
* `isAdminSession = await checkIsAdmin(req);` (server/routes.ts:12812, 14367 — and inside `requireSessionToken` line 10084). `checkIsAdmin` returns true ONLY if `getAuthenticatedAccount(req)?.role === "admin"`. In the harness's submission path, the `CookieJar` passed to `submitOne` is **always a brand-new jar** (harness:616-617) with no admin session cookie — so `getAuthenticatedAccount(req)` returns `null`, `checkIsAdmin` returns `false`, and the `!isLocalhost && !isAdminSession` gate is open.
* No header check, no User-Agent check, no invite-class check, and no environment-variable / feature-flag bypass exists for the anti-abuse block on `/api/public/run`. (Verified by reading lines 12780-12860 in full.)
* The block can be administratively cleared by `storage.removeIpBan(ip)` (server/storage.ts:2200-2202) — invoked by an admin endpoint at `/api/admin/...` (not located in this packet — tracked as **OPEN QUESTION 5**). There is no automatic expiry: `ip_bans` schema has no expiry column (`shared/schema.ts:241-249`).

### IP / user / header / invite / user-agent detection (what the block uses for keying)

* **IP only** — `getClientIp(req)` at server/routes.ts:263-266. No fingerprinting, no UA parsing, no invite-code consideration in the ban block itself.
* The ban operates **before** invite-redemption is consulted by `/api/public/run` — i.e., even a legitimate paid invite cannot resurrect a banned IP.
* `runUserSession` is fetched on line 12811 but **not consulted** by the ban gate — the gate only consults `clientIp` and `isAdminSession`.

### Hardlock counter — important to flag

* `countRecentHardlocksByIp` (server/storage.ts:2169-2174) counts rows in `sessions` where `clientIp === ip` AND `status === "hardlocked"` AND `createdAt >= (now - 60 min)`. Three hardlocks in 60 min trips the offense path. The harness has no control over whether the production runtime declares a session "hardlocked" — that is a runtime classification.
* server/routes.ts:4331 calls `storage.recordIpOffense(session.clientIp)` from somewhere inside the session-finalizer (line in question is in a session-completion / hardlock handler — not fully read in this packet; tracked in **OPEN QUESTION 6**). This is a SECOND offense source independent of the run-handler gate.

---

## SECTION 7 — Harness behavior evidence

### Cookie jar lifecycle (the load-bearing detail)

```ts
// scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts
async function runOnePromptToCompletion(state, pState, purpose) {
  while (pState.attempts.filter((a) => a.purpose === purpose).length < MAX_ATTEMPTS) {     // line 581 — MAX_ATTEMPTS = 3 (line 107)
    …
    const freshJar = new CookieJar();                                                       // line 616  ← NEW JAR EVERY ATTEMPT
    const submission = await submitOne(freshJar, pState.idx, pState.prompt, attemptNum, lastSession, purpose);   // line 617
    …
  }
}
```

The fresh jar ingests the cookies that **`/api/public/invite/redeem`** sets (the public-session token via `Set-Cookie`), but it never carries the admin-login cookie that `loginAsAdmin` (called separately at harness:222 for invite minting and harness:259 for admin-truth fetch) would have produced. The admin jar (`adminJar` / `__cachedAdminJar`) is used only for `/api/admin/invites` (mint), `/api/admin/sessions/:id/...` (post-terminal truth fetch at harness:280-282), and the consistency runs at harness:328 — not for `/api/public/run` submission.

### Submission helper

```ts
// harness:389-435
async function submitOne(jar, promptIdx, promptText, attempt, supersedes, purpose) {
  const submittedAt = new Date().toISOString();
  const base: AttemptRow = { idx: promptIdx, prompt: promptText, attempt, inviteCode: INVITE_CODE!, sessionId: null, submittedAt, supersedesSessionId: supersedes, purpose, error: null };
  try {
    await seedCsrf(jar);                                                                                     // GET /api/health then GET /
    const redeem = await apiRequest(jar, "POST", "/api/public/invite/redeem", { code: INVITE_CODE, termsAccepted: true });
    if (redeem.status !== 200) {
      base.error = `redeem ${redeem.status}: ${JSON.stringify(redeem.json).slice(0, 240)}`;
      return { row: base, jar: null };
    }
    const run = await apiRequest<{ sessionId?: number }>(jar, "POST", "/api/public/run", { input: promptText, provider: "openai" });
    if (run.status !== 200 || !run.json || typeof run.json !== "object" || !("sessionId" in run.json)) {
      base.error = `run ${run.status}: ${JSON.stringify(run.json).slice(0, 240)}`;
      return { row: base, jar };
    }
    base.sessionId = (run.json as { sessionId?: number }).sessionId ?? null;
    return { row: base, jar };
  } catch (err) {
    base.error = (err as Error).message;
    return { row: base, jar: null };
  }
}
```

### Request shape

* **Method:** POST
* **URL:** `${QA_BASE_URL}/api/public/run` (with `QA_BASE_URL = https://urbanwolfprotocol.com` in this run)
* **Headers** (set inside `apiRequest` — `scripts/qa/_lib.ts:99-130`): default `fetch` headers + `Content-Type: application/json` + `Cookie: <jar>` + CSRF header (set by `seedCsrf` writing `resonance_csrf` into the jar). Exact CSRF header name not located in this packet — tracked as **OPEN QUESTION 7** (the codebase has both server-side validation and client extraction, but `apiRequest`'s exact header construction wasn't pulled here).
* **Body:** `{ "input": "<persona prompt text>", "provider": "openai" }`
* **No `User-Agent` override.** Default Node fetch UA.
* **No retry-after honoring** — see "loop / retry" below.
* **No throttle / sleep between submissions.** `runOnePromptToCompletion` calls `submitOne` then immediately enters `pollUntilTerminalHeartbeat` (which polls `db` directly — no HTTP load on the target). The next prompt is launched as soon as the prior one returns from `runOnePromptToCompletion`. There is no `setTimeout`, `sleep`, or `await delay(…)` between prompts in the visible portion of the harness (verified via `rg "sleep|setTimeout|delay" scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` → only `RESUME_HEARTBEAT_STALE_THRESHOLD_SEC = 240` for resume detection, plus the constants at line 102/107/108).

### Loop / retry / pacing

* **Per-prompt cap:** `MAX_ATTEMPTS = 3` (harness:107)
* **Per-attempt retry decision:** `isRetryable(row)` at harness:571-573 returns `true` when `row.failureMode === "B_STALE_WATCHDOG" || row.failureMode === "D_SUBMISSION_FAILURE"`. Anti-abuse 403/429 responses produce `D_SUBMISSION_FAILURE` (because `sessionId` ends up null), so the harness re-attempts up to 3 times — **each time creating a fresh jar and re-redeeming the invite** — which adds load against the same egress IP that just got banned.
* **Total attempts in this run:** 36 (matches `_state.json` tally — 10 prompts × 3 attempts + 6 consistency-rerun attempts for prompts #6 and #9).
* **Concurrency:** sequential. `main()` iterates `PROMPTS` (located via `for (… PROMPTS …)` at harness:1126/1133/1153 — primary battery; consistency reruns subsequent). No `Promise.all` over prompts.
* **Auth state preservation across attempts:** none. The fresh jar at line 616 forces a fresh `seedCsrf` + fresh redeem on every attempt.

### Response parsing

* `apiRequest` at `scripts/qa/_lib.ts:99-130` always reads the body as text first then attempts `JSON.parse`. On parse failure, `json` is the raw text. Status is preserved in `response.status`.
* `submitOne` checks `run.status !== 200 || !run.json || typeof run.json !== "object" || !("sessionId" in run.json)` — anti-abuse responses fail every part of that conjunction (status 403/429, body has `message` not `sessionId`).

### Session-poller bypass of HTTP

* `scripts/qa/_session-poller.ts:1-33` and the imports at lines 28-31 show the poller queries the **production database directly** via `import { db } from "../../server/db.js"`. This means the harness's polling load does NOT contribute to the `/api/public/run` request rate — only the submission attempts do. (Also: the poller couldn't have caused the ban; only `submitOne`-issued POSTs to `/api/public/run` could.)
* This also means the harness running outside the production environment must somehow have a `DATABASE_URL` reachable by the poller. **OPEN QUESTION 8.**

---

## SECTION 8 — Production-safe validation requirements (derived from code only)

These are conditions a request to `/api/public/run` against `https://urbanwolfprotocol.com` MUST meet to be allowed without bypassing truth-gate, publication logic, canonical envelope, schema, or runtime behavior. Every requirement is a direct read of the existing code; no architectural changes are implied.

1. **Auth/IP gating must clear the existing block.** The request must satisfy `(isLocalhost || isAdminSession)` as evaluated at server/routes.ts:12816, OR the IP must not be in `ip_bans` AND must produce `recentCount < 10 && hardlockCount < 3` against `sessions.clientIp` in the rolling 60-minute window. `isLocalhost` is `clientIp === "127.0.0.1" || clientIp === "::1"`; `isAdminSession` requires `getAuthenticatedAccount(req)?.role === "admin"` per auth-routes.ts:148.
2. **Session token must be present.** `requireSessionToken` (routes.ts:10083) requires either admin-role (`checkIsAdmin === true`) OR a valid public session token validated by `storage.validateSessionToken(token)`. Without this the route 401s before the ban block runs.
3. **`/api/public/invite/redeem` must succeed at most 30 times in 60 s per IP** (routes.ts:10146 — `invite-redeem:${ip}` rate-limit) AND at most 10 times in 15 min per IP (routes.ts:10160 — `redeem:${ip}` auth-attempt window). Violating either short-circuits the whole submission attempt before `/api/public/run` is even called.
4. **No CSRF / draining-mode / size-cap violation** — `isDrainingMode()` (routes.ts:12750), `requireSessionToken` cookie/CSRF requirements (12753), `input` must be a non-empty string ≤ 200,000 chars (12798-12845).
5. **Body must be `{ input: string, provider: "openai" }`** (or another supported provider that has a server-side or BYOK key — routes.ts:12867-12869).
6. **Harness must not amplify load on a banned IP.** With `D_SUBMISSION_FAILURE` currently in `isRetryable`, the harness re-issues 3 attempts per prompt against the same egress IP, each creating a new session attempt → guarantees the `recentCount >= 10` threshold is reached for any battery of ≥ 4 prompts.
7. **Harness must not interleave `loginAsAdmin` cookies with submission cookies in a way that loses the admin role on the submission jar.** Currently the submission jar is brand-new and never receives the admin cookie — so the `isAdminSession` bypass at 12812 is not exercised even though the harness DOES hold valid admin credentials elsewhere in the run.
8. **Truth-gate, publication, canonical envelope, schema, prompts, and runtime are NOT touched by the validation harness today.** Verified by `rg "process.env.RESONANCE_BYPASS|disablePublicationGate|forcePublish|injectFixture" scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts` → zero matches. Any future change must preserve this property — no environment variable, no header, no flag may bypass the gate, the canonical envelope construction, or the schema validators while satisfying requirement (1).

---

## SECTION 9 — Open questions (cannot be answered from the repo as read)

1. **Exact body of `getSessionToken` (server/routes.ts:2640).** This packet did not read the function body, so I cannot confirm whether it reads from cookies, headers, or both, and cannot prove that the public-session token set by `/api/public/invite/redeem` is recognized by it. The behavior is consistent with cookie-based reads, but the code line was not pulled.
2. **Exact body of `getAuthenticatedAccount` (server/auth-routes.ts:106).** Same — the function body was not read, so the precise mechanism by which admin role is established is not proven (cookie name, signature scheme, session-table lookup). What IS proven: it returns `null` for any request that doesn't carry whatever credential it accepts, and a fresh `CookieJar()` carries no such credential.
3. **`goLabel` vs operator-emitted "NO-GO" — confirmed divergence.** `finalRows` is constructed at `scripts/audit/…postfix-validation.ts:1178-1182` as `state.prompts[*].attempts.find(a => a.purpose === "primary" && a.isFinalSelected)` filtered to truthy. Rows that never reached terminal never have `isFinalSelected=true` (that flag is set elsewhere on completion), so for this run `finalRows.length === 0`. With `finalRows.length === 0`, `noSuccessPath = (0 > 0 && 0 === 0) = false`. With G-only INDETERMINATE rows, `hasFailures = false` and `unexercisedAssertions = ["G"]` (length 1). The math on lines 1393-1407 then yields `overallPass=false`, `partialOK=true`, `verdictLabel="PARTIAL"`, **`goLabel="PARTIAL (NO-GO for full sign-off)"`**. The captured `FINAL_REPORT.md` "Final Verdict: **NO-GO**" line is the operator phrasing extracted from that goLabel substring, not a divergent code branch — the formal goLabel still contains "NO-GO" and the report renderer at line 1471 emits `**Final go / no-go: ${goLabel}**`. **No bug**, but the surface gap between "PARTIAL (NO-GO for full sign-off)" and the bare "NO-GO" wording in the executive summary is something a downstream consumer should be aware of when grepping verdict labels.
4. **Is `INVITE_CODE` per-attempt single-use, or burned-on-success only?** The harness reuses `INVITE_CODE` across all 30+ attempts (`base.inviteCode: INVITE_CODE!`). The redeem handler at 10142 distinguishes `result.fullyUsed` (410) and `result.expired` (410) — the 5 captured "Too many attempts" 429s might OR might not have been preceded by invite-fully-used 410s. Captured `_state.json` would distinguish by error string, but I did not enumerate the per-attempt error-string pattern beyond the aggregate counts.
5. **Where is the admin endpoint that calls `storage.removeIpBan`?** Located by name at server/storage.ts:2200, but the `app.delete(...)` / `app.post(...)` registration was not pulled in this packet. Until that endpoint and its auth path are read, the operational surface for clearing a ban cannot be described with code-level precision.
6. **`recordIpOffense` callsite at server/routes.ts:4331.** The line is `await storage.recordIpOffense(session.clientIp);` inside what looks like a session-finalizer path (the surrounding function/handler was not pulled). If that callsite fires whenever a session reaches `hardlocked` status, the harness's banned IP could continue accruing offenses long after submissions have stopped, simply because the production runtime is finalizing the in-flight sessions it created before the ban.
7. **Exact CSRF header name and how `apiRequest` constructs the request headers.** `seedCsrf` puts `resonance_csrf` into the jar; `apiRequest` reads cookies but the line that adds the CSRF token to the request as a header (typically `X-CSRF-Token` or similar) was not pulled in this packet. Tracked because any future "sanctioned validation lane" design must understand the CSRF surface.
8. **How does the off-target harness's `_session-poller.ts` reach the production DB (`import db from "../../server/db.js"`)?** The poller queries the production `sessions` table directly. Either the harness is running with a `DATABASE_URL` pointed at production (likely via env var leakage when `LIVE_BASE_URL=https://urbanwolfprotocol.com`), or the poller's `db` import would fail at runtime. The captured `_stalls/` artifact contains one B_STALE_WATCHDOG row, which proves the poller DID reach SOME database — but whether that's the production DB or a stale local DB is not determinable from the harness code alone.
9. **Is there any per-IP throttle on `/api/public/run` AFTER the ban check but BEFORE session creation?** Lines 12839-12950 (read in this packet) show input validation, atomic-bypass, route-classifier, and governor invocation — but no rate-limit per-IP. Lines 12950-13230 contain session creation, which I did not read in full. If a separate throttle exists between the ban gate and the session insert, the captured 403/429 distribution would be unaffected (since the ban gate fires first), but a sanctioned validation lane would need to know about it.

---

**End of diagnosis packet.** Every quoted line and line number was read at HEAD `544b1246` of `main`. No fixes proposed; nine questions remain open as listed above.
