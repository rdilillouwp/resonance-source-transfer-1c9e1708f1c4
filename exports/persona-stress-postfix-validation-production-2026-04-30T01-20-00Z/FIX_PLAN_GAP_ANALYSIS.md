# Task #1199 — Fix Plan Gap Analysis (correction to FIX_PLAN.md)

**Status.** Honest correction. The companion `FIX_PLAN.md` in this directory proposed re-using the existing `isAdminSession` bypass at `server/routes.ts:12816` as the validation lane. **That was wrong on a load-bearing point.** This file documents the gap, the evidence that proves it, and the corrected minimum scope. No code has been changed in either direction.

---

## SECTION 1 — What I missed

The diagnosis packet (§6) noted only the **single** `isAdminSession` reference at routes.ts:12816 (the ban gate). I assumed the rest of `/api/public/run` was admin-agnostic. A direct grep over the full handler body proves otherwise:

```
$ awk 'NR==12746,NR==13260' server/routes.ts | grep -nE "isAdminSession|checkIsAdmin"
12810:      const isAdminSession = await checkIsAdmin(req);
12816:      if (!isLocalhost && !isAdminSession) {                      ← ban gate (the one I scoped)
12844:      if (!isAdminSession && input.length > 200000) {             ← input cap differs
12861:      const resolvedUserApiKey = (provider !== "openai" && !userApiKey && isAdminSession)
12866:        if (isAdminSession) {                                     ← provider-key resolution differs
13059:      if (runUserSession && !isAdminSession) {
13069:      if (runToken && !isAdminSession) {
13127:      if (runUserSession?.inviteCodeId && !isAdminSession) {
13145:        if (runToken && !isAdminSession) {
13193:            executionMode: isAdminSession ? "admin" : "user",     ← persisted on the session row
13642:          if (runToken && !isAdminSession) {
13888:        !isAdminSession &&
13924:      } else if (!isAdminSession) {
13962:          if (isAdminSession) return;
14312:              if (runToken && !isAdminSession) {
```

**Fifteen** admin-conditional branch points inside `/api/public/run`, not one.

The single most consequential one is **line 13193**:
```ts
executionMode: isAdminSession ? "admin" : "user",
```

This value is **written to the `sessions` row** at creation. Downstream readers (proven by `rg "executionMode" server/ shared/`):

* `server/storage.ts:1135, 1161, 3648` — round-trips through `createSession`, included in `getActiveTestRunsByExecutionMode` filters
* `server/lib/admin-access-control/public-serializers.ts:277` — enumerated in the public serializer's field allowlist
* `server/lib/full-report-generator.ts:321, 367, 646` — rendered in the operator-facing report HTML / text / certificate views
* `server/lib/runtime/certificate-generator.ts:19, 178` — embedded in the issued certificate

So if the harness POSTs `/api/public/run` while admin-authenticated, every captured session is **persistently tagged `executionMode: "admin"`** in the production database, and every downstream report/certificate/serializer that touches those rows renders them as admin-mode. The harness would no longer be validating the user-facing surface at all — it would be validating an entirely separate execution lane that real users never enter.

That directly contradicts two of the user's hard constraints:

> Do not change production runtime semantics.
> Validation lane must be narrowly scoped.

The `isAdminSession` bypass IS narrowly scoped at line 12816 (just the ban gate), but **it is NOT narrowly scoped overall** — it bleeds into 14 other admin-conditional code paths, the most consequential of which mutates the persisted session record.

---

## SECTION 2 — Three additional gaps the smallest-fix plan didn't cover

### 2.1 Redeem rate-limit has NO admin bypass at all

`server/routes.ts:10142-10162` (proven by grep returning empty for `admin|isAdmin` in that range):

```ts
app.post("/api/public/invite/redeem", async (req, res) => {
  try {
    const redeemIpEarly = getClientIp(req);
    const redeemRl = await storage.checkAndIncrementRateLimit(`invite-redeem:${redeemIpEarly}`, 30, 60_000);
    if (!redeemRl.allowed) {
      return res.status(429).json({ message: "Too many attempts. Please wait before trying again." });
    }
    …
    if (redeemAttempt && redeemAttempt.resetAt.getTime() > Date.now() && redeemAttempt.count >= 10) {
      return res.status(429).json({ message: "Too many attempts. Please wait before trying again." });
    }
```

There is no `isAdminSession` / `checkIsAdmin` short-circuit in this handler. Even after the harness fix, the harness's redeem-then-run pattern at `submitOne:411-419` calls `/api/public/invite/redeem` on **every** attempt, and 30 attempts in tight succession exceeds **both** the 30/60s `invite-redeem:${ip}` limit AND the 10/15min `redeem:${ip}` auth-attempt limit. The captured run already shows 5 redeem 429s out of 36 attempts — that pattern recurs unchanged under the smallest-fix design.

### 2.2 The per-IP run-side gate uses a 60-MINUTE window, not 60 seconds

`server/storage.ts:2162-2168`:

```ts
async countRecentSessionsByIp(ip: string, windowMinutes: number): Promise<number> {
  const since = new Date(Date.now() - windowMinutes * 60 * 1000);
  …
}
```

Called from `server/routes.ts:12823` with `windowMinutes = 60`. So even a heavily-paced harness (one prompt every several seconds) still exceeds the threshold of 10 sessions in the 60-minute window before completing the persona battery. **Pacing alone is not viable as a Plan B** — a paced battery would either need to spread over multiple hours or skip prompts.

### 2.3 The fresh-jar swap leaves cookie collision unproven

`FIX_PLAN.md` Section 4.1 asserts "the redeem call still runs (idempotent if invite has uses left) so the public-session cookie is also seeded; the admin cookie travels alongside it and `checkIsAdmin(req)` returns `true`". I did not verify the cookie names. `auth-routes.ts` shows admin login sets `res.cookie(AUTH_COOKIE, …)` (line 359, 449, 808, 899) and the `/api/auth/anonymous` flow sets `res.cookie("resonance_session", token, …)` (line 727). The two names are likely different (`AUTH_COOKIE` vs `resonance_session`) — but I didn't read the constant declaration of `AUTH_COOKIE` to prove non-collision. If `AUTH_COOKIE === "resonance_session"`, the redeem response would overwrite the admin cookie inside `apiRequest`'s `jar.ingest(...)` call and the smallest-fix swap would silently fail to bypass anything.

This is a verification gap, not necessarily a defect — but it must be resolved before the smallest-fix design can be trusted.

---

## SECTION 3 — Corrected minimum scope (still small, but bigger than the original plan)

The actually-correct minimum is a **purpose-built validation bypass signal that is NOT admin role**. Below is the design — code-level enough that you can decide whether the additional surface is acceptable.

### 3.1 Production additions (~50 lines)

**File 1: New helper** `server/lib/anti-abuse-bypass.ts` (NEW, ~25 lines)

* `verifyValidationBypass(token: string | undefined, clientIp: string): { ok: boolean; tokenId: string | null }`
* HMAC-SHA256 of `(clientIp + ":" + UTC-day)` keyed by `process.env.VALIDATION_BYPASS_SECRET`
* Returns `{ok:false, tokenId:null}` when env var unset (i.e., **OFF by default**)
* Returns `{ok:false, tokenId:null}` when token absent
* Returns `{ok:true, tokenId: token.slice(0, 8)}` only when constant-time HMAC match succeeds
* Token format: hex string, length-checked before HMAC compare to defeat timing oracles

**File 2: `server/routes.ts:12816`** (existing — modify ~6 lines)

```ts
const bypassResult = verifyValidationBypass(req.headers["x-validation-bypass"] as string | undefined, clientIp);

if (!isLocalhost && !isAdminSession && !bypassResult.ok) {
  // …existing ban gate body unchanged…
} else if (bypassResult.ok) {
  console.info(`[anti-abuse] validation bypass on /api/public/run clientIp=${clientIp} tokenId=${bypassResult.tokenId} timestamp=${new Date().toISOString()}`);
}
```

* The `executionMode: isAdminSession ? "admin" : "user"` at line 13193 is **unchanged** — bypass requests are tagged `"user"` because they are NOT admin. Audit/report/certificate consumers see user-mode sessions.
* The other 14 `isAdminSession` branches (12844, 12861, 12866, 13059, 13069, 13127, 13145, 13642, 13888, 13924, 13962, 14312, plus 12810/12812 reads) remain unchanged. Bypass requests get the **identical user-facing semantics** users see — narrow scope satisfied.

**File 3: `server/routes.ts:10142-10162`** (existing — modify ~6 lines)

```ts
const redeemBypass = verifyValidationBypass(req.headers["x-validation-bypass"] as string | undefined, redeemIpEarly);

if (!redeemBypass.ok) {
  const redeemRl = await storage.checkAndIncrementRateLimit(`invite-redeem:${redeemIpEarly}`, 30, 60_000);
  if (!redeemRl.allowed) {
    return res.status(429).json({ message: "Too many attempts. Please wait before trying again." });
  }
} else {
  console.info(`[anti-abuse] validation bypass on /api/public/invite/redeem clientIp=${redeemIpEarly} tokenId=${redeemBypass.tokenId} timestamp=${new Date().toISOString()}`);
}
…
const redeemAttempt = await storage.getAuthAttempt(redeemKey);
if (!redeemBypass.ok && redeemAttempt && redeemAttempt.resetAt.getTime() > Date.now() && redeemAttempt.count >= 10) {
  return res.status(429).json({ message: "Too many attempts. Please wait before trying again." });
}
```

Same pattern: bypass header skips ONLY the per-IP throttling, nothing else. Invite-code validation, terms-accepted check, redeem-fully-used check, all unchanged.

**File 4: New env var** `VALIDATION_BYPASS_SECRET` (operational — not a code change)

* Set on production. Set on the harness operator's local environment.
* OFF by default: when unset on production, `verifyValidationBypass` returns `{ok:false}` for all inputs → bypass impossible.
* Revocable: rotate the secret (or unset it) → all outstanding tokens invalidated immediately.

### 3.2 Harness changes (~30 lines)

* Startup precondition: read `process.env.VALIDATION_BYPASS_TOKEN`. If unset AND the target host is in the production allowlist, fail-fast with exit code 4 and a "no validation token configured for production target" message. (Local diagnostic-only runs against `127.0.0.1` already exit 3 per T002 — unchanged.)
* `apiRequest` (or a new wrapper) attaches `X-Validation-Bypass: ${token}` header on every request when the env var is set.
* Submission jar stays as `new CookieJar()` — **do NOT** re-use the admin jar. The bypass token is the credential, NOT admin role. Captured sessions are user-mode.
* Same E_PRODUCTION_BLOCKED enum addition, same `isRetryable` exclusion, same `noSuccessPath` floor, same `productionBlockedCount` verdict branch from `FIX_PLAN.md` §4.3-4.6 — those changes are still correct independent of the validation-lane design.

### 3.3 Operational surface (~20 lines)

Either:
* **Option A** (smaller): the harness operator generates the token client-side using a shared script (`scripts/qa/mint-validation-token.ts`) that reads `VALIDATION_BYPASS_SECRET` and writes the resulting token to stdout for the operator to set as `VALIDATION_BYPASS_TOKEN`. Single-day TTL is built into the HMAC payload. **No new admin endpoint required.**
* **Option B** (larger): a new admin endpoint `POST /api/admin/validation-tokens` that mints, lists, and revokes tokens — recorded in a new `validation_token_audit` table. Out of scope for "minimum correct".

The smallest correct design uses Option A.

### 3.4 Tests (~25 lines added beyond what `FIX_PLAN.md` §5 already specified)

| Test | Asserts |
|------|---------|
| `verifyValidationBypass returns false when VALIDATION_BYPASS_SECRET unset` | OFF-by-default contract |
| `verifyValidationBypass returns false for empty/wrong-length token` | Pre-HMAC length defense |
| `verifyValidationBypass returns true only for HMAC(clientIp + UTC-day, secret)` | Day-scoped, IP-scoped binding |
| `verifyValidationBypass returns false for yesterday's token` | TTL enforcement |
| `verifyValidationBypass returns false when token IP doesn't match request IP` | IP scoping |
| `/api/public/run with valid bypass header creates executionMode="user" session` | Critical: bypass does NOT promote to admin mode |
| `/api/public/run with valid bypass header skips ban gate (no recordIpOffense call)` | Bypass works |
| `/api/public/run without bypass header still throttles for non-admin` (regression) | Anti-abuse intact for normal users |
| `/api/public/invite/redeem with valid bypass header skips both rate-limit gates` | Redeem bypass works |
| `/api/public/invite/redeem without bypass header still throttles` (regression) | Anti-abuse intact |

---

## SECTION 4 — Full size comparison

| Surface | Smallest-fix plan (FIX_PLAN.md) | Corrected minimum (this file §3) |
|---------|--------------------------------:|---------------------------------:|
| New env vars | 0 | **2** (`VALIDATION_BYPASS_SECRET` server-side, `VALIDATION_BYPASS_TOKEN` harness-side) |
| New files | 3 test files | 3 test files + 1 helper module + 1 token-mint script |
| Production code lines added | ~3 (audit log) | **~60** (helper + 2 conditional gates + 2 audit logs) |
| Production code lines modified | ~3 (else if branch only) | **~12** (two existing gates wrapped in bypass check) |
| Harness code lines | ~30 | ~30 (same — independent of lane design) |
| New HTTP request header | none | `X-Validation-Bypass` |
| New cryptographic dependency | none | HMAC-SHA256 (already available via `node:crypto` — no new package) |
| New admin endpoint | none | none (Option A) / +1 (Option B) |
| Operational surface to maintain | none | secret rotation, token-mint script |
| Constraint violations (vs. user's stated constraints) | **2** (admin-mode session pollution; redeem rate-limit not addressed) | **0** |

---

## SECTION 5 — Why the smallest-fix plan would have caused a downstream failure

If you'd merged `FIX_PLAN.md` as-is and re-run the persona battery against production:

1. The harness would now reach the production runtime (the ban gate is bypassed by admin auth).
2. Sessions would be created with `executionMode: "admin"` in the `sessions` table.
3. Downstream report rendering at `server/lib/full-report-generator.ts:321/367/646` would render them as admin-mode sessions in any FINAL_REPORT.md / certificate / public serializer view that consumes them.
4. The Task #1199 "production sign-off" verdict would be derived from sessions whose persistent metadata says they are NOT user-mode runs. A future auditor would have a defensible argument that the validation never actually exercised the user-facing surface — which is exactly the failure mode the original Task #1198→#1199 sequence was meant to close (the dev-vs-prod confusion that DIAGNOSTIC-ONLY exit code 3 was added to prevent).
5. Separately, the redeem rate-limit would still bite — the harness would still emit 5+ redeem 429s per battery — and those would now show up as `D_SUBMISSION_FAILURE` (not the new `E_PRODUCTION_BLOCKED`) because the smallest-fix plan only classified the run-side 403/429s as E. The verdict label would mention "production blocked" only for the run-side responses, masking the redeem-side throttling in the operator-facing summary.

The corrected design (§3 above) closes both: bypass is keyed on a signed header that affects only throttling and is independent of admin role, AND the same header bypasses redeem throttling. Sessions are tagged `"user"`, audit logs make the bypass operationally visible, and the OFF-by-default secret means production is unchanged when the env var is unset.

---

## SECTION 6 — Recommendation

**Do not implement `FIX_PLAN.md` as written.** The smallest-fix design has two confirmed defects (admin-mode session pollution; redeem throttling not addressed) and one unverified assumption (admin/redeem cookie collision).

**The corrected minimum is roughly 3× larger** than the original plan (~60 production lines + ~30 harness lines + ~25 tests), but is the smallest design I can construct that simultaneously:

* Breaks the failure chain end-to-end (run-side AND redeem-side bypass)
* Preserves user-mode session semantics (no `executionMode: "admin"` pollution)
* Is OFF by default in production (env var unset → `verifyValidationBypass` returns false everywhere)
* Is narrowly scoped (signed header affects ONLY throttling, two specific gates)
* Is audit-logged on every use
* Is revocable in one operator action (rotate secret)
* Does not weaken anti-abuse for normal users (unsigned requests get the existing gates byte-for-byte)

If you want to proceed, the next step is a Build-mode task to implement Section 3. Happy to draft that task plan if you confirm the corrected scope is acceptable.
