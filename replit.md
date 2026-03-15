# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application implementing the Urban Wolf/RESONANCE Protocol v1.1. It's a 21-phase AI content analysis and output structuring system designed to deliver "Controlled AI, Certified Output." The system ensures reproducible and integrated AI content generation through strict phase sequencing, deterministic validation, robust retry logic, global Section 0 enforcement, and verifiable execution proofs. Its core purpose is to provide a reliable and certifiable AI content generation platform with significant business and market potential.

## User Preferences
- I prefer a premium command-platform visual design with a three-zone layout (left sidebar, center workspace, right telemetry panel).
- I expect an animated neural-grid background with ambient glow blobs.
- I want a clear and concise display of analysis type selection, allowing for easy category and type selection.
- I need to be able to upload both text files and images for analysis.
- I want to see a clear comparison between "Baseline Model" and "Protocol-Validated Model" outputs.
- I require a circular integrity gauge and real-time metrics for monitoring analysis status.
- I need a proof modal displaying `runId`, hashes, and validation results.
- I want a "Reproduce Execution" button to verify output consistency.
- I do not want to be exposed to the protocol schema, validators, phase descriptions, audit logs, retry logic, phase names, step counts, or pipeline architecture as a public user. Phase breakdown is admin-only. Public certification documents use generic "Step N" labels. InsightFeed uses generic progress descriptions without methodology details.
- I want the system to handle BYOK (Bring Your Own Key) for Anthropic and Gemini, with keys stored only in browser `sessionStorage`.
- I prefer a mandatory structured review form after every completed or hardlocked run, preventing new runs until submitted. The review form includes three additional optional feedback fields: bug reports, content/system feedback, and feature requests.
- I want device info (browser, OS, screen size, device type) captured automatically when sessions are created and visible in admin session details.
- I expect clear, sanitized hardlock reasons to be displayed with explanations.
- I want the option to override the auto-detected `inputContentType` to "Factual" or "Interpretive".
- I need the system to display a route profile badge, dimmed skipped phases, and a live counter for phases.
- I prefer progressive protocol output, where the last completed phase's output is returned at all times, rather than waiting for all phases to finish.

## System Architecture

The application is structured into distinct Public User Interface and Admin Control Panel layers.

**Frontend:**
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX**: Dark mode aesthetic with an invite-only access model. Features a three-zone layout with analysis type selector, image upload, comparison panels, telemetry panel with integrity gauge, proof modal, and reproducibility panel. "Wolf Identity Palette" (`#060a0f` background, burnished gold accents, amber ember active states), wolf mask emblem, Orbitron font, custom CSS for a premium command-platform feel.
- **Content Protection**: Global content protection shield that blocks right-click, copy/cut/paste, text selection, keyboard shortcuts, drag-and-drop, and printing. Includes tab visibility detection (visibilitychange API only — no blur/focus to avoid mobile keyboard false positives), dev tools detection (disabled on touch devices to prevent keyboard false triggers), and a transparent watermark overlay with session fingerprint.
- **iOS Zoom Prevention**: Global CSS rule in `index.css` using `@supports (-webkit-touch-callout: none)` forces `font-size: 16px !important` on all `input`, `textarea`, and `select` elements. This prevents iOS Safari from auto-zooming on input focus. Individual inline `fontSize: "16px"` is also applied as belt-and-suspenders. Never use a font size below 16px on any form input element. Global CSS `touch-action: manipulation` and `text-size-adjust: 100%` on html element prevent double-tap zoom and font size inflation. Viewport meta uses `interactive-widget=resizes-content` but preserves user zoom accessibility (no user-scalable=no).
- **Mobile Keyboard Awareness**: MobileBottomNav auto-hides when the software keyboard is open using a `useKeyboardOpen` hook that tracks `visualViewport.height` against a stored baseline. All modals and dialogs use `dvh` units instead of `vh` for proper behavior when the keyboard is visible. Main content area always uses `overflow-y-auto` to ensure inputs are scrollable into view.
- **Abuse Prevention**: Mandatory terms of use, IP-based rate limiting (3-strike ban), and client/server-side input validation.
- **Multi-Model Comparison**: Supports up to 3 AI models (OpenAI, Anthropic, Gemini) in parallel, with side-by-side results and cross-model AI summaries.
- **CircularProtocolEngine**: A multi-layered concentric clockwork UI component with 4 analysis category rings (SYMBOLIC, STRUCTURAL, IDENTITY, AUDIT), mechanical cog aesthetics, phase progress indicators, dynamic rotation speeds tied to execution state, cumulative energy buildup, and a wolf sigil center. Phase labels use reduced font sizes with conditional phase-name display (only active ±2 neighbors) to prevent text overlap.
- **InsightFeed**: Processing engagement layer that displays rotating contextual messages below the phase clock during active analysis. Cycles through phase activity descriptions (21 phases), "Did you know" facts (25 items), and live micro-stats with smooth fade transitions on 8-15 second intervals. Only visible during `runState === "running"`, clears on completion.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages protocol execution, including validators, retry logic, hardlock management, audit logging, and AI provider dispatchers.
- **Protocol System**: 21 commercial phases + 10 dedicated psychological phases with validators, input sanitization, context-aware validation, and global Section 0 enforcement.
- **Route Profiles**: Four route profiles — "full" (21 commercial phases), "creative" (13 phases), "analysis" (10 phases), and "psych" (10 dedicated psych phases: psych_1 through psych_10). Route detection uses analysisType for psych and keyword matching for others.
- **Music-Psych Pipeline**: Dedicated 10-phase psychological analysis pipeline for music/playlist input. Phases: Literal Observation Lock, Symbolic Parsing, Emotional Tone Mapping, Trauma Signal Reconstruction, Identity Tiering, Psychographic Resonance Map, Therapeutic Readiness Assessment, Trauma Sequence Unpacking, Relationship Compatibility Map, Ritual Repair & Healing Gateway. Each phase has its own specialized prompt with Section 0 constraints, and prior phase outputs are injected as context.
- **Integrity Score System**: Calculates score based on route completion ratio (completed phases / route phase count) with retry penalties. Scores proportionally reflect actual execution completeness. CERTIFIED status requires all route phases to complete.
- **Progressive Output**: Real-time updates of the last completed phase's output.
- **Emergent Function Detection Layer (EFDL)**: Detects, logs, scores, and manages novel AI behaviors.
- **Execution Integrity**: Commercial phases split into "core" (1-16) and "packaging" (17-21). Psych phases are all treated as core. Packaging phases blocked if core fails. Strict sequential dependencies.
- **Output Bundle System**: Stores structured JSON bundles of completed sessions. Detects analysis type and assembles PsychologicalProfile for psych routes with 10 dedicated sections.
- **Forensic Audit Tool**: Admin-only endpoint (`POST /api/admin/forensic-audit`) that compares two runs. Returns phase-by-phase execution maps, divergence detection, certification validity checks, environment difference analysis, and structured verdict. UI at `/forensic-audit`.

**Billing & API Access System:**
- Manages organizations, API keys, protocol tiers, entitlements, and credits.
- Billing Engine: Credits reserved on parse creation, finalized on completion, with idempotency.

**Domain-Specific Prompt Framing:**
- Every analysis category (except `full-protocol`) has domain-specific heading maps and system prompt context in `server/lib/runtime/specialized-prompts.ts`.
- Heading maps translate generic protocol headings (e.g., "LEGAL TIER") into domain-appropriate equivalents (e.g., "BOUNDARY AND NORM ANALYSIS" for psychology, "CREDIBILITY AND CLAIM INTEGRITY" for investigation).
- Hierarchy: type-specific prompt (e.g., music-psych) > category domain context > generic prompt. Full-protocol always uses generic.
- Domain headings are wired into: phase executor (prompt builder), heading validator, symbolic completeness validator, copy completeness validator, and output bundle assembler.
- 13 category heading maps covering all phases per route tier (analysis: 2,3,4,6,17; creative: 2,3,4,6,7,12,15,17; full: 2-18).

**Behavioral Feedback Integration Layer (Phase XV-B):**
- **Behavioral Tracking**: Frontend captures user interaction events (hover time, scroll pauses, clicks, saves, shares, cursor hesitation, zoom, repeat views, abandonment) and batches them to the backend.
- **Academic Research APIs**: Queries Semantic Scholar, OpenAlex, PubMed, CrossRef, and PLOS for relevant research using combination terms.
- **Phase XV-B Executor**: Computes four scored dimensions: Symbolic Strength, Emotional Alignment, Identity Resonance, Behavioral Confirmation, using a confidence-weighted blending of research and behavioral data.
- **Signal-to-Psychology Mapper**: Maps raw signals to psychological states.
- **Symbol-Behavior Correlator**: Detects cross-run patterns between symbols and behaviors.

**User Intelligence & Risk Profiling:**
- **IP Intelligence**: Automatic IP geolocation.
- **Behavioral Aggregation**: Aggregates session history, completion/hardlock rates, and token usage.
- **AI Risk Scoring**: On-demand AI analysis provides a 0-100 risk score.
- **RESONANCE Psych Profile**: AI-generated psychological/behavioral profile.

**Multi-Perspective Analysis Engine:**
- **Scope Governor**: Intercepts universal language in analysis requests and normalizes them into bounded execution plans with a MAX_STANDARD_PERSPECTIVES = 10 cap.
- **Perspective Selection Engine**: Dynamically selects relevant perspectives from an 18-perspective pool based on input content using AI-driven selection.
- **Coverage Detection & Early Stop**: Evaluates semantic novelty and coverage, stopping generation early when diminishing returns or coverage thresholds are met.
- **Failsafe Enforcement**: Timeout protection and bounded execution.

**Session Follow-Up for Returning Users:**
- Returning users can reference a prior completed session when starting a new analysis.
- `GET /api/public/session-history` returns completed sessions for the user's IP (up to 10, most recent first).
- `buildFollowUpContext(sessionId)` in `server/lib/followup-context.ts` condenses a prior session's final output to ~500 tokens via AI call.
- The run endpoint accepts optional `priorSessionId`, validates IP ownership, builds follow-up context, and prepends it to both the standard AI call and `advanceSession`.
- Frontend shows a collapsible "Continue from a previous analysis" selector above the command input when prior sessions exist.
- Admin sessions list shows "F/U #X" badge for sessions with a prior session reference.

**Resonance Pattern Registry (RPR):**
- Cross-run predictive learning layer that extracts behavioral and symbolic patterns from completed protocol runs.
- Post-run extraction: Extracts symbol stack, tone codes, archetype predictions, behavioral signals, engagement/conversion/resonance scores, and updates pattern objects.
- Pre-run matching: Queries the registry for similar symbol clusters and injects historical behavioral predictions into the session context.
- Pattern reinforcement loop: Updates occurrence counts, recomputes rolling average resonance scores, adjusts confidence.
- Emergent resonance detection: Flags patterns with high occurrences and confidence as "Emergent Resonance Structures."

**Evidence Credibility & Provenance Engine (ECPE):**
- Runtime interception layer between structural reasoning and contradiction detection.
- Transforms evidence into structured objects, scores credibility across 12 dimensions, computes reasoning weight, and gates whether evidence can influence model elimination, prediction revision, or persistent cross-run memory.
- Defines conditions for model elimination and memory storage based on credibility and weight.
- Provides prompt-injection defense by capping credibility and memory-ineligibility for PromptProvidedClaims.

**Admin Navigation (Consolidated):**
- Sidebar reduced from 25+ items to ~11 across 3 groups: CORE, INTELLIGENCE, OPERATIONS.
- Intelligence Hub (`/admin/intelligence`): Tabbed page combining Emergence, Symbols, Cross-Run, Behavioral, Patterns, Credibility, Conflicts, and Protocols.
- Billing Hub (`/admin/billing`): Tabbed page combining Organizations, API Keys, Usage & Billing, and Pricing.
- Requests Hub (`/admin/requests`): Tabbed page combining API Requests and Access Requests.
- Hash-based tab navigation (e.g., `/admin/intelligence#cross-run`) for deep-linking to specific tabs.
- `EmbeddedProvider` context in `WolfPageHeader` suppresses duplicate headers when pages render inside hub tabs.

**Security Architecture:**
- Uses httpOnly, secure, sameSite:strict cookies for session and admin tokens.
- Token helpers prioritize cookies then header fallbacks.
- Zero npm audit vulnerabilities maintained.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**:
    - OpenAI GPT
    - Anthropic Claude
    - Google Gemini
- **IP Geolocation**: ip-api.com