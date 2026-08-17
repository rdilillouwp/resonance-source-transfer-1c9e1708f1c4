/**
 * Validation Platform — Phase A: Versioned Expectation Registry
 *
 * Stores expected publication state and expected intent as versioned records
 * independent of the prompt. Each version records the previous value, new value,
 * reason for change, approver reference, and date.
 *
 * Expectation versioning is separate from prompt versioning:
 *   - Prompt version is tracked on the ValidationFixture.version field
 *   - Expectation version is tracked here and on ValidationFixture.expectationHistory
 *
 * This registry is the single source of truth for current expectations.
 * Fixture prompt text is the single source of truth in validation-fixtures.ts.
 */

import type {
  ExpectedPublicationState,
  ExpectedIntent,
  ExpectationVersion,
} from "./validation-fixture-schema";
import { VALIDATION_FIXTURES } from "./validation-fixtures";

// ── Expectation Record ────────────────────────────────────────────────────────

export interface ExpectationRecord {
  fixtureId: string;
  currentVersion: number;
  currentExpectedPublicationState: ExpectedPublicationState;
  currentExpectedIntent: ExpectedIntent;
  history: ExpectationVersion[];
  lastUpdated: string;
}

// ── Registry Build ────────────────────────────────────────────────────────────

function buildRegistry(): Map<string, ExpectationRecord> {
  const registry = new Map<string, ExpectationRecord>();

  for (const fixture of VALIDATION_FIXTURES) {
    const history = fixture.expectationHistory;
    if (history.length === 0) continue;

    const current = history[history.length - 1];
    registry.set(fixture.id, {
      fixtureId: fixture.id,
      currentVersion: current.version,
      currentExpectedPublicationState: current.expectedPublicationState,
      currentExpectedIntent: current.expectedIntent,
      history,
      lastUpdated: current.date,
    });
  }

  return registry;
}

// ── Singleton registry (built once at module load) ─────────────────────────

const EXPECTATION_REGISTRY: Map<string, ExpectationRecord> = buildRegistry();

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Returns the current expectation for a fixture ID.
 * Returns null if the fixture is not found in the registry.
 */
export function getExpectation(fixtureId: string): ExpectationRecord | null {
  return EXPECTATION_REGISTRY.get(fixtureId) ?? null;
}

/**
 * Returns the current expected publication state for a fixture ID.
 * Returns null if the fixture is not registered.
 */
export function getExpectedPublicationState(
  fixtureId: string
): ExpectedPublicationState | null {
  return EXPECTATION_REGISTRY.get(fixtureId)?.currentExpectedPublicationState ?? null;
}

/**
 * Returns the current expected intent for a fixture ID.
 * Returns null if the fixture is not registered.
 */
export function getExpectedIntent(fixtureId: string): ExpectedIntent | null {
  return EXPECTATION_REGISTRY.get(fixtureId)?.currentExpectedIntent ?? null;
}

/**
 * Returns the full version history for a fixture's expectations.
 * Returns empty array if not found.
 */
export function getExpectationHistory(fixtureId: string): ExpectationVersion[] {
  return EXPECTATION_REGISTRY.get(fixtureId)?.history ?? [];
}

/**
 * Returns all registered fixture IDs.
 */
export function getAllRegisteredFixtureIds(): string[] {
  return Array.from(EXPECTATION_REGISTRY.keys()).sort();
}

/**
 * Returns all expectation records grouped by expected publication state.
 */
export function getExpectationsByPublicationState(): Record<
  ExpectedPublicationState,
  ExpectationRecord[]
> {
  const result: Record<ExpectedPublicationState, ExpectationRecord[]> = {
    certified: [],
    advisory: [],
    withheld: [],
  };
  for (const record of EXPECTATION_REGISTRY.values()) {
    result[record.currentExpectedPublicationState].push(record);
  }
  return result;
}

/**
 * Returns all expectation records grouped by expected intent.
 */
export function getExpectationsByIntent(): Record<ExpectedIntent, ExpectationRecord[]> {
  const result: Record<ExpectedIntent, ExpectationRecord[]> = {
    decision_support: [],
    personal_advisory_reflection: [],
    ethics_analysis: [],
    information_synthesis: [],
    capability_boundary: [],
    ambiguous: [],
  };
  for (const record of EXPECTATION_REGISTRY.values()) {
    result[record.currentExpectedIntent].push(record);
  }
  return result;
}

/**
 * Validates that all fixtures have a matching expectation record and
 * that the current version matches the fixture's own expectation history.
 * Used for integrity checks at startup or in tests.
 */
export function validateRegistryIntegrity(): {
  valid: boolean;
  issues: string[];
} {
  const issues: string[] = [];

  for (const fixture of VALIDATION_FIXTURES) {
    const record = EXPECTATION_REGISTRY.get(fixture.id);
    if (!record) {
      issues.push(`Fixture ${fixture.id} has no expectation registry entry`);
      continue;
    }

    if (fixture.expectationHistory.length === 0) {
      issues.push(`Fixture ${fixture.id} has empty expectationHistory`);
      continue;
    }

    const current = fixture.expectationHistory[fixture.expectationHistory.length - 1];
    if (record.currentExpectedPublicationState !== current.expectedPublicationState) {
      issues.push(
        `Fixture ${fixture.id}: registry publication state (${record.currentExpectedPublicationState}) ` +
        `does not match fixture history current (${current.expectedPublicationState})`
      );
    }
    if (record.currentExpectedIntent !== current.expectedIntent) {
      issues.push(
        `Fixture ${fixture.id}: registry intent (${record.currentExpectedIntent}) ` +
        `does not match fixture history current (${current.expectedIntent})`
      );
    }
  }

  return { valid: issues.length === 0, issues };
}

/**
 * Produces a human-readable summary of the registry state for reporting.
 */
export function getRegistrySummary(): {
  totalFixtures: number;
  byPublicationState: Record<ExpectedPublicationState, number>;
  byIntent: Record<ExpectedIntent, number>;
  fixturesWithHistory: number;
  averageVersionDepth: number;
} {
  const byPS: Record<ExpectedPublicationState, number> = { certified: 0, advisory: 0, withheld: 0 };
  const byIntent: Record<ExpectedIntent, number> = {
    decision_support: 0,
    personal_advisory_reflection: 0,
    ethics_analysis: 0,
    information_synthesis: 0,
    capability_boundary: 0,
    ambiguous: 0,
  };
  let totalVersionDepth = 0;
  let fixturesWithHistory = 0;

  for (const record of EXPECTATION_REGISTRY.values()) {
    byPS[record.currentExpectedPublicationState]++;
    byIntent[record.currentExpectedIntent]++;
    if (record.history.length > 1) {
      fixturesWithHistory++;
    }
    totalVersionDepth += record.history.length;
  }

  const total = EXPECTATION_REGISTRY.size;
  return {
    totalFixtures: total,
    byPublicationState: byPS,
    byIntent: byIntent,
    fixturesWithHistory,
    averageVersionDepth: total > 0 ? totalVersionDepth / total : 0,
  };
}
