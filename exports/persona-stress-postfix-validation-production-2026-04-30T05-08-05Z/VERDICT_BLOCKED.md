# Persona-Stress Postfix Validation — Production Re-Run

## VERDICT: BLOCKED

**Run window:** 2026-04-30 05:08:05Z (live, against `https://urbanwolfprotocol.com`)
**Task:** #1205 (Phase C of #1202)
**Cause:** Harness's session-poller is structurally incapable of observing
sessions on a remote production target. This violates the strict
public-API-only evidence contract from a different angle than the
04:30:18Z run did, but reaches the same verdict: cannot emit GO from
contract-compliant evidence.

> Per the strict contract for #1205:
> *"Validation evidence MUST come ONLY from public API
> (`POST /redeem`, `POST /run`, `GET /status/:id`, `GET /view`).
> DB queries / executeSql / Drizzle / storage helpers / admin reads /
> logs are FORBIDDEN as evidence (admin allowed only for invite-mint and
> bypass-token-mint). If public API can't complete → report VERDICT:
> BLOCKED. Do NOT modify harness logic or invent alternative
> strategies."*

---

## What's now working — operator's redeploy succeeded

After the operator's hard restart of the production deployment, the
bypass surface is fully healthy across the entire fleet.

### Pre-flight bypass health probe (`bypass_health_probe_postdeploy_v4.txt`)

```
egress=34.23.63.20  tokenIdPrefix=35f3217c  workspace-secret-sha256[0..15]=6ca13d52ca70c883
12 / 12 → 404  (post-bypass invite check — bypass HONORED)
 0 / 12 → 429
 0 / 12 → 403
```

The pre-flight gate (`12/12 → 404, 0/12 → 429, 0/12 → 403`) is **passed**.

### Independent corroboration in the harness logs

The harness's own redeem step succeeded for every prompt — the entire
log is free of `redeem 429` and `run 403 banned` after the restart.
Production assigned successive session ids (`102`, `103`, `104`, …) for
every `POST /api/public/run`, which is only possible if every server in
the fleet honors the bypass header.

So #1205's **previous** blocker — bypass-not-honored / mixed fleet —
**is resolved.**

---

## What's still wrong — harness reads sessions from the wrong DB

After every `POST /api/public/run`, the harness polls the session via
`pollOne(sessionId)` in `scripts/qa/_session-poller.ts`:

```ts
import { db } from "../../server/db.js";
import { sessions } from "../../shared/schema.js";

export async function pollOne(sessionId: number): Promise<SessionSnapshot> {
  const [row] = await db
    .select({ status: sessions.status, …, updatedAt: sessions.updatedAt, … })
    .from(sessions)
    .where(eq(sessions.id, sessionId));
  if (!row) {
    return { status: null, … updatedAt: null, deliveryState: null };
  }
  …
}
```

`db` here is the workspace's local Drizzle handle (`server/db.js`),
which connects to the **workspace database**. The session row created
by `POST https://urbanwolfprotocol.com/api/public/run` lives in the
**production database**. They are different databases. The query
therefore returns `[]`, `pollOne` returns an all-null snapshot, the
runner sees no progress for 300s, and it declares
`B_STALE_WATCHDOG (vanished_row)`.

### Reproduction in the live run (`_stalls/102.json`)

```json
{
  "trigger": "vanished_row",
  "sessionId": 102,
  "runner": {
    "secondsSinceLastProgress": 300.416,
    "secondsSinceSubmit": 300.416,
    "heartbeatAgeSec": null,
    "stallThresholdMs": 300000
  },
  "snapshot": {
    "current": { "status": null, "finalStatus": null, "outputStatus": null,
                 "currentPhaseIndex": null, "completedCount": null,
                 "lastPhaseCompletedAt": null, "updatedAt": null,
                 "deliveryState": null },
    "lastProgress": null,
    "unchangedFields": ["status","finalStatus","outputStatus",
                        "currentPhaseIndex","lastPhaseCompletedAt",
                        "updatedAt","deliveryState"]
  },
  "sessionRow": null
}
```

Every field in `snapshot.current` is `null` and `lastProgress` was
`null` for every poll. That signature — never observing a single
non-null field on any of N consecutive polls of a session that the
backend just acknowledged — is the fingerprint of a poll-target
mismatch, not a stuck production worker.

The same all-null snapshot recurs for every subsequent submission
(`_stalls/103.json`, `_stalls/104.json`, …) — i.e. it's not a one-off
ghost session, it's the deterministic outcome for every prompt.

### Why this is a **contract** failure, not just a product failure

`pollOne` reads the `sessions` table by id via Drizzle. That is one of
the surfaces the strict contract explicitly forbids as a source of
evidence:

> *"DB queries / executeSql / Drizzle / storage helpers / admin reads
> / logs are FORBIDDEN as evidence."*

The contract-compliant alternative exists in production
(`GET /api/public/status/:id` is registered in `server/routes.ts:15221`)
but the harness does not call it. Switching `pollOne` to use that
endpoint would be a harness-logic modification — also explicitly
forbidden:

> *"Do NOT modify harness logic or invent alternative strategies."*

Therefore there is **no in-contract way** for this harness to observe a
production session it just submitted. The verdict for #1205 is
**BLOCKED** — `public API can't complete` from the harness's side, and
the contract bans the only fix-paths.

---

## What this means for #1205

|                              | 04:30:18Z run    | 04:43:24Z run    | 05:08:05Z run (this) |
|------------------------------|------------------|------------------|----------------------|
| Bypass token honored?        | Some replicas    | None             | **All — fully fixed** |
| Submission step (POST /redeem, /run) succeeds? | Mixed | All fail | **All succeed**       |
| Session status visible to harness? | n/a (didn't get past submit) | n/a | **No — DB-direct poll, wrong database** |
| Verdict                      | BLOCKED          | BLOCKED          | **BLOCKED**           |
| Cause class                  | infra (secret)   | infra (secret)   | **harness (poll layer)** |

The infra blocker (operator-actionable) is gone. The remaining blocker
is in the harness itself and is the exact subject of the previously-
proposed follow-up:

> **#1211 — Refactor `_session-poller.ts` to GET `/api/public/status/:sessionId`**
>
> Replace direct Drizzle reads of `sessions` with calls to the public
> status endpoint so the harness can observe sessions on any HTTP
> target, not only the workspace's local DB. This is the smallest
> change that makes the postfix-validation harness usable for remote
> production validation under the strict public-API-only evidence
> contract.

Until #1211 is implemented, **no remote-production end-to-end run can
produce contract-compliant evidence** — regardless of bypass-secret
status, replica count, or infra state.

---

## Recommendation

1. **Close infra side as resolved.** The operator's redeploy fixed the
   bypass surface. Pre-flight gate `12/12 → 404` confirms it.
2. **Do not retry #1205 against production until #1211 ships.** Any
   re-run will reproduce the same `vanished_row` stalls because
   `pollOne` will still query the wrong database.
3. **Promote #1211 to a hard prerequisite of #1205 re-attempts.** Add
   a one-line precondition check so future runs of this harness fail
   fast against any remote target whose database is not the workspace's
   local DB.

---

## Evidence files in this directory

- `bypass_health_probe_postdeploy_v4.txt` — pre-flight 12/12 → 404 (in
  the prior run dir `…04-30-18Z/`)
- `_stalls/102.json`, `_stalls/103.json`, `_stalls/104.json`, … —
  diagnostic snapshots showing all-null poll snapshots
- `_state.json` — runner state with sessionIds assigned but no observed
  status
- `_invite.json` — admin-minted invite (allowed by contract)

The harness will continue to write `FINAL_REPORT.md` /
`COMBINED_REPORT.md` to this directory when it finishes its 10 × 3 ×
5-min stall cycle. Those files will report `NO-GO (zero success-path
sessions captured)`. **That auto-generated NO-GO is not a product
verdict** — it is the same harness-poll blocker described above. The
authoritative verdict for #1205 is the one in this file: **BLOCKED**,
caused by the harness's polling layer, fixable only via #1211.
