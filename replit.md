# RESONANCE Runtime Engine

## Overview
RESONANCE is a governed analytical runtime and post-model enforcement architecture whose primary purpose is to govern publication of AI-generated analysis.

The system separates:

1. Initial model generation
2. Post-generation validation
3. Publication eligibility
4. Delivery state enforcement

Certification does not assert that a conclusion is correct. Certification asserts that the analysis cleared the governance requirements defined by the runtime.

RESONANCE is not primarily a decision engine. However, decision-classified workflows may invoke specialized enforcement systems that require publication-ready outputs to resolve into a committed decision state.

RESONANCE does not perform the initial generation of the primary analytical artifact. However, governance-directed recovery, synthesis, and repair mechanisms may generate additional analytical content when required to satisfy enforcement requirements.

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

The application features a two-tier role system (User and Admin) and comprises Public User Interface and Admin Control Panel layers.

**Frontend:**
- **Technology Stack**: React, TypeScript, Vite, Wouter, TanStack Query, Shadcn/ui, and Tailwind CSS.
- **UI/UX Decisions**: Dark mode, three-zone layout, cyberpunk/luxury color palette, custom typography, mobile bottom navigation, keyboard shortcuts, Recent Sessions popover, system health status bar, and first-run onboarding. The Codex v2 UI features a permanent left sidebar, `CodexShell` layout, and a gold Orbitron/JetBrains Mono design system.

**Backend:**
- **Technology Stack**: Express.js, TypeScript, PostgreSQL (Drizzle ORM).
- **Core Engine**: Manages multi-phase processing with validation, retry logic, hardlock management, audit logging, global constraint enforcement, adaptive phase routing, self-correction, auto-recovery, and a 3-tier certification integrity score system.
- **Key Architectural Features**:
    - **Emergent Function Detection Layer (EFDL)**: Monitors novel AI behaviors.
    - **Canonical Proof Chain (v4)**: Ensures verifiable execution proofs using logical-phase-aware hashing.
    - **Final Answer Synthesis Engine**: Transforms multi-phase protocol output into human-readable answers.
    - **Integrated Decision Stack**: Executes phases with shared `DecisionRuntimeState` for constraint enforcement.
    - **Decision Proof Objects**: Standardized, HMAC-signed for tamper resistance.
    - **Decision Certificate System**: Auto-generates hash-chain cryptographic certificates.
    - **Output Bundle System**: Stores structured JSON bundles of completed sessions.
    - **Execution Mode & Permission System**: Two-tier role system with immutable logging.
    - **Billing & API Access System**: Manages organizations, API keys, protocol tiers, entitlements, and credits.
    - **Domain-Specific Prompt Framing**: Uses domain-specific heading maps and system prompt contexts.
    - **User Account System**: Includes email/password, OAuth (Google/GitHub), TOTP 2FA.
    - **Cognitive Modeling Layer**: Adaptive-intensity cognitive processing for complex prompts.
    - **Evidence Grounding Layer**: Epistemic control layer tracking reasoning premises grounding.
    - **Deterministic Cognition Enforcement**: 9-step pipeline with mandatory state objects.
    - **Execution Governor**: Sole authority for routing decisions, complexity classification, and budget.
    - **Trust-State Alignment**: Finalization gate consuming explicit TrustInputs.
    - **Spine Integrity Enforcement**: Entity grounding validation and cross-phase contradiction detection.
    - **Content-Aware Phase Skipping**: Dynamically skips irrelevant phases.
    - **Dual-Mode Execution (EXPRESS/ANALYZE)**: Allows selection between full calibrated routes and a 2-phase pipeline.
    - **System Boundary & Domain Positioning**: Defines the system as a post-model decision enforcement layer.
    - **REST API Spec**: OpenAPI-style specification with health and system manifest endpoints.
    - **Integration SDKs**: Node.js and Python SDKs.
    - **Public Session Evidence Layer**: Provides public-facing session details via a dedicated `/verify` page.
    - **Outcome Feedback Loop**: Users can report analysis correctness, with metrics visible to admins.
    - **Enterprise Audit API**: Authenticated endpoints for structured JSON audit records.
    - **Proof Certificate Export**: Downloadable self-contained HTML proof certificates.
    - **User Intelligence & Risk Profiling**: Incorporates IP geolocation and behavioral aggregation.
    - **Multi-Perspective Analysis Engine**: Normalizes requests and dynamically selects analysis perspectives.
    - **Adaptive Calibration Intake System**: Multi-step onboarding questionnaire for new users.
    - **Benchmark System**: Curated datasets for automated comparison scoring.
    - **Human Evaluation Tool**: Interface for blind A/B comparison of AI outputs.
    - **Synthesis Correction Layer**: Enforces public output transformations.
    - **WHY Logic Correctness Enforcement Layer**: Ensures logical consistency and non-contradiction for explanations.
    - **Constraint Selection Engine**: Deterministic, consequence-driven dominant constraint selection.
    - **Progressive DecisionState Architecture**: DecisionState built incrementally with authority-tier enforcement.
    - **Terminal Convergence Enforcement**: Ensures sessions conclude in a "completed" or "failed" state.
    - **Field-First Generation Layer**: Generates all 6 public output fields via targeted LLM calls.
    - **Confidence Unification**: Ensures a single confidence value flows to public output.
    - **Corruption Recovery & Hard Fail Enforcement**: Detects and recovers from corruption per phase.
    - **Inter-Phase Semantic Verification**: AI-powered coherence checks between phases.
    - **Spine Grounding Enforcement**: Entity overlap verification between source output and spine.
    - **Decision-to-Evidence Alignment Gate**: Validates evidence backing for decision sessions.
    - **Finalization Status Model**: Sessions use certified/degraded/failed/hardlocked status taxonomy.
    - **Expanded Protocol Leak Detection**: Covers all internal component names.
    - **Alignment Calibration Layer**: Classifies decision modes and input types.
    - **Session Finalization Pipeline**: Consolidated function for comprehensive session completion.
    - **Decision-Route Authority**: Hard gate classifying decision-type inputs.
    - **Pre-Decision Inevitability Gate**: Evaluates if a decision is structurally determined.
    - **Phase Classification System**: Classifies phases as `REQUIRED_ENFORCEMENT_PHASE` or `OPTIONAL_ENHANCEMENT_PHASE`.
    - **Atomic Constraint Parsing**: Merged constraint blobs decomposed.
    - **Cost & Speed Dashboard**: Admin page for cost and aggregate stats.
    - **Phase Result Cache**: In-memory, hash-based cache for benchmark mode.
    - **Synthesis Isolation Harness**: Tools for independent testing and auditing of the synthesis engine.
    - **Live Structure Stream**: Second output channel for invariant structural insights.
    - **Reward System**: Grants bonus uses on invite codes.
    - **Live Input Telemetry Aggregation**: Admin Insights → "Live Input" tab aggregates `live_input_telemetry` rows in `audit_logs`.
- **Core Contracts & Resolvers**:
    - **Artifact Quality Contract**: Defines the public-facing result structure (`ArtifactDocument`) with six fixed sections, built deterministically and validated. Includes a deterministic adversary pass and calculates Decision Strength.
    - **Master Coherence Contract**: A system-wide single choke point for publication outcome, resolving to `certified | advisory | withheld` states.
    - **Internal Terminal-State Vocabulary**: Standardizes internal terminal states (`certified | advisory | withheld`).
    - **Decision Recovery**: Implements mandatory advisory recovery for safe decision-shaped prompts, preventing hardlocks as `INSUFFICIENT` except for specific canonical codes.
    - **Verified-phase Rescue**: A defense-in-depth rescue mechanism that promotes the last `phase_passed` audit-log body if synthesized output is empty and other conditions are met, ensuring an advisory output.

## Deployment Checklist (Post-Deploy)

After every production deployment, run the publication invariant check to detect any new terminal sessions with NULL `publication_state`:

- **Via workflow**: Run the `verify-publication-invariant` workflow (wraps `npx tsx scripts/post-deploy-null-terminal-audit.ts`)
- **Via API**: `GET /api/admin/publication-invariant-check` (admin-authenticated; optional `?since=<ISO>`)
- **Pre/post diff**: Run `npx tsx scripts/post-deploy-null-terminal-audit.ts --baseline` before deploying, then run without `--baseline` after to isolate new violations.

A `[PASS]` result confirms no new terminal NULL sessions were introduced by the release.

- **Migration `sessions_terminal_publication_state_not_null`** must be applied to production only after `verify-publication-invariant` exits 0. This CHECK constraint (migration `0057_sessions_terminal_publication_state_not_null.sql`) enforces at the DB level that terminal sessions (`failed`, `completed`, `completed_with_errors`, `knowledge_gap`, `hardlocked`, `hardlocked_reviewable`) cannot have NULL `publication_state`. If `verify-publication-invariant` exits non-zero, abort — do NOT apply the migration until all violations are resolved.

- **Migration `0076` (finalization_claimed_at / finalization_claimed_by) must be applied before running multiple server processes or container replicas.** Without migration 0076, the DB-level cross-process finalization guard (`tryClaimFinalization`) is disabled; only the in-memory per-process guard is active. In a multi-process deployment this allows two processes to both finalize the same session concurrently. Run in **single-process mode only** until migration 0076 is confirmed applied. The schema-health check at startup will emit a `[CRITICAL]` error and refuse to start if these columns are missing.


## Benchmark Commands (run manually via bash)

**Track 1 (competitive output collection):**
```
npx tsx scripts/benchmarks/competitive/collect-outputs.ts --output benchmarks/competitive/outputs-rebench-1920 --only resonance --invite-codes BENCH-BASELINE,BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4 --fixture car-01,car-02,rel-01,rel-02,rel-03,eth-02,eth-03
```

**Track 2A (T2A batch, 1969 fixture set):**
```
OPENAI_COMPLETIONS_URL="http://localhost:1106/modelfarm/openai/chat/completions" npx tsx scripts/benchmarks/competitive/collect-track2.ts --mode t2a-batch --fixtures biz-03,rel-01,rel-02,grief-01,grief-03 --invite-codes BENCH-BASELINE,BENCH-B1,BENCH-B2,BENCH-B3,BENCH-B4 --output benchmarks/competitive/track2/task-1969-final
```

## External Dependencies
- **Database**: PostgreSQL
- **AI Providers**: OpenAI GPT, Anthropic Claude, Google Gemini
- **IP Geolocation**: ip-api.com

## Agent Rules

Non-negotiable. Apply on every task without exception.

1. **No documents in the codebase** — All deliverables (reports, markdown, HTML, audit files) go to `.local/downloads/` (gitignored). Present them via the asset tool. Never commit documentation artifacts.
2. **Follow-up tasks** — Propose only tasks required for correctness, completeness, or system integrity. Max 2. Never cosmetic improvements, dashboards, or observability.
3. **Deliverable presentation** — Always present every output file as a downloadable item via the asset tool. Never reference a deliverable only by file path.
4. **Adversarial spec review + active planning dialogue** — Actively look for flaws, risks, and false assumptions in any spec, plan, or design before accepting it. Push back directly. Never silently execute a bad plan. Always raise sequencing issues and challenge assumptions during planning work.
5. **Benchmark authority** — Benchmarks run only when the user explicitly says to run them. Never as a verification step, never mid-task, never as a side effect. The user controls all benchmark runs. Benchmark commands in verification sections are listed for reference and are deferred to explicit user instruction.
6. **Complete investigations fully** — All file reads required to verify a claim must be done before writing conclusions — never spread across rounds. Never claim verification is complete when files remain unread.
7. **Infrastructure control** — Never modify the Project runButton. Never add workflows to `.replit` without explicit user instruction. `.replit` is a controlled file; all changes must trace to a direct user request. The only workflow in the runButton is "Start application".
8. **No partial task execution** — When given a defined scope, every item must be processed. Grepping instead of reading, or stopping after the first batch, is a failure mode identical to refusing.
9. **Fix bugs found during execution** — TypeScript errors and bugs found while running a task must be fixed inline, not deferred as out-of-scope.

### Task Completion Checklist
Required before closing any task:
- [ ] Run typecheck: `npx tsc --noEmit` — must exit 0
- [ ] Completion report submitted with commands run, output produced, files changed, and validation results
- [ ] No `@ts-ignore`, `@ts-expect-error`, or any suppression added
- [ ] No unrelated files modified
- [ ] Task-specific validation defined in the plan has been run and passed