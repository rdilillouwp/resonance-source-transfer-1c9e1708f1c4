/**
 * Production feature-state validator — Task #2474.
 *
 * Validates that all required feature flags are in the correct state for
 * production operation. Called at server startup; in production, a failing
 * result causes process.exit(1). In non-production environments, failures
 * are logged as warnings.
 *
 * The capability manifest is redacted: it contains flag names, required
 * states, and actual states only — no secret values of any kind.
 */

import { featureFlags, benchKillSwitches } from "./feature-flags";
import {
  isTerminalOutcomeV2Enabled,
  isForceV1FallbackEnabled,
} from "./terminal-outcome/feature-flag";
import { getProviderHealth, scheduleStartupProviderHealthCheck } from "../../lib/provider-health";

const TRUTHY = new Set(["1", "true", "on", "yes"]);

function readRawBoolEnv(name: string): boolean {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw === "") return false;
  return TRUTHY.has(raw.trim().toLowerCase());
}

export type FlagClassification =
  | "required_on_active"
  | "required_on_DISABLED"
  | "required_off_inactive"
  | "required_off_ACTIVE"
  | "optional_active"
  | "optional_inactive";

export interface CapabilityManifestEntry {
  flag: string;
  requiredState: "on" | "off" | "optional";
  actualState: boolean;
  classification: FlagClassification;
  pass: boolean;
}

export interface ProviderHealthSummary {
  atLeastOneReachable: boolean;
  /**
   * True when the validator initiated a lightweight reachability probe before
   * building this manifest. The probe runs asynchronously (non-blocking); the
   * health values below reflect whatever state the cache held at the moment the
   * manifest was built. A subsequent call to the admin endpoint will reflect the
   * completed probe result.
   */
  probeInitiated: boolean;
  providers: Record<string, { status: string; reachable: boolean; checkedAt: string | null }>;
}

/**
 * Self-contained capability manifest. Returned directly by
 * `validateProductionReadiness()` and by the admin endpoint
 * `GET /api/admin/capability-manifest`.
 *
 * Includes operational summary fields (`pass`, `failureCount`, `failures`) so
 * callers do not need a separate wrapper.
 */
export interface CapabilityManifest {
  generatedAt: string;
  /** True only if all required-ON flags are active and all required-OFF flags are inactive. */
  pass: boolean;
  failureCount: number;
  failures: FailureEntry[];
  entries: CapabilityManifestEntry[];
  providerHealth: ProviderHealthSummary;
  /**
   * Count of distinct environment variable names covered by REQUIRED_OFF_FLAGS.
   * Equals REQUIRED_OFF_FLAGS.length + aliasedPairCount because the entry named
   * "FORCE_V1_READ_FALLBACK / FORCE_V1_FALLBACK" covers two env var names via
   * a single compound resolver (see comment block above REQUIRED_OFF_FLAGS).
   * Machine-readable: allows monitoring tooling to verify all 13 env var names
   * without special-casing the aliased entry by index.
   */
  requiredOffEnvVarCount: number;
}

export interface FailureEntry {
  flag: string;
  category: "required_on" | "required_off";
  expectedState: boolean;
  actualState: boolean;
  reason: string;
}

interface FlagSpec {
  name: string;
  read: () => boolean;
}

const REQUIRED_ON_FLAGS: FlagSpec[] = [
  { name: "PUBLIC_RESPONSE_V2",                    read: () => featureFlags.publicResponseV2 },
  { name: "ADAPTIVE_ROUTING_V2",                   read: () => featureFlags.adaptiveRoutingV2 },
  { name: "TERMINAL_OUTCOME_V2",                   read: () => isTerminalOutcomeV2Enabled() },
  { name: "SYNTHESIS_NORMALIZATION_V1",             read: () => featureFlags.synthesisNormalizationV1 },
  { name: "DELIVERY_TIERS_V1",                     read: () => featureFlags.deliveryTiersV1 },
  { name: "FAILED_CHECKS_CONSEQUENCES_V1",          read: () => featureFlags.failedChecksConsequencesV1 },
  { name: "REAL_WORK_REEARN_V1",                   read: () => featureFlags.realWorkReearnV1 },
  { name: "MASTER_COHERENCE_V1",                   read: () => featureFlags.masterCoherenceV1 },
  { name: "PIPELINE_PRESERVE_V1",                  read: () => featureFlags.pipelinePreserveV1 },
  { name: "AUTHORITATIVE_SYNTHESIS_STATE_V1",       read: () => featureFlags.authoritativeSynthesisStateV1 },
  { name: "REALTIME_RETRIEVAL_V1",                 read: () => featureFlags.realtimeRetrievalV1 },
  { name: "CLAIM_VERIFICATION_V1",                 read: () => featureFlags.claimVerificationV1 },
  { name: "AUTHORITY_CLAIM_VERIFICATION_V2",        read: () => featureFlags.authorityClaimVerificationV2 },
  { name: "PRE_PUBLICATION_EVIDENCE_ALIGNMENT_V1",  read: () => featureFlags.prePublicationEvidenceAlignmentV1 },
  { name: "SEMANTIC_VERIFIER_USES_BYOK",           read: () => featureFlags.semanticVerifierUsesByok },
  { name: "R6_TIMING_FIX_ENABLED",                 read: () => featureFlags.r6TimingFixEnabled },
  { name: "ADVERSARIAL_FIREWALL_ENABLED",           read: () => featureFlags.adversarialFirewallEnabled },
  { name: "ADDITIVE_CAPABILITY_COMPOSITION_V1",     read: () => featureFlags.additiveCapabilityCompositionV1 },
  { name: "PAR_QUALITY_GATE_ENFORCEMENT_V2",        read: () => featureFlags.parQualityGateEnforcementV2 },
  { name: "PHASE_GATE_REACHABLE_DENOMINATOR_V1",    read: () => featureFlags.phaseGateReachableDenominatorV1 },
  { name: "EXECUTION_PLAN_BUDGET_FEASIBILITY_V1",   read: () => featureFlags.executionPlanBudgetFeasibilityV1 },
  { name: "CANONICAL_PUBLICATION_AUTHORITY_V1",     read: () => featureFlags.canonicalPublicationAuthorityV1 },
];

/**
 * FORCE_V1_READ_FALLBACK (canonical spec name, Task #1260) and FORCE_V1_FALLBACK
 * (short alias, Task #1257) share a single runtime resolver: `isForceV1FallbackEnabled()`.
 * That resolver applies spec-name-takes-precedence alias logic. We track them here as one
 * entry named with both names so the effective runtime state is always correct. Checking
 * the individual env vars directly would produce false failures when the alias rules are
 * active (e.g. FORCE_V1_READ_FALLBACK=0 + FORCE_V1_FALLBACK=1 → effective OFF, but raw
 * check on FORCE_V1_FALLBACK would report ACTIVE).
 */
const REQUIRED_OFF_FLAGS: FlagSpec[] = [
  { name: "FORCE_V1_READ_FALLBACK / FORCE_V1_FALLBACK", read: () => isForceV1FallbackEnabled() },
  { name: "PHASE_REUSE_DISABLED",           read: () => readRawBoolEnv("PHASE_REUSE_DISABLED") },
  { name: "BENCH_DISABLE_PHASE_REUSE",      read: () => readRawBoolEnv("BENCH_DISABLE_PHASE_REUSE") },
  { name: "BENCH_DISABLE_CACHING",          read: () => benchKillSwitches.cachingDisabled },
  { name: "BENCH_DISABLE_PARALLEL",         read: () => benchKillSwitches.parallelDisabled },
  { name: "BENCH_DISABLE_COALESCING",       read: () => benchKillSwitches.coalescingDisabled },
  { name: "BENCH_DISABLE_FAST_PATHS",       read: () => readRawBoolEnv("BENCH_DISABLE_FAST_PATHS") },
  { name: "BENCH_DISABLE_PACKING",          read: () => benchKillSwitches.packingDisabled },
  { name: "BENCH_DISABLE_DYNAMIC_TOKENS",   read: () => benchKillSwitches.dynamicTokensDisabled },
  { name: "BENCH_DISABLE_PER_PHASE_COGNITIVE", read: () => benchKillSwitches.perPhaseCognitiveDisabled },
  { name: "BENCH_DISABLE_RETRY_BACKOFF",    read: () => benchKillSwitches.retryBackoffDisabled },
  { name: "VALIDATOR_FASTPATHS_DISABLED",   read: () => readRawBoolEnv("VALIDATOR_FASTPATHS_DISABLED") },
];

const OPTIONAL_FLAGS: FlagSpec[] = [
  { name: "RUNTIME_ATTRIBUTION_ENABLED",    read: () => featureFlags.runtimeAttributionEnabled },
  { name: "DECISION_COMPRESSION_V1",        read: () => featureFlags.decisionCompressionV1 },
  { name: "REASONING_ESCALATION_ENABLED",   read: () => featureFlags.reasoningEscalationEnabled },
  { name: "SYNTHESIS_RECOVERY_PROACTIVE",   read: () => readRawBoolEnv("SYNTHESIS_RECOVERY_PROACTIVE") },
];

function buildProviderHealthSummary(probeInitiated: boolean): ProviderHealthSummary {
  const health = getProviderHealth();
  const providers: ProviderHealthSummary["providers"] = {};
  for (const [name, result] of Object.entries(health)) {
    providers[name] = {
      status: result.status,
      reachable: result.reachable,
      checkedAt: result.checkedAt,
    };
  }
  const atLeastOneReachable = Object.values(health).some(r => r.reachable);
  return { atLeastOneReachable, probeInitiated, providers };
}

export interface ValidateProductionReadinessOptions {
  /**
   * When true, schedules an immediate lightweight reachability probe against
   * all configured providers (fire-and-forget, non-blocking). The probe result
   * is NOT included in this manifest (it runs asynchronously) but will be
   * reflected in the health cache visible to subsequent admin endpoint calls.
   * Set to true only at server startup.
   */
  initiateHealthProbe?: boolean;
}

/**
 * Validate that all required feature flags are in the correct production state.
 *
 * Returns a `CapabilityManifest` which is self-contained: it includes
 * operational fields (`pass`, `failureCount`, `failures`) alongside the full
 * entry list and provider health snapshot. Pass `{ initiateHealthProbe: true }`
 * at server startup to schedule a non-blocking reachability probe.
 *
 * Required-ON flags: 22 flags that must be active in production.
 * Required-OFF flags: 12 flags (rollback/benchmark-disable switches) that must be inactive.
 * Optional flags: 4 flags whose state does not affect `pass`.
 */
export function validateProductionReadiness(
  opts: ValidateProductionReadinessOptions = {},
): CapabilityManifest {
  const probeInitiated = opts.initiateHealthProbe === true;
  if (probeInitiated) {
    // Non-blocking: probe runs asynchronously. Result appears in subsequent
    // getProviderHealth() calls and admin endpoint responses.
    scheduleStartupProviderHealthCheck(0);
  }

  const failures: FailureEntry[] = [];
  const entries: CapabilityManifestEntry[] = [];

  for (const flag of REQUIRED_ON_FLAGS) {
    let actualState: boolean;
    try {
      actualState = flag.read();
    } catch {
      actualState = false;
    }

    const pass = actualState === true;
    const classification: FlagClassification = pass ? "required_on_active" : "required_on_DISABLED";

    entries.push({
      flag: flag.name,
      requiredState: "on",
      actualState,
      classification,
      pass,
    });

    if (!pass) {
      failures.push({
        flag: flag.name,
        category: "required_on",
        expectedState: true,
        actualState,
        reason: `Flag ${flag.name} must be ON in production but is currently DISABLED. ` +
          `Set ${flag.name}=1 to activate, or remove an explicit falsy override.`,
      });
    }
  }

  for (const flag of REQUIRED_OFF_FLAGS) {
    let actualState: boolean;
    try {
      actualState = flag.read();
    } catch {
      actualState = false;
    }

    const pass = actualState === false;
    const classification: FlagClassification = pass ? "required_off_inactive" : "required_off_ACTIVE";

    entries.push({
      flag: flag.name,
      requiredState: "off",
      actualState,
      classification,
      pass,
    });

    if (!pass) {
      failures.push({
        flag: flag.name,
        category: "required_off",
        expectedState: false,
        actualState,
        reason: `Flag ${flag.name} is a rollback/benchmark-disable switch that must be OFF in production ` +
          `but is currently ACTIVE. Unset ${flag.name} or set it to 0 to deactivate.`,
      });
    }
  }

  for (const flag of OPTIONAL_FLAGS) {
    let actualState: boolean;
    try {
      actualState = flag.read();
    } catch {
      actualState = false;
    }

    const classification: FlagClassification = actualState ? "optional_active" : "optional_inactive";

    entries.push({
      flag: flag.name,
      requiredState: "optional",
      actualState,
      classification,
      pass: true,
    });
  }

  const providerHealth = buildProviderHealthSummary(probeInitiated);

  return {
    generatedAt: new Date().toISOString(),
    pass: failures.length === 0,
    failureCount: failures.length,
    failures,
    entries,
    providerHealth,
    requiredOffEnvVarCount: REQUIRED_OFF_FLAGS.reduce(
      (sum, f) => sum + 1 + (f.name.match(/\//g)?.length ?? 0),
      0,
    ),
  };
}
