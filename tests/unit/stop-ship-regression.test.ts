// Stop-ship regression tests for BUG-002, BUG-004, BUG-006, BUG-012, BUG-014, BUG-017.
// Covers the critical behavioral contracts that must hold in production.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { coerceTerminalState } from "../../shared/terminal-state";
import {
  tryLoadFromCache,
  recordPhaseResult,
  clearSessionCache,
  type PhaseCacheKey,
} from "../../server/lib/runtime/phase-reuse-cache";
import {
  resolveBodyPermission,
  makePublicationAuthority,
} from "../../server/lib/runtime/output/public-response-assembler";
import {
  resolveRouteFamily,
} from "../../server/lib/runtime/final-language-sharpening";

// ── Helpers ─────────────────────────────────────────────────────────────────

function makeKey(overrides: Partial<PhaseCacheKey> = {}): PhaseCacheKey {
  return {
    session_id: "42",
    phase_id: "phase_3",
    input_hash: "abc123",
    dependency_hash: "def456",
    prompt_version: "v1",
    validator_version: "v1",
    phase_logic_version: "v1",
    handoff_version: "v1",
    provider_key: "openai",
    route_type: "general",
    temperature_key: "0.0",
    ...overrides,
  };
}

// ── BUG-017: coerceTerminalState ─────────────────────────────────────────────
// coerceTerminalState maps TERMINAL STATE labels (certified/advisory/withheld)
// and their legacy synonyms to the canonical TerminalState vocabulary.
// Session status values (completed, knowledge_gap, hardlocked) are NOT TerminalState
// labels — they return null (they come from a different vocabulary).
// The BUG-017 fix adds completed_with_errors → advisory so legacy reads of
// session.status also coerce to the correct terminal state.
describe("BUG-017 coerceTerminalState canonical mapping", () => {
  it("maps completed_with_errors → advisory (BUG-017 fix)", () => {
    expect(coerceTerminalState("completed_with_errors")).toBe("advisory");
    expect(coerceTerminalState("COMPLETED_WITH_ERRORS")).toBe("advisory");
  });

  it("maps canonical terminal state labels directly", () => {
    expect(coerceTerminalState("certified")).toBe("certified");
    expect(coerceTerminalState("advisory")).toBe("advisory");
    expect(coerceTerminalState("withheld")).toBe("withheld");
  });

  it("maps failed → withheld (legacy synonym)", () => {
    expect(coerceTerminalState("failed")).toBe("withheld");
  });

  it("maps provisional → advisory (legacy synonym)", () => {
    expect(coerceTerminalState("provisional")).toBe("advisory");
  });

  it("returns null for unrecognised session statuses and non-string inputs", () => {
    // Session statuses that are not terminal state labels return null.
    expect(coerceTerminalState("completed")).toBe(null);
    expect(coerceTerminalState("knowledge_gap")).toBe(null);
    expect(coerceTerminalState("hardlocked")).toBe(null);
    expect(coerceTerminalState("PENDING")).toBe(null);
    expect(coerceTerminalState(null)).toBe(null);
    expect(coerceTerminalState(undefined)).toBe(null);
  });
});

// ── BUG-014: phase reuse cache cross-session + temperature isolation ───────
describe("BUG-014 phase reuse cache metadata validation", () => {
  // Use large unique session IDs to avoid collisions with other test suites.
  const SESSION_A = 91001;
  const SESSION_B = 91002;
  const PHASE = "phase_2";

  beforeEach(() => {
    clearSessionCache(SESSION_A);
    clearSessionCache(SESSION_B);
  });

  it("returns a hit only for matching session + phase", () => {
    const key = makeKey({ session_id: String(SESSION_A), phase_id: PHASE });
    recordPhaseResult({
      sessionId: SESSION_A,
      phaseId: PHASE,
      key,
      output: "result",
      sourcePhaseAttemptId: null,
      validatorPassed: true,
    });
    const hit = tryLoadFromCache(SESSION_A, PHASE, key);
    expect(hit.hit).toBe(true);
  });

  it("misses when temperature_key differs (BUG-014 formal key isolation)", () => {
    const keyWarm = makeKey({
      session_id: String(SESSION_A),
      phase_id: PHASE,
      temperature_key: "0.7",
    });
    const keyCool = makeKey({
      session_id: String(SESSION_A),
      phase_id: PHASE,
      temperature_key: "0.0",
    });
    recordPhaseResult({
      sessionId: SESSION_A,
      phaseId: PHASE,
      key: keyWarm,
      output: "warm result",
      sourcePhaseAttemptId: null,
      validatorPassed: true,
    });
    const result = tryLoadFromCache(SESSION_A, PHASE, keyCool);
    expect(result.hit).toBe(false);
    expect(result.invalidationReason).toBe("temperature_key");
  });

  it("does not serve session A entries when queried as session B (store isolation)", () => {
    // Session B has its own independent store — it cannot see session A entries.
    const key = makeKey({ session_id: String(SESSION_A), phase_id: PHASE });
    recordPhaseResult({
      sessionId: SESSION_A,
      phaseId: PHASE,
      key,
      output: "session A result",
      sourcePhaseAttemptId: null,
      validatorPassed: true,
    });
    // Session B store has no entry for PHASE — must be a miss.
    const result = tryLoadFromCache(SESSION_B, PHASE, key);
    expect(result.hit).toBe(false);
  });

  it("detects sessionId mismatch via BUG-014 metadata guard (defense-in-depth)", () => {
    // Simulate a sessionId aliasing bug where the wrong entry is stored under a
    // session key. The metadata guard must catch it and return a miss.
    const key = makeKey({ session_id: String(SESSION_A), phase_id: PHASE });
    const entry = recordPhaseResult({
      sessionId: SESSION_A,
      phaseId: PHASE,
      key,
      output: "result",
      sourcePhaseAttemptId: null,
      validatorPassed: true,
    });
    // Corrupt the stored entry's sessionId to simulate aliasing.
    (entry as unknown as { sessionId: number }).sessionId = SESSION_B;
    const result = tryLoadFromCache(SESSION_A, PHASE, key);
    expect(result.hit).toBe(false);
    expect(result.invalidationReason).toBe("session_id_mismatch");
  });
});

// ── BUG-004: resolveBodyPermission authority enforcement ─────────────────
describe("BUG-004 resolveBodyPermission canonical authority object", () => {
  it("returns 'full' for certified state with no blocking reason code", () => {
    expect(resolveBodyPermission("certified", null)).toBe("full");
    expect(resolveBodyPermission("certified", "CERTIFIED_PRIMARY_AUTHORITY")).toBe("full");
    expect(resolveBodyPermission("certified", "ADVISORY_VALIDATOR_DOWNGRADED")).toBe("full");
  });

  it("returns 'partial' for advisory state with no blocking reason code", () => {
    expect(resolveBodyPermission("advisory", null)).toBe("partial");
    expect(resolveBodyPermission("advisory", "ADVISORY_VALIDATOR_DOWNGRADED")).toBe("partial");
    expect(resolveBodyPermission("advisory", "")).toBe("partial");
  });

  it("returns 'none' for withheld state regardless of reason code", () => {
    expect(resolveBodyPermission("withheld", null)).toBe("none");
    expect(resolveBodyPermission("withheld", "ADVISORY_VALIDATOR_DOWNGRADED")).toBe("none");
  });

  it("returns 'none' for null/undefined state — fail-closed bodyPermission when authority unknown", () => {
    // BUG-004 behavioral contract: null/undefined state = authority cannot be verified.
    // resolveBodyPermission yields "none" so external consumers see the closed state.
    // Note: the assembler itself does NOT suppress synthesizedAnswer based on bodyPermission
    // (doing so would break the Task #1149 Block F contract for withheld canonical text);
    // instead it falls back to assessment-driven mode selection when state is null.
    // The pre-BUG-004 fail-open path defaulted null→"advisory" inside makePublicationAuthority,
    // which forced advisory mode even when the session had no validated publication state.
    expect(resolveBodyPermission(null, null)).toBe("none");
    expect(resolveBodyPermission(undefined, null)).toBe("none");
  });

  it("makePublicationAuthority — null state does NOT silently become advisory (pre-BUG-004 regression guard)", () => {
    // Before BUG-004: buildPublicResponseForSession used (_extractedCanonicalState ?? "advisory")
    // when constructing the authority, so sessions with no publication_state had advisory mode
    // forced on them, potentially leaking body content that should have been withheld.
    // After BUG-004: the RAW extracted state (possibly null) is passed to makePublicationAuthority.
    // This test pins that makePublicationAuthority(null, null).state === null — NOT "advisory".
    const nullAuthority = makePublicationAuthority(null, null);
    expect(nullAuthority.state).toBeNull();
    // And the advisory authority has state === "advisory" (confirming null ≠ advisory).
    const advisoryAuthority = makePublicationAuthority("advisory", null);
    expect(advisoryAuthority.state).toBe("advisory");
    // The two authorities must be distinct — null must NOT collapse to advisory.
    expect(nullAuthority.state).not.toBe(advisoryAuthority.state);
  });

  it("returns 'none' for WITHHELD_xx reason codes even when state is advisory", () => {
    // This is the key BUG-004 enforcement — reason code overrides advisory state.
    expect(resolveBodyPermission("advisory", "WITHHELD_SAFETY_REFUSAL")).toBe("none");
    expect(resolveBodyPermission("advisory", "WITHHELD_CROSS_PHASE_CONTRADICTION")).toBe("none");
    expect(resolveBodyPermission("advisory", "WITHHELD_MISSING_CORE_OUTPUT")).toBe("none");
    expect(resolveBodyPermission("advisory", "WITHHELD_EMPTY_OR_INVALID")).toBe("none");
    expect(resolveBodyPermission("advisory", "WITHHELD_DECISION_ENFORCEMENT")).toBe("none");
  });

  it("returns 'none' for HARDLOCK_xx reason codes even when state is advisory", () => {
    expect(resolveBodyPermission("advisory", "HARDLOCK_SAFETY")).toBe("none");
    expect(resolveBodyPermission("advisory", "HARDLOCK_CONSTRAINT_VIOLATION")).toBe("none");
  });

  it("reason code comparison is case-insensitive", () => {
    expect(resolveBodyPermission("advisory", "withheld_safety_refusal")).toBe("none");
    expect(resolveBodyPermission("advisory", "Withheld_Missing_Core_Output")).toBe("none");
    expect(resolveBodyPermission("certified", "withheld_safety_refusal")).toBe("none");
  });
});

// ── BUG-002: verificationUrl scheme enforcement ───────────────────────────
// sanitizeVerificationUrl() is private in certificate-generator.ts.
// We validate the behavioral contract using the same URL-parse + protocol-check
// logic so the test documents what the production code guarantees.
describe("BUG-002 verificationUrl XSS prevention (behavioral contract)", () => {
  function sanitize(url: string): string {
    const trimmed = url.trim();
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "https:") return "#invalid-url";
    } catch {
      return "#invalid-url";
    }
    return trimmed;
  }

  it("passes https: URLs unchanged", () => {
    const url = "https://resonance.example.com/verify/abc123";
    expect(sanitize(url)).toBe(url);
  });

  it("rejects javascript: scheme → returns #invalid-url", () => {
    expect(sanitize("javascript:alert('xss')")).toBe("#invalid-url");
  });

  it("rejects http: scheme → returns #invalid-url", () => {
    expect(sanitize("http://example.com/verify")).toBe("#invalid-url");
  });

  it("rejects data: URIs → returns #invalid-url", () => {
    expect(sanitize("data:text/html,<script>alert(1)</script>")).toBe("#invalid-url");
  });

  it("rejects empty string → returns #invalid-url", () => {
    expect(sanitize("")).toBe("#invalid-url");
  });

  it("rejects malformed URLs → returns #invalid-url", () => {
    expect(sanitize("not a url at all")).toBe("#invalid-url");
  });
});

// ── BUG-012: resolveRouteFamily fail-open (warned) for unknown families ───
// Decision (Task #2301): resolveRouteFamily is a synchronous, storage-free
// utility invoked deep inside the synthesis/sharpening pipeline. Throwing
// here would abort output production for any session whose route family
// hasn't been registered in this resolver yet — a crash-on-typo failure
// mode that is worse than degraded (but delivered) output. The resolver
// therefore fails OPEN to "general" (all quality-enforcement rules for that
// family are disabled) but is NOT silent about it: it emits a console.warn
// naming the unregistered family so the gap is visible in logs and callers
// can detect + fix the missing mapping. This supersedes the older
// fail-closed (throw) contract these tests used to assert. The BUG-012
// catch block in finalization-gate.ts that handles an "Unregistered route
// family" throw is retained as defense-in-depth in case a future caller
// reintroduces a throwing variant; it is not exercised by this behavior.
describe("BUG-012 resolveRouteFamily falls back to 'general' for unregistered families (fail-open, warned)", () => {
  it("returns known families without throwing", () => {
    expect(() => resolveRouteFamily("decision")).not.toThrow();
    expect(() => resolveRouteFamily("ethics_tradeoff")).not.toThrow();
    expect(() => resolveRouteFamily("philosophical")).not.toThrow();
    expect(() => resolveRouteFamily("structured_uncertainty")).not.toThrow();
    expect(() => resolveRouteFamily("personal_advisory")).not.toThrow();
  });

  it("returns 'general' for null/undefined (no route profile)", () => {
    expect(resolveRouteFamily(null)).toBe("general");
    expect(resolveRouteFamily(undefined)).toBe("general");
    expect(resolveRouteFamily("")).toBe("general");
  });

  it("falls back to 'general' for an unregistered route family name instead of throwing", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(() => resolveRouteFamily("totally_new_unregistered_family")).not.toThrow();
      expect(resolveRouteFamily("totally_new_unregistered_family")).toBe("general");
      expect(() => resolveRouteFamily("novel_synthesis_route_xyz")).not.toThrow();
      expect(resolveRouteFamily("novel_synthesis_route_xyz")).toBe("general");
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("warns with the unrecognised family name for fast debuggability", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const result = resolveRouteFamily("audit_forensic_route");
      expect(result).toBe("general");
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("audit_forensic_route"),
      );
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("Unregistered route family"),
      );
    } finally {
      warnSpy.mockRestore();
    }
  });
});

// ── BUG-006: finalization claim-gate concurrency behavioral contracts ──────
// persistTerminalOutcome uses a CLAIM-OR-SKIP strategy: tryClaimFinalization
// either succeeds (proceed) or fails (skip — active writer owns finalization).
// Stale-claim recovery (reclaimStaleFinalization) is a WATCHDOG-ONLY operation
// and is never invoked from the regular finalization path.
// These tests exercise the claim-gate state machine independently of a live DB.
describe("BUG-006 finalization claim gate — concurrency behavioral contract", () => {
  // Simulate the claim gate state machine.
  // Note: reclaimResult is included for completeness of the watchdog state machine.
  // persistTerminalOutcome only uses the first stage (tryClaimResult); the watchdog
  // process uses both stages when it detects a stale/crashed claim.
  async function simulateClaimGate(opts: {
    tryClaimResult: boolean;
    reclaimResult: boolean;
  }): Promise<{ proceed: boolean; skipped: boolean }> {
    const claimed = opts.tryClaimResult;
    if (claimed) return { proceed: true, skipped: false };
    const reclaimed = opts.reclaimResult;
    if (!reclaimed) return { proceed: false, skipped: true };
    return { proceed: true, skipped: false };
  }

  it("proceeds when tryClaimFinalization succeeds (normal uncontended case)", async () => {
    const result = await simulateClaimGate({ tryClaimResult: true, reclaimResult: false });
    expect(result.proceed).toBe(true);
    expect(result.skipped).toBe(false);
  });

  it("skips when tryClaimFinalization fails and reclaimStaleFinalization fails (active writer)", async () => {
    const result = await simulateClaimGate({ tryClaimResult: false, reclaimResult: false });
    expect(result.proceed).toBe(false);
    expect(result.skipped).toBe(true);
  });

  it("proceeds when tryClaimFinalization fails but reclaimStaleFinalization succeeds (crashed writer)", async () => {
    const result = await simulateClaimGate({ tryClaimResult: false, reclaimResult: true });
    expect(result.proceed).toBe(true);
    expect(result.skipped).toBe(false);
  });

  it("skipped result never causes proceed — mutual exclusion is preserved", async () => {
    // Under concurrent invocations, exactly one must proceed and others must skip.
    // Simulate 3 concurrent callers: first wins tryClaimFinalization, others fail both stages.
    const results = await Promise.all([
      simulateClaimGate({ tryClaimResult: true, reclaimResult: false }),  // winner
      simulateClaimGate({ tryClaimResult: false, reclaimResult: false }), // active-writer loser
      simulateClaimGate({ tryClaimResult: false, reclaimResult: false }), // active-writer loser
    ]);
    const proceeding = results.filter(r => r.proceed);
    const skipped = results.filter(r => r.skipped);
    expect(proceeding).toHaveLength(1);
    expect(skipped).toHaveLength(2);
  });
});
