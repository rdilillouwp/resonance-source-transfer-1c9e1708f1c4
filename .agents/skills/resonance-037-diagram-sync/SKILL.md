---
name: resonance-037-diagram-sync
description: Load when updating architectural diagrams, data flow diagrams, or any visual representation of RESONANCE's architecture.
---

# RESONANCE Diagram Sync

## Purpose
Governs updates to architectural diagrams and data flow representations.

## When To Invoke
- After a major architectural change that affects data flow
- When adding or removing a major subsystem
- When the layer diagram in the Architecture Handbook is stale

## When Not To Invoke
- For minor implementation changes with no architectural impact

## Required Reading Before Action
- `resonance-engineering-os/03_ARCHITECTURE_HANDBOOK.md` — Layer Architecture and Data Flow

## Relevant Files To Inspect
- `resonance-engineering-os/03_ARCHITECTURE_HANDBOOK.md` — authoritative layer diagram
- `threat_model.md` — trust boundaries (must match diagram)

## File Ownership Classification

| Category | Files |
|----------|-------|
| OWNED FILES | `resonance-engineering-os/03_ARCHITECTURE_HANDBOOK.md` (when diagram task in scope) |
| SAFE TO MODIFY | ASCII diagram content, data flow narrative |
| READ ONLY | `threat_model.md` (trust boundaries must match but threat model itself is only updated separately) |
| REQUIRES HUMAN APPROVAL | Any change to trust boundaries in the diagram; any change that removes a patent-critical subsystem from the diagram |

## Core Invariants
1. Architecture Handbook (`03_ARCHITECTURE_HANDBOOK.md`) contains the authoritative layer diagram and data flow
2. Diagrams use ASCII art — no external image dependencies
3. Trust boundaries must be shown in the diagram
4. Trust boundary annotations must be accurate and consistent with `threat_model.md`

## Downstream Consumers
- **Future agents** — architecture diagram is the first document loaded for orientation
- **Patent claims** — diagram shows the multi-phase architecture patent-critical structure
- **Security review** — trust boundaries must be accurate for correct security analysis
- **Onboarding** — new agents use the diagram to orient before any task

## Required Search Procedure
```bash
# Review current architecture diagram
grep -n "Layer\|Phase\|trust\|boundary" resonance-engineering-os/03_ARCHITECTURE_HANDBOOK.md | head -30

# Confirm trust boundaries match threat_model.md
grep -n "trust boundary\|Trust Boundaries" threat_model.md | head -10
```

## Implementation Rules
- Update `03_ARCHITECTURE_HANDBOOK.md` when architecture changes
- Keep ASCII diagrams in sync with actual data flow
- Trust boundary annotations must match `threat_model.md`
- Patent-critical subsystems must appear in diagram

## Verification Hierarchy
```
Level 1 — ACCURACY CHECK: Diagram matches current architecture
Level 2 — TRUST BOUNDARY CHECK: Trust boundaries consistent with threat_model.md
Level 3 — PATENT-CRITICAL CHECK: All five patent-critical subsystems visible in diagram
Level 4 — ASCII INTEGRITY: Diagram renders correctly in a monospace viewer
Level 5 — N/A
Level 6 — N/A
Level 7 — INDEX UPDATE: Skills Library Index notes if architecture changed
Level 8 — COMPLETION REPORT: Note which diagrams were updated and what changed
```

## Common Wrong Fixes

❌ **Diagram showing old data flow after architectural change**
A diagram showing a removed subsystem tells agents to account for it in their planning. They waste time looking for code that no longer exists.

❌ **Trust boundaries in diagram not matching `threat_model.md`**
Security analysis depends on trust boundaries. Inaccurate trust boundaries in the diagram lead to missed IDOR or injection vulnerabilities.

❌ **Removing a patent-critical subsystem from the diagram "for clarity"**
The diagram must show the multi-phase governance architecture — that is what makes it accurate. Removing phases for visual simplicity removes the patent architecture claim from the reference document.

❌ **Introducing external image links**
The diagram must use ASCII art. External images add dependencies and may become unavailable. ASCII diagrams remain readable in any context.

## Forbidden Shortcuts
- Do not remove patent-critical architecture elements from the diagram for simplicity
- Do not use external image links in diagrams

## Completion Checklist
- [ ] Layer diagram updated if architecture changed
- [ ] Data flow diagram updated if session lifecycle changed
- [ ] Trust boundaries match `threat_model.md`
- [ ] Patent-critical subsystems visible

## Completion Report Requirements
Note which diagrams were updated and what changed.
