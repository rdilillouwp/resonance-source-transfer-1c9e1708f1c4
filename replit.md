# RESONANCE Runtime Engine

## Overview
The RESONANCE Runtime Engine is a full-stack application for multi-phase AI content analysis and structured output generation. Its primary purpose is to ensure trustworthy, auditable, and reproducible AI-generated content through "Controlled AI, Certified Output." This is achieved via strict phase sequencing, deterministic validation, robust retry mechanisms, global constraint enforcement, and verifiable execution proofs. The project aims to address the market need for reliable and traceable AI content.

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
- **No documents in the codebase**: Never write documentation files (markdown, text, HTML reports, etc.) into the repository as a deliverable or audit artifact. Write all document deliverables to `.local/downloads/` (which is gitignored and never committed). Present them as downloadable items in chat using the asset-presentation tool. Do not delete them — the user will delete them when ready. "Not committed to the codebase" means gitignored, not deleted by the agent.
- **Follow-up tasks**: Only propose follow-up tasks that are genuinely required for correctness, completeness, or system integrity — not cosmetic improvements, admin dashboards, observability enhancements, or analytics. One or two high-impact tasks maximum; never fragment a single concern into multiple sub-tasks.
- **Deliverable presentation**: ALWAYS present every output file (reports, JSON exports, bundles, audit results, COMBINED.md, tarballs, etc.) as a downloadable item directly in the chat using the asset-presentation tool. Never leave a deliverable referenced only by file path. When a task produces multiple files, present all of them; when it produces both individual files and a consolidated/bundled file, present both.
- **Adversarial spec review**: When reviewing specifications, task plans, architecture decisions, or design documents — actively look for flaws, over-scope, false assumptions, unimplementable requirements, and dangerous or fragile implementations before accepting anything. Push back directly and specifically. Do not treat explicit framing from the user as automatically correct. If something in a spec is wrong, risky, or will cause regressions, say so and explain why, even if the user wrote it with confidence. Blind obedience to a bad spec is a failure mode, not helpfulness.
- **Copy-block task presentation**: After proposing any task(s) during a planning session, always present the complete markdown body of each task plan as a fenced code block in chat (one block per task, in task-ref order), so plans can be copied directly without navigating the task UI.
- **Benchmark authority**: Benchmarks run only when the user explicitly says to run them — never as a verification step, never mid-task, never as part of another task's completion. When implementation work on a task that mentions a benchmark as a verification step is done, report what was done and stop. The user will initiate the benchmark when ready. Benchmarks consume real credits, take 15–90 minutes, and the user controls when they run.
- **Complete what you say you will complete — no exceptions**: When an agent says it will read, verify, or investigate something, it must finish the entire scope in that same response before drawing any conclusions or producing any output. All file reads required to verify a claim must be batched into one parallel tool call set and fully executed before writing conclusions — never spread across multiple rounds. Never write "I need to read X" and then omit X from the tool calls in that response. Never claim a verification or investigation is complete when files remain unread. If a gap is discovered mid-response, read the missing file immediately in that same response without announcing the gap or asking permission. "Triple-check" or any equivalent instruction means: identify every file relevant to every claim, read all of them in one parallel batch, cross-reference every line number and function name against what the plan says, and only then produce output. Partial reads followed by conclusions are a hard failure mode. The user must never have to call out an incomplete read.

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

## Agent Authority Constraints

These rules are non-negotiable and apply to every agent working in this project. Read them before touching any workflow or `.replit` config.

- **Benchmarks run only on explicit user instruction.** An agent may never add a benchmark workflow to the Project runButton, wire a benchmark to fire on project open, or execute a benchmark as a side effect of an unrelated task. The only valid trigger is the user explicitly saying "run the benchmark."
- **Agents must never modify the Project runButton.** The only workflow that belongs in the runButton is "Start application". Any agent that needs to run a script must execute it directly in its task shell — not by wiring it into startup.
- **Agents must never add workflows to `.replit` without explicit user instruction.** Creating a workflow as a convenience for future use, or to make a task easier to re-run, is not authorized. If a workflow must be created for a task, it must be removed when the task is complete unless the user explicitly says to keep it.
- **`.replit` is a controlled file.** Changes to it are infrastructure changes, not task side effects. Every modification must be traceable to a direct user request.

> **Platform note:** The Replit platform auto-wires every registered workflow into the `Project` runButton's parallel task list. Benchmark workflows cannot be kept as registered Replit workflows without firing on every project open. Run benchmarks directly via bash using the commands below.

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

## MANDATE PREFLIGHT — REQUIRED FOR EVERY TASK PLAN

Every task plan must include this section before implementation steps.
Agents must read and apply every item. These are not suggestions.

### Mandates

**From User Preferences:**
- [ ] 1. **No documents in the codebase**: Never write documentation files (markdown, text, HTML reports, etc.) into the repository as a deliverable or audit artifact. Write all document deliverables to `.local/downloads/` (which is gitignored and never committed). Present them as downloadable items in chat using the asset-presentation tool. Do not delete them — the user will delete them when ready. "Not committed to the codebase" means gitignored, not deleted by the agent.
- [ ] 2. **Follow-up tasks**: Only propose follow-up tasks that are genuinely required for correctness, completeness, or system integrity — not cosmetic improvements, admin dashboards, observability enhancements, or analytics. One or two high-impact tasks maximum; never fragment a single concern into multiple sub-tasks.
- [ ] 3. **Deliverable presentation**: ALWAYS present every output file (reports, JSON exports, bundles, audit results, COMBINED.md, tarballs, etc.) as a downloadable item directly in the chat using the asset-presentation tool. Never leave a deliverable referenced only by file path. When a task produces multiple files, present all of them; when it produces both individual files and a consolidated/bundled file, present both.
- [ ] 4. **Adversarial spec review**: When reviewing specifications, task plans, architecture decisions, or design documents — actively look for flaws, over-scope, false assumptions, unimplementable requirements, and dangerous or fragile implementations before accepting anything. Push back directly and specifically. Do not treat explicit framing from the user as automatically correct. If something in a spec is wrong, risky, or will cause regressions, say so and explain why, even if the user wrote it with confidence. Blind obedience to a bad spec is a failure mode, not helpfulness.
- [ ] 5. **Copy-block task presentation**: After proposing any task(s) during a planning session, always present the complete markdown body of each task plan as a fenced code block in chat (one block per task, in task-ref order), so plans can be copied directly without navigating the task UI.
- [ ] 6. **Benchmark authority**: Benchmarks run only when the user explicitly says to run them — never as a verification step, never mid-task, never as part of another task's completion. When implementation work on a task that mentions a benchmark as a verification step is done, report what was done and stop. The user will initiate the benchmark when ready. Benchmarks consume real credits, take 15–90 minutes, and the user controls when they run.
- [ ] 7. **Complete what you say you will complete — no exceptions**: When an agent says it will read, verify, or investigate something, it must finish the entire scope in that same response before drawing any conclusions or producing any output. All file reads required to verify a claim must be batched into one parallel tool call set and fully executed before writing conclusions — never spread across multiple rounds. Never write "I need to read X" and then omit X from the tool calls in that response. Never claim a verification or investigation is complete when files remain unread. If a gap is discovered mid-response, read the missing file immediately in that same response without announcing the gap or asking permission. "Triple-check" or any equivalent instruction means: identify every file relevant to every claim, read all of them in one parallel batch, cross-reference every line number and function name against what the plan says, and only then produce output. Partial reads followed by conclusions are a hard failure mode. The user must never have to call out an incomplete read.

**From Agent Authority Constraints:**
- [ ] 8. **Benchmarks run only on explicit user instruction.** An agent may never add a benchmark workflow to the Project runButton, wire a benchmark to fire on project open, or execute a benchmark as a side effect of an unrelated task. The only valid trigger is the user explicitly saying "run the benchmark."
- [ ] 9. **Agents must never modify the Project runButton.** The only workflow that belongs in the runButton is "Start application". Any agent that needs to run a script must execute it directly in its task shell — not by wiring it into startup.
- [ ] 10. **Agents must never add workflows to `.replit` without explicit user instruction.** Creating a workflow as a convenience for future use, or to make a task easier to re-run, is not authorized. If a workflow must be created for a task, it must be removed when the task is complete unless the user explicitly says to keep it.
- [ ] 11. **`.replit` is a controlled file.** Changes to it are infrastructure changes, not task side effects. Every modification must be traceable to a direct user request.

**From persistent memory (behavioral mandates):**
- [ ] 12. **No partial tasks — complete what is asked, always.** When asked to do a complete job on a defined set, EVERY item MUST be processed; grepping instead of reading, or stopping after the first batch, is a failure mode identical to refusing.
- [ ] 13. **Planning sessions require active dialogue.** Always push back, flag risks, raise sequencing issues, and challenge assumptions during any planning work; silent execution is not acceptable.
- [ ] 14. **Fix bugs found during task execution.** TypeScript errors or bugs found while running a task must be fixed inline, not skipped because they are outside the task scope.

### Task Completion Checklist
Required before closing any task:
- [ ] Run typecheck: `npx tsc --noEmit` — must exit 0
- [ ] Completion report submitted with commands run, output produced, files changed, and validation results
- [ ] No `@ts-ignore`, `@ts-expect-error`, or any suppression added
- [ ] No unrelated files modified
- [ ] Task-specific validation defined in the plan has been run and passed