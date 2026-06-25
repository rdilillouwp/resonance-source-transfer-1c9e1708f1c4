---
name: resonance-018-patent-boundaries
description: Load when making changes that may affect patented architectural patterns, or when reviewing whether a proposed change is within or outside patent scope.
---

# RESONANCE Patent Boundaries

## Purpose
Clarifies what is covered by the RESONANCE patent and what is implementation detail, so agents do not accidentally change patent-critical architectural patterns.

## When To Invoke
- Before making changes to the core multi-phase governance architecture
- When proposing to simplify or remove a subsystem that may be patent-critical
- When reviewing whether a third-party integration might conflict with patent claims

## When Not To Invoke
- For pure UI changes with no architectural impact
- For bug fixes that preserve the architectural pattern

## Required Reading Before Action
- `patent/` directory — patent filing materials
- `patent-handoff/` — patent handoff documents
- `resonance-engineering-os/02_CANONICAL_SYSTEM_MANIFEST.md` — Patented vs. Implementation section

## Relevant Files To Inspect
- `patent/` — confirmed present; contains: `application_draft/`, `claims/`, `continuation/`, `diagrams/`, `drawings/`, `figures/`, `filing/`, `forms/`, `new_provisional/`, `non_provisional/`, `prior_art/`, `prior_art_notes/`, `prosecution_support/`, `scripts/`, `specification/`, `support_citations/`, `audit_runs/`, `COVER_CHECKLIST.md`, `INTAKE.md`, `README.md`, `SELF_AUDIT.md`
- `PATENT_FILE_TODAY/` — current patent filing
- `patent-handoff/` — handoff documents

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | None — patent boundary review produces analysis, not code |
| SAFE TO MODIFY | None without patent review |
| READ ONLY | All patent-critical architectural files listed below |
| REQUIRES HUMAN APPROVAL | Any structural change to: multi-phase execution, three-state publication model, adversarial firewall, proof chain, evidence engine, PAR gate |

## Core Invariants (Patent-Critical Patterns — Do Not Remove)
1. Multi-phase post-generation governance architecture — the pipeline of independent validation phases applied after initial AI generation
2. Terminal outcome model: certified / advisory / withheld with proof chain — the three-state publication model with cryptographic phase hashes
3. Adversarial firewall threading through synthesis and finalization — must remain active at both boundaries
4. Personal Advisory Quality Gate (PAR) — the specialized quality enforcement for personal reflection prompts
5. Finalization claim atomicity — the atomic single-writer mechanism for publication state

## What Is NOT Patent-Protected (Safe to Change)
- Specific SQL queries, table structures, or column names
- UI colors, fonts, layouts
- Route family names (string values)
- Specific phase count (1–24 can change)
- Provider choices (OpenAI/Anthropic/Gemini)
- Individual phase validators (specific validator implementations)

## Downstream Consumers
- **All architectural decisions** — patent boundaries constrain what can be refactored or simplified
- **Competitive analysis** — patent claims define differentiation
- **Licensing discussions** — patent scope defines what can be licensed
- **Product roadmap** — features must strengthen, not weaken, patent-critical architecture
- **Marketing claims** — capability claims must be consistent with patent-critical architecture
- **Code review** — any major change must confirm patent-critical components preserved

## Required Search Procedure
```bash
# Confirm multi-phase structure exists
ls patent/ 2>/dev/null; ls PATENT_FILE_TODAY/ 2>/dev/null; ls patent-handoff/ 2>/dev/null

# Confirm three-state model present
grep -n "certified\|advisory\|withheld" shared/publication-contract.ts | head -10

# Confirm adversarial firewall active
grep -rn "adversarialFirewall\|adversarial_firewall" server/lib/runtime/ | head -10
```

## Implementation Rules
- Do not remove or bypass any of the five patent-critical patterns
- If a change would eliminate a patented feature, escalate to the user before proceeding
- Implementation details (specific file names, SQL, UI) may be changed freely
- Any architectural change touching patent-critical patterns requires user confirmation before implementation

## Verification Hierarchy
```
Level 1 — PATENT REVIEW: Confirm change does not hollow any patent-critical component
Level 2 — COMPILATION: npx tsc --noEmit → exit 0
Level 3 — INTEGRATION TESTS: Confirm all patent-critical subsystems still produce correct outputs
Level 4 — REGRESSION TESTS: N/A
Level 5 — GOLDEN CASES: Run all golden cases to confirm patent-critical behavior preserved
Level 6 — BENCHMARKS AFFECTED: Note if change alters how the architecture is demonstrated
Level 7 — DOCUMENTATION: Update manifest if patent-critical components change
Level 8 — COMPLETION REPORT: State explicitly which patent-critical components were touched
```

## Required Documentation Updates
- If the patent is updated, update the patent boundaries section in the manifest

## Common Wrong Fixes

❌ **"This is over-engineered — let's simplify multi-phase to fewer phases"**
Multi-phase governance is a core patent claim. "Simplifying" to single-phase eliminates the architecture. The number of phases may change but the multi-phase structure may not be collapsed.

❌ **"Advisory and withheld are basically the same — let's collapse them"**
The three-state model is patent-critical. Collapsing two states eliminates a certified distinction between "useful but not cleared" and "not publishable."

❌ **"The adversarial firewall adds latency — let's make it opt-in"**
Making it opt-in means it is effectively absent for most sessions. The firewall must remain active by default at both synthesis and finalization.

❌ **"The proof chain is just metadata — we don't need per-phase hashes"**
Per-phase hashing is what makes the proof chain a proof chain. Removing per-phase granularity removes the tamper-evidence property.

❌ **"Let the AI determine its own certification status"**
Publication state is a governance outcome computed from evidence — not a self-reported AI claim. Any change that lets the LLM output directly determine `certified` would be a fundamental architecture violation.

## Forbidden Shortcuts
- Do not remove the multi-phase governance architecture
- Do not eliminate the three publication states
- Do not bypass the adversarial firewall

## Completion Checklist
- [ ] Patent-critical patterns preserved
- [ ] No patent-adjacent architectural change made without user confirmation
- [ ] Completion report explicitly states patent architecture preservation

## Completion Report Requirements
If a task touches patent-critical patterns, explicitly note this in the report and confirm preservation.
