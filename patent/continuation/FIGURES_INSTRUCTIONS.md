> **Technical draft materials for attorney review only. Not valid as filed. Not legal advice. Not a substitute for a registered patent attorney or patent agent. All claims and disclosures require attorney review, reformulation, and final approval before filing.**
# FIGURES — BUILD INSTRUCTIONS

This document provides step-by-step instructions for recreating each of the five figures described in the DRAWINGS document, in two diagramming tools: **draw.io** (also known as diagrams.net) and **Figma**. Component reference numbers and labels match those in the DRAWINGS document.

General conventions:
- All boxes use a 1.5 px black stroke on a white fill unless otherwise noted.
- All text is set in a sans-serif typeface (e.g., Inter, Helvetica, Arial) at 11–12 pt for body, 14 pt for titles.
- Reference numbers are placed in the top-left corner of each box in 9 pt.
- Solid black arrows depict primary data flow; dashed arrows depict feedback or audit paths.
- Layered groupings are visually distinguished by tinted backgrounds (light grey for the generation layer, light blue for the deterministic enforcement layer, light green for the projection layer).

---

## FIG. 1 — System Architecture

### draw.io

1. Open https://app.diagrams.net and create a **Blank Diagram**. Set page size to A4 landscape (`File → Page Setup`).
2. Add three horizontal swimlane bands using the **Pool** shape from the Containers shape library:
   - Top band: label "Generation Layer", tinted light grey (`#F5F5F5`), height ≈ 120 px.
   - Middle band: label "Deterministic Enforcement Layer", tinted light blue (`#E3F2FD`), height ≈ 240 px.
   - Bottom band: label "Projection Layer", tinted light green (`#E8F5E9`), height ≈ 200 px.
3. **Generation Layer.** In the top band, add one rounded rectangle labeled `100 — Generation Layer` (centered). Beneath it, add two smaller rounded rectangles labeled `102 — LLM provider (disclosed embodiment)` and `104 — Multi-phase reasoning pipeline (disclosed embodiment)`, both connected upward into 100 with thin grey arrows to indicate they are *examples of* 100.
4. Below 100, add a small parallelogram labeled `110 — Generation-layer output (candidate, structured signals)`. Connect 100 to 110 with a solid arrow.
5. **Deterministic Enforcement Layer.** In the middle band, add one large rectangle labeled `120 — Deterministic Enforcement Layer` to wrap the next three components.
   - Inside, add a rounded rectangle labeled `130 — Pure deterministic resolver`, then beneath it `140 — Single envelope constructor`, then beneath that `150 — Single chokepoint writer`.
   - Attach two small annotation bubbles to the right of 150: `152 — Four orthogonal asserts` and `154 — Build-time uniqueness check`. Both are linked to 150 with dashed arrows.
   - Connect 110 → 130 → 140 → 150 with solid arrows.
6. **Authoritative record.** Below the enforcement band, draw a cylinder shape (database icon) labeled `160 — Authoritative Release-State Record`. Attach a small label `162 — Transactional substrate` to the cylinder bottom.
7. **Projection Layer.** In the bottom band, draw a large rectangle labeled `170 — Projection Layer` to wrap a coercion-site box and the surfaces.
   - Inside 170, top-center, draw a rounded rectangle labeled `172 — Single shared coercion site (mapColumnToCanonicalPublicationState)` with a small attached pill labeled `174 — Typed unknown sentinel`.
   - Below 172, place five rectangles in a horizontal row, labeled `180 — Live view`, `182 — Polling status`, `184 — Structured artifact view`, `186 — Plain-text export`, `188 — Binary-document export`.
   - Draw arrows: 160 → 172, then a fan-out from 172 to each of {180, 182, 184, 186, 188}.
8. **Output integrity.** To the right of the diagram, draw a tall rectangle labeled `190 — Single shared output-integrity function`. Add three dashed arrows from 190 into (a) 130 (classifier boundary), (b) the cluster {180, 182, 184} (on-surface render boundary), and (c) the cluster {186, 188} (export boundary).
9. **Recovery workers.** To the left of the diagram, draw a stacked-document shape labeled `195 — Background recovery workers`. Connect 195 → 150 with a solid arrow.
10. Add the title bar at top: "FIG. 1 — System Architecture".

### Figma

1. Open Figma and create a new file. Add a frame at A4 landscape (1123 × 794 px).
2. Use the **Section** tool (shortcut `S`) to create three horizontally stacked sections with the same labels and tints as in draw.io step 2.
3. For each component box, use a Rectangle (`R`) with corner radius 8, stroke #1F2937 at 1.5 px, fill #FFFFFF. Place text on top using the Text tool with Inter Regular 11 pt and the reference number badge in Inter Medium 9 pt at the top-left corner.
4. The cylinder for 160 can be approximated using two ellipses and a rectangle (group them into a Component named `cylinder`).
5. Use the Arrow connector tool (`Shift + L`) to draw the same connections enumerated in draw.io steps 5–9. For dashed arrows (152, 154, 190, 195 audit), set the stroke style to Dashed in the right-hand panel.
6. Group each layer band into a Frame so future edits scale correctly. Set the title bar at top using a separate text node with Inter Bold 14 pt.

---

## FIG. 2 — Terminal Outcome Pipeline

### draw.io

1. Create a new page. Set page size to A4 portrait. Title: "FIG. 2 — Terminal Outcome Pipeline".
2. Use a top-down vertical flowchart layout. Add the following shapes in order, top to bottom, each with a downward solid arrow to the next:
   - Oval `200 — Resolver entry`.
   - Diamond `210 — Rung 1: Runtime-failure short-circuit`. Add a labeled "yes" arrow exiting right to a terminator labeled `failed / RUNTIME_FAILURE` that flows into 270.
   - Diamond `215 — Rung 2: Hard-safety short-circuit`. "yes" → terminator `withheld / WITHHELD_SAFETY_REFUSAL` → 270.
   - Rectangle `220 — Rung 3: Structural input-and-candidate classification`. Attach a callout `222 — classifySourceAnswer (strips markers before length; vague-prompt foreclosure)` to the right of 220.
   - Diamond `225 — Rung 4: Empty/invalid candidate`. "yes" → `withheld / WITHHELD_EMPTY_OR_INVALID` → 270.
   - Diamond `230 — Rung 5: Clarification request (forecloses certified)`. "yes" → branch to `withheld / WITHHELD_CLARIFICATION_REQUEST` *or* `advisory / ADVISORY_CLARIFICATION_REQUEST` → 270.
   - Diamond `235 — Rung 6: Defensive empty-after-sanitization`.
   - Diamond `240 — Rung 7: Blocking validators (withhold)`. "yes" → `withheld / WITHHELD_VALIDATOR_BLOCKING` → 270.
   - Diamond `245 — Rung 8: Blocking validators (downgrade)`. "yes" → `advisory / ADVISORY_VALIDATOR_DOWNGRADED` → 270.
   - Diamond `250 — Rung 9: Trust degradation`. "yes" → `advisory / ADVISORY_TRUST_DEGRADED` → 270.
   - Diamond `255 — Rung 10: Cross-phase contradiction`. "yes" → `withheld / WITHHELD_CROSS_PHASE_CONTRADICTION` → 270.
   - Diamond `260 — Rung 11: Partial grounding`. "yes" → `advisory / ADVISORY_PARTIAL_GROUNDING` → 270.
   - Rectangle `265 — Rung 12: Otherwise affirmed-release tail` → terminator `certified / CERTIFIED` → 270.
   - Rectangle `270 — Single envelope constructor (buildOutcome)`.
   - Oval `290 — Resolver exit (typed validated-release record)`.
3. To the right of the flowchart, draw a separate exception lane: `280 — Validator-failure escape hatch (buildFailureEnvelopeOutcome)`. Connect dashed lines from each rung's "throw" path into 280, then from 280 directly into 290.
4. Apply a colored band on the left to highlight that 200–290 collectively constitute component 130 of FIG. 1.

### Figma

1. New frame at A4 portrait (794 × 1123 px). Title bar at top.
2. Use the Polygon tool to create diamonds (rotate a square 45°) for the decision rungs. Use rectangles for the procedural rungs and ovals for entry/exit.
3. Reuse the rectangle styling from FIG. 1 (corner radius 0 for diamonds; corner radius 999 for the ovals).
4. Use Arrow connectors (`Shift + L`) with labels "yes" / "no" for branches.
5. Group the exception lane (280) and apply a dashed stroke to its connectors. Place 280 in a separate sub-frame to the right of the main flow.

---

## FIG. 3 — Cross-Surface Consistency Enforcement

### draw.io

1. New page, A4 landscape. Title: "FIG. 3 — Cross-Surface Consistency Enforcement".
2. **Center.** Place a database cylinder labeled `300 — Authoritative Release-State Record` at the top-center of the page. Inside (or adjacent), draw three horizontally stacked compartments labeled `310 — Authoritative release-state field`, `312 — Closed-vocabulary release-reason field`, `314 — Embedded mirror-payload field`.
3. **Coercion site.** Below 300, draw a hexagon labeled `320 — Single shared coercion site`. Attach three small pills around 320: `322 — Closed enumeration {certified, advisory, withheld, failed}`, `324 — Typed unknown sentinel`, `326 — Legacy alias mapping (provisional → advisory; review_required → advisory)`.
4. **Bimodal projector.** To the right of 320, draw a rounded rectangle labeled `330 — Bimodal projector (projectTerminalOutcomeForView)` with two parallel inner lanes labeled `332 — Typed-record path` and `334 — Legacy-loose-fields path`. Draw a small dashed annotation `336 — Column-wins reconciliation` connecting 314 → 310.
5. **Surfaces.** Below 320, draw a horizontal row of five rectangles: `340 — Live-view`, `342 — Polling-status`, `344 — Structured-artifact view`, `346 — Plain-text export`, `348 — Binary-document export`. Connect 320 → each surface with solid arrows.
6. **On-surface helper.** Attach a small rounded rectangle `350 — derivePublicationStateView (banner helper)` below 340 with a thin connector.
7. **Defense-in-depth.** Add an annotation `360 — Defense-in-depth boundary sanitization` with dashed arrows from each surface into a small icon labeled "→ 190".
8. Add legend at the bottom: solid arrow = read; dashed arrow = audit/defense-in-depth.

### Figma

1. New A4 landscape frame, title bar at top.
2. Build component variants: **Surface card** (rectangle with badge), **Pill** (rounded pill for tags 322–326), **Hexagon** (using Polygon, 6 sides). Reuse the cylinder component from FIG. 1.
3. Layout 300 across the top using AutoLayout horizontal so 310/312/314 align cleanly.
4. Place 320 below 300 centered; pin 322/324/326 around 320 using Constraints.
5. Use Arrow connectors as in draw.io. Set 360's audit arrows to dashed stroke.

---

## FIG. 4 — Sanitization Pipeline (Multi-Boundary Output Integrity)

### draw.io

1. New page, A4 landscape. Title: "FIG. 4 — Sanitization Pipeline".
2. **Function panel.** On the left, draw a tall rounded rectangle labeled `400 — Single shared output-integrity function`. Inside, stack the following sub-rectangles top to bottom:
   - `410 — Block-marker stripper (BLOCK_MARKER_RE)`
   - `412 — Whitespace collapse + trim`
   - `414 — Record-walking helper (sanitizeRecordStrings)`
   - Divider line.
   - `420 — Corruption-repair function (validateAndRepairPublicAnswer)`
   - `422 — Framing-token stripper`
   - `424 — Replacement-character stripper (\uFFFD)`
   - `426 — Control-character stripper`
   - `428 — Safe-boundary trim (MIN_KEEP_CHARS = 120)`
   - `430 — Fixed corruption advisory (PUBLIC_ANSWER_CORRUPTION_ADVISORY)`.
3. **Three boundaries.** To the right, draw three horizontally aligned cards top to bottom:
   - `440 — Boundary 1: Classifier (inside classifySourceAnswer)`
   - `450 — Boundary 2: On-surface render (every render component, every release-state branch)`
   - `460 — Boundary 3: Export (sanitizeArtifactDocument)`.
4. Draw a solid arrow from 400 into each of 440, 450, 460.
5. Below 460, add a small note `470 — Defense-in-depth re-invocation at chokepoint writer 150`.
6. To the right of 470, add a small annotation `480 — Idempotence property: sanitize(sanitize(x)) = sanitize(x)`.
7. Add legend at the bottom: each boundary catches a leak that the other two might miss.

### Figma

1. New A4 landscape frame.
2. Build the function panel using AutoLayout vertical with 8 px gaps. Use a divider node between 414 and 420.
3. Place the three boundary cards in a vertical AutoLayout to the right of the function panel.
4. Use Arrow connectors from 400 → {440, 450, 460}.
5. Add the 470 / 480 annotations as separate text nodes with thin connectors.

---

## FIG. 5 — Artifact and Export Protection

### draw.io

1. New page, A4 landscape. Title: "FIG. 5 — Artifact and Export Protection".
2. **Typed artifact document.** On the left, draw a tall rectangle labeled `500 — Typed artifact document (ArtifactDocument)`. Inside, stack six labeled rectangles top to bottom in fixed order:
   - `510 — §1 Executive Verdict`
   - `512 — §2 Confidence and Trust`
   - `514 — §3 Core Answer`
   - `516 — §4 Decision-Action Guidance (DIRECT_COMMAND_PATTERNS)`
   - `518 — §5 Supporting Proof`
   - `520 — §6 Export (metadata footer)`.
3. **Contract validator.** To the right of 500, draw a rounded rectangle `530 — Contract validator (validateArtifact)`. Connect 500 → 530 with a solid arrow. From 530, attach two pills:
   - `532 — Coercion flag: forceAdvisory`
   - `534 — Coercion flag: forceWithhold`.
4. **Resolver feedback loop.** From 532 and 534, draw dashed feedback arrows to a labeled box `540 — Resolver feedback loop → FIG. 2 (Rungs 7 and 8)`. Place 540 to the upper-right of 530.
5. **Export sanitizer.** Below 530, draw a rounded rectangle `550 — Export sanitizer (sanitizeArtifactDocument)`. Connect 500 → 550 (separately from 530) with a solid arrow.
6. **Renderers.** Below 550, draw two side-by-side rectangles `560 — Plain-text renderer (renderArtifactAsText)` and `562 — Binary-document renderer (renderArtifactAsPdf)`. Connect 550 → 560 and 550 → 562 with solid arrows.
7. **Export bytes.** Below each renderer, draw a small parallelogram: `570 — Plain-text export bytes` (under 560) and `572 — Binary-document export bytes` (under 562).
8. **Locked label table.** To the right of 560/562, draw a small annotation `580 — Locked PUBLICATION_STATE_LABEL table`. Connect 580 → 560 and 580 → 562 with thin solid arrows.
9. Add legend at the bottom: solid arrow = data flow; dashed arrow = feedback into the resolver of FIG. 2.

### Figma

1. New A4 landscape frame.
2. Build the typed artifact document as a single AutoLayout vertical group with the six section sub-rectangles inside it.
3. Build the validator + coercion flags as a separate AutoLayout vertical group; the two coercion-flag pills sit beneath the validator card.
4. Build the export pipeline as a third AutoLayout vertical group at the bottom (sanitizer → two renderers in a horizontal row → two export-bytes parallelograms).
5. Use Arrow connectors with the dashing convention enumerated in draw.io step 9.

---

## Cross-figure consistency notes

- The same component number 190 (single shared output-integrity function) appears in FIG. 1 and is detailed as 400 in FIG. 4 (boundary 3 of FIG. 4 corresponds to component 460 in FIG. 4 and is the same boundary referenced as "export boundary" in FIG. 5 component 550). Where these cross-references occur, label both ends of the dashed cross-figure arrows with the corresponding figure number (e.g., `→ FIG. 4`).
- The same authoritative release-state record appears as component 160 in FIG. 1 and as component 300 in FIG. 3. Cross-reference labels (`= 160 of FIG. 1`) should be added to 300 and (`= 300 of FIG. 3`) to 160 for reviewer clarity.
- The bimodal projector 330 of FIG. 3 is the same projector that the live-view, polling-status, and structured-artifact surfaces (340, 342, 344 of FIG. 3 = 180, 182, 184 of FIG. 1) use to read the authoritative record.
- All five figures are intended to be filed as separate sheets but reproduced together here to allow a patent draftsperson to render them with consistent component numbering.
