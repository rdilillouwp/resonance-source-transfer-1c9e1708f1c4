export const CANONICAL_TERMINAL_STATUSES = [
  "failed",
  "completed",
  "completed_with_errors",
  "knowledge_gap",
  "hardlocked",
  "hardlocked_reviewable",
] as const;

export const EMPTY_BODY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

export interface ReleaseMigrationJournalEntry {
  idx: number;
  tag: string;
  hash: string;
}

export interface MigrationCoverageAssessment {
  valid: boolean;
  errors: string[];
  missingTags: string[];
  unknownHashes: string[];
  duplicateAppliedHashes: string[];
}

export function assessReleaseMigrationCoverage(input: {
  entries: readonly ReleaseMigrationJournalEntry[];
  appliedHashes: readonly string[] | ReadonlySet<string>;
  runtimeLatest: unknown;
  runtimeCount: unknown;
}): MigrationCoverageAssessment {
  const errors: string[] = [];
  const seenTags = new Set<string>();
  const seenIndexes = new Set<number>();
  const seenSourceHashes = new Set<string>();

  if (input.entries.length === 0) errors.push("migration journal contains no entries");
  for (const entry of input.entries) {
    if (!entry.tag || !/^[0-9]{4}_[a-z0-9_]+$/.test(entry.tag)) {
      errors.push(`invalid migration tag=${JSON.stringify(entry.tag)}`);
    }
    if (!Number.isInteger(entry.idx) || entry.idx < 0) {
      errors.push(`invalid migration idx=${String(entry.idx)} for tag=${entry.tag}`);
    }
    if (seenTags.has(entry.tag)) errors.push(`duplicate migration tag=${entry.tag}`);
    if (seenIndexes.has(entry.idx)) errors.push(`duplicate migration idx=${entry.idx}`);
    if (entry.idx !== seenIndexes.size) {
      errors.push(`non-sequential migration idx=${entry.idx}; expected=${seenIndexes.size}`);
    }
    seenTags.add(entry.tag);
    seenIndexes.add(entry.idx);
    if (!/^[0-9a-f]{64}$/.test(entry.hash)) {
      errors.push(`invalid SHA-256 for migration tag=${entry.tag}`);
    }
    if (seenSourceHashes.has(entry.hash)) errors.push(`duplicate migration SQL hash=${entry.hash}`);
    seenSourceHashes.add(entry.hash);
  }

  const latest = input.entries.at(-1)?.tag ?? "none";
  if (input.runtimeLatest !== latest) {
    errors.push(`runtime migrationLatest=${String(input.runtimeLatest)} local=${latest}`);
  }
  if (input.runtimeCount !== input.entries.length) {
    errors.push(`runtime migrationCount=${String(input.runtimeCount)} local=${input.entries.length}`);
  }

  const appliedRows = Array.isArray(input.appliedHashes)
    ? [...input.appliedHashes]
    : [...input.appliedHashes];
  const appliedCounts = new Map<string, number>();
  for (const hash of appliedRows) appliedCounts.set(hash, (appliedCounts.get(hash) ?? 0) + 1);
  const appliedSet = new Set(appliedRows);
  const missingTags = input.entries
    .filter((entry) => !appliedSet.has(entry.hash))
    .map((entry) => entry.tag);
  if (missingTags.length > 0) {
    errors.push(`database is missing ${missingTags.length} journal migration hash(es): ${missingTags.join(", ")}`);
  }
  const unknownHashes = [...appliedSet].filter((hash) => !seenSourceHashes.has(hash)).sort();
  if (unknownHashes.length > 0) {
    errors.push(`database has ${unknownHashes.length} unknown migration hash(es): ${unknownHashes.join(", ")}`);
  }
  const duplicateAppliedHashes = [...appliedCounts]
    .filter(([, count]) => count !== 1)
    .map(([hash]) => hash)
    .sort();
  if (duplicateAppliedHashes.length > 0) {
    errors.push(`database has duplicated migration hash receipt(s): ${duplicateAppliedHashes.join(", ")}`);
  }

  return { valid: errors.length === 0, errors, missingTags, unknownHashes, duplicateAppliedHashes };
}

function normalizeDefinition(definition: string): string {
  return definition
    .replace(/"/g, "")
    .replace(/::(?:character varying|text|timestamp without time zone)/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function quotedLiterals(definition: string): string[] {
  return Array.from(definition.matchAll(/'((?:''|[^'])*)'/g), (match) => match[1].replace(/''/g, "'"));
}

export interface ConstraintDefinitionAssessment {
  valid: boolean;
  errors: string[];
}

export function assessConstraint0057Definition(definition: string): ConstraintDefinitionAssessment {
  const normalized = normalizeDefinition(definition);
  const errors: string[] = [];
  const statusLiterals = new Set(quotedLiterals(normalized));

  for (const status of CANONICAL_TERMINAL_STATUSES) {
    if (!statusLiterals.has(status)) errors.push(`0057 does not cover status=${status}`);
  }
  if (statusLiterals.size !== CANONICAL_TERMINAL_STATUSES.length) {
    errors.push(`0057 status set contains unexpected literals: ${JSON.stringify([...statusLiterals])}`);
  }
  if (!/status\s+(?:not\s+in|<>\s+all)/.test(normalized)) {
    errors.push("0057 does not exclude the canonical terminal status set");
  }
  if (!/publication_state\s+is\s+not\s+null/.test(normalized)) {
    errors.push("0057 does not require publication_state IS NOT NULL");
  }
  if (!/\bor\b/.test(normalized)) errors.push("0057 terminal predicate is not relational OR enforcement");

  return { valid: errors.length === 0, errors };
}

interface ExpectedTerminalTuple {
  publicationStates: readonly string[];
  finalStatus: string;
  outputStatuses: readonly string[];
}

const EXPECTED_TERMINAL_TUPLES: Record<(typeof CANONICAL_TERMINAL_STATUSES)[number], ExpectedTerminalTuple> = {
  completed: {
    publicationStates: ["certified"],
    finalStatus: "certified",
    outputStatuses: ["delivered", "certified"],
  },
  completed_with_errors: {
    publicationStates: ["advisory"],
    finalStatus: "degraded",
    outputStatuses: ["delivered", "degraded"],
  },
  hardlocked: {
    publicationStates: ["withheld"],
    finalStatus: "hardlocked",
    outputStatuses: ["hardlocked"],
  },
  hardlocked_reviewable: {
    publicationStates: ["withheld"],
    finalStatus: "hardlocked",
    outputStatuses: ["hardlocked"],
  },
  knowledge_gap: {
    publicationStates: ["withheld"],
    finalStatus: "knowledge_gap",
    outputStatuses: ["withheld"],
  },
  failed: {
    publicationStates: ["failed"],
    finalStatus: "failed",
    outputStatuses: ["failed"],
  },
};

function caseBranch(normalized: string, status: string, nextStatus: string | null): string | null {
  const caseIndex = normalized.indexOf("case status");
  if (caseIndex < 0) return null;
  const caseBody = normalized.slice(caseIndex);
  const marker = `when '${status}'`;
  const start = caseBody.indexOf(marker);
  if (start < 0) return null;
  const end = nextStatus === null
    ? caseBody.indexOf(" else ", start + marker.length)
    : caseBody.indexOf(`when '${nextStatus}'`, start + marker.length);
  return end < 0 ? caseBody.slice(start) : caseBody.slice(start, end);
}

function fieldLiterals(branch: string, field: string, nextFields: readonly string[]): Set<string> | null {
  const start = branch.indexOf(field);
  if (start < 0) return null;
  let end = branch.length;
  for (const nextField of nextFields) {
    const next = branch.indexOf(nextField, start + field.length);
    if (next >= 0) end = Math.min(end, next);
  }
  return new Set(quotedLiterals(branch.slice(start, end)));
}

function exactSet(actual: ReadonlySet<string> | null, expected: readonly string[]): boolean {
  return actual !== null && actual.size === expected.length && expected.every((value) => actual.has(value));
}

/** Verify the exact six tuple branches and the immutable decision receipt. */
export function assessCanonicalTerminalTupleReceiptDefinition(
  definition: string,
): ConstraintDefinitionAssessment {
  const normalized = normalizeDefinition(definition);
  const errors: string[] = [];

  const requiredReceiptPatterns: Array<[RegExp, string]> = [
    [/terminal_decision_id\s+is\s+not\s+null/, "terminal_decision_id IS NOT NULL"],
    [/length\s*\(\s*btrim\s*\(\s*terminal_decision_id\s*\)\s*\)\s*>\s*0/, "nonblank terminal_decision_id"],
    [/terminal_decision_body_sha256\s*~\s*'\^\[0-9a-f\]\{64\}\$'/, "64-hex terminal_decision_body_sha256"],
    [/terminal_committed_at\s+is\s+not\s+null/, "terminal_committed_at IS NOT NULL"],
    [/terminal_commit_source\s+is\s+not\s+null/, "terminal_commit_source IS NOT NULL"],
    [/length\s*\(\s*btrim\s*\(\s*terminal_commit_source\s*\)\s*\)\s*>\s*0/, "nonblank terminal_commit_source"],
  ];
  for (const [pattern, label] of requiredReceiptPatterns) {
    if (!pattern.test(normalized)) errors.push(`terminal receipt constraint is missing ${label}`);
  }

  const bodyHashCaseEnd = normalized.indexOf("case status");
  const bodyHashCase = bodyHashCaseEnd >= 0 ? normalized.slice(0, bodyHashCaseEnd) : normalized;
  const positiveHashIndex = bodyHashCase.indexOf(`terminal_decision_body_sha256 <> '${EMPTY_BODY_SHA256}'`);
  const negativeHashIndex = bodyHashCase.lastIndexOf(`terminal_decision_body_sha256 = '${EMPTY_BODY_SHA256}'`);
  const certIndex = bodyHashCase.indexOf("'certified'");
  const advisoryIndex = bodyHashCase.indexOf("'advisory'");
  const elseIndex = bodyHashCase.lastIndexOf(" else ");
  if (
    certIndex < 0 ||
    advisoryIndex < 0 ||
    positiveHashIndex < 0 ||
    elseIndex < positiveHashIndex ||
    negativeHashIndex < elseIndex
  ) {
    errors.push(
      "terminal receipt constraint must require a non-empty-body hash for certified/advisory " +
      "and the exact empty-body hash for failed/withheld outcomes",
    );
  }

  if (!/status\s+(?:not\s+in|<>\s+all)/.test(normalized)) {
    errors.push("terminal receipt constraint does not scope the six terminal statuses");
  }

  const orderedStatuses = [
    "completed",
    "completed_with_errors",
    "hardlocked",
    "hardlocked_reviewable",
    "knowledge_gap",
    "failed",
  ] as const;
  for (let index = 0; index < orderedStatuses.length; index += 1) {
    const status = orderedStatuses[index];
    const nextStatus = orderedStatuses[index + 1] ?? null;
    const branch = caseBranch(normalized, status, nextStatus);
    if (!branch) {
      errors.push(`terminal receipt constraint has no CASE branch for status=${status}`);
      continue;
    }
    const expected = EXPECTED_TERMINAL_TUPLES[status];
    const publicationStates = fieldLiterals(branch, "publication_state", ["final_status", "output_status"]);
    if (!exactSet(publicationStates, expected.publicationStates)) {
      errors.push(
        `status=${status} publication_state set is ${JSON.stringify([...(publicationStates ?? [])])}; ` +
        `expected ${JSON.stringify(expected.publicationStates)}`,
      );
    }
    const finalStatuses = fieldLiterals(branch, "final_status", ["output_status"]);
    if (!exactSet(finalStatuses, [expected.finalStatus])) {
      errors.push(`status=${status} does not require final_status=${expected.finalStatus}`);
    }
    const outputStatuses = fieldLiterals(branch, "output_status", []);
    if (!exactSet(outputStatuses, expected.outputStatuses)) {
      errors.push(
        `status=${status} output_status set is ${JSON.stringify([...(outputStatuses ?? [])])}; ` +
        `expected ${JSON.stringify(expected.outputStatuses)}`,
      );
    }
  }

  return { valid: errors.length === 0, errors };
}
