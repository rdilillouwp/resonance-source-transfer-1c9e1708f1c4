# Loop-Guard Audit — Undefined / NaN / Negative Numeric Bounds

**Document ID:** loop-guard-undefined-bounds-1073
**Audit Date:** 2026-04-25
**Task Reference:** Task #1073 — Audit other retry/loop guards for the same undefined-bounds pitfall
**Predecessor:** Task #1072 — Fixed silent fall-through in `executeWithRetry` caused by an undefined / NaN / negative `phase.retryLimit`

---

## 1. Background

Task #1072 found that the for-loop guard

```ts
for (let attempt = 0; attempt <= phase.retryLimit; attempt++) { ... }
```

inside `server/lib/runtime/retry-manager.ts::executeWithRetry` evaluates to
`false` on the *very first iteration* whenever `phase.retryLimit` is
`undefined`, `NaN`, or negative — silently dropping execution into the
"should never reach here" fall-through with `model=""`, zero tokens, and
no `module_completed` audit event. Sid 12555 (P7 = "What is the capital
of Germany?") tripped this and ended up withheld despite a clean answer
being available upstream.

The remediation (#1072) wraps the bound in an entry-point normalization
that coerces missing / non-numeric / negative values to `0` (one attempt,
no retry) and emits a `phase_retry_limit_normalized` session event so
the coercion is observable from the audit trail alone.

This audit catalogues every other loop guard in the runtime that reads a
numeric bound from a config-style object, classifies its risk, and
records the justification or remediation for each.

---

## 2. Methodology

1. Enumerated every `for` and `while` loop in `server/lib/runtime/**` by
   direct ripgrep scan over `for\s*\(.*<=?\s*` and `while\s*\(.*<\s*`.
2. For each match, identified the **source** of the upper bound:
   - **Module-scoped literal constant** (`const X = 3` at file top).
   - **Computed local value** (derived from arrays / strings inside
     the same scope).
   - **Static dictionary lookup** keyed by a TS literal-union type.
   - **Field of a JSON-loaded protocol/config object** — the only
     class capable of producing the #1072 silent-skip pattern.
3. Inspected the actual JSON config files in `protocol/generated/` to
   confirm which numeric fields the runtime actually reads off the
   wire (vs. fields that exist in the type only).
4. Classified each guard as **VULNERABLE** (needs normalization) or
   **SAFE** (with reason).

---

## 3. Findings

### 3.1 JSON-loaded numeric bounds in `protocol/generated/protocol.phases.json`

The only numeric field present per-phase in the canonical protocol JSON
is `retryLimit`. There is **no** `maxAttempts`, `timeoutMs`, or
`budget` field at the phase level. Every other phase numeric (`order`)
is purely informational and is not used as a loop bound anywhere.

```
$ rg -n "retryLimit|maxAttempts|timeoutMs|budget" protocol/generated/protocol.phases.json | wc -l
21    # all 21 phases declare retryLimit; no other numeric bound fields
```

### 3.2 Loop-guard inventory

| # | File:Line | Guard | Bound source | Class | Risk |
|---|-----------|-------|--------------|-------|------|
| 1 | `retry-manager.ts:462` | `attempt <= normalizedRetryLimit` | `phase.retryLimit` (JSON) → normalized at entry by #1072 | JSON-loaded | **REMEDIATED (#1072)** |
| 2 | `retry-manager.ts:652` | `continuations < MAX_CONTINUATIONS` | `const MAX_CONTINUATIONS = 3` (block-scoped literal) | Module literal | SAFE |
| 3 | `retry-manager.ts:838` | `continuations < MAX_CONTINUATIONS` | `const MAX_CONTINUATIONS = 3` (block-scoped literal) | Module literal | SAFE |
| 4 | `phase-controller.ts:2599` | `synthesisAttemptCount < MAX_CONSTRAINT_REGEN` | `const MAX_CONSTRAINT_REGEN = 2` (block-scoped literal) | Module literal | SAFE |
| 5 | `phase-controller.ts:7696` | `attempt < MAX_CORRUPTION_RECOVERY_ATTEMPTS` | `const MAX_CORRUPTION_RECOVERY_ATTEMPTS = 2` exported from `corruption-detector.ts` | Module literal | SAFE |
| 6 | `executors/phase-9b-executor.ts:1395` | `attempt <= PHASE_9B_MAX_RETRIES` | `const PHASE_9B_MAX_RETRIES = 2` (module-scoped literal) | Module literal | SAFE |
| 7 | `synthesis-correction-layer.ts:303` | `iterations < 10` | inline literal | Inline literal | SAFE |
| 8 | `synthesis-correction-layer.ts:3004` | `pass < MAX_LOGIC_PASSES` | `const MAX_LOGIC_PASSES = 3` (function-scoped literal) | Module literal | SAFE |
| 9 | `synthesis-correction-layer.ts:3313` | `pass < MAX_SHARPENING_ATTEMPTS` | `const MAX_SHARPENING_ATTEMPTS = 3` (module-scoped literal) | Module literal | SAFE |
| 10 | `synthesis-correction-layer.ts:3411` | `tgPass < TRUST_GATE_PASSES` | `const TRUST_GATE_PASSES = 2` (function-scoped literal) | Module literal | SAFE |
| 11 | `absolute-decision-enforcer.ts:2020` | `attempts < ADES_HARD_FAIL_CAP` | `export const ADES_HARD_FAIL_CAP = 3` | Module literal | SAFE |
| 12 | `decision-recovery.ts:311` | `merged.length < 2` | inline literal | Inline literal | SAFE |
| 13 | `explanation-service.ts:130` | `Date.now() - start < REGEN_POLL_TIMEOUT_MS` | `const REGEN_POLL_TIMEOUT_MS = 60_000` (module-scoped literal) | Module literal | SAFE |
| 14 | `decision-serializers.ts:167` | `attempts < maxAttempts` | `maxAttempts = result.length - 2` (locally computed from sentence array) | Local-derived | SAFE |
| 15 | `intelligence-pipeline-trigger.ts:34/40/50` | `attempt < maxAttempts` | `const maxAttempts = 8` (closure-scoped literal) | Inline literal | SAFE |
| 16 | `providers/openai.ts:175` | `retry < REPLIT_RETRY_ATTEMPTS` | `const REPLIT_RETRY_ATTEMPTS = 3` (module-scoped literal) | Module literal | SAFE |
| 17 | `final-answer-synthesizer.ts:7074/7180/7242/7304` | `attemptCount >= governorMaxAttempts` | `getSynthesisBudget(GovernorTier).maxAttempts` from `TIER_SYNTHESIS_BUDGETS` (module-scoped const dictionary keyed by TS literal-union `"LOW"|"MEDIUM"|"HIGH"`) | Static dict lookup | SAFE — see §3.3 |

### 3.3 Static dictionary lookups

`final-answer-synthesizer.ts` reads `governorMaxAttempts` from
`TIER_SYNTHESIS_BUDGETS[governorTier]`, where the table is a
module-scoped const:

```ts
export const TIER_SYNTHESIS_BUDGETS: Record<GovernorTier, SynthesisBudget> = {
  LOW:    { policy: "single_shot",   maxAttempts: 1, uncertaintyFallback: true  },
  MEDIUM: { policy: "bounded_retry", maxAttempts: 3, uncertaintyFallback: false },
  HIGH:   { policy: "full_ladder",   maxAttempts: 5, uncertaintyFallback: false },
};
```

`governorTier` is typed `"LOW" | "MEDIUM" | "HIGH"`; the only entry
points produce values from this literal union (`input.governorTier`
typed as `GovernorTier | undefined`, with a `mapLegacyTier(...)` fallback
that itself returns the same union). The bound is therefore guaranteed
at compile time to be one of `1`, `3`, or `5`.

This bound is **not** sourced from a JSON-loaded protocol object, so it
is out of scope for the #1072 pattern. It is included in the inventory
for completeness.

### 3.4 Locally-computed bounds

`decision-serializers.ts:165-167` derives `maxAttempts` from a local
sentence array's length:

```ts
let result = [...sentences];           // sentences came from text.match(...)
let attempts = 0;
const maxAttempts = result.length - 2; // locally computed
while (countWords(result.join(" ")) > targetWords && attempts < maxAttempts) { ... }
```

The early return guard `if (!sentences || sentences.length <= 2) return text;`
on the line above ensures `result.length >= 3`, so `maxAttempts >= 1`.
This is locally proven safe; no normalization needed.

---

## 4. Conclusion

**Only one runtime loop guard reads a numeric bound from a JSON-loaded
config object: `retry-manager.ts:462`'s `attempt <= phase.retryLimit`.
That instance was already remediated by Task #1072 with explicit
entry-point normalization and a `phase_retry_limit_normalized` audit
emission.**

No additional vulnerable instances were discovered. All other loop
guards in the runtime use either module-scoped literal constants,
inline literals, statically-typed dictionary lookups over a literal
union, or values locally proven safe by an antecedent guard.

### 4.1 Regression coverage

The normalization in `executeWithRetry` is covered by
`tests/unit/retry-manager-normalize.test.ts`. As part of this audit
that file was extended to assert the same coercion holds for the
remaining JSON-derivable variants the protocol parser could realistically
emit:

- `retryLimit: undefined`           — already covered (#1072)
- `retryLimit: -1`                  — already covered (#1072)
- `retryLimit: NaN`                 — already covered (#1072)
- `retryLimit: 2` (valid, not normalized) — already covered (#1072)
- `retryLimit: "2"` (string from a sloppy JSON edit) — **added by #1073**
- `retryLimit: null` (explicit JSON null)             — **added by #1073**

These two additions confirm the normalization branch handles every
realistic shape that could leak through `JSON.parse` of a hand-edited
protocol file without falling through to a model-skip.

### 4.2 Standing recommendation

When introducing any new runtime loop guard whose upper bound originates
from a config field rather than a typed module constant, follow the
#1072 pattern:

```ts
const raw: unknown = config.someBound;
let normalized: number;
if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) {
  normalized = Math.floor(raw);
} else {
  normalized = <safe-default>;
}
if (normalized !== raw) {
  logSessionEvent(sessionId, "<bound>_normalized", { ... }).catch(() => {});
}
```

and reference this audit (`docs/audit/loop-guard-undefined-bounds-1073.md`)
in the inline comment.
