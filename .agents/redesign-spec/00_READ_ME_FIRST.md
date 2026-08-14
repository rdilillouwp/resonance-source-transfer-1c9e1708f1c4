# RESONANCE — Ground-Up UI/UX Redesign Package

## Purpose
This package is the design source of truth for a **complete presentation-layer redesign** of the current RESONANCE product.

The assignment is **not** to clean up or cosmetically restyle the existing interface. The existing frontend is evidence of current capabilities and runtime contracts only. The new experience may replace page composition, navigation, visual metaphor, terminology, component hierarchy, and interaction patterns wherever doing so makes the product simpler and easier to understand.

## Current code baseline
- Source evidence commit: `f422e6fb8c77703e190c57211dee9d492a3428f2`
- Current router: Wouter
- Current source evidence: 27 distinct public pages, 22 distinct admin pages, 60 route entries including redirects/aliases
- Existing deep links and route compatibility must be preserved unless explicitly migrated with redirects.

## Non-negotiable distinction
**Redesign the interface. Do not redesign the RESONANCE reasoning/runtime system.**

The redesign may change how capabilities are presented, but it must not silently remove, weaken, fake, or bypass capabilities that make RESONANCE demonstrably different.

## Visual direction
The supplied concept art is approved as the **directional visual target**:
- refined dark graphite/charcoal environment
- restrained cyan/teal signature accent
- restrained warm gold for comparison/winner emphasis
- modern sans-serif typography
- generous spacing
- large readable hierarchy
- minimal glow
- minimal visual noise
- technical information available on demand rather than permanently exposed

The concept image is directional, not pixel-perfect implementation truth. Any garbled concept-art copy is ignored. The written specifications in this package control wording and behavior.

## Primary design principle
> RESONANCE should feel simple because it is doing the complexity for the user.

A first-time user must not need to learn RESONANCE's internal architecture in order to use it. The product should communicate power through the quality of the workflow, comparison evidence, scorecards, confidence, verification, and transparent drill-downs.

## Files in this package
1. `01_DESIGN_NORTH_STAR.md` — product and design principles
2. `02_PROTECTED_CAPABILITIES.md` — capabilities that must survive the redesign
3. `03_INFORMATION_ARCHITECTURE.md` — new public/app/admin organization
4. `04_SCREEN_BY_SCREEN_SPEC.md` — route-family and major-screen requirements
5. `05_RUNNING_EXPERIENCE.md` — exact user experience while RESONANCE is working
6. `06_COMPARISON_SCORECARD_SPEC.md` — 2-way, 3-way, provider, and scorecard UX
7. `07_ADMIN_OWNER_EXPERIENCE.md` — owner-first admin redesign
8. `08_VISUAL_DESIGN_SYSTEM.md` — visual rules and component language
9. `09_RESPONSIVE_ACCESSIBILITY.md` — mobile and accessibility requirements
10. `10_RUNTIME_INTEGRATION_CONTRACT.md` — existing behavioral contracts to preserve
11. `11_CURRENT_TO_NEW_MAPPING.md` — current source areas mapped to redesign responsibilities
12. `12_ACCEPTANCE_CHECKLIST.md` — completion gates
13. `13_REPLIT_IMPLEMENTATION_PROMPT.md` — implementation prompt
14. `prototype/index.html` — static directional prototype including the running state
15. `assets/resonance-redesign-concept-moodboard.png` — approved concept image
