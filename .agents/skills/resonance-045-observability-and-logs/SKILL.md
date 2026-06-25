---
name: resonance-045-observability-and-logs
description: Load when adding logging, modifying audit events, or reviewing observability of runtime behavior.
---

# RESONANCE Observability and Logs

## Purpose
Governs logging and observability: what must be logged, what must never be logged, and how to structure audit events.

## When To Invoke
- Adding new audit events
- Modifying log output
- Reviewing whether sufficient observability exists for a subsystem

## When Not To Invoke
- For non-logging code changes

## Required Reading Before Action
- `resonance-engineering-os/01_ENGINEERING_CONSTITUTION.md` — Article X (Logging Safety)
- `resonance-engineering-os/07_GOVERNANCE_MANUAL.md` — Audit Log Governance

## Relevant Files To Inspect
- `server/lib/runtime/audit-logger.ts` — audit event logging
- `server/lib/logging/` — structured logging

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `server/lib/runtime/audit-logger.ts` (when adding new events) |
| SAFE TO MODIFY | Adding new event types, log message wording |
| READ ONLY | Existing event names (immutable once deployed) |
| REQUIRES HUMAN APPROVAL | Renaming any existing audit event; adding any field that could contain user content; removing any event that is part of the investigation trail |

## Core Invariants
1. NEVER log: raw user prompts, full model outputs, PII, secrets, API keys, bearer tokens
2. Every log entry must have: stable event name, subsystem identifier, reason code
3. Audit event names are stable and never renamed after use
4. Events must follow `<subsystem>_<action>` naming pattern
5. Known event names (never rename): `adversarial_constraint_downgraded`, `adversarial_constraint_blocked`, `adversarial_constraint_forced`, `ecpe_pipeline_exception`
6. Observability for routing: all 4 `govAdapt` call sites must be instrumented

## Downstream Consumers
- **Security investigations** — audit events are the investigation trail for security incidents
- **Bug investigations** — events help reconstruct session failure sequences
- **Compliance** — audit log is the compliance record for publication decisions
- **Operators** — operators use events to monitor production health
- **`mergeRoutingDecisionTrace`** — fire-and-forget routing observability (acceptable pattern)

## Required Search Procedure
```bash
# Confirm no raw prompt in logs
grep -rn "userInput\|originalUserInput\|prompt" server/lib/runtime/audit-logger.ts | head -10

# Confirm event name stability
grep -rn "adversarial_constraint\|ecpe_pipeline" server/lib/runtime/ | head -10

# Confirm all govAdapt call sites are instrumented
grep -rn "govAdapt" server/lib/runtime/ | head -10
```

## Implementation Rules
- Use stable event names — do not suffix with version numbers
- Log session_id, event_name, timestamp, reason code — not content
- `mergeRoutingDecisionTrace` is fire-and-forget — acceptable pattern for routing observability

## Verification Hierarchy
```
Level 1 — COMPILATION: npx tsc --noEmit → exit 0
Level 2 — OWNED UNIT TESTS: Audit logger tests → no PII in events
Level 3 — INTEGRATION TESTS: Event emitted correctly during session
Level 4 — REGRESSION TESTS: Test no audit event contains raw prompt text
Level 5 — N/A
Level 6 — N/A
Level 7 — DOCUMENTATION: Document new event names in completion report
Level 8 — COMPLETION REPORT: Document all new audit events added and their names
```

## Required Documentation Updates
- Document new event names in the completion report (for future audit analysis)

## Common Wrong Fixes

❌ **Logging full synthesis output "for debugging"**
Even temporary "debug" logs that contain full model output are privacy violations. LLM outputs may contain user-submitted content. Use structured fields: session_id, phase, status — not content.

❌ **Renaming an existing audit event**
Audit events are used by log analysis queries and investigation procedures. Renaming an event breaks all queries that filter by the old name. Event names are immutable once deployed.

❌ **Adding a field that could contain user content**
Fields like `userPromptSummary` or `querySnippet` seem innocuous but can contain PII from user input. Log only opaque identifiers: session_id, phase_id, error_code.

❌ **Not instrumenting all govAdapt call sites**
There are 4 `govAdapt` call sites (sequential + 3 IIFE paths). Missing any one produces gaps in routing observability that make session failure investigation incomplete.

## Forbidden Shortcuts
- Do not log raw prompts or full model outputs, even temporarily
- Do not rename existing audit events

## Completion Checklist
- [ ] No raw prompts or full outputs in logs
- [ ] Stable event names used
- [ ] Event name follows `<subsystem>_<action>` pattern
- [ ] No PII or secrets in log entries

## Completion Report Requirements
Document any new audit events added and their names.
