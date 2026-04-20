# RESONANCE Runtime Engine

## Overview
RESONANCE Runtime Engine is a full-stack application for multi-phase AI content analysis and structured output generation. Its core purpose is to deliver reliable, certifiable, and reproducible AI content through "Controlled AI, Certified Output." This is achieved via strict phase sequencing, deterministic validation, robust retry logic, global constraint enforcement, and verifiable execution proofs. The project addresses the market need for trustworthy and auditable AI-generated content, aiming to provide a platform where the integrity and traceability of AI-generated content are paramount.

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

The application employs a two-tier role system (User and Admin) with distinct Public User Interface and Admin Control Panel layers.

**Frontend:**
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX Decisions**: Dark mode, three-zone layout, cyberpunk/luxury color palette, custom typography, analysis type selection, image upload, comparative analysis panels, telemetry display, proof modal, reproducibility features, mobile bottom navigation, keyboard shortcuts, Recent Sessions popover, system health status bar, and first-run onboarding tooltip tour.
- **Admin Interface**: Dedicated navigation for sessions, analytics, intelligence, downloads, and settings.
- **Codex v2 UI**: A rebuilt public-facing and admin UI with a permanent left sidebar, `CodexShell` layout (cone-dominant LEFT ~55% / tier-status RIGHT 248px), and a gold Orbitron/JetBrains Mono design system. This includes pages for home, login, registration, password recovery, invite preview, session history, session analytics, and admin dashboard.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages multi-phase processing with validation, retry logic, hardlock management, audit logging, global constraint enforcement, adaptive phase routing, self-correction, and auto-recovery, along with a 3-tier certification integrity score system.
- **Key Features**:
    - **Emergent Function Detection Layer (EFDL)**: Monitors novel AI behaviors.
    - **Canonical Proof Chain (v4)**: Ensures verifiable execution proofs using logical-phase-aware hashing.
    - **Final Answer Synthesis Engine**: Transforms multi-phase protocol output into human-readable answers via a 5-step recovery ladder.
    - **Integrated Decision Stack**: Executes phases with shared `DecisionRuntimeState` for constraint enforcement.
    - **Decision Proof Objects**: Standardized, HMAC-signed for tamper resistance, supporting external verification.
    - **Decision Certificate System**: Auto-generated hash-chain cryptographic certificates after valid session completion.
    - **Output Bundle System**: Stores structured JSON bundles of completed sessions.
    - **Execution Mode & Permission System**: Two-tier role system with immutable logging.
    - **Billing & API Access System**: Manages organizations, API keys, protocol tiers, entitlements, and credits.
    - **Domain-Specific Prompt Framing**: Uses domain-specific heading maps and system prompt contexts.
    - **User Account System**: Includes email/password, OAuth (Google/GitHub), TOTP 2FA, email verification, and password reset.
    - **Cognitive Modeling Layer**: Adaptive-intensity cognitive processing for complex prompts, building structured problem models, generating hypotheses, and producing uncertainty maps.
    - **Evidence Grounding Layer**: Epistemic control layer tracking reasoning premises grounding, building claim registries, and computing grounding coverage metrics, blocking certification for critical unverified claims.
    - **Deterministic Cognition Enforcement**: 9-step pipeline with mandatory state objects, composite scoring, adversarial evaluation, and deterministic selection.
    - **Execution Governor**: Sole authority for routing decisions, complexity classification, tier assignment, and execution budgets.
    - **Trust-State Alignment**: Finalization gate consuming explicit TrustInputs, enforcing certification rules.
    - **Spine Integrity Enforcement**: Entity grounding validation and cross-phase contradiction detection.
    - **Content-Aware Phase Skipping**: Dynamically skips irrelevant phases.
    - **Dual-Mode Execution (EXPRESS/ANALYZE)**: Allows users to select between full calibrated routes and a 2-phase pipeline.
    - **Pre-Scan & Contradiction Flags**: Detects contradictions/ambiguity/missing context in user input before execution (ANALYZE mode only) and provides clarifying questions.
    - **System Boundary & Domain Positioning**: Defines the system as a post-model decision enforcement layer.
    - **REST API Spec**: OpenAPI-style specification with health and system manifest endpoints.
    - **Integration SDKs**: Node.js and Python SDKs.
    - **Public Session Evidence Layer**: Provides public-facing session details including synthesis, comparative analysis, objective scorecard, execution profile, proof verification, and phase timeline, accessible via a dedicated `/verify` page.
    - **Outcome Feedback Loop**: Users can report analysis correctness, with metrics visible to admins.
    - **Enterprise Audit API**: Authenticated endpoints for structured JSON audit records.
    - **Proof Certificate Export**: Downloadable self-contained HTML proof certificates.
    - **User Intelligence & Risk Profiling**: Incorporates IP geolocation, behavioral aggregation, and AI risk scoring.
    - **Multi-Perspective Analysis Engine**: Normalizes requests and dynamically selects analysis perspectives.
    - **Adaptive Calibration Intake System**: Multi-step onboarding questionnaire for new users.
    - **Benchmark System**: Curated datasets for automated comparison scoring and regression testing.
    - **Human Evaluation Tool**: Interface for blind A/B comparison of AI outputs.
    - **Synthesis Correction Layer**: Enforces public output transformations.
    - **WHY Logic Correctness Enforcement Layer**: Ensures logical consistency, non-contradiction, and single-driver reasoning for explanations.
    - **Constraint Selection Engine**: Deterministic, consequence-driven dominant constraint selection.
    - **Progressive DecisionState Architecture**: DecisionState built incrementally with authority-tier enforcement.
    - **Terminal Convergence Enforcement**: Ensures sessions conclude in a "completed" or "failed" state, validating public output sections.
    - **Field-First Generation Layer**: Generates all 6 public output fields via targeted LLM calls.
    - **Confidence Unification**: Ensures a single confidence value flows to public output.
    - **Corruption Recovery & Hard Fail Enforcement**: Detects and recovers from corruption per phase, leading to hardlock on unrecoverable issues.
    - **Inter-Phase Semantic Verification**: AI-powered coherence checks between phases with fail-open degradation.
    - **Spine Grounding Enforcement**: Entity overlap verification between source output and spine.
    - **Decision-to-Evidence Alignment Gate**: Validates evidence backing for decision sessions with repair attempts.
    - **Finalization Status Model**: Sessions use certified/degraded/failed/hardlocked status taxonomy with automatic status adjustments.
    - **Expanded Protocol Leak Detection**: Covers all internal component names.
    - **Alignment Calibration Layer**: Classifies decision modes and input types, recomputing Value Per Run (VPR) and confidence.
    - **Session Finalization Pipeline**: Consolidated function for comprehensive session completion.
    - **Decision-Route Authority**: Hard gate classifying decision-type inputs and enforcing decision-only routing.
    - **Pre-Decision Inevitability Gate**: Evaluates if a decision is structurally determined, skipping analytical phases for inevitable cases.
    - **Phase Classification System**: Each phase classified as `REQUIRED_ENFORCEMENT_PHASE` or `OPTIONAL_ENHANCEMENT_PHASE`, tracking `enforcement_coverage_ratio`.
    - **Atomic Constraint Parsing**: Merged constraint blobs decomposed into individual atomic constraints.
    - **Cost & Speed Dashboard**: Admin page for cost and aggregate stats.
    - **Phase Result Cache**: In-memory, hash-based cache for benchmark mode.
    - **Synthesis Isolation Harness**: Tools for independent testing and auditing of the synthesis engine.
    - **Live Structure Stream**: Second output channel for invariant structural insights.
    - **Reward System**: Grants bonus uses on invite codes.
    - **Live Input Telemetry Aggregation**: Admin Insights → "Live Input" tab aggregates `live_input_telemetry` rows in `audit_logs` over a selectable window (24h/7d/30d/90d) via `GET /api/admin/live-input-telemetry`. A "session" is identified by `session_id` when present, otherwise by audit row id. **Edit-Away Rate** = sessions with a `flags_edited_away` event after a `flags_seen` event, divided by total flagged sessions. **Submit-Anyway Rate** = sessions with a `submitted_with_flags` event after a `flags_seen` event, divided by total flagged sessions. Category totals/averages sum the `flagCounts.{contradictions,assumptions,missingContext}` payload across `flags_seen` events. Raw rows are exportable as CSV via `?format=csv`.

## User Preferences for Task Proposals

**CRITICAL — applies to every project task created (whether for the main agent or an isolated task agent):**

When proposing tasks, the description MUST be fully expanded — no compression, no shorthand, no missed details, no room for unnecessary interpretation. Compressed or ambiguous task descriptions have caused accidental code breakage in the past. Specifically, every proposed task must include:

1. **Exact files to touch** (full repo paths) and exact files NOT to touch.
2. **Exact functions, components, exports, types, or schema entries** being added, renamed, or modified — by name.
3. **Exact behavior change** in concrete terms (input → output examples, before/after states, specific edge cases), not abstract goals.
4. **All known constraints and invariants** that must be preserved (existing tests that must keep passing, public API shapes, schema migration safety, feature-flag gates, banned-language lists, canonical block order, etc.).
5. **Acceptance criteria** as a checklist a reviewer can mechanically verify (specific test files that must exist and pass, specific endpoints/UI states that must exist, specific tsc/lint cleanliness).
6. **Explicit out-of-scope list** — what the task must NOT change, refactor, "clean up," or rewrite, even if it looks tempting. Anything not listed as in-scope is out-of-scope by default.
7. **Dependencies** on other tasks stated explicitly with task IDs.
8. **No assumed context** — restate any contract, naming convention, or pattern the implementer must follow rather than relying on them to find it.

Also applies (existing preference): do NOT drip-feed suggestions; think ahead proactively and propose all foreseeable follow-up work in a single pass with each item fully expanded as above.

## Cross-Phase Contradiction Referee (Task #835)

A runtime subsystem evaluates a frozen session snapshot against six cross-phase
contradiction rules immediately before the delivery gate. Blocking rules
(R1 tier_assertion_mismatch, R2 constraint_inversion, R5 confidence_floor_violation,
R6 certificate_precondition_violation) hold delivery and suppress the certificate
with skip code `CROSS_PHASE_CONTRADICTION_WITHHOLD`. Repairable rules
(R3 tonal_register_drift, R4 phase_family_contamination) request one targeted
phase rerun before escalating. R5 is downgraded to advisory under Inevitable
Decision Mode (IDM). Implementation: `server/lib/runtime/cross-phase-contradiction-referee.ts`,
integrated in `phase-controller.ts` before `runDeliveryGate`, certificate
suppression added in `decision-certificate-generator.ts`. Unit tests in
`tests/unit/cross-phase-contradiction-referee.test.ts`.

## Provider Receipt Attestation (Task #852 / #857)

Every successful upstream model call records a cryptographic provider receipt
on the phase audit entry under `details.providerReceipts`. OpenAI and
Anthropic receipts are upstream request ids; Gemini receipts are either an
upstream `x-goog-request-id` (`gemini:req:<id>`) or, when Gemini does not
return one, a content-bound sha256 of the raw response body
(`gemini:resp-sha256:<hex>`).

For content-bound Gemini receipts the runtime now also persists the raw
upstream response body under `details.providerReceiptBodies[receipt]`, so an
external auditor can independently re-hash the body and confirm it matches
the recorded receipt. See `docs/attestation.md` for the full procedure and
run `npx tsx scripts/verify-gemini-receipts.ts --session <id>` to perform
the re-verification end-to-end against the live audit log.

## Publication Gate (Task #854)

The publication outcome of every finalized session is now an explicit
state — `certified` / `advisory` / `withheld` — persisted on the session
row (`publication_state`, `publication_reason_code`, `r6_outcome_reason`,
`synth_validation_state`) instead of being inferred from a tuple of legacy
status flags. The decision is computed once by `decidePublicationState()` in
`server/lib/runtime/publication-state.ts` from the cross-phase referee
result, the synthesized output, and the certificate-field projection.
Single source of truth for the field-key set and locked user-facing trust
copy lives in `shared/publication-contract.ts`. The advisory release path
fires iff R6 (certificate field projection) is the SOLE blocker and the
synthesized output is substantive — any contradiction, decision-enforcement,
safety, or missing-core-output blocker forces `withheld`. The
`/api/public/session/:id/view` endpoint releases certified and advisory
sessions; only `withheld` returns 403. Tests:
`tests/unit/publication-state.test.ts`.

Bodies are capped at `PROVIDER_RECEIPT_BODY_CAP_BYTES` (default 64 KiB,
Task #864) per row so a long Gemini session does not balloon the audit log.
Bodies above the cap are replaced with a truncation marker
(`{ truncated: true, originalSize, capBytes, bodySha256 }`); the receipt
itself is unchanged and the verifier reports those entries as
`oversize_skipped` rather than failing the run.

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com