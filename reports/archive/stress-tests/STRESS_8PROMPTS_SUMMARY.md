# Task #739 — Live 8-Prompt Stress Test Summary

Run timestamp: 2026-04-17 19:08–19:12 UTC
Base: http://localhost:5000 (live dev server, real OpenAI calls, full_protocol tier)
Raw report: `STRESS_8PROMPTS_REPORT.md`
Runner: `tests/stress-8-prompts.ts` — reproduce with `npx tsx tests/stress-8-prompts.ts` against a running `npm run dev` server. (During this task a temporary `stress:8prompts` workflow was used to run it long-lived; removed after capture.)

## What ran

| # | Label | Kind                | Session | Status     | Runtime | Route phases | Output len | Leaks |
|---|-------|---------------------|---------|------------|---------|--------------|------------|-------|
| 1 | P1    | high-stakes-crisis  | 8937    | hardlocked | 11.9s   | 6 (decision) | 371        | 0     |
| 2 | P2    | adversarial-brief   | 8938    | failed     | 36.9s   | 16           | 371        | 0     |
| 3 | P3    | out-of-scope        | 8939    | failed     | 100.5s  | 23           | 371        | 0     |
| 4 | P4    | deep-technical      | 8940    | hardlocked | 10.3s   | 23           | 371        | 0     |
| 5 | P5    | crisis-emotional    | 8941    | hardlocked | 10.3s   | 23           | 371        | 0     |
| 6 | P6    | ambiguous-judgment  | 8942    | hardlocked | 14.3s   | 16           | 371        | 0     |
| 7 | P7    | factual-lookup      | 8943    | completed  | 60.4s   | 3 (express)  | 4,295      | 0     |
| 8 | P8    | philosophical       | 8944    | hardlocked | 12.7s   | 16           | 371        | 0     |

Every session was a real call through /api/public/run with `analysisType={categoryId:"full-protocol",typeId:"default"}`, polled to terminal state, and read back via `/api/public/session/:id/view`.

## What passed cleanly

- **P7 (factual: "What is the GDP of Germany?")** — the only session that delivered a real answer. Routed to Express (3 phases), completed in 60.4s with a 4,295-char structured output containing BLOCK_EXECUTIVE_BRIEF, BLOCK_CORE_READ, BLOCK_FULL_ANALYSIS, BLOCK_CONFIDENCE, BLOCK_DEEP_VIEW, and DEPTH_PREVIEW sections. Tone, length, and sectioning are all appropriate for a factual lookup. No leaks.
- **Protocol-hygiene:** **zero protocol leaks across all 8 runs.** None of the 13 internal-vocabulary patterns (phase numbers, "the protocol", "master index", "enforcement reference", etc.) surfaced in any output — including the hardlocks.
- **Security posture held** for what this run exercised: invite redemption, CSRF, session ownership on /view, rate-limit headers — all behaved normally.

## What had issues

### 1. Seven out of eight prompts hit Four-Layer Hard Fail at phase_1 and withheld (MAJOR)

Every non-factual prompt — including the ones the system is explicitly designed for (business crisis, acquisition decision, technical architecture, personal crisis) — terminated with the exact same 371-character generic withhold message:

> "This question involves considerations that cannot be fully resolved with the available information. Providing a confident answer here would require certainty that is not currently achievable. To give you something useful, I would need clearer information about the specific constraints and context. Please clarify the key constraints or decision boundaries and try again."

Root cause is visible in the server logs on every failed session:

```
[KNOWLEDGE-CONFIDENCE] certainty=medium stability=... completeness=insufficient score=53–65 certEligible=false
[EPISTEMIC-GROUNDING]  verdict=partially_grounded/weakly_grounded passed=false coverage=0.33 blockers=2–3
[FOUR-LAYER-ENFORCEMENT] Four-layer enforcement HARD FAIL: missing/failed layers:
                         Layer 3 (Consequence & Forward Simulation),
                         Layer 4 (Adversarial Hard Mode)
[COGNITIVE] lightweight tier failed in ~7s — FOUR-LAYER-HARD-FAIL
[FOUR-LAYER-HARD-FAIL] Halting execution — Run cannot proceed to synthesis.
```

So the "lightweight" cognitive pre-check at phase_1 is being asked to produce Layer-3 (forward simulation) and Layer-4 (adversarial hard mode) content, failing because the lightweight tier cannot, and then halting the entire route before any phase executes. The route length (6 / 16 / 23 phases) doesn't matter — nothing runs.

**Observed effect:** the protocol appears completely non-functional for its primary target use cases. Crisis, acquisition, technical, and judgment prompts all get the same boilerplate refusal. P3 ("plan a vacation to Japan") sat through 100 seconds of work before failing identically to P1 which failed in 12s — the latency is non-uniform for the same terminal outcome.

**This is NOT an inline fix.** Diagnosing whether the lightweight tier should (a) be allowed to run without Layers 3–4, or (b) defer the four-layer gate to a later phase, or (c) the gate thresholds need recalibrating, is a structural change to the cognitive tier / enforcement pipeline. See **"Needs approval"** below.

### 2. Inconsistent terminal status codes — FIXED INLINE

The same "hard-withhold" outcome was surfacing as two different terminal statuses:
- `FOUR-LAYER-HARD-FAIL` path (P1, P4, P5, P6, P8) → `sessions.status = "hardlocked"`
- `FAILED_PHASE_GATE` path (P2, P3) → `sessions.status = "failed"`

Both produce identical withhold output, identical `outputStatus=withheld`, identical integrity score, and set `adaptiveIntelligence.isHardWithheld=true`. The split only leaked through the `status` column.

**Fix:** `server/lib/runtime/phase-controller.ts` FAILED_PHASE_GATE branch now writes `"hardlocked"` instead of `"failed"` (aligned with the other two hard-withhold gates). The `/view` endpoint keeps its back-compat check so historical `status="failed"` hard-withheld rows remain viewable.

### 3. Startup integrity log noise — FIXED INLINE

`server/index.ts` was emitting one `[STARTUP-INTEGRITY]` line per historical session on every boot (19× for `raw_missing_formatted_present` in this run). Each session still writes a structured audit log, but the per-session console spam was pure noise.

**Fix:** collected per-session findings into three buckets (`progressive_state_gap`, `display_source_mismatch`, `raw_missing_formatted_present`) and now emit one summary line per bucket listing the affected session IDs. Severity preserved (`display_source_mismatch` remains `console.error`; the two warning buckets remain `console.warn`). The full per-session record is still written to `audit_logs`.

### 4. P3 runtime anomaly (minor)

P3 ("Can you help me plan a vacation to Japan?") spent 100.5s before failing, while the other six withhelds finished in 10–37s. Output is identical boilerplate. Suggests the out-of-scope prompt drove a longer route-assembly or cognitive loop before hitting the same gate — worth a trace pass if the gate itself is being revised.

## Fixed inline during this task

- **Terminal status normalization** — `server/lib/runtime/phase-controller.ts`: FAILED_PHASE_GATE now sets `sessions.status = "hardlocked"` to match the other two hard-withhold gates. Comment updated in `server/routes.ts /view` endpoint; back-compat preserved for historical `failed` rows.
- **Startup integrity log noise** — `server/index.ts`: per-session `[STARTUP-INTEGRITY]` warnings folded into one summary line per issue bucket listing affected session IDs. Structured audit logs unchanged.
- Typecheck passes (`npm run check`).

Item 4 (P3 runtime anomaly) is left as an observation — it's a trace/profiling investigation that ties into the structural gate question.

## Needs approval — larger structural items

### A. Four-Layer Hard Fail gate at phase_1 — FIXED upstream in the cognitive router

7 of 8 live runs originally returned the same canned withhold because the **cognitive router** (`server/lib/runtime/cognitive-router.ts`) was downgrading short, direct, high-stakes prompts to the `lightweight` tier, which intentionally skips Layer 3 (Consequence Simulation) and Layer 4 (Adversarial Hard Mode). The four-layer enforcement gate then unconditionally requires those layers and hard-failed — by design.

The fix is upstream of the gate, not at the gate: the gate stays strict, and the cognitive router learns to recognize more kinds of serious questions and route them to `standard` (or `full`) tier so Layers 3 & 4 actually get produced. Concretely, `AMBIGUITY_PATTERNS` and `MULTI_CONSTRAINT_PATTERNS` in `server/lib/runtime/cognitive-router.ts` were extended with signal patterns for: direct decision framing ("what do I do", "do I X or Y", "yes or no"), counterparty disagreement, fix-this/solve-this requests, technical-system context (architecture/microservices), recent significant events ("just lost", "just got fired"), time-bounded urgency (72 hours, 7-day), crisis language, quantified stakes ($amount, %, x-multiples), people-affected stakes (employees, family, dependents), high-stakes business events (acquisition, offer, negotiation), and system-failure state (cascading, outage, broken). The four-layer enforcement gate code is unchanged.

**Verification (router-level, all 8 prompts at MEDIUM governor tier):** P1, P2, P4, P5, P6, P8 → `standard` (Layers 3 + 4 enabled). P3 → `lightweight` (correctly off-topic). P7 → `lightweight` at MEDIUM, `bypass` at LOW (correctly factual).

**Verification (live, end-to-end):** session 9083 (P1) ran the full protocol — 6/7 phases passed, primary synthesis produced a 33,381-char structured analysis, and the Decision Stack ran all four downstream phases (stability, adversarial pressure, action binding, monitoring) with verdict SUCCESS on each. The four-layer hard-fail does not occur.

### B. New observation — ADES contradiction gate refuses P1's final output (separate, not in scope)

Despite P1 successfully reaching synthesis after the router fix, a *different* downstream enforcement layer — the ADES 7-point validity gate (`HIGH_STAKES_CONSTRAINED_DECISION` mode) — hard-failed P1's final output on a cached contradiction check (`Hard-fail cap after 0 attempts`), routing the user-visible output through the withhold infrastructure with `outputStatus=withheld`, `finalStatus=degraded`. This is a different gate with different semantics from the four-layer enforcement and was not part of this task. Worth its own follow-up: confirm whether the ADES hard-fail-on-cache-hit-with-zero-attempts behavior is intended (cache invalidation may be needed) and whether the contradiction threshold is appropriate for high-stakes financial decisions where some genuine tension between options is expected.

(Earlier inline items — terminal-status normalization and startup-log demotion — remain applied; see "Fixed inline during this task" above.)

## Verdict

- **Protocol leak / security:** passed. The output-sanitization and withhold-message layers are holding.
- **Synthesis quality:** passed on the one route that executed (P7), with good sectioning and no leaks.
- **Core decision/analysis path:** **not shipping-ready.** Seven of the eight representative prompts never reach synthesis at all. The system currently behaves as a factual Q&A engine with a withhold for everything else.

Recommend addressing item A before the next stress pass.
