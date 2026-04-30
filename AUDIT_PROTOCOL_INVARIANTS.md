# Protocol Invariant Audit — Task #1208

**Audit type:** Read-only repo-wide sweep. **No code changes.**
**Date:** 2026-04-30
**Scope of invariants audited (verbatim from task #1208):**

> One protocol engine. **User**, **admin**, and **benchmark** modes may differ ONLY in:
> access policy / visibility / rate-limits / metrics / controls.
> They MUST NOT differ in: phase routing, synthesis, validators, the truth-integrity gate, source precedence, the final answer body, or publication.
>
> **Public answers must come only from the canonical protocol path.**
> `standardOutput` is the **baseline-only** sidecar — never the protocol answer.
> **Live validation must use the public HTTP surface, not DB / internal helpers.**

**Severity rubric:**

| Code | Meaning |
|------|---------|
| **P0** | Wrong-answer or gate-bypass risk on the published path. Fix before next deploy. |
| **P1** | Distorts validation results or admits a mode-divergence on a forbidden axis (routing / synthesis / validators / gate / source precedence / publication). Fix in next planned release. |
| **P2** | Fragile pattern, weak audit trail, or contract drift risk. Track via separate task. |
| **OK** | Reviewed and compliant. Recorded for traceability. |

The companion machine-readable file is **`AUDIT_FINDINGS.json`**; the reproducible search-term log is **`AUDIT_SEARCH_LOG.md`**.

---

## Executive summary

The canonical protocol path (`phase-controller` → synthesis → `truthIntegrityGate` → `assemblePublicResponse` → `finalization-gate` → persisted publication state) **does not branch on `executionMode`, `isAdmin`, `isAdminRun`, or `isTestRun`** at any of the gate, source-precedence, or publication call sites. Five of the seven invariants pass cleanly.

Two real divergences were found:

1. **F-001 (P1)** — `test-mode-executor.ts` hardcodes `isAdminRun: true` for every phase context, which flows through `retry-manager` into `validatePhaseOutput` and **lowers the `phase_20` completeness threshold from 100 → 50 words**. This is a validator that differs by mode, in direct violation of the invariant.
2. **F-002 (P1)** — `public-response-for-session.ts` (truth-integrity gate ladder) is contractually permitted to publish `standardOutput` as the public answer body when synthesis fails. This conflicts with the strict reading of "standardOutput is baseline-only, never the protocol answer" and needs an explicit policy decision (either codify baseline-as-answer-with-honest-failure-banner OR force WITHHOLD when synthesis is unavailable).

Three P2 items are tracked: `forcePublicView` admin lane, `X-Validation-Bypass` throttle bypass, and the dev QA scripts that read the `sessions` table directly instead of polling `/api/sessions/:id/status`.

---

## Findings

### F-001 — `isAdminRun: true` hardcoded in test-mode executor relaxes a validator threshold (P1)

**Invariant violated:** validators may not differ by mode.

**Evidence (line-level):**

`server/lib/runtime/test-mode-executor.ts` (full file is 45 lines)
```ts
20:  const phaseContexts: PhaseExecutionContext[] = phases.map((phase, index) => ({
21:    sessionId,
22:    phaseDefinition: phase,
…
30:    isAdminRun: true,
31:  }));
```

`server/lib/runtime/types.ts:53` — `isAdminRun?: boolean;` declared on `PhaseExecutionContext`.

`server/lib/runtime/retry-manager.ts`
```
 580:          { shielded: true, userInput: ctx.userInput, isAdminTestMode: ctx.isAdminRun === true },
1168:      validation = validatePhaseOutput(output, phase, ctx.inputContentType ?? "factual", ctx.analysisType, { shielded: true, userInput: ctx.userInput, isAdminTestMode: ctx.isAdminRun === true });
```

`server/lib/runtime/validators/index.ts`
```
553:  options?: { shielded?: boolean; userInput?: string; isAdminTestMode?: boolean }
559:  const isAdminTestMode = options?.isAdminTestMode === true;
560:  const completenessMinWords = (phase.id === "phase_20" && isAdminTestMode) ? 50 : 100;
```

**Impact:** Any session created through the admin "Test Run" entry point (`/api/admin/test-run`, which executes via `runTestMode`) is validated against a different completeness rule on `phase_20` than a regular user session. This is exactly the failure mode the invariant forbids: the validator's verdict on the same output text changes depending on whether the run was launched as a test.

**Recommended fix (separate task, NOT safe-now):**
Remove `isAdminRun: true` from the executor AND drop the `isAdminTestMode` parameter from `validatePhaseOutput` so the 100-word threshold applies in every mode. The right place to relax acceptance criteria for an internal probe is at the test harness layer (assert against the same validator output but lower the pass bar), never inside the validator itself.

**Severity:** **P1**. Distorts validation. **Safe-now-or-separate-task: separate task.**

---

### F-002 — Truth-integrity gate may publish `standardOutput` as the answer body (P1)

**Invariant tension:** "Public answers must come only from the canonical protocol path" + "`standardOutput` is baseline-only, never the protocol answer."

**Evidence:**

`server/lib/runtime/output/public-response-for-session.ts` (lines 220-253)
```ts
220: // it to the assembler. When the synthesis ladder degraded to the canned
221: // "no usable answer" envelope (or emitted a body that was substantively
…
225: // contract is: pick the FIRST substantive-safe body in the ladder
226: //   synthesizedOutput → standardOutput → snapshot recovery → null.
…
229:  const baseline = (session.standardOutput as string | null) || null;
…
248:  const gateResult = truthIntegrityGate({
249:    synth: synthesized,
250:    baseline,
251:    advisoryRecovery,
252:    validatorOptions,
253:  });
```

Gate definition: `shared/truth-integrity.ts:1145 truthIntegrityGate(...)`. The gate accepts `baseline` as a candidate and selects among `synth / baseline / advisoryRecovery / withhold` per its arbitration. Storage-layer log lines confirm baseline-as-answer is a real runtime path:

`server/storage.ts`
```
3001-3005: // BASELINE CONTRACT: standardOutput (raw) is being used AS synthesizedOutput (derivative).
3005:   console.log(`[BASELINE-CONTRACT] Session ${sessionId}: standardOutput used as synthesizedOutput fallback (null synthesis path). Raw baseline length=${fallback!.length}. Intentional degradation path.`);
```

The chosen-source label is exposed via `[PUBLIC-FALLBACK] site=for-session session=… chose=baseline …` (public-response-for-session.ts:266-271) and on the typed response as `truthIntegrity.metadata.publicFallback.source`.

**Impact:** When synthesis is unusable, the user-facing `PublicResponse.answer` can equal `session.standardOutput` (the plain-AI baseline). The system labels the event in metadata + log, downgrades posture/confidence, and applies banned-language + naked-estimate filters — but the **body the user reads is the baseline, not a protocol-produced answer**. This conflicts with a strict reading of the invariant.

**Recommended fix (separate task):**
Pick one of:
1. **Codify** the contract: amend the invariant to read "the gate may publish baseline as the answer when synthesis is unrecoverable, provided `chosenSource = baseline` is recorded on the persisted publication state and the assembler downgrades posture to `provisional` or lower." Add a contract test that asserts the metadata is always present when source ≠ synth.
2. **Tighten**: refuse baseline-as-answer; force `WITHHOLD` whenever synth is null/unsafe. This loses the "perfectly serviceable baseline" recovery but matches the invariant verbatim.

**Severity:** **P1**. Source-precedence ambiguity on the published path. **Safe-now-or-separate-task: separate task** (policy decision, not a code-only change).

---

### F-003 — Admin `forcePublicView` lane (P2)

**Evidence:** `server/routes.ts`
```
16164:      const forcePublicView = isAdminRaw && req.query.forcePublic === "true";
16165:      const isAdmin = isAdminRaw && !forcePublicView;
```

**Reading:** When an admin appends `?forcePublic=true` to `/api/sessions/:id/view`, the handler treats the request as non-admin so the response goes through the public serializer (`serializeSessionViewForPublic`, public-serializers.ts:293). It does **not** bypass the gate, change protocol path, or alter the answer body — it only flips the visibility envelope.

**Why P2, not OK:** the lane is enforced inline rather than via the centralized middleware (`server/lib/admin-access-control/middleware.ts`). A future refactor that touches `isAdminRaw` could silently re-elevate the response. There is no contract test pinning "`forcePublic=true` → `isAdmin === false` in the serializer output."

**Recommended fix (separate task):** Add a contract test `tests/contracts/admin-force-public-view.test.ts` that asserts `serializeSessionViewForPublic({…}, isAdminOverride=false).isAdmin === false` AND that the response payload survives `validateNoAdminLeak`.

---

### F-004 — `X-Validation-Bypass` throttle lane (P2 / OK with note)

**Evidence:**

`server/lib/validation-bypass.ts` (full file 122 lines)
```
17-21: //   - When the env var `VALIDATION_BYPASS_SECRET` is unset OR empty,
       //     `verifyValidationBypass` ALWAYS returns `{ ok: false }`. This makes
       //     the bypass surface OFF by default in every environment that has not
       //     explicitly opted in.
22-25: //   - The HMAC payload is `${clientIp}:${utcDay}` (UTC day = `YYYY-MM-DD`).
83:    const secret = process.env.VALIDATION_BYPASS_SECRET;
84:    if (!secret) return FAIL;
```

`server/routes.ts` — three call sites, all gate `if (!bypass.ok)` BEFORE rate-limit increment:
```
10181-10207: /api/public/invite/redeem
12881-12898: /api/public/run
14468-14480: /api/public/run-comparison
```

**Reading:** Bypass is off-by-default (HMAC over IP+UTC-day, fail-closed when env var unset). The middleware docblock states **"the request still flows through the normal user-mode session creation path with NO admin promotion"** — i.e. the bypass affects throttle/anti-abuse only. The invariant explicitly permits rate-limit divergence as a control axis.

**Why P2 (not OK):**
1. The bypass-lane skip happens BEFORE `recordIpOffense`, so abusive bursts from a compromised token leave no offense counter — the only audit signal is the `[validation-bypass]` `console.info` line.
2. There is no programmatic `bypass_used` counter on the persisted run row, so cross-correlation between a published session and "was this run bypassed?" requires log scraping.

**Recommended fix (separate task):** Add an integer `bypass_used_count` to the per-IP analytics row written by the rate-limit cleaner OR persist `bypassUsed: true` on the session row when the request used the lane. This preserves the existing throttle exemption while making bypass usage queryable.

---

### F-005 — QA dev scripts read `sessions` table directly instead of polling HTTP (P2)

**Invariant:** "Live validation must use public HTTP, not DB/internal helpers."

**Evidence (dev harness only — no production validation harness violates):**

```
scripts/qa/single-prompt-runner.ts:128:    const [row] = await db.select({ status: sessions.status }).from(sessions).where(eq(sessions.id, sessionId));
scripts/qa/single-prompt-runner.ts:387:    const [row] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
scripts/qa/seven-prompt-runner.ts:234:    const [row] = await db.select({ status: sessions.status }).from(sessions).where(eq(sessions.id, sessionId));
scripts/qa/seven-prompt-runner.ts:584:    const [row] = await db.select().from(sessions).where(eq(sessions.id, sessionId));
scripts/qa/_check-session.ts:20:    const [s] = await db.select().from(sessions).where(eq(sessions.id, SESSION_ID));
scripts/qa/inspect.ts:29:  const rows = await db.select().from(sessions).where(inArray(sessions.id, ids));
scripts/audit/rerun-2026-04-28-corrected.ts:76:    const session = await storage.getSession(item.sessionId);
scripts/audit/rerun-2026-04-28-postfix.ts:94:    const session = await storage.getSession(item.sessionId);
scripts/audit/phase-e-concurrency.ts:142:    const [stoppedSession] = await db.select().from(sessions).where(eq(sessions.id, stopSession));
```

**Compliant counter-evidence:** The canonical persona-stress validation harness (`scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts`) goes through `scripts/qa/_lib.ts` HTTP helpers, sends `X-Validation-Bypass`, and refuses to emit a GO/NO-GO verdict against any non-production target (lines 1094-1118). It explicitly avoids direct DB reads for validation purposes.

**Reading:** The DB reads above are status polling and post-run capture for **dev / inspection** workflows, not production validation. They are still risky because they bypass the public DTO serializer — a script that reads `session.synthesizedOutput` directly will see fields the user never sees, and a future schema change could mask a real bug from the harness.

**Recommended fix (separate task):** Replace `db.select(...sessions...)` polling in `scripts/qa/single-prompt-runner.ts`, `seven-prompt-runner.ts`, and `audit/phase-e-concurrency.ts` with HTTP calls to `/api/sessions/:id/status` (or `/view`). Keep `_check-session.ts` / `inspect.ts` as explicit DB-debug helpers but rename them with an `_inspect_` prefix so they cannot be confused with validation runners.

---

### F-006 — Legacy benchmark-mode weak cache (OK with note)

**Evidence:** `server/lib/runtime/phase-controller.ts:316-330`
```
316: // ─────────────────────────────────────────────────────────────────────────────
317: // Legacy benchmark-mode weak cache.
…
321: // runtime path. The weak Map below is retained ONLY for benchmark-mode
322: // A/B parity (executionMode === "benchmark") so the bench-suite kill
323: // switch `BENCH_DISABLE_CACHING` can still flip a measurable cache on
324: // and off at the canonical wiring site asserted by
325: // `tests/contracts/bench-kill-switch-wiring.test.ts`.
```
Read/write sites: `phase-controller.ts:7617-7770`. Authoritative reuse cache is `phase-reuse-cache.ts` (Task #906).

**Reading:** The `executionMode === "benchmark"` weak Map is a **performance** A/B harness; it does not change phase routing, validators, gates, source precedence, or publication. Asserted by `tests/contracts/bench-kill-switch-wiring.test.ts`. **OK.**

---

### F-007 — Truth-integrity gate has no mode forks (OK)

**Evidence:**
- `server/lib/runtime/output/public-response-for-session.ts` — searched for `executionMode | isAdmin | isTest | benchmark | forceDe` → **0 hits**.
- `server/lib/runtime/finalization-gate.ts` — same search → **0 hits**.
- `shared/truth-integrity.ts:1145 truthIntegrityGate` — signature takes `{ synth, baseline, advisoryRecovery, validatorOptions }` only; no mode parameter.
- `gateResult.body` is handed to `assemblePublicResponse` unconditionally (public-response-for-session.ts:293,300) — including the WITHHOLD envelope from `shared/terminal-outcome.ts:CANONICAL_WITHHOLD_FINAL_ANSWER`.

**Reading:** Gate, finalization, and assembler are mode-blind on the published path. **OK.**

---

### F-008 — `assert-pipeline-invariants` legacy `hasBypassBug` skip (OK)

**Evidence:** `server/lib/runtime/output/assert-pipeline-invariants.ts:13, 94, 321, 351, 363-370`
```
13: //   - Sessions tagged hasBypassBug=true are skipped (legacy rows from
94: //  `hasBypassBug = true` (legacy from #1168) are skipped at the
…
363:  if (outcome.hasBypassBug === true) {
367:        `[ASSERT-PIPELINE-INVARIANTS] skipped sessionId=${outcome.sessionId} caller=${callerLabel} reason=hasBypassBug`,
370:    return { violations: [], skipped: true, skippedReason: "hasBypassBug" };
```

**Reading:** Skip is documented and applies only to legacy rows that pre-date the Task #1168 invariant. New rows cannot set `hasBypassBug = true` (no writer in the codebase outside the legacy backfill). **OK.**

---

### F-009 — Admin `force-resume` / `force-fail` are admin-only controls (OK)

**Evidence:**
- `server/routes.ts:4669` — `app.post("/api/admin/sessions/:id/force-resume", …)`
- `server/routes.ts:4756` — `app.post("/api/admin/sessions/:id/force-fail", …)`
- `server/lib/admin-access-control/route-inventory.ts:24,25` — both registered as `policy: "admin-only", returnsSessionData: false`.

**Reading:** These are operational controls (the invariant explicitly allows admin/user to differ in "controls"). They do not write the answer body, do not affect the gate, do not change source precedence — they only flip `status` and `currentPhaseIndex`. The next protocol step replays the canonical engine. **OK.**

---

### F-010 — Public DTO allowlist is correct (OK)

**Evidence:** `server/lib/admin-access-control/public-serializers.ts:42-61, 277, 300`
- `SESSION_VIEW_ALLOWED_KEYS` includes `standardOutput`, `protocolOutput`, `displayMode`, `isAdmin`.
- `serializeSessionViewForPublic(payload, overrideIsAdmin)` always sets `output.isAdmin = overrideIsAdmin === true ? true : false` — admin status is never inherited from the payload.
- `executionMode` appears in `REPORT_METADATA_ALLOWED_KEYS:277` — visibility-only, allowed by the invariant ("metrics" axis).
- Every serializer call ends in `validateNoAdminLeak(serialized)` (e.g. line 36).

**Reading:** Public surface is a strict allowlist with a leak-validator post-check. **OK.**

---

## What was NOT found (negative evidence)

The following risky patterns were searched and produced **0 hits** in the runtime code path:

| Pattern | Search | Result |
|---|---|---|
| `isTestRun` flag | `\bisTestRun\b` in `server/`, `shared/` | 0 hits (the type only carries `isAdminRun`) |
| Forking on `executionMode` inside the gate | `executionMode` in `public-response-for-session.ts`, `finalization-gate.ts`, `assert-pipeline-invariants.ts` | 0 hits |
| `synthesizedOutput` written directly to `res.json` | `res\.json.*synthesizedOutput` in `server/routes.ts` | 0 hits |
| `manualOverride` flags | `\bmanualOverride\b` repo-wide | 0 hits |
| Public route exposing internal-only fields | `validateNoAdminLeak` failures in serializers | none reachable in current code paths |

These are recorded so a future audit can re-run the same searches and confirm the absence has been preserved.

---

## Findings index

| ID | Title | Severity | Safe-now / Separate-task |
|----|-------|----------|--------------------------|
| F-001 | `isAdminRun: true` lowers `phase_20` validator threshold | **P1** | Separate task |
| F-002 | Gate may publish `standardOutput` as the answer body | **P1** | Separate task (policy decision) |
| F-003 | Admin `forcePublicView` lane lacks contract test | P2 | Separate task |
| F-004 | `X-Validation-Bypass` throttle lane lacks queryable counter | P2 | Separate task |
| F-005 | QA dev scripts read `sessions` table directly | P2 | Separate task |
| F-006 | Legacy benchmark-mode weak cache | OK (with note) | — |
| F-007 | Truth-integrity gate / finalization have no mode forks | OK | — |
| F-008 | `assert-pipeline-invariants` legacy `hasBypassBug` skip | OK | — |
| F-009 | Admin `force-resume` / `force-fail` are admin-only controls | OK | — |
| F-010 | Public DTO allowlist is correct | OK | — |

**No P0 findings.** Two P1 items are tracked for follow-up tasks.
