# Task #1199 — Regular-User Impact of the Anti-Abuse Gate

**Status.** Companion to `DIAGNOSIS_PACKET.md`, `FIX_PLAN.md`, and `FIX_PLAN_GAP_ANALYSIS.md`. The prior three documents were admin-centric: they treated the anti-abuse gate as a harness problem to bypass for validation. This file answers the question my prior analysis dodged: **what does this same gate do to regular users in production right now?** Observation-only. No code changes proposed for Task #1199 scope; this surfaces a separate concern that the diagnosis exposed.

---

## SECTION 1 — What I had been ignoring

The harness failure is the surfaced symptom of a gate design that affects **every** unauthenticated user — not just the harness. My prior fix plans only proposed a way for the harness to skirt the gate; they did nothing for the regular-user surface that hits the same gate every day.

The same code path that returned `403 "permanently banned"` to the harness 28 times runs unmodified for every public-app submission. The threshold, the keying, and the lack of recovery mechanisms are identical for everyone except admins.

---

## SECTION 2 — What regular users experience today (with code citations)

### 2.1 The gate

`server/routes.ts:12816-12838`:

```ts
if (!isLocalhost && !isAdminSession) {
  const existingBan = await storage.getIpBan(clientIp);
  if (existingBan?.isPermanent) {
    return res.status(403).json({ message: "You've been permanently banned. Go find somewhere else to be." });
  }
  const [recentCount, hardlockCount] = await Promise.all([
    storage.countRecentSessionsByIp(clientIp, 60),    // 60 = MINUTES, not seconds
    storage.countRecentHardlocksByIp(clientIp, 60),
  ]);
  if (recentCount >= 10 || hardlockCount >= 3) {
    const ban = await storage.recordIpOffense(clientIp);
    if (ban.isPermanent) {
      return res.status(403).json({ message: "You've been permanently banned. Go find somewhere else to be." });
    }
    if (ban.offenseCount >= 2) {
      return res.status(429).json({ message: "Final warning: further abuse will result in permanent restriction." });
    }
    return res.status(429).json({ message: "Too many requests. Please wait before submitting again." });
  }
}
```

### 2.2 What happens on a third strike

`server/storage.ts:2182-2194`:

```ts
.onConflictDoUpdate({
  target: ipBans.ip,
  set: {
    offenseCount: sql`${ipBans.offenseCount} + 1`,
    isPermanent: sql`(${ipBans.offenseCount} + 1) >= 3`,
    updatedAt: new Date(),
  },
})
```

**Three offenses → `isPermanent: true`**. There is no `expiresAt`. The ban schema (`shared/schema.ts:241-249`) has no expiry column at all:

```ts
export const ipBans = pgTable("ip_bans", {
  id: serial("id").primaryKey(),
  ip: text("ip").notNull().unique(),                              // ← .unique() = ONE row per IP
  offenseCount: integer("offense_count").notNull().default(1),
  isPermanent: boolean("is_permanent").notNull().default(false),
  bannedAt: timestamp("banned_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});
```

### 2.3 What removes a ban

Exactly one mechanism (`server/routes.ts:5754-5762`):

```ts
app.delete("/api/admin/bans/:ip", async (req, res) => {
  if (!(await requireAdminToken(req, res))) return;
  const ip = decodeURIComponent(req.params.ip);
  await storage.removeIpBan(ip);
  …
});
```

**Admin-only.** No public self-service. No automatic expiry. No scheduled cleanup job (verified: `server/lib/jobs/`, `server/lib/cron/`, `server/scheduled/` don't exist; ripgrep for `cleanup.*ban` / `expire.*ban` returns nothing). A permanent ban sits in the table forever until an operator manually intervenes.

### 2.4 What the user sees

* `403 "You've been permanently banned. Go find somewhere else to be."` (literal copy)
* `429 "Final warning: further abuse will result in permanent restriction."`
* `429 "Too many requests. Please wait before submitting again."`

**No `Retry-After` header. No `X-RateLimit-*` headers.** Verified by grep over the entire ban block — no header-setting calls in the response path. The user has no programmatic or human-readable indication of how long to wait.

The frontend has no specific handling for these error strings either (verified: `rg "permanently banned|too many requests" client/` returns empty). Whatever generic toast/error component the app uses is what surfaces.

### 2.5 What "client IP" means in production

`server/index.ts:16`: `app.set("trust proxy", 1)`. So `getClientIp` (`server/routes.ts:263-266`) returns `x-forwarded-for[0]` from Replit's edge:

```ts
function getClientIp(req: any): string {
  const forwarded = req.headers["x-forwarded-for"] as string | undefined;
  return forwarded?.split(",")[0]?.trim() || req.ip || "unknown";
}
```

That value is whatever public IP the **client's egress proxy / NAT / carrier** presents. For users behind shared infrastructure, that IP is shared with everyone else on the same egress.

### 2.6 The keying is IP-only across the entire public surface

Every public rate-limit in the codebase is keyed on raw IP (verified via `rg "checkAndIncrementRateLimit\(" server/routes.ts`):

| Key prefix | Threshold | Window | Route |
|---|---|---|---|
| `invite-redeem:${ip}` | 30 | 60s | invite redeem |
| `access-req:${ip}` | 5 | 5min | access request |
| `feedback:${ip}` | 10 | 60s | feedback |
| `session-view:${ip}` | 15 | 60s | view own session |
| `baseline-repro:${ip}` | 10 | 60s | baseline reproduction |
| `cert-dl:${ip}` | 10 | 60s | certificate download |
| `pub-share-v:${ip}` | 30 | 60s | public share view |
| `cert-verify:${ip}` | 20 | 60s | certificate verify |
| `synth-view:${ip}` | 15 | 60s | synthesis view |
| `pub-scores:${ip}` | 10 | 60s | public scores |
| `pub-summary:${ip}` | 5 | 60s | public summary |
| `pub-proof:${ip}` | 15 | 60s | public proof |

There is no per-account, per-cookie, per-invite-code, or per-session-token alternative anywhere. **IP is the only signal.**

---

## SECTION 3 — Real-world failure scenarios for regular users

### 3.1 Small office behind corporate NAT

A 12-person office shares one public egress IP `X.Y.Z.W`. Each employee submits one prompt to evaluate the product:

| Submission # | Sent by | What happens |
|---|---|---|
| 1–10 | Employees A–J | Pass the gate; each creates a session |
| 11 | Employee K | `recentCount === 10` → 429 "Too many requests"; `ip_bans` row inserted with `offenseCount = 1` |
| Employee K reloads (no Retry-After to consult) | | Second attempt → 429 "Final warning"; offenseCount → 2 |
| 12 | Employee L (or K again) | offenseCount → 3 → `isPermanent = true` → 403 |
| Anyone from `X.Y.Z.W` afterward | | 403 forever, until operator manually `DELETE /api/admin/bans/X.Y.Z.W` |

The other 11 employees' sessions are unaffected (already created), but **no one from that IP can submit again**, including new visitors. The ban is invisible to the operator unless they happen to look at `/api/admin/ip-detail/:ip`.

### 3.2 Mobile carrier CGNAT

Mobile carriers (T-Mobile, Verizon, AT&T in the US; equivalents abroad) route potentially **thousands** of subscribers through the same public IPv4 via Carrier-Grade NAT. The gate cannot distinguish between subscribers behind the same CGNAT egress.

* Threshold: 10 sessions / 60 min from the carrier's egress IP.
* For an active CGNAT egress serving thousands of mobile users, 10 sessions/hour from the entire pool is a low ceiling.
* Three offenses → permanent ban affecting **every subscriber** on that egress until an admin clears it.
* The blocked subscribers have no visibility into why they specifically are affected. They see "permanently banned" with no recourse path in the response or the UI.

### 3.3 Public WiFi (cafes, conferences, libraries, hotels)

Same NAT architecture. A conference demoing the product self-DoSes within ~10 attempts. A library WiFi where one user happens to retry a few times can permanently block every other library patron from the product. **The ban survives all of them leaving and being replaced by new patrons hours, days, weeks later.**

### 3.4 A single user repeatedly retrying after a transient failure

If the product has any user-visible bug that prompts the user to retry (a stall, an unclear error, a confusing form validation), 10 retries in an hour = 429. 11th retry = "Final warning". 12th = permanent ban. The user has no idea their retry-after-frustration behavior triggered an irrevocable lockout.

### 3.5 Shared rate-limit consumption across unrelated routes

A single IP that does any combination of:

* 10 submissions to `/api/public/run`
* 15 session-view requests
* 30 share-view requests
* 10 certificate downloads
* 20 cert-verify calls

…all keyed independently per-IP. Ten people behind one NAT collectively driving normal product usage trigger multiple per-IP rate limits even before the 10-session cap on `/api/public/run` binds.

---

## SECTION 4 — Does the validation-lane fix help regular users?

**No.** The corrected design in `FIX_PLAN_GAP_ANALYSIS.md` §3 only adds an OFF-by-default signed-header bypass for the harness. It:

* Does not change the gate threshold (10 in 60 min)
* Does not add ban expiry
* Does not add `Retry-After` headers
* Does not introduce per-account / per-cookie / per-invite-code keying
* Does not improve the user-facing UX

After the validation-lane fix lands, regular users continue to face the same UX cliff documented in §3 above. The harness is unblocked; users are not.

---

## SECTION 5 — Smallest interventions that would actually help regular users

These are independent of the validation-lane fix and independent of each other. Listed smallest-first.

### 5.1 Add `Retry-After` and rate-limit headers (~5 lines, no schema change)

```ts
res.setHeader("Retry-After", "3600");
res.setHeader("X-RateLimit-Limit", "10");
res.setHeader("X-RateLimit-Remaining", "0");
res.setHeader("X-RateLimit-Reset", String(Math.floor(resetMs / 1000)));
return res.status(429).json({ … });
```

Cost: trivial. Effect: HTTP-spec-compliant clients (browsers, curl, the in-app frontend if updated) can show the user "try again in N minutes" instead of a wall. Doesn't change the gate at all.

### 5.2 Add `expiresAt` to `ip_bans` with tiered expiry (~25 lines + 1 migration)

```ts
// shared/schema.ts
expiresAt: timestamp("expires_at"),     // null = never expires (legacy permanent)
```

```ts
// storage.ts:recordIpOffense
const expiresAt = offenseCount === 1 ? hoursFromNow(1)
                : offenseCount === 2 ? hoursFromNow(6)
                : offenseCount >= 3  ? daysFromNow(7)
                : null;
```

```ts
// storage.ts:getIpBan — filter expired rows out at read time
.where(and(eq(ipBans.ip, ip), or(isNull(ipBans.expiresAt), gt(ipBans.expiresAt, new Date()))))
```

Cost: small. Effect: a NAT egress that triggers a permanent ban recovers automatically in 7 days instead of forever. Operator can still manually `DELETE /api/admin/bans/:ip` for early release. Truly malicious traffic that re-offends after expiry escalates again.

This single change converts an irrevocable UX cliff into a temporary one and aligns the system with how every other production rate-limiter on the public Internet works.

### 5.3 Per-cookie / per-session-token secondary key (medium change)

Use `userSession.id` (or the session-token cookie hash) as the primary throttle key when present, falling back to IP only for unauthenticated traffic. This means:

* A single bad-actor cookie behind a NAT can be banned without affecting other users on the same NAT.
* Raises the effective per-IP threshold for legitimate NAT'd users proportionally to the number of distinct sessions behind that IP.
* Requires populating cookie/token at gate time and adding a new schema column (`session_bans` or extending `ip_bans`).

Larger surface; out of scope for a "smallest correct" fix but the right long-term direction.

### 5.4 NAT-aware threshold raising (larger)

Track distinct user-agent + cookie counts per IP over the rate-limit window. If the diversity behind an IP suggests NAT (e.g., >3 distinct user-agent fingerprints in the last hour), raise the threshold proportionally. Complex; defer.

### 5.5 Frontend handling of the 429/403 responses (small client-side change)

The current copy ("Go find somewhere else to be.") is hostile and provides no recourse. Even without changing the gate, the frontend could:

* Detect the 429/403 pattern and show "Your network has temporarily exceeded the rate limit. This often happens on shared WiFi or corporate networks. Please try from a different network or contact support."
* Surface a contact path for the operator to manually clear bans.
* Honor `Retry-After` (depends on §5.1 landing first).

Cost: small. Effect: dramatically better UX for affected users.

---

## SECTION 6 — Scope: in or out of Task #1199?

**Out of scope.** Task #1199 is "produce planning artifacts for the production validation failure". The findings here are a side-effect of the diagnosis (the gate's failure mode for the harness exposed how it behaves for everyone). They are not part of the validation-lane fix and addressing them does not unblock the harness.

**Should be tracked separately.** The §5.1 + §5.2 combination is a small, safe, high-impact intervention that should be a follow-up project task in its own right. I am not proposing it inside the Task #1199 fix because:

* It changes runtime semantics for normal users (even if the change is unambiguously better, it's a behavior change).
* It requires a schema migration.
* It deserves its own design + review pass.
* Mixing it into the Task #1199 validation-lane fix would couple two unrelated concerns and make both harder to review.

---

## SECTION 7 — Honest summary

I spent the first three documents in this directory analyzing how to get the harness past the gate, and that single-mindedness obscured a more important fact: the same gate is, today, capable of permanently banning every user behind a corporate NAT, mobile CGNAT, or public WiFi after as few as 13 submissions in an hour, with no automatic recovery, no `Retry-After` header, no UI guidance, and a hostile user-facing message ("Go find somewhere else to be.").

The validation-lane fix in `FIX_PLAN_GAP_ANALYSIS.md` solves the harness problem and only the harness problem. It is correct as far as it goes, but it does not address what regular users experience.

If a follow-up task is opened for the regular-user surface, the smallest-correct intervention is **§5.1 + §5.2 together** (~30 lines + 1 schema migration): emit `Retry-After` headers and add tiered expiry to `ip_bans`. That alone converts the current "permanent silent lockout for shared-network users" failure mode into "temporary throttle with programmatic recovery", without weakening anti-abuse against actually-malicious traffic.

I should have surfaced this in the original `DIAGNOSIS_PACKET.md`. It was visible in the same code I was reading. I'm flagging it now because you asked the right question.
