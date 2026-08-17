// ═══════════════════════════════════════════════════════════════════════════
// ADES VERSION CONSTANTS
// Task #591 — Decision-Space Enforcement Hardening
//
// Single source of truth for all ADES versioning used in cache keys,
// audit logs, and hard-fail payloads. Bumping any version automatically
// invalidates prior cache entries without requiring destructive cleanup.
// ═══════════════════════════════════════════════════════════════════════════

export const DECISION_SPACE_VERSION = "1.0.0";
export const NORMALIZATION_VERSION = "1.0.0";
export const C3_VALIDATION_VERSION = "1.0.0";
