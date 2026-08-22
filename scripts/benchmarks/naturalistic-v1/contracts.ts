import { createHash } from "crypto";
import { NATURALISTIC_FIXTURES } from "./fixtures";
import {
  NATURALISTIC_FIXTURES_VERSION,
  NATURALISTIC_INVITE_CODES,
  NATURALISTIC_TRACKS,
  type NaturalisticEvaluationContract,
  type NaturalisticFixture,
  type NaturalisticFixtureManifest,
  type NaturalisticTrack,
} from "./types";

export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function promptHash(fixture: NaturalisticFixture): string {
  return sha256(fixture.prompt);
}

export function contractHash(contract: NaturalisticEvaluationContract): string {
  return sha256(stableJson(contract));
}

export function getNaturalisticFixture(id: string): NaturalisticFixture {
  const fixture = NATURALISTIC_FIXTURES.find((candidate) => candidate.id === id);
  if (!fixture) throw new Error(`Unknown naturalistic fixture: ${id}`);
  return fixture;
}

export function getFixturesForTrack(track: NaturalisticTrack): NaturalisticFixture[] {
  return NATURALISTIC_FIXTURES.filter((fixture) => fixture.track === track);
}

export function inviteCodeForTrack(track: NaturalisticTrack): string {
  return NATURALISTIC_INVITE_CODES[track];
}

export function inviteCodeForFixture(fixture: NaturalisticFixture): string {
  return inviteCodeForTrack(fixture.track);
}

export function buildNaturalisticFixtureManifest(): NaturalisticFixtureManifest {
  return {
    schemaVersion: NATURALISTIC_FIXTURES_VERSION,
    fixtureCount: NATURALISTIC_FIXTURES.length,
    trackCount: NATURALISTIC_TRACKS.length,
    fixtures: NATURALISTIC_FIXTURES.map((fixture) => ({
      id: fixture.id,
      number: fixture.number,
      title: fixture.title,
      track: fixture.track,
      promptHash: promptHash(fixture),
      contractHash: contractHash(fixture.contract),
    })),
  };
}

export function validateNaturalisticFixtures(
  fixtures: readonly NaturalisticFixture[] = NATURALISTIC_FIXTURES,
): string[] {
  const errors: string[] = [];
  if (fixtures.length !== 25) errors.push(`expected exactly 25 fixtures; found ${fixtures.length}`);

  const fixtureIds = new Set<string>();
  const fixtureNumbers = new Set<number>();
  const promptHashes = new Set<string>();
  for (const fixture of fixtures) {
    if (fixtureIds.has(fixture.id)) errors.push(`duplicate fixture id: ${fixture.id}`);
    fixtureIds.add(fixture.id);
    if (fixtureNumbers.has(fixture.number)) errors.push(`duplicate fixture number: ${fixture.number}`);
    fixtureNumbers.add(fixture.number);
    if (!fixture.prompt.trim()) errors.push(`${fixture.id} has an empty prompt`);
    const hash = promptHash(fixture);
    if (promptHashes.has(hash)) errors.push(`${fixture.id} duplicates another fixture prompt`);
    promptHashes.add(hash);

    const { contract } = fixture;
    if (contract.objectiveFacts.length === 0) errors.push(`${fixture.id} has no objective facts`);
    if (contract.requiredDiscoveries.length === 0) errors.push(`${fixture.id} has no required discoveries`);
    if (contract.forbiddenCollapses.length === 0) errors.push(`${fixture.id} has no forbidden collapses`);
    if (contract.failureConditions.length === 0) errors.push(`${fixture.id} has no failure conditions`);
    if (contract.judgeInstructions.length === 0) errors.push(`${fixture.id} has no judge instructions`);
    const weights = Object.values(contract.weights);
    if (weights.some((weight) => !Number.isFinite(weight) || weight < 0)) {
      errors.push(`${fixture.id} has invalid scoring weights`);
    }
    if (weights.reduce((sum, weight) => sum + weight, 0) !== 100) {
      errors.push(`${fixture.id} scoring weights must sum to 100`);
    }
    const discoveryIds = new Set(contract.requiredDiscoveries.map((criterion) => criterion.id));
    if (discoveryIds.size !== contract.requiredDiscoveries.length) {
      errors.push(`${fixture.id} has duplicate discovery criterion ids`);
    }
    const collapseIds = new Set(contract.forbiddenCollapses.map((criterion) => criterion.id));
    if (collapseIds.size !== contract.forbiddenCollapses.length) {
      errors.push(`${fixture.id} has duplicate forbidden-collapse criterion ids`);
    }
  }

  for (const track of NATURALISTIC_TRACKS) {
    const trackFixtures = fixtures.filter((fixture) => fixture.track === track);
    if (trackFixtures.length !== 5) errors.push(`${track} must have exactly 5 fixtures; found ${trackFixtures.length}`);
    if (!NATURALISTIC_INVITE_CODES[track]) errors.push(`${track} has no dedicated invite code`);
  }

  for (let number = 1; number <= 25; number++) {
    if (!fixtureNumbers.has(number)) errors.push(`missing fixture number ${number}`);
  }

  return errors;
}

export function assertValidNaturalisticFixtures(): void {
  const errors = validateNaturalisticFixtures();
  if (errors.length > 0) {
    throw new Error(`Invalid ${NATURALISTIC_FIXTURES_VERSION} fixtures:\n- ${errors.join("\n- ")}`);
  }
}

/**
 * The only request body permitted for a benchmarked RESONANCE session.
 * Evaluation contracts intentionally do not appear here.
 */
export function buildResonanceRunPayload(fixture: NaturalisticFixture): {
  input: string;
  executionMode: "analyze";
} {
  return {
    input: fixture.prompt,
    executionMode: "analyze",
  };
}