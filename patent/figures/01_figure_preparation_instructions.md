> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Figure Preparation Instructions — RESONANCE Runtime Engine

*Instructions for patent draftsperson preparing formal USPTO-compliant drawings from these descriptions.*

---

## USPTO Drawing Requirements (37 C.F.R. § 1.84)

All formal patent drawings must comply with the following requirements:
- Black ink on white background; no color (unless color drawings are petitioned)
- Minimum line width: 0.13mm; preferred line width: 0.25–0.4mm
- Minimum letter height: 0.32cm (3.2mm)
- Margins: top/left/right ≥ 2.5cm; bottom ≥ 1.0cm
- Figure label at bottom of each drawing: "FIG. 1", "FIG. 2", etc.
- Reference numerals must be consistent across all figures
- No functional claim language in figures (elements are labeled with numbers only)
- Shading: use hatching lines only; no solid black fills
- Arrows on flowcharts: single-headed unless bidirectional flow is intended

---

## Reference Numeral System

The reference numeral index is provided in `patent/application_draft/11_sequence_of_reference_numerals.md`. Use that index for all element numbering. Series assignment:
- 100–199: System components and zones
- 200–399: Execution governor, phase controller elements
- 400–499: Constraint selection engine elements
- 500–599: Hardlock manager elements
- 600–699: Cross-phase contradiction referee elements
- 700–799: Certificate generator elements
- 800–899: Terminal authority elements
- 900–999: BYOK sidecar elements
- 1000–1099: Adaptive memory engine elements
- 1100–1199: Emergence detector elements
- 1200–1299: Evidence grounding gate elements

---

## Figure-by-Figure Instructions

### FIG. 1 — Overall System Architecture (Block Diagram)

**Type:** Block diagram with directional data flow arrows

**Layout:** Top-to-bottom, left-to-right, five horizontal zones

**Elements:**
- Zone header bands (light hatching): Input Classification Zone (110), Phase Execution Loop Zone (120), State Accumulation Zone (130), Post-Analysis Governance Zone (140), Certification/Publication Zone (150)
- Rectangles for all modules: Execution Governor (200), Phase Controller (300), Phase Executor (324), DecisionState (310), Constraint Selection Engine (400), Four-Layer Contract (350), Cross-Phase Referee (600), Synthesis Module (684), ADES Delivery Gate (696), Terminal Authority (800), Certificate Generator (700), Output Bundle Assembler (not yet numbered — attorney to assign), User Response (final output)
- Database cylinder at right: Database (180)
- Provider cloud symbols: OpenAI (160), Anthropic (162), Gemini (164)
- Hardlock Manager (516) as a branch off Phase Executor (324)
- BYOK Sidecar (900) as a parallel path alongside Phase Executor (324)

**Arrow directions:** User Input → Execution Governor → Phase Controller → (loop) → Phase Executor → Provider → Phase Output → Phase Validator → DecisionState → Constraint Selection Engine → Four-Layer Contract → Cross-Phase Referee → Synthesis Module → ADES Gate → Terminal Authority → Certificate Generator → User Response. Database (180) connected to multiple components with bidirectional storage arrows.

---

### FIG. 2 — Full Session Lifecycle Flowchart

**Type:** Process flowchart (top-to-bottom)

**Key decision diamonds:**
- "Protected category?" (after Governor classification)
- "Hardlock condition?" (after each phase validator)
- "Next phase in route?" (loop control)
- "Blocking violation?" (after Referee)
- "Artifact approved?" (after ADES gate)
- "Gate passed?" (after delivery gate)

**Key terminal ovals:**
- "Session: hardlocked" (with credit restoration annotation)
- "Session: delivered with withhold message"
- "Delivery blocked: failed_structural"
- "Session: completed — user receives finalPublicAnswer"

**Annotation boxes (dashed border):**
- "Async post-delivery: Certificate Generator, Quality Gate, Emergence Detector, Output Bundle Assembler"

---

### FIG. 3 — Execution Governor Classification and Route Assignment

**Type:** Process flowchart with parallel scoring paths

**Layout:** Fan-out pattern — User Input (202) fans out to five parallel scoring boxes (206, 208, 210, 212, 214), which converge into weighted sum (216), then sequential decision flow.

**Key decision diamonds:**
- "GovernorTier LOW/MEDIUM/HIGH?" (after weighted sum)
- "Protected category signal match?" (parallel check)
- "Apply minimum floor?" (when protected category matches)

---

### FIG. 4 — Constraint Selection Engine Tournament

**Type:** Combination flowchart + bracket diagram

**Upper section (flowchart):** Eight sequential steps (extraction → filter → proxy expand → cluster → classify → tournament → override check → cross-validate)

**Lower section (bracket diagram):** Show a simplified tournament bracket with 4 candidate nodes, comparison criteria labels on edges, winner emergence at right, protected override check node, stability check node, dominant constraint output.

**Audit trail box:** Constraint Selection Trace (462) as a data box connected to the tournament output, with arrow to Certificate Hash Chain (746) in the certification zone.

---

### FIG. 5 — Hardlock Manager: Lockout and Credit Restoration

**Type:** Process flowchart with V1/V2 path bifurcation

**Key decision diamonds:**
- "TERMINAL_OUTCOME_V2 enabled?"
- "Prior token_restored event found?"
- "hasRun flag set?"
- "Unmarked successfully?"
- "inviteCodeId present?"

**Parallel branch at right:** Admin Override path with override hash computation

---

### FIG. 6 — Four-Layer Cognitive Enforcement Contract

**Type:** Split panel diagram

**Left panel (Phase Entry Contract):**
- Four layer rows (L1 through L4) with enforcement status
- Color-coded status per GovernorTier row: bypass (advisory all), LOW, MEDIUM, HIGH
- Arrows showing "required_now", "deferred", "advisory"

**Right panel (Terminal Certification Contract):**
- Same four layers with certification requirement status
- Checkmark symbols for present layers, X symbols for absent
- First certification level (all four present) and Second certification level (L3 or L4 absent) outcome paths

---

### FIG. 7 — Cross-Phase Contradiction Referee

**Type:** Swimlane flowchart (or sequential flowchart with rule evaluation boxes)

**Rule boxes (left to right in priority order):** R6 → R1 → R2 → R5 → R3 → R4

**Disposition lifecycle state machine (inset box):**
- States: detected → repaired → escalated → blocked → superseded → ignored_by_exception
- Arrows between states

**Repair-and-escalate path:** Shown as a loop back from R3/R4 re-execution step

---

### FIG. 8 — ADES Containment and Delivery Gate

**Type:** Two-stage funnel diagram

**Stage 1 (Class Membership Gate):** Wide funnel top with all artifact class boxes (user_final_answer, withhold_message, internal_enforcement_diagnostic, audit_note, quality_gate_note, phase_intermediate). Arrow: deliverable classes pass through; non-deliverable classes rejected to Sanitized Withhold Generator (724).

**Stage 2 (Diagnostic Leak Scan):** Narrower funnel with pattern library (708) scanning admitted candidates. Any match → rejected to Sanitized Withhold Generator (724).

**Bottom:** Approved artifact passes to Terminal Authority (800). Sanitized withhold artifact passes to Terminal Authority as withheld candidate.

---

### FIG. 9 — Terminal Authority Single Chokepoint

**Type:** Block diagram with governance annotation

**Central element:** Terminal Authority module (800) as large center rectangle

**Input connections (left side):** finalStatus (810), outputStatus (812), publicationState (816), integrityScore (818), terminalAssessment.certification_passed (820), crossPhaseRefereeOutcome (676)

**Translation table (center-right):** Internal state → Public state table as embedded grid in the figure

**Output connections (right side):** publication state (804), synthesizedOutput (830), finalStatus/outputStatus (810/812), confidenceLevel (836), certification_passed (834)

**Governance constraint annotation (bottom, dashed box):** "No other module may write these fields after Terminal Authority executes"

**Canonical Tuple Preservation module (800→840) shown as separate box connected below Terminal Authority**

---

### FIG. 10 — Five-Step Hash Chain

**Type:** Vertical chain diagram with input side panels

**Main chain (center column):** Five rectangular boxes connected by arrows labeled SHA-256, numbered step1 through step5. Optional extension step shown in dashed border.

**Input panels (left side of each step):**
- Step 1 inputs: sessionId, inputHash, constraintSelectionSnapshot_json
- Step 2 inputs: validatedFields_json
- Step 3 inputs: sha256(v2Output)
- Step 4 inputs: validationResults_json
- Step 5 inputs: timestampChain_json
- Extension: publicNarration_json (dashed)

**Right side:** Certificate hash (780) output box. Below: Verification path showing verifyCertificateIntegrity() recomputing chain → match/mismatch indicator.

---

### FIG. 11 — BYOK Sidecar Isolation Architecture

**Type:** Split architecture diagram

**Left half (Core Protocol Runtime, 904):** Full multi-phase pipeline schematic (simplified)

**Isolation boundary:** Bold dashed vertical line between left and right halves

**Right half (BYOK Sidecar, 900):** 
- Browser session storage box (912) at top with "API Key stored here only" annotation
- Arrow: key transmitted in request body → BYOK Sidecar module (900)
- Control group rules box (916) with bullet list: no system prompt, provider-default model, no temperature override
- AI Provider call (906) → rawText output (928)
- BaselineConfig record box (930) with fields listed
- "Stored in session record (not persistent storage)" annotation

**Bottom:** Replay path showing baselineConfig → replay call (948) → match/mismatch comparison

---

### FIG. 12 — Session State Machine

**Type:** State diagram (UML-style)

**States (nodes):** pending (initial), in_progress, finalizing, completed, completed_with_errors, hardlocked, failed, knowledge_gap

**Transitions (edges with labels):** pending→in_progress, in_progress→finalizing, finalizing→completed, finalizing→completed_with_errors, finalizing→hardlocked, finalizing→failed, finalizing→knowledge_gap

**Terminal combination table (inset box):**
| Session Status | Final Status | Output Status | Publication State |
|---|---|---|---|
| completed | certified | delivered | certified |
| completed_with_errors | degraded | delivered | advisory |
| hardlocked | hardlocked | hardlocked | withheld |
| knowledge_gap | knowledge_gap | withheld | withheld |

**Annotation:** "isCanonicalCombination() validates all status writes at storage boundary"

---

### FIG. 13 — Adaptive Memory Engine

**Type:** Vertical flowchart

**Decision diamonds:** disableMemory? → yes/no branch. Active paid membership? → yes/no branch. Any entries after filter? → yes/no branch.

**Formula box:** Scoring formula with mathematical notation: score = impactWeight × confidenceScore × decayScore × log₂(recurrenceCount + 1)

**Context block annotation (dashed):** "HISTORICAL SIGNALS: read-only context, do not override protocol steps"

---

### FIG. 14 — Emergence Detection

**Type:** Vertical flowchart with classification matrix inset

**Decision diamonds:** Any conditions met? → Existing EF record? → shouldContain?

**Classification inset:** 2D grid showing detection classes (E1-E6) on rows and registry buckets (J1-J8) on columns, with example condition → class mapping illustrated.

**Score computation box:** Dual outputs: userDependencyScore (1130) and generalizationScore (1132) with their computation paths.
