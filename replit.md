# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application designed for multi-phase AI content analysis and structured output generation. Its core purpose is to provide a reliable, certifiable, and reproducible AI content generation platform, ensuring "Controlled AI, Certified Output." This is achieved through strict phase sequencing, deterministic validation, robust retry logic, global constraint enforcement, and verifiable execution proofs. The project aims to address the market need for trustworthy and consistent AI-generated content by offering advanced analysis, content synthesis, and proof-of-execution capabilities.

## User Preferences
- I prefer a premium command-platform visual design with a three-zone layout (left sidebar, center workspace, right telemetry panel).
- I expect an animated neural-grid background with ambient glow blobs.
- I want a clear and concise display of analysis type selection, allowing for easy category and type selection.
- I need to be able to upload both text files and images for analysis.
- I want to see a clear comparison between "Standard AI" and "Deep Analysis" outputs.
- I require a circular quality gauge and real-time metrics for monitoring analysis status.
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
- During synthesis (finalizing state), non-admin users see a controlled synthesis placeholder (checklist of reasoning/integrity/synthesis steps) instead of raw phase output. Raw phase output is null for non-admin users during synthesis.
- The baseline panel is labeled "Standard AI First-Pass" with a "BASELINE" badge and explanatory subtitle. The protocol panel is labeled "Deep Analysis" during runs and "Validated Analysis" when complete.
- Time estimates are shown during analysis (e.g., "~3–8 minutes"), with stage labels (Analyzing, Validating, etc.) and long-wait reassurance after 3 minutes.
- Completed analysis shows a "Final analysis ready" completion banner and the synthesized result is visually promoted as the hero output.

## System Architecture

The application features distinct Public User Interface and Admin Control Panel layers with a two-tier role system (User and Admin).

**Frontend:**
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX**: Dark mode, three-zone layout, cyberpunk/luxury color palette, specific typography (Orbitron, JetBrains Mono, Inter), analysis type selection, image upload, comparative analysis panels, telemetry display, proof modal, and reproducibility features.
- **Visualization**: CircularProtocolEngine for progress visualization and InsightFeed for contextual messages.
- **Admin Interface**: Dedicated navigation for sessions, analytics, intelligence, downloads, and settings.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages commercial and psychological phases with validation, retry logic, hardlock management, audit logging, and global constraint enforcement. Implements adaptive phase routing, self-correction, auto-recovery, and an integrity score system with 3-tier certification.
- **Emergent Function Detection Layer (EFDL)**: Monitors and manages novel AI behaviors.
- **Canonical Proof Chain (v2)**: Ensures verifiable execution proofs using a unified hashing formula.
- **Final Answer Synthesis Engine with Recovery Ladder**: Transforms multi-phase protocol output into human-readable answers, employing a 5-step recovery ladder to ensure output delivery. Includes a Scan Layer for non-factual outputs, structural validation (`enforceScanLayer`), and enforcement repairs. Domain detection supports 4 categories (startup, workplace, compliance, general) for domain-appropriate GPT FAILURE bullets, PRIMARY RISK fallbacks, and self-critique paragraphs. GPT FAILURE bullets are dynamically generated from baseline evidence (not static templates). PRIMARY RISK includes domain-leak detection that blocks startup terms ("viability", "traction", "runway") from appearing in non-startup domains. Quality gate failure forces certification to "provisional" (never "certified" when qualityGatePassed=false).
- **Integrated Decision Stack (Full-Stack Enforcement Rewrite)**: After synthesis + CDL + scan enforcement, Hard Override runs first, then the Integrated Decision Stack (`applyIntegratedDecisionStack`) executes Phases 2-5 with shared `DecisionRuntimeState`. Key features: (a) **Shared State**: `buildDecisionRuntimeState()` extracts decision, dominant constraint (family-mapped), active/resolved constraints, primary risk, and user instruction flags (`noOptions`, `noHedging`, `directOnly`, `noProsCons`) from Phase 1 output + `LockedConstraintContext`; (b) **State Injection**: Each phase prompt receives the immutable shared state block + prior phase results; (c) **Phase Gating**: P2 mandatory if P1 rendered; P3 blocked unless P2 has confidenceScore + stabilityVerdict; P4 blocked unless P3 complete; P5 blocked unless P4 complete — blocked phases emit `PHASE STATUS: BLOCKED / REASON: ...`; (d) **Validators**: `validatePrimaryRiskAlignment` (risk-constraint family match), `validateInstructionCompliance` (no-options/hedging/direct enforcement), `validatePressureFailureTone` (no defensive language on failures), `validateBreakpointSpecificity` (measurable breakpoints), `validateActionFriction` (reject soft/abstract actions), `validateMonitoringSignalSpecificity` (reject abstract signals), `validateDecisionStatusConsistency` (status logic), `validateCrossPhaseConsistency` (cross-phase contradictions); (e) **State Extractors**: `extractPhase2-5State()` parse raw LLM output into typed state objects; (f) **Instruction Repair**: `repairInstructionViolations()` strips violating sentences post-hoc; (g) **Phase Gate Log**: tracks SUCCESS/FAILED/ERROR/BLOCKED per phase. Express route bypasses all post-processing.
- **Public Session Evidence Layer**: Provides public-facing session details including synthesis, comparative analysis, objective scorecard, execution profile, proof verification, and phase timeline, with a dedicated `/verify` page.
- **Proof Certificate Export**: Downloadable self-contained HTML proof certificate for certified sessions.
- **Output Bundle System**: Stores structured JSON bundles of completed sessions.
- **Execution Mode & Permission System**: Two-tier role system with immutable logging for administrative overrides.
- **Billing & API Access System**: Manages organizations, API keys, protocol tiers, entitlements, and credits.
- **Domain-Specific Prompt Framing**: Utilizes domain-specific heading maps and system prompt contexts.
- **User Intelligence & Risk Profiling**: Incorporates IP geolocation, behavioral aggregation, and AI risk scoring.
- **Multi-Perspective Analysis Engine**: Normalizes requests and dynamically selects analysis perspectives.
- **User Account System**: Includes email/password, OAuth (Google/GitHub), TOTP 2FA, email verification, and password reset functionalities.
- **Security Architecture**: Employs httpOnly, secure, sameSite:lax cookies and cryptographic state parameter validation for OAuth.
- **Adaptive Calibration Intake System**: Multi-step onboarding questionnaire for new users building persistent calibration profiles.
- **Benchmark Dataset System**: Curated datasets for automated comparison scoring and regression testing.
- **Human Evaluation Tool**: Interface for blind A/B comparison of AI outputs by human reviewers.
- **Hidden Cognition / Public Decision Layer**: Splits internal reasoning (private) from a clean 6-section public decision output. After synthesis, `extractDecisionStateFromSynthesis()` parses the synthesized output into a structured `DecisionState` (stored in `adaptiveIntelligence.decisionState` JSON — no schema change). `serializePublicDecisionOutput()` generates a clean 6-section public view: DECISION / PRIMARY RISK / WHY / WHAT WOULD MAKE THIS WRONG / DO THIS NEXT / CONFIDENCE. Full `synthesizedOutput` retained for admin/audit. 7 validators enforce no private leakage. DecisionState extraction runs in all synthesis paths (finalizeSession, sequential_loop_fallback, test_run_fallback, safety_net). Files: `decision-state.ts`, `decision-validators.ts`, `decision-serializers.ts`, `synthesis-correction-layer.ts`.
- **Synthesis Correction Layer — Final Public Output Enforcement** (`synthesis-correction-layer.ts`): Implements a 17-section hard enforcement spec for public output. This layer ONLY transforms DecisionState → user output. It does not think, analyze, or reason. Key enforcement rules: (S1) Input validation — hard block if finalDecision, primaryRisk, dominantConstraint, keyFacts, failureTrigger, or executionAction missing; (S3) Decision — no if/unless/but/might, no semicolons, single directive only; (S4) Primary Risk — single risk, causal chain, aligned with dominant constraint; (S5) WHY — exactly 2-3 sentences containing constraint + key fact + justification, banned words: "generally", "typically", "usually", "in this situation", "it is safer", "more stable"; (S6) Risk-WHY alignment; (S7) Reversal — must be numeric threshold or binary event, banned: "significant", "meaningful", "likely", "could", "might"; (S8) Action — must start with imperative verb, include timeframe/quantity, executable ≤72h, banned: "consider", "explore", "evaluate", "improve", "optimize", "strengthen", "focus on", "fortify"; (S9) Confidence — High/Medium/Low only, derived from volatility + pressure + stability, no explanation; (S10-11) Language sanitization — hard block on internal terms (system, analysis, phase, validator, repair, adversarial, monitoring, internal, protocol) and generic phrases; (S12) Structure integrity — no nested parens, no duplicated phrases, no filler; (S13) Cross-section alignment — DECISION↔RISK, WHY↔DECISION, ACTION↔DECISION checks; (S14) Trust/perception — generic/templated sentence detection; (S15) ≤120 word total cap; (S16) Execution loop — 3 correction passes, rewrite only failed sections, no partial pass; (S17) Hard fail if output leaks internal structure. Action builder prefers candidates with existing timeframes. WHY builder constructs from dominantConstraint + criticalAssumptions + rejectedAlternative + criticalFailureMode. Error output also sanitized against banned words.
- **Progressive DecisionState Architecture**: DecisionState is built incrementally as each phase completes, rather than post-hoc from synthesized text. `extractStateDeltaFromPhaseOutput()` extracts partial state from each phase's output. `mergeStateDelta()` merges with authority tier enforcement (T1 phases 1-16: governing fields; T2 phases 17-20: most fields; T3: no governing fields). At synthesis, `reconcileWithProgressiveState()` fills gaps from synthesis but preserves authority-set fields. `runAllDecisionValidators()` now receives real state transition data for `validateAuthorityRespect`. Admin session detail includes `decisionStateAudit` with `overrideAuditTrail`, `stateTransitionLog`, `reconciliationMode`, and `progressiveStatePhases`. In-memory transition logs are cleaned up on all terminal states.
- **Session Finalization Pipeline**: Consolidated function for comprehensive session completion, including quality gates, confidence evaluation, objective scoring, and synthesis.
- **Content-Aware Phase Skipping**: Dynamically skips irrelevant phases to optimize execution time and API calls.
- **Phase Result Cache**: In-memory, hash-based cache for benchmark mode.
- **Synthesis Isolation Harness**: Tools for independent testing and auditing of the synthesis engine.
- **Live Structure Stream**: Second output channel for invariant structural insights during multi-phase processing.
- **Dual-Mode Execution (EXPRESS/ANALYZE)**: Users select execution mode, with ANALYZE enforcing full calibrated routes and EXPRESS forcing a 2-phase pipeline.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com