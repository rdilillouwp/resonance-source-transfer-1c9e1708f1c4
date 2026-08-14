---
name: UI/UX Redesign Progress
description: Status and key decisions from the RESONANCE frontend redesign — what's done, what's outstanding, and invariants to preserve.
---

# UI/UX Redesign Progress

## Design Tokens (canonical — do not change these)
- Canvas background: `#0B0D10`
- Cyan accent: `#2DD4D8` (replaces old `#00e5ff`)
- Gold accent: `#D4AF37` (replaces old `rgba(251,191,36,...)`)
- Primary text: `#F5F6F7`
- Secondary text: `#A9B0B8`
- Muted text: `#707983`
- Font stack: Inter (headings + body), JetBrains Mono (code/data only)
- Old `font-orbitron` class is now a no-op (removed from tailwind.config.ts); all uses are dead styling

## Key architectural decisions
- `PublicNav` component at `client/src/components/layout/public-nav.tsx` — new sticky top nav with RESONANCE wordmark, public links (How it works / Compare / Benchmarks / Pricing), auth-aware right side
- `PublicLayoutWrapper` at `client/src/components/home/public-layout-wrapper.tsx` — uses PublicNav + LegalFooterLinks; wraps all public pages
- Old `PublicSidebar` + `SidebarProvider` layout replaced on: home.tsx, pricing.tsx, reviews.tsx. Dead files restored but no longer imported: `public-sidebar.tsx`, `public-mobile-nav.tsx`, `status-bar.tsx`
- `/compare` route added in App.tsx pointing to `PublicLayoutWrapper<PublicHome>`
- Admin layout uses new 2-group sidebar: Main (6 items) + System (2 items)

## Invariants
- Runtime state machine (deriveRunUiState, analysis-in-progress-panel, server/**) — NEVER touched
- Content-protection watermarks (content-protection.tsx) — intentional DRM, do NOT remove
- `data-testid` attributes — always preserved during style changes
- `AnimatedBackground` removed from home.tsx import/JSX (unused); NOT removed from shared-ui.tsx (used by reviews.tsx was removed from reviews.tsx too)

## What's done ✓
- `client/src/index.css` — new design tokens, Inter + JetBrains Mono fonts, removed terminal CSS
- `tailwind.config.ts` — updated colors, removed font-orbitron definition
- `client/src/components/legal-footer.tsx` — new LegalFooterLinks component
- `client/src/components/layout/public-nav.tsx` — NEW: sticky top nav
- `client/src/components/home/public-layout-wrapper.tsx` — rewritten to use PublicNav
- `client/src/components/layout/app-layout.tsx` — rewritten admin sidebar
- `client/src/App.tsx` — added /compare route
- `client/src/pages/public/home.tsx` — outer layout surgery (sidebar removed), unused imports cleaned
- `client/src/pages/public/pricing.tsx` — sidebar removed, font/color sweep done
- `client/src/pages/public/reviews.tsx` — sidebar removed (ReviewsSidebar deleted), font/color sweep
- `client/src/pages/public/benchmarks.tsx` — font/color sweep done
- `client/src/pages/public/[faq, privacy, ai-disclosure, forgot-password, reset-password, terms, verify, invite-preview, login, register, session-history, session-analytics, profile, memory].tsx` — font/color sweep done
- `client/src/components/home/runtime-overview.tsx` — full redesign: hero, features, pillars, trust, CTA
- `client/src/components/home/command-input.tsx` — font/color sweep
- `client/src/components/home/example-preview.tsx` — ExamplePreviewButton restyled to new palette
- `client/src/components/home/[analysis-in-progress-panel, telemetry, wheel-legend, live-structure-stream, live-input-panel, submitted-flags-banner, system-mode, execution-panels, invite-gate, modals, multi-model-comparison, calibration-intake, phase-components, nda-gate, verification-disclosure-panel, decision-guidance-panel, run-outcome-card, review-gate, keyboard-shortcuts-sheet, recent-sessions, comparison-panels].tsx` — font/color sweep
- `client/src/components/[evidence-credibility-panel, shared/narration-sidebar, shared/attestation-summary].tsx` — sweep done

## Outstanding (as of this session)
- `session-view.tsx` (~34 occurrences) — needs final sweep
- `session-analytics.tsx` (~48 occurrences) — needs final sweep
- Admin pages `client/src/pages/admin/*.tsx` — not yet swept (low priority, internal)
- Dead sidebar files (`public-sidebar.tsx`, `public-mobile-nav.tsx`, `status-bar.tsx`) — ready to delete, confirmed no imports

**Why:** The sweep uses bulk sed for color/font replacements. `font-mono` is kept on `pre`/`code`/data display elements; `font-orbitron` is always removed (no-op anyway). The color replacements are safe because the old #00e5ff tokens were only in frontend styling, not server-side logic.
