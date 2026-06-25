---
name: resonance-051-behavioral-events
description: Load when modifying behavioral event emission, session analytics events, snapshot events, or any audit trail of runtime decisions.
---

# RESONANCE Behavioral Events and Session Analytics

## Purpose
Governs all changes to runtime event emission: behavioral signals, session state snapshots, enforcement event builders, and the analytics event trail.

## When To Invoke
- Modifying `behavioral-event-emitter.ts` or any event emission logic
- Adding new behavioral signals or session analytics events
- Changing snapshot diff behavior or terminal truth snapshots
- Modifying enforcement event builders
- Auditing what events a session emits

## When Not To Invoke
- For audit logger changes (`server/lib/runtime/audit-logger.ts`) — that is structured audit logging, not behavioral signals
- For pure synthesis or finalization changes with no event impact

## Required Reading Before Action
- `replit.md` — Logging Rule (logs must not contain raw user prompts, full model output, or PII)
- `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md` — Article on logging

## Relevant Files To Inspect
- `server/lib/runtime/behavioral-event-emitter.ts` — core event emitter for runtime behavioral signals
- `server/lib/runtime/session-events.ts` — session lifecycle event definitions and emission
- `server/lib/runtime/snapshot-events.ts` — snapshot-triggered event emission
- `server/lib/runtime/snapshot-diff.ts` — computes diffs between session snapshots
- `server/lib/runtime/terminal-truth-snapshot.ts` — captures terminal truth state at session completion
- `server/lib/runtime/enforcement-event-builders.ts` — builds structured events for enforcement actions (adversarial blocks, gate failures, etc.)

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | The specific event file being modified |
| SAFE TO MODIFY | Event field additions (non-breaking), new event type constants |
| READ ONLY | `server/lib/runtime/audit-logger.ts` (separate system — do not conflate) |
| REQUIRES HUMAN APPROVAL | Removing an existing event type; changing the schema of an event consumed by analytics or billing; adding PII fields to any event |

## Core Invariants
1. Behavioral events must never contain raw user prompt text
2. Behavioral events must never contain full model output
3. Behavioral events must never contain PII or secrets
4. Event names must be stable — renaming breaks downstream analytics consumers
5. `enforcement-event-builders.ts` events must include: subsystem, reason, severity — never a raw error message that could contain user content
6. `terminal-truth-snapshot.ts` captures the final state at session completion — must be called after `persistTerminalOutcome`, not before

## Downstream Consumers
- **Analytics dashboards** — behavioral events feed session quality metrics
- **Admin debugging** — enforcement events appear in admin audit trails
- **Billing** — some session events gate billing state transitions
- **Benchmarks** — behavioral signals can be scored as quality proxies
- **Alert systems** — high-severity enforcement events may trigger alerts

## Required Search Procedure
```bash
# Confirm behavioral emitter exists
ls server/lib/runtime/behavioral-event-emitter.ts

# Find all call sites of behavioral event emitter
grep -rn "behavioralEventEmitter\|emitBehavioralEvent\|emitSessionEvent" server/lib/runtime/ | head -20

# Confirm no PII in event payloads
grep -rn "userInput\|originalUserInput\|userEmail\|password" server/lib/runtime/behavioral-event-emitter.ts | head -10

# Confirm enforcement event builders
grep -rn "buildEnforcementEvent\|EnforcementEvent" server/lib/runtime/enforcement-event-builders.ts | head -10
```

## Implementation Rules
- New event types must have stable, underscore_separated names — no camelCase event identifiers
- Event payload fields must be audited for PII before any new field is added
- Never log raw LLM output in a behavioral event — use truncated hashes or length counts if size tracking is needed
- `terminal-truth-snapshot.ts` must run in the post-persistence phase of finalization

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Event emitter unit tests → all pass
Level 3 — INTEGRATION TESTS: Session emits expected events → verify in admin audit view
Level 4 — REGRESSION TESTS: Confirm no PII in event payloads
Level 5 — GOLDEN CASES: N/A
Level 6 — BENCHMARKS AFFECTED: Note if behavioral events change analytics signals
Level 7 — DOCUMENTATION: Update this skill if new event categories added
Level 8 — COMPLETION REPORT: List all new event types and their payload schemas
```

## Common Wrong Fixes

❌ **Adding raw user input to a behavioral event for "debugging"**
This violates the logging rule unconditionally. Use a hash or character-count proxy instead.

❌ **Renaming an existing event type**
Downstream consumers (analytics, billing) depend on stable event names. Create a new event type and deprecate the old one with a compatibility shim.

❌ **Conflating behavioral events with audit logger**
`audit-logger.ts` emits structured audit log entries for compliance. Behavioral events are analytics signals. They are separate systems with different consumers and different retention policies.

## Forbidden Shortcuts
- Do not add `userInput`, `originalUserInput`, `userEmail`, or any PII field to any event payload
- Do not rename existing event type constants without a migration plan for downstream consumers

## Completion Checklist
- [ ] No PII in new event payloads
- [ ] Event names are stable and underscore_separated
- [ ] `npx tsc --noEmit` exits 0
- [ ] New event types listed in completion report

## Completion Report Requirements
List all new event types, their payload schemas, and confirm no PII is present.
