> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Document 25: ADES Containment, Artifact Class System & Delivery Gate
## RESONANCE Runtime Engine — Patent Disclosure

---

## 1. System Overview

The RESONANCE Runtime Engine includes three tightly coupled systems governing what content can be delivered to users:

1. **ADES (Adaptive Decision Enforcement System) Containment** — a 5-state internal enforcement classifier that identifies whether AI-generated content contains contradictions, internal diagnostic leakage, or blocking violations
2. **Artifact Class System** — a 7-class taxonomy that every candidate output must carry before it can be considered for delivery
3. **Delivery Gate** — a blocking post-synthesis step that enforces the artifact class taxonomy, ADES state, and structural requirements before any content reaches the user

**Key implementation files:**
- `server/lib/runtime/ades-containment.ts`
- `server/lib/runtime/ades-constants.ts`
- `server/lib/runtime/delivery-gate.ts`
- `server/lib/runtime/route-families.ts` (artifact class definitions)

---

## 2. ADES Containment States (5)

| State | Meaning | Effect |
|-------|---------|--------|
| `ades_ok` | No violations detected | Normal delivery path |
| `ades_warning_recoverable` | Minor violation; output is recoverable | Continue with warning flag |
| `ades_contradiction_repairable` | Decision-space contradiction detected; repair attempted | Attempt repair; continue |
| `ades_contradiction_unresolved` | Contradiction present; repair failed | Block delivery |
| `ades_blocking_withhold_required` | Blocking violation; withhold is mandatory | Withhold; no output released |

**Critical property:** ADES states are **never user-facing**. Their string literals are protected by the ADES diagnostic leak pattern scanner (see Section 4).

---

## 3. Artifact Class System (7 Classes)

Every candidate output must be tagged with an artifact class before any delivery decision:

| Artifact Class | Deliverable | Description |
|---------------|-------------|-------------|
| `user_final_answer` | YES (unconditional) | Final user-facing deliverable |
| `withhold_message` | YES (withhold path only) | Structured message explaining why output is withheld |
| `user_partial_answer` | CONDITIONAL | Route-family-specific; only when fallback policy permits |
| `internal_enforcement_diagnostic` | NO | ADES enforcement internal state — never delivered |
| `audit_note` | NO | Audit log entry — never delivered |
| `quality_gate_note` | NO | Quality gate verdict — never delivered |
| `phase_intermediate` | NO | Phase-level intermediate output — never delivered |
| `system_error_template` | NO | Error message template — never delivered |

**Delivery rule:** Only `user_final_answer` and `withhold_message` are unconditionally deliverable. `user_partial_answer` is deliverable only when the active route family's fallback policy permits embedded uncertainty. All other classes are **non-deliverable by class** — no text pattern check can make them deliverable.

---

## 4. ADES Diagnostic Leak Pattern Scanner

A regex bank that scans all candidate outputs for leaked internal ADES state strings before delivery. Any match = automatic block.

**Protected patterns include:**
- Exact ADES state strings (`ades_ok`, `ades_warning_recoverable`, etc.)
- `[ades]` prefix
- `ades state`, `enforcement state`
- `decision space contradiction`, `contradiction scan`
- `decision_space_repair_attempted`, `route_contamination_detected`
- `internal_enforcement_diagnostic`
- All `InternalTerminalState` identifiers from the canonical governance contract

**Dynamic extension:** Adding a new internal terminal state to the governance contract **automatically extends** the leak scanner — single source of truth.

---

## 5. Delivery Gate Architecture

### 5.1 Blocking vs. Async Classification

The Delivery Gate explicitly classifies each post-synthesis step as **BLOCKING** (must pass before delivery) or **ASYNC** (runs in the background without blocking the user):

**BLOCKING steps:**
- `runDeliveryGate` (this module) — structural checks only
- Hardlock check — session aborted
- Empty/whitespace/null output check
- Missing decision fields check (decision sessions only)
- Null `publicDecisionOutput` on decision sessions — no bypass

**ASYNC (fire-and-forget) steps:**
- Route trace / timing summary
- Value-per-run pre/post synthesis
- Evidence alignment repair (metadata only, no output write)
- Terminal convergence (mutations off)
- Decision certificate generation
- Completion truth validation
- Quality gate / confidence evaluator
- Cognitive trust assessment
- Objective scoring
- ECPE credibility report
- Finalization gate (cannot degrade after delivery)

### 5.2 Delivery State Machine

Eight states in the delivery lifecycle:

```
processing → synthesizing → validating_for_delivery →
delivered → post_processing →
complete | complete_with_warnings | failed_structural
```

**State semantics:**
- `processing` — emitted at entry to `finalizeSession` (before synthesis)
- `synthesizing` — emitted immediately before `synthesizeFinalAnswer()`
- `validating_for_delivery` — emitted before `runDeliveryGate()`
- `delivered` — emitted at gate passage; `deliveredPayloadSnapshot` frozen atomically
- `post_processing` — emitted at start of fire-and-forget background IIFE
- `complete` — successful background completion
- `complete_with_warnings` — advisory failures in background
- `failed_structural` — gate failure; delivery blocked

### 5.3 Delivered Payload Snapshot

When `delivered` state is reached, the `DeliveryPayload` is frozen:
- `synthesizedOutput` — the text delivered
- `publicDecisionOutput` — decision-specific structured output (or null)
- `isDecisionSession` — bool
- `deliveredAt` — timestamp
- `deliveryState` — final delivery state
- `warnings` — any advisory warnings accumulated

This snapshot is **immutable after delivery** — no post-delivery step can modify what was delivered to the user.

---

## 6. Decision Session Required Fields

For decision-type sessions, the Delivery Gate checks for the presence of required public-facing section headers:

Pattern matching covers two serializer output formats (the exact patterns are implementation-internal and should not be disclosed in public claims; attorney should claim the structural concept of "required public-facing section presence check for decision sessions").

---

## 7. Novelty Summary for Attorney

| Feature | Prior Art | RESONANCE Distinction |
|---------|-----------|----------------------|
| Artifact class taxonomy | None in AI output governance | 7-class system with explicit deliverability rules per class |
| Non-deliverable class enforcement | Content moderation (binary) | Class-based delivery prohibition before any text-pattern check |
| ADES internal state protection | None | Regex bank protecting internal state strings from leaking into user output |
| Delivery state machine | HTTP response lifecycle | 8-state machine for AI output delivery with atomic payload snapshot |
| Blocking vs. async classification | Background jobs (generic) | Explicit published table classifying every post-synthesis step as blocking or async |
| Immutable delivered payload | None | Payload frozen at `delivered` state; no post-delivery step can modify it |
| Dynamic leak pattern extension | None | Adding a new internal state to governance contract auto-extends the scanner |

---

## 8. Attorney Notes

- The Artifact Class System is an independently patentable invention. No prior art classifies AI-generated content into a deliverability taxonomy before any text-pattern check.
- The blocking/async classification table (as a formal, published specification within the codebase) is an unusual engineering artifact that supports the patent claim that the system has a **formal delivery contract** — attorney should consider whether to claim this as a system component or as a method step.
- The ADES diagnostic leak scanner's dynamic extension mechanism (single source of truth) is a novel software engineering pattern worth claiming.
- The immutable delivered payload snapshot should be claimed as a "tamper-evident delivery record" analogous to the proof chain but for the delivery event.
