---
name: resonance-019-ui-result-states
description: Load when modifying result display states, publication badges, session status display, or any client-side mapping of publication/delivery states.
---

# RESONANCE UI Result States

## Purpose
Governs client-side result state display: publication state badges, session status rendering, and all client-side maps of terminal states.

## When To Invoke
- Modifying how certified/advisory/withheld appears in the UI
- Changing session status display
- Adding a new terminal state that requires UI rendering
- Modifying delivery tier display

## When Not To Invoke
- For backend publication state changes (see resonance-006)
- For pure copy changes not affecting state logic (see resonance-016)

## Required Reading Before Action
- `.agents/memory/new-terminal-state-checklist.md` — client-side files that must be updated
- `resonance-engineering-os/02_CANONICAL_SYSTEM_MANIFEST.md` — publication state model

## Relevant Files To Inspect
- `client/src/components/shared/session-result-components.tsx` — CertificationBadge, badge rendering
- `client/src/components/admin-report-panel.tsx` — DELIVERY_TIER_COLORS Record
- `client/src/components/artifact/ArtifactView.tsx` — STATE_COLOR Record
- `client/src/pages/sessions.tsx` — counts Record<DeliveryTier, number>
- `client/src/pages/public/session-view.tsx` — publicOutcome.kind union
- `client/src/lib/buildFullRunReport.ts` — publicOutcome.kind union
- `shared/public-mappings.ts` — public state label mappings

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `client/src/components/shared/session-result-components.tsx`, `shared/public-mappings.ts`, client badge components |
| SAFE TO MODIFY | Badge color classes, label text, layout of result display |
| READ ONLY | `shared/terminal-state.ts` (structure only — banner text in derived files is safe) |
| REQUIRES HUMAN APPROVAL | Adding a new publication state badge that implies a new publication semantics; changing the visual treatment of certified vs advisory in a way that makes advisory appear as failure |

## Core Invariants
1. Certified badge must NEVER appear when `publication_state` is advisory, withheld, or failed
2. Badge must match authoritative backend publication state — no optimistic upgrades
3. Adding a new TerminalState requires updating all client-side Record maps (see checklist)
4. `CertificationBadge` and `CertificationSealData.terminalAssessment.delivery_tier` must both handle the new state
5. Advisory must not be styled as error/failure — it is a valid first-class result

## Downstream Consumers
- **User trust** — badge directly shapes user understanding of output quality and certification
- **Public verification page** — displays publication state badge to external visitors
- **Admin session views** — render state in admin panels
- **Session list page** — renders state badge for each session
- **Completion reports and exports** — badge text used in report rendering
- **Benchmarks** — client-side state display tested in e2e tests

## Required Search Procedure
```bash
# Confirm badge logic matches publication state
grep -n "certified\|advisory\|withheld" client/src/components/shared/session-result-components.tsx | head -30

# Confirm all Record maps include all terminal states
grep -rn "DELIVERY_TIER_COLORS\|STATE_COLOR\|DeliveryTier" client/src/components/ | head -20

# Confirm advisory is not styled as error
grep -n "advisory" client/src/components/shared/session-result-components.tsx | grep -i "error\|fail\|warn" | head -5
```

## Implementation Rules
- Badge must read from server-authoritative publication state, never from client-computed value
- All client-side `Record<TerminalState, ...>` maps must include every TerminalState value
- Advisory must be visually distinguishable from certified but not styled as error/failure
- TypeScript exhaustiveness checks catch missing Record entries — run `npx tsc --noEmit`

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0 (catches missing Record entries)
Level 2 — OWNED UNIT TESTS: Badge component unit tests → all pass
Level 3 — INTEGRATION TESTS: N/A
Level 4 — REGRESSION TESTS: Test certified badge absent for advisory session; test advisory badge visible and not error-styled
Level 5 — GOLDEN CASES: N/A
Level 6 — BENCHMARKS AFFECTED: N/A
Level 7 — DOCUMENTATION: Update this skill if new UI result states added
Level 8 — COMPLETION REPORT: List all client-side files updated for new terminal states
```

## Required Documentation Updates
- Update this skill if new UI result states are added

## Common Wrong Fixes

❌ **Missing a TerminalState value in a client-side Record**
These cause runtime errors at render time. TypeScript's exhaustive check on Record types catches this — which is why `npx tsc --noEmit` must pass. Do not add `as any` to silence the error.

❌ **Showing certified badge when actual state is advisory**
This is a trust violation. The badge must faithfully reflect the server-authoritative publication state. Optimistic upgrades are forbidden.

❌ **Styling advisory with red/error colors or "warning" icons**
Advisory is a first-class publication state, not a degraded or failed outcome. Styling it as an error confuses users and misrepresents the system's output.

❌ **Computing publication state client-side**
The client must receive the state from the server and render it. Computing it client-side creates a second publication authority and produces split results.

❌ **Not running `tsc --noEmit` after adding a new terminal state**
The fastest way to find all missing client-side Record entries is to run the TypeScript compiler. Do not skip this.

## Forbidden Shortcuts
- Do not skip any client-side Record when adding a new TerminalState
- Do not compute publication state client-side

## Completion Checklist
- [ ] All client Record maps include new terminal state
- [ ] Badge correctly reflects server-authoritative state
- [ ] Advisory is not styled as failure
- [ ] `npx tsc --noEmit` exits 0

## Completion Report Requirements
Document all client-side files updated for new terminal states.
