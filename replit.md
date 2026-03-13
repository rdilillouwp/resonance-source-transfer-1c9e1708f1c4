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
- I do not want to be exposed to the protocol schema, validators, phase descriptions, audit logs, or retry logic as a public user.
- I want the system to handle BYOK (Bring Your Own Key) for Anthropic and Gemini, with keys stored only in browser `sessionStorage`.
- I prefer a mandatory structured review form after every completed or hardlocked run, preventing new runs until submitted.
- I expect clear, sanitized hardlock reasons to be displayed with explanations.
- I want the option to override the auto-detected `inputContentType` to "Factual" or "Interpretive".
- I need the system to display a route profile badge, dimmed skipped phases, and a live counter for phases.
- I prefer progressive protocol output, where the last completed phase's output is returned at all times, rather than waiting for all phases to finish.

## System Architecture

The application is structured into distinct Public User Interface and Admin Control Panel layers.

**Frontend:**
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX**: Dark mode aesthetic with an invite-only access model. Features a three-zone layout with analysis type selector, image upload, comparison panels, telemetry panel with integrity gauge, proof modal, and reproducibility panel.
- **Visuals**: "Wolf Identity Palette" (`#060a0f` background, burnished gold accents, amber ember active states), wolf mask emblem, Orbitron font, custom CSS for a premium command-platform feel.
- **Content Protection**: Global content protection shield that blocks right-click, copy/cut/paste, text selection, keyboard shortcuts (dev tools, print, save, view source), drag-and-drop, and printing. Includes tab visibility blur, dev tools detection with content obscuring, and a transparent watermark overlay with session fingerprint. Implemented via `ContentProtectionProvider` in `main.tsx` and CSS protections in `index.css`.
- **Abuse Prevention**: Mandatory terms of use, IP-based rate limiting (3-strike ban), and client/server-side input validation. Admin tokens bypass these.
- **Review System**: Mandatory structured feedback after each run (skipped for admin).
- **Multi-Model Comparison**: Supports up to 3 AI models (OpenAI, Anthropic, Gemini) in parallel, with side-by-side results and cross-model AI summaries.
- **CircularProtocolEngine**: A 3-ring concentric UI component with mechanical aesthetics and a wolf sigil for phase visualization.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages protocol execution, including validators, retry logic, hardlock management, audit logging, and AI provider dispatchers.
- **Protocol System**: 21-phase protocol with validators, `prompt-inspector.ts` for AI model input sanitization, context-aware validation, and global Section 0 enforcement.
- **Integrity Score System**: Calculates a score based on retries and hardlocks.
- **Phase Router**: Dynamically selects a subset of phases.
- **Progressive Output**: Real-time updates of the last completed phase's output.
- **Security**: Redacts sensitive terms from context.
- **Emergent Function Detection Layer (EFDL)**: Detects, logs, scores, and manages novel AI behaviors.
- **Execution Integrity**: Phases are split into "core" (1-16) and "packaging" (17-21). Packaging phases are blocked if any core phase fails. Strict sequential dependencies ensure prior phases pass.
- **Output Bundle System**: Stores structured JSON bundles of completed sessions.

**Billing & API Access System:**
- Manages organizations, API keys, protocol tiers (Lite, Standard, Full, Verification), entitlements, and credits.
- Supports an API Access Request Flow.
- Billing Engine: Credits reserved on parse creation, finalized on completion, with idempotency.
- Admin API Billing Dashboard for managing organizations, API keys, usage, and pricing.

**Behavioral Feedback Integration Layer (Phase XV-B):**
- **Behavioral Tracking**: Frontend captures hover time, scroll pauses, click-throughs, saves, shares, cursor hesitation, zoom behavior, repeat views, and abandonment. Batches events every 10s to backend.
- **Academic Research APIs**: Queries Semantic Scholar, OpenAlex, PubMed, CrossRef, and PLOS with rate limiting and 30-min caching. Searches use combination terms (symbol + emotion, archetype + psychology) rather than raw symbol words.
- **Phase XV-B Executor**: Fires after Phase 15 passes. Computes four scored dimensions: Symbolic Strength (25%), Emotional Alignment (25%), Identity Resonance (20%), Behavioral Confirmation (30%). Uses confidence-weighted blending where research leads at low data volume (70-85% weight) and behavior leads at high volume (70-85% weight). Research always retains ≥15% influence.
- **Signal-to-Psychology Mapper**: Maps raw signals to psychological states (e.g., hover → curiosity_tension, cursor hesitation → decision_conflict, zoom → detail_seeking).
- **Symbol-Behavior Correlator**: Cross-run pattern detection (symbol → save rate, tone → share rate). Patterns become "emergent" at ≥3 occurrences + ≥60% confidence + research support.
- **Admin Dashboard**: Behavioral Resonance page under Intelligence nav with Behavioral Heatmap, Resonance Graph, Research Support Panel, and Emergence Tracker.
- Files: `server/lib/runtime/executors/phase-15b-executor.ts`, `server/lib/intelligence/research-data-service.ts`, `server/lib/intelligence/signal-psychology-mapper.ts`, `server/lib/intelligence/symbol-behavior-correlator.ts`, `client/src/lib/behavioral-tracker.ts`, `client/src/pages/admin/behavioral-resonance.tsx`
- DB Tables: `behavioral_events`, `research_citations`, `behavioral_resonance_scores`, `behavioral_pattern_archive`

**User Intelligence & Risk Profiling:**
- **IP Intelligence**: Automatic IP geolocation.
- **Behavioral Aggregation**: Aggregates session history, completion/hardlock rates, and token usage.
- **AI Risk Scoring**: On-demand AI analysis provides a 0-100 risk score.
- **RESONANCE Psych Profile**: AI-generated psychological/behavioral profile.

**Admin Features:**
- Custom invite code generation, enhanced runtime testing tools, orphan session recovery, symbol intelligence, and detailed audit logging.
- Comprehensive dashboard with system health, stat cards, active sessions, and an audit log feed.
- Configurable API pricing and enhanced DiffPanel.

**Public Results Enhancement:**
- Shareable Session View: Public route for displaying completed session results.
- Certification Download: Client-side .txt generation of certification document.
- Phase Breakdown Accordion: Shows pass/skip/retry/block status for phases.
- Certification Seal: Visual badge after run completion.

**Multi-Perspective Analysis Engine:**
- **Scope Governor**: Intercepts universal/unbounded language ("every perspective", "all angles") in analysis requests and normalizes them into bounded execution plans with a MAX_STANDARD_PERSPECTIVES = 10 cap.
- **Perspective Selection Engine**: Dynamically selects relevant perspectives from an 18-perspective pool based on input content using AI-driven selection. Pool includes casual viewer, marketer, psychologist, skeptic, reverse engineer, adversarial thinker, and more.
- **Coverage Detection & Early Stop**: Evaluates semantic novelty and coverage after each perspective. Stops generation early when diminishing returns are detected or coverage threshold is met.
- **Diagnostic Flags**: Tracks SCOPE_GOVERNOR_ACTIVE, COVERAGE_THRESHOLD_MET, STANDARD_CAP_REACHED, ADDITIONAL_PERSPECTIVES_AVAILABLE, DIMINISHING_RETURNS_DETECTED per run.
- **Admin Diagnostics UI**: "Perspectives" tab in the Emergence admin panel surfaces all diagnostic flags, execution metadata, and perspective pool information.
- **Failsafe Enforcement**: Timeout protection (30s per perspective, 180s total), bounded execution, no recursive spawning.
- Files: `server/lib/runtime/scope-governor.ts`, `server/lib/runtime/perspective-engine.ts`

**Resonance Pattern Registry (RPR):**
- Cross-run predictive learning layer that extracts behavioral and symbolic patterns from completed protocol runs.
- Post-run extraction: After Phase XXI completion, extracts symbol stack, tone codes, archetype predictions, behavioral signals, engagement/conversion/resonance scores; creates or updates pattern objects using Jaccard similarity.
- Pre-run matching: Before Phase XV, queries the registry for similar symbol clusters and injects historical behavioral predictions into the session context.
- Pattern reinforcement loop: Updates occurrence counts, recomputes rolling average resonance scores, adjusts confidence on each matching run.
- Emergent resonance detection: Patterns with ≥10 occurrences and ≥80% confidence are flagged as "Emergent Resonance Structures."
- Full audit trail via `pattern_evolution_log` table tracking every pattern mutation.
- Admin dashboard at `/admin/resonance-patterns` showing top patterns, engagement/conversion clusters, emergent structures, and evolution history.
- Tables: `resonance_patterns`, `pattern_evolution_log`
- Files: `server/lib/runtime/resonance-pattern-registry.ts`, `client/src/pages/admin/resonance-patterns.tsx`

**Phase IX-B — Evidence Credibility & Memory Safety Framework:**
- System-computed phase that evaluates credibility, evidentiary strength, reasoning weight, and memory eligibility of all evidence before it influences downstream systems.
- Source classification (A-J with priors), evidence type classification, claim decomposition, 12 credibility dimension scorers, broad term operationalization (23 terms).
- Base Credibility Score formula, Evidentiary Strength, Reasoning Weight calculations.
- 5 decision classes with thresholds, model elimination rules (3 conditions), memory safety rules.
- Conflict resolution 5-check pipeline, domain-specific scoring (research/telemetry/survey), prompt-injection safety.
- Memory gating: blocks ineligible evidence from corrupting resonance-pattern-registry and cross-run-pattern-engine.
- Evidence Credibility panel in session runner UI (Evidence tab).
- Tables: `evidence_items`, `evidence_claims`, `credibility_dimension_scores`, `evidence_conflicts`, `broad_term_definitions`, `evidence_decision_outcomes`
- Files: `server/lib/runtime/executors/phase-9b-executor.ts`, `client/src/components/evidence-credibility-panel.tsx`

**Evidence Credibility & Provenance Engine (ECPE):**
- Runtime interception layer between structural reasoning (Phases I–VIII) and contradiction detection (Phase 9+).
- Transforms incoming evidence into structured evidence objects, scores credibility across 12 dimensions, computes reasoning weight, and gates whether evidence can influence model elimination, prediction revision, or persistent cross-run memory.
- 12 credibility dimensions: traceability, verification, methodological quality, sample adequacy, domain relevance, temporal relevance, independence, internal consistency, cross-evidence consistency, falsifiability, construct precision, manipulation risk.
- 5 strength factors: directness, effect magnitude, specificity, claim type weight, replication support.
- reasoning_weight = base_credibility_score × strength_score.
- Model elimination requires credibility ≥ 0.85 AND weight ≥ 0.70 (Condition A) or two independent claims with credibility ≥ 0.70 AND weight ≥ 0.50 (Condition B).
- Memory storage requires credibility ≥ 0.70, weight ≥ 0.50, two independent sources, no contradictions.
- PromptProvidedClaim capped at credibility 0.35 and memory-INELIGIBLE (prompt-injection defense).
- DirectTelemetry with verified integrity overrides survey interpretation conflicts.
- Admin dashboard at `/evidence-credibility` under EVIDENCE nav group.
- Admin actions: quarantine, override credibility scores, flag adversarial, remove corrupted patterns.
- API endpoints: POST /evidence/intake, POST /evidence/score, POST /evidence/evaluate, POST /memory/pattern/store.
- Tables: `evidence_objects`, `claim_objects`, `credibility_scores`, `reasoning_weights`, `ecpe_pattern_memory`.
- Files: `server/lib/runtime/ecpe/credibility-engine.ts`, `server/lib/runtime/ecpe/pipeline-hook.ts`, `client/src/pages/admin/evidence-credibility.tsx`

**Analytics Dashboard:**
- Admin page with time-series analytics for completed vs. hardlocked runs, model performance stats, integrity score distribution, and top users/IPs. Uses `recharts` for visualization.

**Security Architecture:**
- Uses httpOnly, secure, sameSite:strict cookies for session and admin tokens.
- Token helpers prioritize cookies then header fallbacks.
- Zero npm audit vulnerabilities maintained.

**Critical Runtime Notes:**
- `gpt-5.1` is the primary model with high token budgets.
- Sequential Test Runner: Admin endpoints for sequential phase execution and startup recovery.
- Software-First Orchestration Upgrade: Module typing, registry for phases, bounded retry policies, and structured runtime telemetry.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**:
    - OpenAI GPT (primary via Replit AI Integrations; user direct key as fallback)
    - Anthropic Claude (BYOK)
    - Google Gemini (BYOK)
- **Payment Gateway**: PayPal (for subscription-based billing, optional)
- **IP Geolocation**: ip-api.com
