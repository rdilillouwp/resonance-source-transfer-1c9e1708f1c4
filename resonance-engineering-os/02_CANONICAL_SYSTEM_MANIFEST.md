# RESONANCE Canonical System Manifest

This document defines what RESONANCE is, what it solves, its non-negotiable invariants, and the authoritative files for each subsystem.

---

## What RESONANCE Is

RESONANCE is an adaptive reasoning, execution, and integrity architecture that transforms a user's request into the most useful, contextually appropriate, and defensible answer or action the available system can produce. It identifies the real problem, constructs a working model of that problem, selects and executes the necessary capabilities, evaluates the resulting work for factual, logical, evidentiary, procedural, and communicative defects, repairs those defects when possible, and honestly reports what it did, could not do, and why.

Certification, approvability, evidence validation, provenance tracking, publication state, audit records, and cryptographic integrity mechanisms are subordinate assurance controls. They exist to inspect, constrain, document, and accurately characterize the system's work. They are not the purpose of RESONANCE, they do not define the product, and they must never be used as shorthand for the complete system.

RESONANCE is deployed as a publicly accessible full-stack web application, and separates four distinct operations that most AI systems conflate:

1. **Initial model generation** — first-pass analysis by the AI provider
2. **Post-generation validation** — multi-phase evaluation and repair of that output
3. **Publication eligibility** — determination of whether output may be published
4. **Delivery state enforcement** — binding of the public result to a certified/advisory/withheld state

RESONANCE does **not** perform first-pass generation of the primary analytical artifact in isolation. It reasons across the problem, selects and executes the necessary capabilities, evaluates and repairs the resulting work, and applies the subordinate assurance layer described above to that artifact.

---

## What RESONANCE Solves

Standard AI outputs have no internal accountability — there is no mechanism to catch contradiction, unsupported assertion, adversarial injection, or structural failure before the user sees the result.

RESONANCE addresses this by imposing:
- Multi-phase independent validation passes (up to 24 phases)
- Adversarial firewall with prompt injection and false authority detection
- Finalization gate that extracts trust signals and computes publication state
- Proof chain with cryptographic hashing for each validation phase
- Terminal outcome persistence with immutable publication state
- Certification semantics that make the governance level explicit and non-misleading

---

## Core Components

| Component | Role | Primary Files |
|-----------|------|---------------|
| Phase Engine | Dispatches and validates 1–24 analysis phases | `server/routes.ts`, `server/lib/runtime/` |
| Adaptive Intelligence | Governs route family, budget, and execution profile | `server/lib/runtime/adaptive-intelligence-guards.ts` |
| Synthesis Engine | Transforms validated phase outputs into public answer candidates | `server/lib/runtime/` synthesis files |
| Finalization Gate | Computes authoritative publication state | `server/lib/runtime/finalization-gate.ts`, `server/lib/runtime/finalization-rescue.ts` |
| Terminal Outcome Persistence | Persists final publication state immutably | `server/lib/runtime/terminal-outcome/persist-terminal-outcome.ts` |
| Adversarial Firewall | Detects and blocks prompt injection, false authority, and manipulation | `server/lib/runtime/adversarial-challenge.ts`, `server/lib/runtime/ades-containment.ts` |
| Personal Advisory Quality Gate | Validates PAR-route output quality | `server/lib/runtime/personal-advisory-quality-gate.ts` |
| Certificate Generator | Produces proof chain and governance certificate | `server/lib/runtime/certificate-generator.ts` |
| Output Sanitizer | Strips internal protocol markers from public output | `server/lib/output-sanitizer.ts` |
| Schema Health | Validates DB schema on startup | `server/lib/schema-health.ts` |

---

## Publication State Model

**Three public states only:**

- `certified` — analysis cleared all governance requirements
- `advisory` — useful output exists but at least one certification requirement was degraded or not satisfied
- `withheld` — public release not permitted or no safe/substantive output available

**What certification means:**
- Certification asserts that analysis cleared runtime governance requirements
- Certification does NOT assert that the conclusion is factually correct
- Certification checks: trust extraction, contradiction scan, grounding, validator, safety, structure, body quality
- False-premise inputs can receive `certified` if internally coherent — this is documented and by design

**What certification does not mean:**
- Conclusion is guaranteed true
- Model cannot be wrong
- Uncertainty is eliminated

---

## Non-Negotiable Invariants

These invariants must never be violated under any code path:

1. **No certified output when trust extraction fails.** `server/lib/runtime/finalization-gate.ts` enforces this.
2. **No null publication_state on terminal sessions.** Every session that reaches a terminal status must have a non-null `publication_state`.
3. **Publication state is set once and immutable.** `tryClaimFinalization` uses an atomic UPDATE to prevent double-finalization.
4. **Public output must not contain internal protocol markers.** Output sanitizer runs before any public delivery.
5. **Admin-only data must never reach non-admin endpoints.** Trust boundary is enforced server-side.
6. **All user inputs are untrusted.** No client-side authorization decisions.
7. **All model strings come from `model-defaults.ts`.** No bare versioned string literals anywhere in `server/lib/runtime/`.
8. **New terminal states require 20+ update sites.** See skill `resonance-005-terminal-outcomes`.

---

## Subsystem Relationships

```
User Request
    ↓
[Phase Engine] — dispatches phases 1–24 via adaptive routing
    ↓
[Adversarial Firewall] — runs at phase boundaries + synthesis
    ↓
[Synthesis Engine] — produces answer candidates
    ↓
[Quality Gate / PAR Gate] — validates structure and substance
    ↓
[Finalization Gate] — computes publication state
    ↓
[Terminal Outcome Persistence] — writes immutable result
    ↓
[Certificate Generator] — produces proof chain
    ↓
[Output Sanitizer] — strips internal markers
    ↓
Public Delivery (certified / advisory / withheld)
```

---

## Route Families

RESONANCE classifies incoming sessions into route families that determine phase budget, synthesis shell, and quality gate behavior:

- `general` — default analytical route
- `personal_advisory_reflection` (PAR) — personal/relationship/emotional prompts; stricter quality gates; listicle detection; direct recommendation required
- `decision_ethics_tradeoff` — ethics-laden decision prompts; moral judgment patterns; ADES delivery gate
- `diagnostic_software_architecture` — technical architecture prompts; falls through to generic builder (gap documented)

**Authority:** `classifyRouteFamily()` in the route classifier is authoritative. `session.routeFamily` in the DB is only written for explicitly classified decision-route sessions — advisory sessions have null there. Always use `adaptiveIntelligence.lockedRouteFamily` or `routeProfile` for effective family.

**Critical:** `lockedRouteFamily` must override `routeProfile` at every enforcement point. `routeProfile` is stamped pre-governor and can be stale.

---

## Authoritative Files Per Subsystem

| Subsystem | Authoritative Files |
|-----------|---------------------|
| Terminal states | `shared/terminal-state.ts`, `shared/terminal-outcome.ts` |
| Publication states | `shared/publication-contract.ts` |
| Model names | `server/lib/runtime/providers/model-defaults.ts` |
| Feature flags | `server/lib/runtime/feature-flags.ts` |
| Provider params | `server/lib/runtime/providers/param-normalizer.ts` |
| Schema health | `server/lib/schema-health.ts` |
| Refusal patterns | `shared/refusal-patterns.ts` |
| Public sanitization | `shared/sanitize-public-output.ts`, `server/lib/output-sanitizer.ts` |
| Route classification | Route classifier module (contains `classifyRouteFamily`) |
| Finalization claim | `server/lib/runtime/finalization-gate.ts` (contains `tryClaimFinalization`) |
| Adversarial detection | `server/lib/runtime/adversarial-challenge.ts`, `server/lib/runtime/ades-containment.ts` |
| Benchmark collection | `.local/bench-runner.mjs`, `.local/t2a-runner.mjs` |
| Benchmark scoring | `scripts/benchmarks/competitive/score-track1.ts`, `score-track2.ts` |
| DB migrations | `migrations/` (numbered SQL files) |
| Drizzle schema | `shared/schema.ts` |

---

## What Is Patented vs. Implementation

The RESONANCE patent covers:
- Multi-phase post-generation governance architecture
- Terminal outcome model (certified/advisory/withheld) with proof chain
- Adversarial firewall threading through synthesis and finalization
- Personal Advisory Quality Gate architecture
- Finalization claim atomicity mechanism

Implementation details (specific SQL queries, UI colors, route family names) are not patented and may evolve. The architectural patterns and their combination are the protected invention.

Patent materials: `patent/`, `PATENT_FILE_TODAY/`, `patent-handoff/`
