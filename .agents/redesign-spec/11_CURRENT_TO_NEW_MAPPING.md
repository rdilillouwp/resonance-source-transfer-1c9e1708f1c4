# 11 — Current Source to New UX Mapping

This file helps implementation locate current functionality without treating current components as visual templates.

| Current source / area | Redesign responsibility |
|---|---|
| `components/home/command-input.tsx` | Rebuild into simple Analyze input + collapsed advanced controls |
| `components/home/analysis-in-progress-panel.tsx` | Replace visual treatment with calm running experience while preserving state/ETA/email behavior |
| `components/CircularProtocolEngine.tsx` | Not protected visually; may be retired/replaced by convergence visual |
| `components/PublicResponseCard.tsx` | Rebuild result hierarchy around answer, confidence, why, uncertainty, change conditions, next step |
| `components/home/multi-model-comparison.tsx` | Rebuild 2-way/3-way running and answer comparison presentation |
| `components/home/comparison-panels.tsx` | Rehome detailed comparison evidence/scorecard into new Compare results hierarchy |
| `components/baseline-comparison-panel.tsx` | Preserve baseline comparison proof but restyle/reorganize |
| `components/layout/app-layout.tsx` | Replace admin navigation hierarchy and owner-facing chrome |
| `pages/dashboard.tsx` | Rebuild Admin Overview around health + attention + few key metrics |
| `pages/admin/sessions-hub.tsx` | New Runs area |
| `pages/admin/operations-dashboard.tsx` | Split relevant owner metrics into Money/System; advanced timing under technical tools |
| `pages/admin/resolver-telemetry.tsx` | System > Advanced technical; translate important alerts to Overview/Quality |
| `pages/admin/insights-hub.tsx` | Consolidate owner-relevant content into Quality; remove sprawling equal-weight tab wall |
| `pages/admin/intelligence-hub.tsx` | Rehome quality/business insight content contextually; advanced/raw views deeper |
| `pages/admin/downloads-hub.tsx` | Business/relevant contextual download actions |
| `pages/admin/benchmarks.tsx` | Quality > Benchmarks |
| `pages/admin/evaluation.tsx` | Quality > Evaluation |
| `pages/admin/ip-assessment.tsx` | Business |
| `pages/admin/ades-monitor.tsx` | Quality/System Advanced depending content; owner alerts translated |
| `pages/admin/patent-panel.tsx` | Business |
| `pages/admin/requests-hub.tsx` | People |
| `pages/admin/reports.tsx` | Runs/Overview attention depending report |
| `pages/admin/billing-hub.tsx` | Money |
| `pages/admin/settings-hub.tsx` | System |
| `pages/admin/hardening*` | System > Advanced technical/security |
| `pages/admin/benchmark-harness*` | System/Quality > Advanced technical |
| `pages/admin/test-run*` | System > Advanced technical |
| `pages/public/pricing.tsx` | Rebuild pricing around simple buyer decisions |
| `pages/public/benchmarks.tsx` | Rebuild as public proof/scorecard story |
| `pages/public/history/session-*` | Rebuild into clean History and run detail patterns |
| `pages/public/profile.tsx`, `memory.tsx`, `analytics.tsx` | Consolidate navigationally under Account/History as appropriate; preserve route compatibility |
| verification/certified record pages | Rebuild as formal trust/verification surfaces |
| auth/invite/NDA pages | Restyle and simplify; preserve enforcement |

## Important
Do not simply wrap the existing component tree in new CSS. The user explicitly approved a ground-up interface redesign. Reuse data hooks/logic where safe, but replace presentation/component composition when needed.
