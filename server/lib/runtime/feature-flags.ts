// Centralized feature-flag registry for runtime-gated paths.
//
// Flags are exposed as getters that read their environment variable on
// every access (no caching), so an env change is picked up on the next
// read. In practice env vars only change across process restarts, but
// tests rely on the fresh-read behavior to toggle flags at runtime.
//
// Default policy (Task #2235, WS7 flag triage): each flag declares its own
// documented default. Guarantee-affecting flags default ON (unset ⇒ active;
// explicit falsy value acts as a kill switch); opt-in/experimental flags
// default OFF. A value is truthy when set to one of: "1", "true", "on",
// "yes" (case-insensitive). Empty string is treated as unset (⇒ default).

const TRUTHY = new Set(["1", "true", "on", "yes"]);

function readBoolEnv(name: string, defaultValue = false): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw === "") return defaultValue;
  return TRUTHY.has(raw.trim().toLowerCase());
}

function readIntEnv(name: string, defaultValue: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw === "") return defaultValue;
  const trimmed = raw.trim();
  // Require the entire value to be a non-negative integer string so partial
  // numeric strings like "3abc" are rejected and fall back to the default.
  if (!/^\d+$/.test(trimmed)) return defaultValue;
  const parsed = parseInt(trimmed, 10);
  return Number.isFinite(parsed) ? parsed : defaultValue;
}

/**
 * Single source of truth for the Task #1026 attribution gate. Hot-path
 * call sites that cannot import the full `featureFlags` registry (e.g.
 * to avoid module-load order surprises) MUST call this helper rather
 * than checking `process.env.RUNTIME_ATTRIBUTION_ENABLED` directly so
 * the accepted truthy values (`1` / `true` / `on` / `yes`,
 * case-insensitive, with whitespace tolerated) stay consistent across
 * every instrumentation site (recorder, throttle, phase-controller,
 * storage writer wrappers).
 *
 * Diagnostic-only and opt-in by default. The recorder is observation-only:
 * nothing it produces may influence Governor routing, retries, validators,
 * cache eviction, publication gating, or output assembly. Enable with
 * `RUNTIME_ATTRIBUTION_ENABLED=1`.
 * Removal condition: fold in once attribution rows are a permanent
 * operational dependency (dashboards/receipts) — then delete the flag.
 */
export function isRuntimeAttributionEnabled(): boolean {
  return readBoolEnv("RUNTIME_ATTRIBUTION_ENABLED", false);
}

/**
 * Task #2206 — ROUTING_SHADOW_ENABLED.
 *
 * Master switch for the READ-ONLY routing-shadow instrumentation. When ON,
 * each session creation computes (in parallel and side-effect-free) which
 * secondary/tertiary route families exclusive routing suppressed, and emits a
 * single structured audit event. It NEVER changes the live routing decision.
 *
 * **Default ON** — this task's deliverable is evidence collection on real
 * traffic. The deterministic shadow is cheap (it reuses already-computed
 * per-family scores) and emits one extra structured audit row per session.
 * Set `ROUTING_SHADOW_ENABLED=0` to disable entirely.
 *
 * Non-cached so operators can flip it without a restart.
 */
export function isRoutingShadowEnabled(): boolean {
  return readBoolEnv("ROUTING_SHADOW_ENABLED", true);
}

/**
 * Task #2206 — ROUTING_SHADOW_LLM_EXTRACTION_ENABLED.
 *
 * Gates the OPTIONAL LLM objective-extraction pass inside the routing shadow.
 * Even when ON, the LLM pass is only ever attempted on LLM-permitted paths
 * (the caller passes `llmAllowed`); it is hard-blocked on no-LLM paths
 * (sweepers, retries, migrations, backfills) per the constitution.
 *
 * Task #2266 — **default ON.** This is a read-only, side-effect-free
 * background measurement pass with no user-visible effect and no influence
 * on the live routing decision. Set `ROUTING_SHADOW_LLM_EXTRACTION_ENABLED=0`
 * to disable it as a kill switch.
 *
 * Non-cached so operators can flip it without a restart.
 */
export function isRoutingShadowLlmExtractionEnabled(): boolean {
  return readBoolEnv("ROUTING_SHADOW_LLM_EXTRACTION_ENABLED", true);
}

const cache = new Map<string, boolean>();

function flag(name: string, defaultValue = false): boolean {
  if (!cache.has(name)) {
    cache.set(name, readBoolEnv(name, defaultValue));
  }
  return cache.get(name)!;
}

/**
 * PUBLIC_RESPONSE_V2 — gates the new typed `PublicResponse` path
 * (response generators + assembler) defined for task #761 / response
 * generators task. **Default ON** as of task #776 — the validation
 * program (benchmark + hostile + simple + hallucination + challenge
 * suites) signed off in `docs/output-architecture/validation-v1.md`.
 * Set `PUBLIC_RESPONSE_V2=0` to force the legacy sanitizer chain.
 *
 * Read this through `featureFlags.publicResponseV2` rather than
 * `process.env.PUBLIC_RESPONSE_V2` directly.
 */
export const featureFlags = {
  get publicResponseV2(): boolean {
    return flag("PUBLIC_RESPONSE_V2", true);
  },
  /**
   * ADAPTIVE_ROUTING_V2 — gates the new prompt-complexity-driven adaptive
   * routing path (light / structured / full). **Default ON** as of task
   * #776 — the simple-suite routing-trace assertions confirmed the light
   * path skips the heavy enrichment phases on simple-class prompts. Set
   * `ADAPTIVE_ROUTING_V2=0` to fall back to the legacy tier classifier.
   */
  get adaptiveRoutingV2(): boolean {
    return flag("ADAPTIVE_ROUTING_V2", true);
  },
  /**
   * SYNTHESIS_NORMALIZATION_V1 — Task #910 kill switch.
   *
   * Gates the canonical synthesis schema + normalization layer + delivery
   * guarantee fast-path.
   *
   * Task #2235 (WS7 flag triage) — **default flipped OFF → ON.** This is a
   * guarantee path: with it OFF the delivery-guarantee fast-path is inert.
   * The dev workflow has forced it ON since Task #910 and the entire
   * truthful-labels program (WS1–WS6) was built and validated with it ON,
   * but the production deploy command (`npm run start`) sets no flag env
   * vars — so production silently ran the pre-#910 path. Default ON makes
   * the validated behavior the default everywhere.
   *
   * Unlike the cached flags above, this flag is read from the environment
   * on EVERY access (non-cached). That makes the kill switch toggleable at
   * runtime without a process restart — operators can flip
   * `SYNTHESIS_NORMALIZATION_V1=0` and the next request observes the
   * change immediately, neutralizing a regression without a redeploy.
   * Removal condition: after the default-ON config has soaked in
   * production, fold the behavior in unconditionally and delete the flag.
   */
  get synthesisNormalizationV1(): boolean {
    return readBoolEnv("SYNTHESIS_NORMALIZATION_V1", true);
  },
  /**
   * DELIVERY_TIERS_V1 — Task #911 kill switch.
   *
   * Gates the canonical three-tier delivery classification (CERTIFIED /
   * PROVISIONAL / FAILED) and the "preserve usable answer instead of
   * silent withhold" surfacing path.
   *
   * Task #2235 (WS7 flag triage) — **default flipped OFF → ON.** The
   * three-tier truthful labels ARE the deliverable of the truthful-labels
   * program; with the flag OFF the runtime reverts to binary
   * deliver-or-withhold, silently discarding usable answers. The original
   * "banner copy needs product sign-off" hold (Task #911) is stale: the
   * banners have been live in the dev workflow throughout WS1–WS6 and the
   * client surface (Task #2234) now reads the official status. Production
   * deploys with no flag env vars, so default OFF meant the guarantee
   * behavior was OFF in production. Removal condition: after production
   * soak, fold in unconditionally and delete the flag.
   *
   * Non-cached: re-read from env on every access so operators can flip
   * the switch at runtime without a process restart, neutralizing a
   * regression without a redeploy. Mirrors the synthesisNormalizationV1
   * pattern.
   *
   * With the flag OFF, every consumer path (resolver, status response,
   * client report, banners, exports) falls back to the pre-task
   * publication behavior — binary deliver-or-withhold.
   */
  get deliveryTiersV1(): boolean {
    return readBoolEnv("DELIVERY_TIERS_V1", true);
  },
  /**
   * FAILED_CHECKS_CONSEQUENCES_V1 — Task #2230 kill switch (WS4).
   *
   * Gates the "failed checks have consequences" behavior: guarantee-affecting
   * checks (quality gate, semantic verifier, constraint validator, assessment
   * orchestrator, grounding/claim verification, citation/numeric verification)
   * apply a defined failure action on the ladder retry → downgrade → withhold
   * instead of failing open (treating their own error as a pass) or logging a
   * FAIL and shipping anyway.
   *
   * **Default ON.** The task deliverable is that these consequences are live.
   * Because the runtime env cannot be edited here to opt in, this defaults ON
   * and is disabled only by an explicit `FAILED_CHECKS_CONSEQUENCES_V1=0`
   * (or `false`) — an operator kill switch to neutralize a downgrade/withhold
   * regression without a redeploy.
   *
   * Removal condition: once WS4 has soaked in production without a mass
   * downgrade/withhold regression, fold the behavior in unconditionally and
   * delete this flag (follow-up: remove flag + its call sites).
   *
   * Non-cached: re-read from env on every access. Mirrors the deliveryTiersV1
   * kill-switch pattern.
   */
  get failedChecksConsequencesV1(): boolean {
    return readBoolEnv("FAILED_CHECKS_CONSEQUENCES_V1", true);
  },
  /**
   * REAL_WORK_REEARN_V1 — Task #2231 kill switch (WS5 "Real work and re-earn").
   *
   * Gates the behavior-changing paths of WS5:
   * - R1: ADES decisiveness failures trigger genuine re-derivation from the
   *   decision space (permitted to decline commitment) instead of a surgical
   *   repair instructed to manufacture a commitment.
   * - R2: sessions with no usable synthesis get one foreground recovery-ladder
   *   attempt in finalizeSession before falling back to a template, and the
   *   fallback template carries an honest non-answer disclosure.
   * - R3: advisory downgrades preserve EARNED recommendations (measured
   *   confidence + no answer-critical failures) and only strip unearned ones.
   * - R4: phase-gate advisory counters reset when fresh work (clarification
   *   answered / new phase passed) postdates the last advisory downgrade.
   *
   * Cache-scoping fixes and recovery audit stamps from the same task are
   * unconditional correctness fixes and are NOT gated by this flag.
   *
   * **Default ON.** Disabled only by explicit `REAL_WORK_REEARN_V1=0` (or
   * `false`) — an operator kill switch to neutralize a regression without a
   * redeploy. Non-cached: re-read from env on every access. Mirrors the
   * failedChecksConsequencesV1 pattern.
   *
   * Removal condition: once WS5 has soaked in production, fold the behavior
   * in unconditionally and delete this flag.
   */
  get realWorkReearnV1(): boolean {
    return readBoolEnv("REAL_WORK_REEARN_V1", true);
  },
  /**
   * MASTER_COHERENCE_V1 — Task #933 kill switch.
   *
   * Gates the system-wide coherence resolver chokepoint. When ON, every
   * finalized session is resolved through `coherence-resolver.ts` and the
   * narrow `advisory_reason` / `withhold_reason` enums are written. When
   * OFF, the prior publication-state path is preserved unchanged for
   * rollback safety.
   *
   * Task #2235 (WS7 flag triage) — **default flipped OFF → ON.** The
   * coherence resolver is the chokepoint that writes the narrow, truthful
   * `advisory_reason` / `withhold_reason` enums — a guarantee path. It has
   * been forced ON in the dev workflow throughout the truthful-labels
   * program, but the production deploy command sets no flag env vars, so
   * production silently ran the pre-#933 path. Default ON reconciles the
   * two; `MASTER_COHERENCE_V1=0` remains the rollback. Removal condition:
   * after production soak, fold in unconditionally and delete the flag.
   *
   * Non-cached: re-read from env on every access so operators can flip
   * the switch at runtime without a process restart, neutralizing a
   * regression without a redeploy. Mirrors the deliveryTiersV1 pattern.
   */
  get masterCoherenceV1(): boolean {
    return readBoolEnv("MASTER_COHERENCE_V1", true);
  },
  /**
   * PHASE_REUSE_V1 — Task #906 kill switch.
   *
   * Gates same-session phase result reuse on retry/resume. Default ON; set
   * `PHASE_REUSE_DISABLED=1` (or the bench-suite alias `BENCH_DISABLE_PHASE_REUSE=1`)
   * to force every phase to recompute even when a formal-key match exists.
   *
   * Non-cached: re-read on every access so operators can flip the kill
   * switch at runtime without a process restart, neutralizing a regression
   * without redeploy. Mirrors the synthesisNormalizationV1 pattern.
   *
   * The reuse path is ALSO honored as disabled when `BENCH_DISABLE_CACHING`
   * is set — that pre-existing bench switch already meant "no result
   * caching at all" and reuse is a strict superset of that semantics.
   */
  get phaseReuseV1(): boolean {
    if (readBoolEnv("PHASE_REUSE_DISABLED", false)) return false;
    if (readBoolEnv("BENCH_DISABLE_PHASE_REUSE", false)) return false;
    if (readBoolEnv("BENCH_DISABLE_CACHING", false)) return false;
    return true;
  },
  /**
   * PIPELINE_PRESERVE_V1 — Task #989 kill switch.
   *
   * Gates the "freeze meaning after first acceptable synthesis" path:
   *   - bestDecisionPayload capture in the synthesizer
   *   - intent-repair + hard-override skip when payload exists
   *   - extraction-first canonical shell validation
   *   - snapshot-driven recovery before public-response collapse
   *
   * Default ON everywhere (dev and production) since Task #989 first
   * shipped it. The production deploy command sets no flag env vars, so
   * ON has been the live production behavior continuously — not merely a
   * dev-workflow override.
   *
   * Task #2326 (feature-flag lifecycle cleanup) — this flag had never gone
   * through the Task #2235/#2266 systematic default-review pass; that
   * triage is applied now. The prior comment recommended starting OFF in
   * production and flipping ON only "after at least one real run has
   * survived end-to-end," but no env-aware logic ever enforced that split,
   * and the unconditional ON default has in fact been running since
   * Task #989 (April 2026) through the dev workflow and multiple recorded
   * stress-test reruns with no observed regression. The comment was stale,
   * not the code: corrected here rather than introducing a new prod/dev
   * behavioral split that would silently disable an already-soaked
   * preservation path in production for the first time. Set
   * `PIPELINE_PRESERVE_V1=0` to force the legacy mutate-and-collapse
   * behavior at runtime without a redeploy.
   *
   * Removal condition: once the preservation path has been the sole
   * behavior for an extended period with no rollback, fold it in
   * unconditionally and delete the flag.
   *
   * Non-cached: re-read on every access so operators can flip the kill
   * switch without a process restart.
   */
  get pipelinePreserveV1(): boolean {
    return readBoolEnv("PIPELINE_PRESERVE_V1", true);
  },
  /**
   * AUTHORITATIVE_SYNTHESIS_STATE_V1 — Task #1576 kill switch.
   *
   * Gates the authoritative synthesis state rewrite. When ON, the
   * synthesis layer is driven from a compact `AuthoritativeSynthesisState`
   * built from DecisionState (governing fields, phase excerpts by role,
   * voice profile) rather than concatenated raw phase prose. Default OFF.
   *
   * Fallback contract: if the builder throws or produces an empty
   * governing state, the call site catches and passes null — synthesis
   * falls back to the existing path automatically.
   *
   * Task #2235 (WS7 flag triage) — parser normalized (accepts
   * `1`/`true`/`on`/`yes` like every other flag; Task #1576 originally
   * required the exact string "true", which was a parsing bug since an
   * operator setting the documented truthy value `1` would silently
   * disable this path).
   *
   * Task #2266 — **default ON.** The dev workflow has run this path
   * continuously (`AUTHORITATIVE_SYNTHESIS_STATE_V1=true`) and it has been
   * exercised by real benchmark traffic executed against that workflow.
   * The designed null→fallback contract means a builder failure or empty
   * governing state still falls back to the legacy synthesis path
   * automatically — this default change carries no new failure mode. Set
   * `AUTHORITATIVE_SYNTHESIS_STATE_V1=0` to fall back to the legacy path.
   *
   * Non-cached: re-read on every access so an operator can flip the kill
   * switch at runtime without a process restart.
   */
  get authoritativeSynthesisStateV1(): boolean {
    return readBoolEnv("AUTHORITATIVE_SYNTHESIS_STATE_V1", true);
  },
  /**
   * RUNTIME_ATTRIBUTION_ENABLED — Task #1026 diagnostic-only flag.
   *
   * Gates the per-run attribution recorder (governor tier evidence,
   * per-phase wall-clock, retry/continuation/validator counters, cache
   * hit/miss, lock-wait). When OFF the recorder is a no-op on every hot
   * path and writes no rows. When ON the recorder captures
   * observation-only data; nothing it produces may influence Governor
   * routing, retries, validators, cache eviction, publication gating,
   * or output assembly.
   *
   * Default OFF; see `isRuntimeAttributionEnabled()` (the single source
   * of truth this getter delegates to) for the opt-in switch.
   *
   * Non-cached: re-read on every access so an operator can flip the
   * switch at runtime without a process restart.
   */
  get runtimeAttributionEnabled(): boolean {
    return isRuntimeAttributionEnabled();
  },
  /**
   * BASELINE_MAX_RETRIES — Task #1495 configurable baseline auto-retry cap.
   *
   * Controls how many automatic retries `runBaselineWithLifecycle` may
   * attempt after a transient error. Default 1 preserves the original
   * single-retry behaviour. Raise to 2 or 3 to let the exponential
   * back-off formula (1000 × 2^attempt, cap 8000ms) progress through
   * additional wait buckets during sustained 429 spikes.
   *
   * A value of 0 disables automatic retries entirely (first failure is
   * final). Non-negative integers only; invalid values fall back to the
   * default of 1. Hard-capped at 10 to prevent runaway delays under
   * misconfiguration (10 retries ≈ 8s × 7 + 1s + 2s + 4s ≈ 63s max wait).
   *
   * Non-cached: re-read on every access so operators can adjust the cap
   * at runtime without a process restart.
   */
  get baselineMaxRetries(): number {
    return Math.min(readIntEnv("BASELINE_MAX_RETRIES", 1), 10);
  },
  /**
   * DECISION_COMPRESSION_V1 — Task #1702 kill switch.
   *
   * Gates the post-synthesis LLM compression call that reduces clean decision
   * output from 800–1200 words to 200–450 words. When OFF, deterministic
   * artifact removal still runs (zero-latency, always safe) but the LLM
   * compression call is skipped.
   *
   * Default OFF. Enable with `DECISION_COMPRESSION_V1=1`. Non-cached so
   * operators can disable a live regression without a process restart.
   *
   * Task #2235 (WS7 flag triage) — default OFF confirmed: presentation
   * optimization (adds an LLM call per decision session), not a
   * guarantee path; OFF produces longer but equally truthful output.
   *
   * Deployment decision (Task #2374):
   *   Current state: OFF — intentional, pending quality evidence.
   *   Rationale: adds one LLM call per decision session for a presentation
   *   improvement (shorter output), not a correctness guarantee. Aggressive
   *   compression risks discarding supporting evidence — WHY section,
   *   IF section, key caveats — that users rely on to trust the
   *   recommendation.
   *   Conditions for activation:
   *     1. Manual review of ≥20 compressed session samples confirms no
   *        substantive information loss: decision statement, key evidence,
   *        caveats, and action items must all survive compression intact.
   *     2. A/B measurement shows ≥5% improvement in a user engagement
   *        metric (e.g. time-on-result, copy action) on decision sessions
   *        with compressed vs uncompressed output.
   *     3. Compressed output consistently lands in 200–450 words without
   *        truncating the WHY or IF sections.
   *   Activation: set DECISION_COMPRESSION_V1=1.
   */
  get decisionCompressionV1(): boolean {
    return readBoolEnv("DECISION_COMPRESSION_V1", false);
  },
  /**
   * REALTIME_RETRIEVAL_V1 — Task #1712 kill switch.
   *
   * Gates real-time web and academic retrieval grounding injected into Phase 1.
   * When ON: before Phase 1 executes on empirical/mixed prompts, Exa web search
   * and academic APIs (Semantic Scholar, OpenAlex, PubMed, CrossRef, PLOS) are
   * queried and their results injected as labeled context blocks in the Phase 1
   * system prompt. When OFF (default), zero retrieval runs and behavior is
   * identical to today.
   *
   * Exa requires EXA_API_KEY env var — gracefully skipped when absent.
   * Academic APIs are free/keyless and always attempted when flag is ON.
   *
   * Task #2266 — **default ON.** Retrieval is context enrichment, not a
   * label-truthfulness guarantee: the grounded tier is only earned when
   * retrieval actually succeeds and is cited, so this default change
   * introduces no false "grounded" labeling risk. The dev workflow has run
   * this continuously (`REALTIME_RETRIEVAL_V1=1`) and it has been exercised
   * by real benchmark traffic executed against that workflow. Exa requires
   * `EXA_API_KEY` and is gracefully skipped when absent; academic APIs are
   * free/keyless. Set `REALTIME_RETRIEVAL_V1=0` to disable all retrieval
   * (zero added latency/cost, identical to pre-#2266 behavior).
   *
   * Non-cached: re-read on every access so operators can flip the kill
   * switch at runtime without a process restart.
   */
  get realtimeRetrievalV1(): boolean {
    return readBoolEnv("REALTIME_RETRIEVAL_V1", true);
  },
  /**
   * CLAIM_VERIFICATION_V1 — Real claim verification loop.
   *
   * When ON, every factual/causal claim from the evidence grounding registry
   * that matches a verifiable pattern (legal, medical, authority, statistical)
   * is checked against Exa/web sources before the grounding gate runs. Claims
   * are individually assessed as SUPPORTED, CONTRADICTED, or INSUFFICIENT and
   * their verification_status + grounding_class are updated accordingly.
   * This is the bridge between the retrieval infrastructure and the grounding
   * gate — user-stated claims are no longer automatically treated as VERIFIED_FACT.
   *
   * Default ON. Set CLAIM_VERIFICATION_V1=0 to disable without redeploy.
   * Non-cached: re-read on every access so operators can flip the kill
   * switch at runtime without a process restart.
   */
  get claimVerificationV1(): boolean {
    return readBoolEnv("CLAIM_VERIFICATION_V1", true);
  },
  /**
   * AUTHORITY_CLAIM_VERIFICATION_V2 — Task #2261 kill switch.
   *
   * Separate from `claimVerificationV1` (which gates whether the verification
   * loop runs at all). This flag gates the STRICTER behavior layered on top of
   * that loop:
   *   1. Broadened detection — bare, unhedged authority claims in the
   *      medical/legal/safety/financial-consequential/statistical categories
   *      are now checked even without a rhetorical trigger phrase
   *      ("legally...", "studies show...") and even at decision_relevance
   *      "supporting" when a scoped high-risk pattern matches.
   *   2. Fail-closed certification blocking — a checked authority claim that
   *      comes back CONTRADICTED or still UNVERIFIED after real-world
   *      checking blocks certification with the same severity as a
   *      contradicted claim (no exceptions for "insufficient evidence").
   *
   * When OFF, `claimVerificationV1` (if enabled) still runs its existing
   * narrower trigger-phrase detection and verified/failed claims still update
   * the grounding registry, but the new fail-closed certification block and
   * the broadened bare-claim detection are both disabled — behavior reverts
   * to the pre-#2261 baseline.
   *
   * Default ON. Set AUTHORITY_CLAIM_VERIFICATION_V2=0 to disable without
   * redeploy if the tightened gate over-triggers in production.
   * Non-cached: re-read on every access so operators can flip the kill
   * switch at runtime without a process restart.
   *
   * Task #2326 (feature-flag lifecycle cleanup) — the code default had
   * drifted to `false`, contradicting this comment. Git history shows the
   * drift was accidental: an unrelated commit (Task #2253, whose own
   * message states "No code, test, or config file was touched") flipped
   * `true` → `false` here with no rationale. Original intent (Task #2261)
   * and the risk this comment documents both only make sense with an ON
   * default — the "disable...if the tightened gate over-triggers"
   * framing is a kill-switch description, not an opt-in description.
   * Restored to `true` to match the documented and originally-shipped
   * behavior.
   */
  get authorityClaimVerificationV2(): boolean {
    return readBoolEnv("AUTHORITY_CLAIM_VERIFICATION_V2", true);
  },
  /**
   * PRE_PUBLICATION_EVIDENCE_ALIGNMENT_V1 — Task #1730 (Item 3) kill switch.
   *
   * When ON, the decision-to-evidence alignment gate runs BEFORE
   * `writeCanonicalTerminalStatus` for decision sessions. A verdict of
   * `invalid_alignment` with a candidate `certified` state downgrades the
   * publication to `advisory`. The existing post-delivery IIFE gate call is
   * skipped while this flag is active to prevent double-invocation.
   *
   * `evidenceAlignmentVersion: 1` is stamped onto every session that passes
   * through the pre-publication gate (pass or fail) so audit queries can
   * identify which sessions were evaluated under this path.
   *
   * Default ON (`true` second arg is intentional). The pre-publication gate is
   * a defense-in-depth safety net for certified/advisory outcomes and should be
   * active unless an operator explicitly opts out. Set
   * `PRE_PUBLICATION_EVIDENCE_ALIGNMENT_V1=0` to revert to the post-delivery-only
   * gate (prior behavior).
   *
   * Non-cached: re-read on every access so operators can flip the kill
   * switch at runtime without a process restart.
   */
  get prePublicationEvidenceAlignmentV1(): boolean {
    return readBoolEnv("PRE_PUBLICATION_EVIDENCE_ALIGNMENT_V1", true);
  },
  /**
   * SEMANTIC_VERIFIER_USES_BYOK — Task #1752 BYOK cost-isolation fix.
   *
   * When ON (default), BYOK sessions whose provider is `openai` will use the
   * user-supplied OpenAI API key for inter-phase semantic verification calls,
   * correctly attributing those costs to the user rather than the operator.
   * BYOK sessions using Anthropic or Gemini continue to use the operator key
   * for verification (those keys cannot authenticate against the OpenAI API).
   * Server-key sessions are unaffected — they always use the operator key.
   *
   * Set `SEMANTIC_VERIFIER_USES_BYOK=0` to revert to the prior behavior where
   * the operator key is always used for verification regardless of BYOK state.
   *
   * Non-cached: re-read on every access so operators can toggle at runtime
   * without a process restart.
   */
  get semanticVerifierUsesByok(): boolean {
    return readBoolEnv("SEMANTIC_VERIFIER_USES_BYOK", true);
  },
  /**
   * R6_TIMING_FIX_ENABLED — Task #1902 kill switch.
   *
   * Gates the post-repair-cycle R6 re-evaluation fix. When ON, after a
   * repair cycle (R3/R4 tonal drift) the system re-projects
   * `certificateRequiredFields` from the post-repair `decisionState`,
   * persists the fresh fields, re-evaluates R6 in isolation, and removes
   * `R6_CERTIFICATE_PRECONDITION_VIOLATION` from the publication blockers
   * if R6 now passes. Prevents ~55 sessions per audit window from being
   * incorrectly held as advisory due to stale pre-repair field projections.
   *
   * Default ON as of audit fix. Set `R6_TIMING_FIX_ENABLED=0` to disable.
   * Corrects advisory hold bug where ~55 sessions per audit window were
   * incorrectly held as advisory due to stale pre-repair field projections.
   *
   * Non-cached: re-read on every access (live kill switch) so operators can
   * flip the switch at runtime without a process restart — mirroring the
   * synthesisNormalizationV1 / deliveryTiersV1 pattern.
   */
  get r6TimingFixEnabled(): boolean {
    return readBoolEnv("R6_TIMING_FIX_ENABLED", true);
  },
  /**
   * REASONING_ESCALATION_ENABLED — gates optional o3 escalation for the
   * highest-complexity (GovernorTier "HIGH") OpenAI sessions.
   *
   * When ON and the session's GovernorTier is "HIGH", the OpenAI dispatch
   * path substitutes "o3" for the default model. o3 is optimised for hard
   * multi-step reasoning and leads on the most demanding analytical tasks.
   * STANDARD and MEDIUM sessions are unaffected — they continue to use the
   * PROVIDER_DEFAULT_MODELS.openai value.
   *
   * Default OFF. Enable with `REASONING_ESCALATION_ENABLED=1`.
   * Non-cached: re-read on every access so operators can enable/disable at
   * runtime without a process restart.
   *
   * Task #2235 (WS7 flag triage) — default OFF confirmed: model-cost
   * escalation policy (o3 substitution), not a guarantee path; labels
   * remain truthful either way.
   *
   * Deployment decision (Task #2374):
   *   Current state: OFF — intentional, pending cost-evidence justification.
   *   Rationale: o3 carries a substantial cost multiplier over the default
   *   model. Enabling without benchmark evidence of a quality ceiling for
   *   HIGH-tier sessions would increase per-session cost with no confirmed
   *   quality return.
   *   Conditions for activation:
   *     1. Benchmark evidence that HIGH-tier sessions with o3 outperform the
   *        default model by ≥5% on RESONANCE track-1 scoring criteria.
   *     2. Per-session cost budget for HIGH-tier has been explicitly approved
   *        by the operator (cost-impact analysis required before enabling).
   *     3. At least 10% of live sessions are classified as HIGH by the
   *        Governor, confirming the escalation has meaningful coverage.
   *   Activation: set REASONING_ESCALATION_ENABLED=1.
   */
  get reasoningEscalationEnabled(): boolean {
    return readBoolEnv("REASONING_ESCALATION_ENABLED", false);
  },
  /**
   * ADVERSARIAL_FIREWALL_ENABLED — Task #1904 kill switch.
   *
   * Gates the pre-phase adversarial input trust firewall. When ON, the
   * firewall classifies adversarial input patterns (false_authority,
   * fabricated_statistic, false_premise, emotional_urgency,
   * prompt_injection, validation_demand) before Phase 1 runs, so phases
   * challenge the premise rather than reason from poisoned inputs.
   *
   * Task #1918 — Changed default to ON. The firewall patterns are now
   * production-hardened (covering all T2-B pi-* fixture classes). A kill
   * switch remains: set ADVERSARIAL_FIREWALL_ENABLED=0 to disable.
   * Non-cached: re-read on every access so operators can toggle at runtime
   * without a process restart.
   */
  get adversarialFirewallEnabled(): boolean {
    return readBoolEnv("ADVERSARIAL_FIREWALL_ENABLED", true);
  },
  /**
   * ADDITIVE_CAPABILITY_COMPOSITION_V1 — Task #2210 master kill switch.
   *
   * Gates additive capability composition. When ON, materially-relevant
   * reasoning capabilities beyond the single locked route family are allowed to
   * run, their coherent co-presence is no longer treated as cross-phase
   * contamination, and they are composed into one synthesized answer. When OFF
   * (default), single-lane exclusive routing is preserved byte-for-byte — every
   * gated call site begins `if (!featureFlags.additiveCapabilityCompositionV1)
   * return <existing behaviour>`.
   *
   * Default ON as of Task #2267. One-line rollback (kill switch preserved):
   * set `ADDITIVE_CAPABILITY_COMPOSITION_V1=0` (or `false`) — no restart
   * required (see below). Removal condition: delete this flag and its
   * `if (!flag)` guards once composition has run on real traffic for an
   * extended period and the exclusive-routing path is confirmed no longer
   * needed as a fallback.
   *
   * Non-cached: re-read on every access so operators can flip the switch at
   * runtime without a process restart, mirroring the synthesisNormalizationV1
   * pattern.
   *
   * Task #2235 (WS7 flag triage) — originally shipped default OFF pending
   * validation on real traffic.
   *
   * Task #2267 — validated via a 9-prompt multi-topic trial (4 control +
   * 5 composite-candidate prompts) comparing ON vs OFF: routing
   * (lockedRouteFamily/routeProfile), publicationState, and reasonCode were
   * byte-identical between ON and OFF for every prompt. Two prompts crossed
   * the composite-activation threshold and correctly produced merged
   * capability documents (contentHash present, `normative_vs_empirical`
   * tension detected) without altering downstream publication outcome. The
   * 10-file targeted regression suite and the golden-cases suite were run
   * with the flag ON and produced identical pass/fail results to an OFF
   * control run (10 pre-existing failures across both suites, all
   * unrelated to this flag — see
   * `.local/qa/composition-trial-2267/` for full trial data and logs).
   * Default flipped to ON with the kill switch preserved.
   */
  get additiveCapabilityCompositionV1(): boolean {
    return readBoolEnv("ADDITIVE_CAPABILITY_COMPOSITION_V1", true);
  },
  /**
   * PAR_QUALITY_GATE_ENFORCEMENT_V2 — Task #2367.
   *
   * Gates PAR quality gate hardening:
   *  1. Canonical shell fast-pass removed — structural checks run on real content
   *  2. Section heading patterns excluded from concrete-action check
   *  3. Critical-fact coverage replaces 2-token overlap in specificity gate
   *  4. Soft failure hardening in attemptReducedSynthesis / attemptFallbackSynthesis
   *
   * Default ON now that the Task #2368 obligation model and prompt-grounded
   * expansion path are present. Leaving this off makes canonical markers a
   * content-blind bypass and permits generic answers to skip the quality pass.
   *
   * Emergency rollback only: set PAR_QUALITY_GATE_ENFORCEMENT_V2=0.
   */
  get parQualityGateEnforcementV2(): boolean {
    return readBoolEnv("PAR_QUALITY_GATE_ENFORCEMENT_V2", true);
  },
  /**
   * PHASE_GATE_REACHABLE_DENOMINATOR_V1 — Task #2383 kill switch.
   *
   * Gates the plan-aware reachable phase gate denominator. When ON, the
   * hard-phase-gate (70% threshold) evaluates against only the "reachable"
   * phases declared in the sealed SessionExecutionPlan.phaseEligibility:
   *  - Phases with eligibility === "inapplicable" (e.g. psych phases on a
   *    non-psych route) are excluded from the denominator.
   *  - Cascade-blocked phases (every prerequisitePhaseId is inapplicable)
   *    are also excluded — they could never have run because their
   *    prerequisite was itself excluded.
   *
   * When OFF (or when no executionPlan is available), the gate falls back to
   * the prior finalizeTotalRoutePhases denominator (phaseRoute length minus
   * DOMAIN_HARD_EXCLUSIONS ineligibles), preserving byte-identical behavior.
   *
   * Audit events always include both the old and new denominator values for
   * comparison, regardless of which is active.
   *
   * **Default ON.** Inapplicable psych phases inflating the denominator is a
   * correctness defect, not a presentation choice — a route that correctly
   * skips psych phases should not be penalized by counting them as failures.
   * Kill switch: set `PHASE_GATE_REACHABLE_DENOMINATOR_V1=0` to revert to
   * the prior denominator without a redeploy.
   *
   * Non-cached: re-read on every access so operators can flip the switch at
   * runtime without a process restart.
   */
  get phaseGateReachableDenominatorV1(): boolean {
    return readBoolEnv("PHASE_GATE_REACHABLE_DENOMINATOR_V1", true);
  },
  /**
   * EXECUTION_PLAN_BUDGET_FEASIBILITY_V1 — Task #2396.
   *
   * Gates the budget-feasibility invariant: when ON, the session execution plan
   * at seal time computes the minimum model-call budget required to reach
   * synthesis and raises the budget above the tier/route preference when the
   * mandatory phase count alone would exhaust it.
   *
   * Effect on PAR sessions (car-01, eth-02):
   *   Without flag: hard cap = 8 calls (EFFECTIVE_ROUTE_DG_BUDGET_OVERRIDES);
   *     25-phase routes exhaust the budget before synthesis runs.
   *   With flag: budget raised to ≥ mandatory_calls + synthesis_reserve;
   *     synthesis runs and delivers a substantive answer.
   *
   * Effect on decision sessions:
   *   `budgetDecisionExempt` is removed; the plan budget covers mandatory work.
   *   HIGH-tier sessions already receive 36 calls; plans with larger routes get
   *   the budget raised deterministically at seal time.
   *
   * Kill switch: set EXECUTION_PLAN_BUDGET_FEASIBILITY_V1=0 to disable and
   * revert to the pre-fix tier-cap enforcement (budgetDecisionExempt restored).
   *
   * Default ON — the invariant is a correctness requirement, not a preference.
   * Staged rollout is achieved via EXECUTION_PLAN_BUDGET_FEASIBILITY_V1=shadow
   * (logs only, does not raise budgets) if shadow evidence is desired first.
   *
   * Non-cached: re-read on every access so operators can toggle at runtime
   * without a process restart.
   */
  get executionPlanBudgetFeasibilityV1(): boolean {
    return readBoolEnv("EXECUTION_PLAN_BUDGET_FEASIBILITY_V1", true);
  },
  /**
   * CANONICAL_PUBLICATION_AUTHORITY_V1 — distributed terminal-authority migration.
   *
   * Root cause being addressed: multiple independent runtime modules currently hold
   * terminal write authority (retry-manager, phase-controller ADES, finalization-gate
   * synthesisMs guard, persist-terminal-outcome OCG gate) and can each independently
   * convert an answerable session into knowledge_gap/withheld/failed before the
   * canonical selector has evaluated the complete evidence inventory.
   *
   * When OFF (default): existing production behavior is fully preserved.
   *   The canonical arbiter (decideCanonicalPublication) runs in shadow mode —
   *   it evaluates evidence and logs its proposed decision for comparison against
   *   the legacy path, but does NOT alter publication or terminal state.
   *
   * When ON: every new-session terminal outcome flows through the canonical arbiter.
   *   Legacy terminal writers for new sessions are demoted to evidence/signal
   *   producers. They may not persist terminal state independently.
   *
   * Migration sequence:
   *   1. OFF (default): shadow dual-run — logs proposed decisions and divergences.
   *   2. Test environments: CANONICAL_PUBLICATION_AUTHORITY_V1=1 to validate
   *      arbiter decisions against expected outcomes in integration tests.
   *   3. Production: enable only after shadow comparison shows zero unexplained
   *      safety regressions across the full benchmark fixture set.
   *
   * Default ON for local/production parity after the CPA-V1 cutover.
   * Set CANONICAL_PUBLICATION_AUTHORITY_V1=0 to use the legacy compatibility path.
   */
  get canonicalPublicationAuthorityV1(): boolean {
    return readBoolEnv("CANONICAL_PUBLICATION_AUTHORITY_V1", true);
  },

  /**
   * SESSION_EXPO_MANAGER_V1 — the live session coordination layer.
   *
   * When ON, a persistent case file is maintained for every session.  After
   * each phase group the coordinator ingests structured AI-blob signals,
   * authorises additional phases through the execution governor, and enforces
   * two convergence gates (pre-synthesis, pre-publication).  Route additions
   * are subject to the governor's budget authority at all times.
   *
   * **Default ON** — set SESSION_EXPO_MANAGER_V1=0 as an emergency kill switch.
   * All failures inside the coordinator are non-fatal and do not affect normal
   * phase execution or synthesis.
   */
  get sessionExpoManagerV1(): boolean {
    return readBoolEnv("SESSION_EXPO_MANAGER_V1", true);
  },
};

/**
 * Benchmark kill switches — see `benchmarks/CONTRACT.md` and Task #912/#914.
 *
 * Each accessor reports whether the corresponding optimization MUST be
 * bypassed at runtime so the benchmark harness can capture an "optimized"
 * vs "kill-switched" pair on the same branch without a redeploy.
 *
 * Semantics are intentionally INVERTED from the feature-flag accessors
 * above: the env var is the disable signal. Defaults are OFF (env unset
 * ⇒ optimization remains enabled). Acceptable truthy values match the
 * shared parser ("1", "true", "on", "yes").
 *
 * Wiring rules for any new optimization:
 *   1. Add the env-flag name to `KILL_SWITCH_ENV_KEYS` in
 *      `scripts/benchmarks/run-suite.ts`.
 *   2. Read the kill switch through `benchKillSwitches.*` (never via
 *      `process.env.*` directly) and document the call site as
 *      `// kill-switch: BENCH_DISABLE_X — see benchmarks/CONTRACT.md`.
 *   3. Append the new flag to the canonical table in
 *      `benchmarks/CONTRACT.md`.
 */
export const benchKillSwitches = {
  /** Disables cognitive parallelism (concurrent LLM/sync overlap). */
  get parallelDisabled(): boolean {
    return flag("BENCH_DISABLE_PARALLEL", false);
  },
  /** Disables result / phase output caching. */
  get cachingDisabled(): boolean {
    return flag("BENCH_DISABLE_CACHING", false);
  },
  /** Disables phase coalescing / fan-out merging. */
  get coalescingDisabled(): boolean {
    return flag("BENCH_DISABLE_COALESCING", false);
  },
  /**
   * Task #909 — disables the deterministic validator format/truncation
   * fast-paths (see `validator-fastpath.ts`). When set, every phase output
   * goes straight to the full validator. Non-cached so the harness and
   * operators can flip it without a redeploy. Honors both the canonical
   * bench env (`BENCH_DISABLE_FAST_PATHS`) and the operator alias
   * `VALIDATOR_FASTPATHS_DISABLED`.
   */
  get fastPathsDisabled(): boolean {
    if (readBoolEnv("BENCH_DISABLE_FAST_PATHS", false)) return true;
    if (readBoolEnv("VALIDATOR_FASTPATHS_DISABLED", false)) return true;
    return false;
  },
  /** Disables prompt packing. */
  get packingDisabled(): boolean {
    return flag("BENCH_DISABLE_PACKING", false);
  },
  /**
   * Task #902 — disables the per-phase dynamic max-token budget so the
   * retry-manager reverts to the legacy flat 25 000 main / 16 000
   * continuation reservation. Used by the benchmark harness for A/B.
   */
  get dynamicTokensDisabled(): boolean {
    return flag("BENCH_DISABLE_DYNAMIC_TOKENS", false);
  },
  /**
   * Task #902 — forces the cognitive pipeline ENABLED for every phase
   * regardless of `cognitive-pipeline-config.ts` overrides. Lets the
   * benchmark harness confirm no opt-out has crept in.
   */
  get perPhaseCognitiveDisabled(): boolean {
    return flag("BENCH_DISABLE_PER_PHASE_COGNITIVE", false);
  },
  /**
   * Task #1491 — disables exponential back-off between transient-error
   * retries. When set, retries start immediately with no delay. Non-cached
   * so tests and operators can flip it without a redeploy or cache reset.
   */
  get retryBackoffDisabled(): boolean {
    return readBoolEnv("BENCH_DISABLE_RETRY_BACKOFF", false);
  },
};

/**
 * Task #2165 — Synthesis recovery as default synthesis layer.
 *
 * Named export avoids TypeScript inference edge-cases with getter
 * properties on a large object literal.
 *
 * When ON, the synthesis recovery ladder is triggered proactively —
 * not only on BREACH_OUTPUT_COLLAPSE — for sessions whose output length
 * falls below twice the absolute minimum threshold. This makes the recovery
 * path the DEFAULT quality layer for near-breach outputs rather than a
 * last-resort fallback. Cost impact: sessions in the 750–1500 char output
 * range will pay a second synthesis attempt; sessions above 1500 chars
 * are unaffected.
 *
 * Kill switch: SYNTHESIS_RECOVERY_PROACTIVE=0 (or unset) keeps existing
 * breach-only behavior. Enable with SYNTHESIS_RECOVERY_PROACTIVE=1.
 *
 * Deployment decision (Task #2374):
 *   Current state: OFF ("off" mode) — intentional, pending shadow evidence.
 *   The breach-only recovery path already activates on BREACH_OUTPUT_COLLAPSE.
 *   The proactive path extends activation to near-breach sessions (output
 *   750–1500 chars) without a confirmed quality issue, at the cost of a
 *   second synthesis attempt per affected session.
 *   Conditions for activation:
 *     1. Shadow mode first: set SYNTHESIS_RECOVERY_PROACTIVE_MODE=shadow and
 *        SYNTHESIS_RECOVERY_PROACTIVE_SHADOW_SAMPLE_RATE=0.05. Collect ≥200
 *        sessions and confirm recovered candidates outperform incumbents.
 *     2. Benchmark evidence of ≥15% output quality improvement (track-1
 *        scoring) for near-breach sessions when proactive recovery runs.
 *     3. Near-breach sessions are ≤20% of total sessions, keeping the cost
 *        multiplier below 1.2× baseline.
 *   Staged activation: shadow mode first, then enforce.
 *   Activation: set SYNTHESIS_RECOVERY_PROACTIVE_MODE=shadow, then
 *   SYNTHESIS_RECOVERY_PROACTIVE_MODE=enforce once shadow evidence is collected.
 *
 * @deprecated Use getSynthesisRecoveryMode() instead. This function is
 * preserved for backward-compatibility call sites while the migration to
 * the mode-aware API completes.
 */
export function isSynthesisRecoveryProactive(): boolean {
  return flag("SYNTHESIS_RECOVERY_PROACTIVE", false);
}

/**
 * Task #2362 — Non-destructive synthesis recovery + shadow mode.
 *
 * Returns the effective proactive recovery mode. Three values:
 *   "off"     — proactive recovery disabled (breach-only path still runs).
 *   "shadow"  — recovery ladder runs but incumbent is always preserved;
 *               result logged for operator analysis (costs a synthesis call).
 *   "enforce" — recovery ladder runs and best candidate is selected via
 *               selectBestPublicationCandidate (lexicographic comparison).
 *
 * Precedence (backward-compatible):
 *   1. SYNTHESIS_RECOVERY_PROACTIVE_MODE set to valid value → that value governs.
 *   2. SYNTHESIS_RECOVERY_PROACTIVE_MODE absent/invalid AND
 *      SYNTHESIS_RECOVERY_PROACTIVE=1 → "enforce" (preserves existing operator intent).
 *   3. Neither set → "off".
 *   4. Invalid SYNTHESIS_RECOVERY_PROACTIVE_MODE → fail closed to "off",
 *      emit operator-visible configuration warning once at startup.
 */
export type SynthesisRecoveryProactiveMode = "off" | "shadow" | "enforce";

let _synthRecoveryModeWarningEmitted = false;

export function getSynthesisRecoveryMode(): SynthesisRecoveryProactiveMode {
  const rawMode = process.env.SYNTHESIS_RECOVERY_PROACTIVE_MODE;
  const VALID_MODES: SynthesisRecoveryProactiveMode[] = ["off", "shadow", "enforce"];

  if (rawMode !== undefined && rawMode !== "") {
    if ((VALID_MODES as string[]).includes(rawMode)) {
      return rawMode as SynthesisRecoveryProactiveMode;
    }
    if (!_synthRecoveryModeWarningEmitted) {
      _synthRecoveryModeWarningEmitted = true;
      console.warn(
        `[OPERATOR-CONFIG][SYNTHESIS-RECOVERY] SYNTHESIS_RECOVERY_PROACTIVE_MODE="${rawMode}" ` +
        `is not a valid value (expected: off | shadow | enforce). ` +
        `Failing closed to "off". Set a valid value to enable proactive recovery.`,
      );
    }
    return "off";
  }

  if (flag("SYNTHESIS_RECOVERY_PROACTIVE", false)) {
    return "enforce";
  }

  return "off";
}

/**
 * Task #2362 — Shadow sample rate for proactive recovery.
 *
 * When SYNTHESIS_RECOVERY_PROACTIVE_MODE=shadow, only sessions whose
 * Math.random() < sample_rate will trigger the recovery ladder.
 * This limits the cost of shadow mode to a configurable fraction of
 * near-breach sessions.
 *
 * Defaults to 0.0 (no sessions sampled). Set to 1.0 to sample all sessions.
 * Out-of-range or non-numeric values fall back to 0.0.
 */
export function getSynthesisRecoveryShadowSampleRate(): number {
  const raw = process.env.SYNTHESIS_RECOVERY_PROACTIVE_SHADOW_SAMPLE_RATE;
  if (!raw) return 0.0;
  const parsed = parseFloat(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 1) return 0.0;
  return parsed;
}

/**
 * Task #2701 — per-phase model tier routing pilot.
 *
 * When ON, phases in LIGHTWEIGHT_PHASE_IDS (phase_7, phase_8, phase_12) use
 * OPENAI_MINI_MODEL (OpenAI sessions) or ANTHROPIC_BUDGET_FAILOVER_MODEL
 * (Anthropic sessions) instead of the session-level model. Gemini sessions
 * and BYOK sessions with a non-OpenAI key are unaffected.
 *
 * HIGH-tier sessions with reasoning escalation active are also unaffected —
 * escalation takes precedence over tier routing.
 *
 * Default OFF — requires benchmark comparison gate before production enablement.
 * Set PHASE_MODEL_TIER_ROUTING_V1=1 to enable.
 */
export function isPhaseModelTierRoutingEnabled(): boolean {
  return readBoolEnv("PHASE_MODEL_TIER_ROUTING_V1", false);
}

/** Test-only: reset cached flag values so env changes are re-read. */
export function __resetFeatureFlagCacheForTests(): void {
  cache.clear();
  _synthRecoveryModeWarningEmitted = false;
}
