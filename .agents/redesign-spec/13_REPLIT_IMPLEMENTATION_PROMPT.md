# Replit Implementation Prompt — RESONANCE Ground-Up UI/UX Redesign

You are implementing the attached **RESONANCE Ground-Up UI/UX Redesign Package** against the current codebase.

## READ THIS FIRST
This is a **complete presentation-layer/product-experience redesign**. It is not a request to lightly clean up the current pages.

At the same time, this is **NOT a redesign of the RESONANCE reasoning runtime**.

Treat the current frontend source as evidence of:
- existing capabilities
- current routes/deep links
- data contracts
- runtime states
- access/security behavior
- actions that must remain functional

Do **not** treat the existing frontend as a visual template that must be preserved.

The design package is the source of truth for the new interface.

Current source-evidence baseline SHA:
`f422e6fb8c77703e190c57211dee9d492a3428f2`

---

# NON-NEGOTIABLE PRODUCT CAPABILITIES
Do not remove or weaken:
- RESONANCE analysis
- direct model/provider comparison
- 2-way comparison
- 3-way comparison
- provider/model selection for comparison
- BYOK/API-provider comparison flows where currently supported
- comparison output/status behavior
- comparison scorecards
- dimension-level scoring/evaluation
- benchmark evidence
- confidence/uncertainty information
- verification/certification/share flows
- user history
- background/server-side continuation behavior
- run notification email behavior
- authentication/invite/NDA/admin gating
- admin functionality currently reachable in the codebase

Comparison and scorecards are **first-class differentiators**, not optional advanced clutter.

---

# RUNTIME BOUNDARY
Do not change runtime logic simply to fit the design.

Do not alter unless separately and explicitly required:
- phase routing
- phase execution logic
- model orchestration
- comparison judging logic
- score computation
- confidence computation
- resolver behavior
- retry behavior
- benchmark runtime
- certification rules
- provider attribution

The UI must represent actual runtime data. Never create decorative/fake progress, fake scores, fake health, fake revenue, or fake confidence.

If the design asks for information the backend does not currently expose, use an honest unavailable/omitted state and log the missing capability rather than inventing data.

---

# DESIGN DIRECTION
The approved moodboard in `assets/resonance-redesign-concept-moodboard.png` is directional.

Target:
- professional
- calm
- refined
- premium
- dark graphite/charcoal
- restrained cyan/teal signature accent
- restrained gold for comparison/winner emphasis
- clean modern sans-serif typography
- generous spacing
- clear hierarchy
- minimal glow
- minimal tiny uppercase/monospace text

Do not copy garbled text from concept art. Written package copy/specification is authoritative.

The current cog/wheel is **not protected**. It can be replaced with the calmer convergence/orbital visual described in the package. If replaced, preserve any useful underlying state semantics through the new running UI.

---

# CORE UX RULE
**Simple first. Depth on demand.**

Default customers should see what they need to act.
Comparison/scorecard evidence should remain strongly visible because it demonstrates differentiation.
Technical/internal machinery should be one layer deeper unless it is necessary to understand a failure.

---

# REQUIRED PRIMARY PRODUCT EXPERIENCE

## Analyze
Rebuild the default analysis screen around:
- `What are you trying to figure out?`
- large input
- file attachment
- simple depth/control row
- `Analyze`
- clear `Compare` alternative
- collapsed advanced settings

Preserve all supported current options through progressive disclosure.

## Running
Implement the exact state strategy in `05_RUNNING_EXPERIENCE.md`.
Continue to derive state from server-authoritative signals already used in `components/home/analysis-in-progress-panel.tsx`.

Default user view:
- question context
- one human-readable stage
- restrained real progress
- ETA when available
- safe-to-leave status
- email notification
- optional `See live details`

Technical phase/retry/timing details are nested deeper or admin-only.

## Results
Rebuild result hierarchy:
1. answer / `My read`
2. confidence
3. why
4. uncertainty
5. what could change the answer
6. next action
7. full analysis / evidence / verification detail

## Compare
Make Compare a primary app destination.

Setup:
- 2-way / 3-way
- RESONANCE fixed
- provider/model participant selection
- contextual BYOK/API-key input if required
- one shared prompt/evidence set

During run:
- parallel neutral participant status
- no premature winner
- show scoring/evaluation stage after outputs are ready

Results:
- overall winner when runtime provides it
- overall scores when provided
- key takeaway
- per-dimension scorecard
- full scorecard & methodology
- side-by-side answers as a second layer

Do not hide losses/ties.

---

# ADMIN MUST BE REBUILT FOR A NON-TECHNICAL OWNER
Replace the current 16-item technical sidebar as the default admin information architecture.

New owner-first destinations:
- Overview
- Runs
- People
- Quality
- Money
- Business
- System

Rehome existing admin capabilities according to `07_ADMIN_OWNER_EXPERIENCE.md` and `11_CURRENT_TO_NEW_MAPPING.md`.

Engineering tools remain accessible under:
**System → Advanced technical tools**

The owner-facing Overview must tell the user:
- whether RESONANCE is healthy
- what needs attention
- usage/activity
- quality direction
- cost direction where current data supports it

Translate technical alerts into plain-English meaning plus a clear action.

Do not invent business metrics that current APIs do not provide.

---

# ROUTE COVERAGE
The current source evidence identifies:
- 27 distinct public pages
- 22 distinct admin pages
- 60 total route entries including aliases/redirects

This redesign applies to the **entire product**, not just the five showcase screens.

Audit App.tsx and all current routes. For every current route:
- redesign it into the new visual system, OR
- intentionally rehome/redirect it while preserving deep-link behavior and functionality.

No old cyberpunk page should remain as an unintentional visual island.

---

# IMPLEMENTATION METHOD
1. Inventory current routes/components/data hooks before changing presentation.
2. Establish shared design tokens, typography, surfaces, buttons, forms, cards, navigation, status components, and responsive primitives.
3. Build new global public/app/admin shells.
4. Rebuild Analyze + Running + Results first because they establish the core product language.
5. Rebuild Compare + scorecards next.
6. Rebuild Admin Overview and navigation, then rehome every existing admin function.
7. Rebuild remaining public/account/auth/verification/pricing/benchmark/legal routes.
8. Complete mobile/accessibility/error/empty/loading states.
9. Run the full route and interaction audit in `12_ACCEPTANCE_CHECKLIST.md`.

You may reuse current hooks, request logic, state machines, types, and data adapters. Prefer preserving known-good behavioral logic while replacing presentation.

Avoid creating a second parallel UI that leaves the old one active. The final application should have one coherent design system.

---

# TEST / REGRESSION REQUIREMENTS
Before declaring completion:
- verify every public route
- verify every admin route
- verify auth/invite/NDA gates
- verify Analyze submission
- verify file upload
- verify Express/Analyze or current depth behavior
- verify memory/reasoning controls
- verify running states
- verify safe-to-close and email notification behavior
- verify results
- verify 2-way comparison
- verify 3-way comparison
- verify provider selection
- verify BYOK key add/clear/error behavior
- verify provider failure handling
- verify scorecards
- verify benchmark pages
- verify verification/certified record links
- verify history/profile/account
- verify admin owner workflows
- verify advanced admin technical tools remain reachable
- verify mobile layouts
- verify keyboard/reduced-motion/accessibility basics

Do not claim a pass by inspecting only the showcase pages.

---

# DELIVERABLE FROM REPLIT
When implementation is complete, return:
1. commit SHA
2. list of frontend files created/removed/materially changed
3. route-by-route redesign coverage table
4. preserved-capability checklist with PASS/FAIL
5. screenshots at desktop and mobile for:
   - landing
   - Analyze
   - running
   - Results
   - 2-way Compare results
   - 3-way Compare results
   - Admin Overview
   - Admin Runs
   - Admin Quality
   - Admin System > Advanced technical tools
6. any runtime/backend limitation that prevented a requested UI state from being represented truthfully
7. tests run and exact results

Do not redesign the reasoning system. Do not create a new benchmark. Do not remove comparison/scorecard/provider capabilities for the sake of simplicity.
