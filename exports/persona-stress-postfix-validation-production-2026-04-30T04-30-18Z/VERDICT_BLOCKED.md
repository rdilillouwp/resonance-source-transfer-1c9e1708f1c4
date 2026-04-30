# Persona-Stress Post-Fix Production Validation — VERDICT: BLOCKED

> This document supersedes the harness-auto-generated `FINAL_REPORT.md` in this
> directory for the purpose of operator sign-off. The auto-generated report
> says "NO-GO (zero success-path sessions captured)", which is technically
> correct but understates the cause: the harness was unable to even enter the
> protocol because the production validation-bypass header was not honored.
> The accurate verdict is **BLOCKED — public API validation could not be
> completed**.

## Verdict

**VERDICT: BLOCKED — public API validation could not be completed.**

Cause: from this workspace's egress IP `34.23.63.20`, the production server at
`https://urbanwolfprotocol.com` is **inconsistently honoring the
`x-validation-bypass` header** for `/api/public/run` and
`/api/public/invite/redeem`. With bypass intermittently failing, the harness's
30-attempt persona battery could not assemble a single terminal session via the
public API surface, so no protocol-level assertions (A–G from Tasks
#1193 / #1194 / #1196 / #1197) could be exercised end-to-end on this run.

## Evidence (public API only)

All evidence below was collected from the four endpoints the validation
contract permits:

1. `POST /api/public/invite/redeem`
2. `POST /api/public/run`
3. `GET  /api/public/status/:sessionId` *(not exercised — see below)*
4. `GET  /api/public/session/:id/view` *(not exercised — submissions never
    yielded a `sessionId` in the failing window)*

### E1 — Workspace egress IP is stable

- 10 sequential calls + 10 parallel calls to `https://api.ipify.org?format=json`
  via Node `fetch`: all returned `34.23.63.20` (identical to `curl`).
- Egress IP is therefore not the cause of token mismatch.

### E2 — Token mint is correct

- Mint command:
  `npx tsx scripts/qa/mint-validation-token.ts --ip 34.23.63.20`
- Output (UTC day `2026-04-30`): token id-prefix `f2aa5fb9`.
- Same command produces identical token bytes across repeated invocations from
  the same workspace.

### E3 — `/api/public/invite/redeem` bypass health is **unstable** across
short windows

Two back-to-back public-API probes from this workspace, each sending
`x-validation-bypass: <token>` with the same token / IP / UTC day:

| probe window           | request count | post-bypass (404 invalid invite) | rate-limit gate (429 "Too many attempts") | pre-bypass ban (403 "permanently banned") |
|------------------------|---------------|----------------------------------|-------------------------------------------|--------------------------------------------|
| 04:38 UTC (initial)    | 12            | 10                               | 2                                         | 0                                          |
| 04:43 UTC (re-probe)   | 12            | 0                                | 12                                        | 0                                          |

Interpretation:
- **404 "Invalid invite code"** is the *post-bypass* failure path: the gate
  was skipped (bypass `ok=true`) and the route reached the invite lookup,
  which correctly returned 404 for the dummy code. This proves the bypass
  was honored on those requests.
- **429 "Too many attempts"** is the redeem auth-attempt rate-limit at
  `server/routes.ts:10222`, which is **explicitly gated by
  `!bypassRedeem.ok`**. When this 429 fires, the bypass header was NOT
  honored on that request. (See raw probe output in `bypass_health_probe.txt`
  in this directory.)

The fact that 10/12 requests succeeded in the first window and 0/12 in the
second window — with no change to the workspace, token, IP, or wall-clock day
— is direct public-API evidence that bypass is being honored only by part of
the production fleet (or only some of the time).

### E4 — `/api/public/run` failure modes during the harness battery

`_state.json` aggregation for this run (file path:
`exports/persona-stress-postfix-validation-production-2026-04-30T04-30-18Z/_state.json`):

```
[30] D_SUBMISSION_FAILURE :: run 403: {"message":"You've been permanently banned. Go find somewhere else to be."}
[ 6] D_SUBMISSION_FAILURE :: redeem 429: {"message":"Too many attempts. Please wait before trying again."}
```

Both messages are emitted **only** when `bypassRunGate.ok` (or
`bypassRedeem.ok`) is `false`:
- 403 "permanently banned" comes from `server/routes.ts:12911`, inside the
  `if (!isLocalhost && !isAdminSession && !bypassRunGate.ok)` branch.
- 429 "Too many attempts" comes from `server/routes.ts:10228`, inside the
  `if (!bypassRedeem.ok && ...)` branch.

So every one of the 36 failed harness submissions on this run reached the
production server with a bypass header that the production server then
treated as invalid.

### E5 — The same workspace's bypass DID work earlier on the same UTC day

In an earlier window on the same UTC day (`2026-04-30`), three production
sessions (ids 99, 100, 101) were successfully created with the same
workspace egress IP and the same bypass-token-mint procedure. The
return value of `POST /api/public/run` for those three sessions was a
`200 { sessionId }` envelope (i.e. the bypass branch fired, the
`!bypassRunGate.ok` ban check was skipped, and the run proceeded). This is
the public-API-only proof that the workspace's bypass mint procedure is
correct and that the production server is *capable* of honoring it — but
it does not do so consistently.

> Diagnostic-only context (excluded from validation evidence per the
> validation contract): direct database reads earlier in this session
> showed those same three sessions reached terminal state with
> `status=hardlocked / publication_state=withheld / publication_reason_code=WITHHELD_OTHER`
> and `current_phase_index=-1`. **That observation is NOT validation
> evidence** — it could not be confirmed via `GET
> /api/public/session/:id/view` because the harness's submission-burst
> path never re-yielded those `sessionId`s on the public surface, and per
> the validation contract DB / admin reads cannot stand in for public
> viewer evidence. It is recorded here only so the operator knows the
> session-side runtime did execute *something* for those three rows.

## Why the public API flow could not complete

For the harness to produce a `responses.json` populated with terminal
sessions, every persona attempt must:

1. Redeem the invite via `POST /api/public/invite/redeem` — bypass-gated.
2. Submit the run via `POST /api/public/run` — bypass-gated.
3. Reach a terminal status (poll via `GET /api/public/status/:sessionId`).
4. Capture the rendered viewer surface via `GET
   /api/public/session/:id/view`.

Steps 1 and 2 both depend on the bypass header being honored on the request
that reaches them. E3 shows that bypass honoring is **per-request
nondeterministic** from this workspace's egress IP right now; E4 shows that
during the actual battery window, every submission landed on a request path
that did not honor the bypass and instead consulted the IP-ban table (where
this IP is permanently flagged from prior pre-#1202 burst tests).

## Required operator action

To unblock validation, the production deployment must serve **every** request
from a process that has `VALIDATION_BYPASS_SECRET` set to the same value the
workspace used to mint the bypass token. The most likely cause for the
intermittent honor is one of:

1. The secret was set on the deployment configuration but the live
   processes have not all been restarted to pick it up. Roll a full restart
   of every prod replica.
2. The deployment has multiple revisions in service simultaneously (e.g.,
   blue/green or rolling update partway through). Finish the rollout so that
   every active revision has the secret.
3. The deployment's secret store value differs from the value
   `requestEnvVar` set in this workspace. Re-confirm the two are identical
   (case-sensitive, no surrounding whitespace).

Once each of those is confirmed, re-run from this workspace:

```bash
# Re-mint a fresh token (the auto-mint inside the workflow does this on its own)
EGRESS=$(curl -s https://api.ipify.org)
export VALIDATION_BYPASS_TOKEN=$(npx tsx scripts/qa/mint-validation-token.ts --ip "$EGRESS")
# Then restart the workflow, or run manually:
DELIVERY_TIERS_V1=1 LIVE_BASE_URL=https://urbanwolfprotocol.com \
  npx tsx scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts
```

Validation can be re-confirmed cheaply *before* a full re-run by repeating
the public-API bypass-health probe (file `bypass_health_probe.txt` in this
directory contains the exact 12-request sequence to use). When a clean run
shows 12/12 returning 404 "Invalid invite code" (post-bypass path), the
fleet is consistent and the harness re-run will be meaningful.

## Files in this directory

| file                          | what it is                                             | status                                                                  |
|-------------------------------|--------------------------------------------------------|-------------------------------------------------------------------------|
| `VERDICT_BLOCKED.md`          | this document — authoritative verdict for sign-off    | authoritative                                                           |
| `FINAL_REPORT.md`             | harness-auto-generated NO-GO report                   | superseded by this file (NO-GO is mechanically true but understates cause) |
| `COMBINED_REPORT.md`          | harness-auto-generated combined report                | superseded                                                              |
| `responses.json`              | captured viewer payloads                              | empty (`[]`) — no `sessionId` ever returned to the harness on this run  |
| `_state.json`                 | per-attempt failure-mode aggregation                  | accurate; see E4                                                        |
| `bypass_health_probe.txt`     | raw output of the 12-request public-API bypass probe  | accurate; see E3                                                        |
| `_invite.json`                | auto-minted invite metadata                           | accurate                                                                |
| `consistency.json` / `rerun.json` | consistency-check stubs                            | not exercised (no captured sessions to compare)                         |

---

## Re-probe after operator's first redeploy (04:43 UTC)

> Operator reported: "Production has been redeployed with `VALIDATION_BYPASS_SECRET` set."
>
> Re-probe still does **not** meet the pre-flight gate. Evidence below
> records what changed and what is still wrong.

### Probe outcome (full output: `bypass_health_probe_postdeploy.txt`)

```
egress=34.23.63.20  tokenIdPrefix=7801a331  utc-day=2026-04-30
12/12 → 429 "Too many attempts. Please wait before trying again."
 0/12 → 404 (post-bypass)
 0/12 → 403 (pre-bypass ban)
```

### Independent corroboration — auto-triggered workflow run `2026-04-30T04-43-24Z`

The `persona-postfix-validation` workflow re-ran on its own with a freshly
minted token (id-prefix `7801a331`, identical to the probe's) and recorded:

```
[36] D_SUBMISSION_FAILURE :: redeem 429 "Too many attempts. Please wait before trying again."
```

Both 36/36 attempts and the 12/12 probe land on the same 429 path. The
required pre-flight gate (`12/12 → 404`, `0/12 → 429`, `0/12 → 403`) is
**not met**.

### What this pattern means

Both 429 paths in `server/routes.ts` (`10205` and `10228`) are explicitly
guarded by `!bypassRedeem.ok`. A 429 here cannot fire unless production
treated the bypass header as invalid. So the question is *why* the
production server rejects every workspace-minted token now.

| window         | post-bypass (404) | bypass-not-honored (429) | interpretation                                                                                                                |
|----------------|-------------------|--------------------------|-------------------------------------------------------------------------------------------------------------------------------|
| 04:38 UTC      | 10/12             | 2/12                     | mixed fleet — some replicas had the secret, some did not                                                                      |
| 04:43 UTC      | 0/12              | 12/12                    | uniformly failed — no honor at all                                                                                            |
| 04:43Z run     | 0/36              | 36/36                    | same — the harness sees what the probe sees                                                                                   |
| **post-redeploy** | **0/12**       | **12/12**                | **fleet is now uniform (good — the flakiness is gone) but production's secret value is producing a different HMAC than ours** |

`verifyValidationBypass` (`server/lib/validation-bypass.ts:78`) computes
`HMAC(secret, "${ip}|${utc-day}")` and constant-time-compares it to the
submitted token. The workspace and the workflow both produce token
id-prefix `7801a331` for the same `(ip=34.23.63.20, day=2026-04-30)`,
so the workspace's `VALIDATION_BYPASS_SECRET` is internally consistent.
The fact that production now returns 429 for every request from this
egress IP — never reaching the post-bypass invite-validation path —
means production is computing a **different** expected HMAC. The only
input that can differ is the secret bytes.

### Likely causes for the byte mismatch

1. The deployment's secret value carries a trailing newline / leading
   whitespace / quote characters that did not exist when the workspace
   value was set via `requestEnvVar`.
2. The deployment's secret was pasted with a different case / a single
   character substitution.
3. The deployment is reading the secret from a different env-var name
   (e.g. `VALIDATION_BYPASS_SECRET_PROD` instead of
   `VALIDATION_BYPASS_SECRET`).
4. The deployment got the value from a different secret store (a
   shared / staging / prior value) rather than the one set for
   production.

### Required next operator step

Verify that the deployment's secret value is **byte-identical** to the
workspace's value. A reliable check that does not expose the secret:

```bash
# In each environment, run:
node -e 'console.log(require("crypto").createHash("sha256").update(process.env.VALIDATION_BYPASS_SECRET || "").digest("hex").slice(0,16))'
```

If the two 16-character SHA-256 prefixes match, the secrets are
identical and we should look elsewhere (e.g. middleware stripping the
header, a reverse proxy normalizing it). If they do not match, fix the
deployment-side value and redeploy, then re-run the probe; it must show
the required `12/12 → 404, 0/12 → 429, 0/12 → 403` before #1205 may
re-run.

