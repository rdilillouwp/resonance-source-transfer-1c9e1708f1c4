> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**

# Formal Drawing Checklist — RESONANCE Runtime Engine

*Use this checklist before submitting formal drawings to the USPTO.*

---

## Pre-Submission Checklist

### Compliance Requirements

- [ ] All figures drawn on white background with black ink only
- [ ] All text in figures minimum 0.32cm (3.2mm) height
- [ ] All lines minimum 0.13mm width
- [ ] Margins: top 2.5cm, left 2.5cm, right 2.5cm, bottom 1.0cm
- [ ] Figure labels at bottom ("FIG. 1", "FIG. 2", etc.)
- [ ] No color in any figure (unless color petition filed)
- [ ] No shading with solid fills (use hatching lines only)
- [ ] No functional language in figure (labels are numbers only)
- [ ] No text explaining what elements do (that goes in the spec)

### Reference Numeral Consistency

- [ ] Every reference numeral in the specification appears in at least one figure
- [ ] Every reference numeral in the figures is defined in the specification
- [ ] Reference numerals consistent across all figures (element 200 = same element in all figures)
- [ ] No reference numeral used for two different elements
- [ ] All reference numerals from the index (in `11_sequence_of_reference_numerals.md`) are used

### Figure Completeness

- [ ] FIG. 1 — System architecture: all five zones shown, all major modules labeled
- [ ] FIG. 2 — Session lifecycle: all decision branches shown, all terminal states shown
- [ ] FIG. 3 — Governor classification: five-dimension fan-out, protected category branch
- [ ] FIG. 4 — Tournament: eight steps shown, bracket diagram, audit trail connection
- [ ] FIG. 5 — Hardlock: V1/V2 bifurcation, credit restoration steps, admin override branch
- [ ] FIG. 6 — Four-layer contract: split panel with phase entry (left) and terminal (right)
- [ ] FIG. 7 — Referee: six rules in priority order, repair-and-escalate loop, disposition lifecycle
- [ ] FIG. 8 — ADES gate: two-stage funnel, artifact class boxes, sanitized withhold path
- [ ] FIG. 9 — Terminal authority: inputs on left, translation table center, outputs right
- [ ] FIG. 10 — Hash chain: five steps in vertical chain, inputs on left, verification path on right
- [ ] FIG. 11 — BYOK sidecar: isolation boundary, browser storage box, baseline config, replay path
- [ ] FIG. 12 — State machine: all eight states, all transitions, canonical combination table
- [ ] FIG. 13 — Memory engine: membership gate, decay formula, context block annotation
- [ ] FIG. 14 — Emergence detection: condition evaluation, classification matrix, containment path

### Brief Description Check

- [ ] Brief description of drawings (section 4 of spec) describes each figure
- [ ] Every figure mentioned in the spec is listed in the brief description
- [ ] No figure listed in brief description is missing from drawings

### Specification Cross-Reference

- [ ] Every reference numeral called out in the detailed description appears in at least one figure
- [ ] "Referring to FIG. X" citations in spec correspond to correct figure numbers

---

## Figure Size and Formatting Notes

- **Preferred sheet size:** 21.6 × 27.9 cm (8.5 × 11 inch)
- **Maximum drawing area:** 17.0 × 23.0 cm
- **Multiple figures per sheet:** Allowed; separate with clear spacing
- **Figure legend:** Not required but may be included for complex diagrams (use sparingly)
- **Scale bar:** Not typically required for software patent figures
- **Standard symbols:**
  - Rectangle: module or component
  - Rounded rectangle: process step (flowchart)
  - Diamond: decision point
  - Oval/ellipse: terminal state (start/end)
  - Cylinder: database/storage
  - Cloud: external system/provider
  - Dashed border: optional or alternative element

---

## Recommended Drawing Software

The following tools produce USPTO-compliant patent drawings:
- **PatentDraw (PatentPak)** — purpose-built patent drawing software
- **Microsoft Visio** — with USPTO-compliant templates
- **Adobe Illustrator** — vector export to PDF
- **Lucidchart** — export to SVG then convert to PDF
- **draw.io** — free; export to PDF with proper settings

Note: All Mermaid diagrams in the `patent/diagrams/` directory provide the logical content for each figure but are NOT patent-compliant drawings. They must be redrawn by a draftsperson or engineer following the instructions in `patent/figures/01_figure_preparation_instructions.md`.
