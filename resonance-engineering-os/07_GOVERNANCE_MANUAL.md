# RESONANCE Governance Manual

SSOT rules, terminology authority, interface contract rules, and documentation sync requirements.

---

## Single Source of Truth (SSOT) Rule

Before introducing any shared value, search the repository first. If an authoritative source exists, import it. Never duplicate.

### Authoritative Locations

| Value Type | Authoritative Location |
|------------|----------------------|
| Model names | `server/lib/runtime/providers/model-defaults.ts` |
| Feature flags | `server/lib/runtime/feature-flags.ts` → `featureFlags` object |
| Benchmark kill switches | `server/lib/runtime/feature-flags.ts` → `benchKillSwitches` object |
| Terminal states | `shared/terminal-state.ts` |
| Publication states | `shared/publication-contract.ts` |
| Delivery tiers | `shared/delivery-tier.ts` |
| Refusal patterns | `shared/refusal-patterns.ts` |
| Public state mappings | `shared/public-mappings.ts` |
| Route shell labels | `shared/route-shell-labels.ts` |
| Provider params | `server/lib/runtime/providers/param-normalizer.ts` |
| Coherence contracts | `shared/coherence-contract.ts` |
| Governance contracts | `shared/governance-contract.ts` |
| Output contract gate | `shared/output-contract-gate.ts` |
| Hardlock public contract | `shared/hardlock-public-contract.ts` |
| False authority gate | `checkHasFalseAuthority` in `server/lib/runtime/` (final-answer-synthesizer) |
| Adversarial detection | `server/lib/runtime/adversarial-challenge.ts` |

---

## Terminology Authority

These are the canonical terms. Do not introduce synonyms without updating all uses.

| Term | Meaning | Do Not Use |
|------|---------|------------|
| `certified` | Analysis cleared all governance requirements | "approved", "verified", "passed" |
| `advisory` | Useful output; certification degraded | "partial", "limited", "conditional" |
| `withheld` | Not publishable | "failed", "blocked", "refused" |
| `terminal state` | A session's final publication disposition | "final state", "end state" |
| `route family` | Classification of session type for synthesis routing | "session type", "mode", "template" |
| `finalization gate` | The computation that determines publication state | "publication gate", "final check" |
| `synthesis` | Transformation of phase outputs into public answer | "generation", "output assembly" |
| `phase` | One validation or analysis step in the pipeline | "step", "stage", "layer" |
| `proof chain` | Cryptographic hash chain of phase results | "audit trail", "verification record" |
| `hardlock` | Terminal failure state — no recovery | "shutdown", "terminated", "crashed" |
| `publication_state` | DB column holding the certified/advisory/withheld value | "status", "outcome", "result" |
| `personal_advisory_reflection` | PAR route family identifier (exact string) | "personal", "advisory", "PAR" in code |

---

## Feature Flag Rules

Two separate exported objects in `server/lib/runtime/feature-flags.ts`:

### `featureFlags` — runtime flags
All production runtime feature flags go here.

```typescript
export const featureFlags = {
  get myNewFlag() { return process.env.MY_NEW_FLAG === 'true'; },
  // ... existing flags
};
```

### `benchKillSwitches` — benchmark-only flags
Only benchmark harness kill switches go here. Not for runtime use.

```typescript
export const benchKillSwitches = {
  get disableAdaptiveIntelligence() { return process.env.BENCH_DISABLE_AI === 'true'; },
};
```

**Critical rule:** TypeScript only catches the wrong-object mistake at call sites, not at the object definition. Always run `npx tsc --noEmit` immediately after adding a flag.

When adding a flag:
1. Determine whether it is a runtime flag (→ `featureFlags`) or benchmark flag (→ `benchKillSwitches`)
2. Add it before the closing `};` of the correct object
3. Document default state, removal condition, and follow-up removal note
4. Run `tsc --noEmit`

---

## Interface Contract Rules

### What requires explicit task authorization to change:
- Exported function signatures
- Exported TypeScript types
- Public API request/response shapes
- Database schema (column names, types, constraints)
- Benchmark JSON output shapes
- Publication state semantics
- Feature flag names
- Audit log event names
- User-visible copy that is not part of the task

### Before/After Contract Format

Any authorized interface change requires this documentation in the completion report:

```
Interface: <function name / type name / endpoint path>
Before: <old signature / shape>
After: <new signature / shape>
Reason: <why this change was necessary>
Downstream impact: <what else was updated to accommodate>
```

---

## Documentation Sync Requirements

When changing behavior, update all documentation in the same task:

| Code Change | Required Doc Update |
|-------------|---------------------|
| New terminal state added | `shared/terminal-state.ts`, 20+ files (see `resonance-005`) |
| New route family added | Route classifier + `resolveRouteFamily()` in final-language-sharpening + skill `resonance-004` |
| New feature flag added | `feature-flags.ts`, completion report, any relevant skill |
| New migration applied | Drizzle journal, `schema-health.ts` REQUIRED_TABLES/COLUMNS, runbook |
| New audit event added | Log schema doc, audit event naming registry |
| New provider model added | `model-defaults.ts`, `param-normalizer.ts` (per-model adjustments) |
| New API endpoint added | `server/api-spec.ts`, relevant skill |

---

## Engineering Standards (14 Standards)

All 14 standards from `.local/governance/01-engineering-standards.md` apply to every task:

1. Root-Cause Standard — no symptom patches
2. No Opportunistic Cleanup — stay in scope
3. Shared Constants — SSOT always
4. Interface Contract Rule — preserve existing contracts
5. Semantic Diff Review — answer all 8 questions before completion
6. TypeScript Rule — no suppressions
7. Test Rule — regression test for every fix
8. Persistence and Migration Rule — migrations require scripts, dry-runs, rollback
9. Concurrency Rule — no shared mutable state without ownership
10. Logging and Audit Rule — no PII, prompts, or outputs in logs
11. Feature Flag Rule — explicit name, default, removal condition
12. Branch Hygiene — `git diff --name-only main...HEAD` matches ownership table
13. Assumption Register — document all assumptions in completion report
14. Future Task Discoveries — record newly found defects without fixing them

---

## Ownership Enforcement

If the task contains an ownership table:
- It is binding and exhaustive
- Every modified file must appear in it
- Unowned files found necessary → stop, document, defer

If no ownership table:
- The task description implicitly owns the files it explicitly references
- Any other file touched requires justification in the completion report

---

## Audit Log Governance

Audit events must follow these rules:

- Event names are stable and never renamed after use
- Event names identify subsystem and action: `<subsystem>_<action>` (e.g., `adversarial_constraint_downgraded`)
- Events must not contain raw user input, full model output, or PII
- Events must include session_id, timestamp, and reason code at minimum
- Events related to publication state changes are permanently required (never removed)

Known audit events (do not rename):
- `adversarial_constraint_downgraded`
- `adversarial_constraint_blocked`
- `adversarial_constraint_forced`
- `ecpe_pipeline_exception`
- Trust extraction events
- Finalization claim events
