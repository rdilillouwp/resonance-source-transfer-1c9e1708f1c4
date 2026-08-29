import { createHash } from "node:crypto";
import { COMPETITIVE_FIXTURES, FIXTURES_VERSION } from "./historical-fixtures";
import { NATURALISTIC_FIXTURES } from "../naturalistic-v1/fixtures";
import type { BenchmarkSectionId, UnifiedBenchmarkFixture } from "./types";

/**
 * Frozen historical comparison set. These are the exact seven questions used
 * by the current longitudinal comparison. Their IDs, order, and prompt bytes
 * are locked below so a benchmark change can never masquerade as product
 * improvement.
 */
export const HISTORICAL_FIXTURE_IDS = [
  "rel-01",
  "rel-02",
  "rel-03",
  "eth-02",
  "eth-03",
  "car-01",
  "car-02",
] as const;

export const HISTORICAL_FIXTURE_VERSION = `legacy-${FIXTURES_VERSION}-stable7`;
export const HISTORICAL_STABLE7_PROMPT_HASH = "74e09d60c02687e03a62cd83b2193d0a68b71eb4df9e2c94d4cde8a767bff29f";
export const REAL_LIFE_FIXTURE_VERSION = "naturalistic-v1";
export const REAL_LIFE_FIXTURE_SOURCE = "scripts/benchmarks/naturalistic-v1/fixtures.ts";

const historicalById = new Map(COMPETITIVE_FIXTURES.map((fixture) => [fixture.id, fixture]));

export const HISTORICAL_FIXTURES: readonly UnifiedBenchmarkFixture[] = HISTORICAL_FIXTURE_IDS.map((id) => {
  const fixture = historicalById.get(id);
  if (!fixture) throw new Error(`Historical fixture catalog is incomplete: missing ${id}`);
  return {
    id: fixture.id,
    historicalFixtureId: fixture.id,
    section: "historical" as const,
    category: fixture.domain,
    prompt: fixture.prompt,
    evaluatorContext: fixture.evaluator_context,
    sourceVersion: HISTORICAL_FIXTURE_VERSION,
    sourceReference: "scripts/benchmarks/competitive/fixtures.ts",
  };
});

const historicalPromptHash = createHash("sha256")
  .update(JSON.stringify(HISTORICAL_FIXTURES.map((fixture) => ({ id: fixture.id, prompt: fixture.prompt }))))
  .digest("hex");
if (historicalPromptHash !== HISTORICAL_STABLE7_PROMPT_HASH) {
  throw new Error(
    `Historical comparison questions changed. Expected ${HISTORICAL_STABLE7_PROMPT_HASH}, found ${historicalPromptHash}.`,
  );
}

function naturalisticEvaluatorContext(fixture: (typeof NATURALISTIC_FIXTURES)[number]): string {
  const contract = fixture.contract;
  return [
    `Evaluation contract for ${fixture.id} (${fixture.title}).`,
    "Objective facts:",
    ...contract.objectiveFacts.map((item) => `- ${item}`),
    "Required discoveries:",
    ...contract.requiredDiscoveries.map((item) => `- ${item.statement}`),
    "Forbidden collapses:",
    ...contract.forbiddenCollapses.map((item) => `- ${item.statement}`),
    "Failure conditions:",
    ...contract.failureConditions.map((item) => `- ${item}`),
    "Judge instructions:",
    ...contract.judgeInstructions.map((item) => `- ${item}`),
  ].join("\n");
}

/**
 * The newest committed approved 25-question real-life set. The prompt bodies
 * remain single-sourced in naturalistic-v1; this adapter changes no wording.
 */
export const REAL_LIFE_FIXTURES: readonly UnifiedBenchmarkFixture[] = NATURALISTIC_FIXTURES.map((fixture) => ({
  id: fixture.id,
  section: "real_life" as const,
  category: fixture.track,
  prompt: fixture.prompt,
  evaluatorContext: naturalisticEvaluatorContext(fixture),
  sourceVersion: REAL_LIFE_FIXTURE_VERSION,
  sourceReference: REAL_LIFE_FIXTURE_SOURCE,
}));

if (REAL_LIFE_FIXTURES.length !== 25) {
  throw new Error(`Expected 25 approved real-life fixtures, found ${REAL_LIFE_FIXTURES.length}`);
}

export const ALL_UNIFIED_FIXTURES: readonly UnifiedBenchmarkFixture[] = [
  ...HISTORICAL_FIXTURES,
  ...REAL_LIFE_FIXTURES,
];

export function selectFixtures(options: {
  sections: BenchmarkSectionId[];
  fixtureIds: string[] | null;
  limit: number | null;
}): UnifiedBenchmarkFixture[] {
  const sectionSet = new Set<BenchmarkSectionId>(options.sections);
  const fixtureSet = options.fixtureIds ? new Set(options.fixtureIds) : null;
  let selected = ALL_UNIFIED_FIXTURES.filter(
    (fixture) => sectionSet.has(fixture.section) && (!fixtureSet || fixtureSet.has(fixture.id)),
  );
  if (options.limit !== null) selected = selected.slice(0, options.limit);
  if (selected.length === 0) {
    throw new Error("No fixtures selected. Check --sections, --fixture, and --limit.");
  }
  return selected;
}

export function hashFixtureCatalog(fixtures: readonly UnifiedBenchmarkFixture[]): string {
  const canonical = fixtures.map((fixture) => ({
    id: fixture.id,
    section: fixture.section,
    category: fixture.category,
    prompt: fixture.prompt,
    evaluatorContext: fixture.evaluatorContext ?? null,
    sourceVersion: fixture.sourceVersion,
    sourceReference: fixture.sourceReference ?? null,
    expectedRouteFamily: fixture.expectedRouteFamily ?? null,
  }));
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
