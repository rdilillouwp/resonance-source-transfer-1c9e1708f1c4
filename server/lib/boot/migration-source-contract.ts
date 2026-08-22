import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export interface MigrationSourceEntry {
  idx: number;
  when: number;
  tag: string;
  hash: string;
}

export interface MigrationSourceContract {
  entries: MigrationSourceEntry[];
  hashes: Set<string>;
}

interface Journal {
  version: string;
  dialect: string;
  entries: Array<{
    idx: number;
    version: string;
    when: number;
    tag: string;
    breakpoints: boolean;
  }>;
}

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

/**
 * Parse the checked-in migration journal and prove it exactly names the SQL
 * files on disk.  A malformed/missing/duplicate source contract is a release
 * blocker, never a reason to skip verification.
 */
export function loadMigrationSourceContract(migrationsFolder: string): MigrationSourceContract {
  const journalPath = path.join(migrationsFolder, "meta", "_journal.json");
  const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as Journal;
  if (journal.dialect !== "postgresql" || !Array.isArray(journal.entries) || journal.entries.length === 0) {
    throw new Error("Migration journal is missing, empty, or not PostgreSQL");
  }

  const sqlTags = fs.readdirSync(migrationsFolder)
    .filter((name) => name.endsWith(".sql"))
    .map((name) => name.slice(0, -4))
    .sort();
  const journalTags = journal.entries.map((entry) => entry.tag).sort();
  if (JSON.stringify(sqlTags) !== JSON.stringify(journalTags)) {
    const journalSet = new Set(journalTags);
    const sqlSet = new Set(sqlTags);
    const unjournaled = sqlTags.filter((tag) => !journalSet.has(tag));
    const missingSql = journalTags.filter((tag) => !sqlSet.has(tag));
    throw new Error(
      `Migration source set mismatch: unjournaled=[${unjournaled.join(",")}], missing_sql=[${missingSql.join(",")}].`,
    );
  }

  const seenIdx = new Set<number>();
  const seenTags = new Set<string>();
  const hashes = new Set<string>();
  const entries = journal.entries.map((entry, position): MigrationSourceEntry => {
    if (!Number.isInteger(entry.idx) || entry.idx !== position || seenIdx.has(entry.idx)) {
      throw new Error(`Migration journal idx is not unique/sequential at ${entry.tag}`);
    }
    if (!entry.tag || seenTags.has(entry.tag)) {
      throw new Error(`Migration journal tag is empty/duplicated at idx ${entry.idx}`);
    }
    if (!Number.isFinite(entry.when)) {
      throw new Error(`Migration journal timestamp is invalid at ${entry.tag}`);
    }
    seenIdx.add(entry.idx);
    seenTags.add(entry.tag);

    const sql = fs.readFileSync(path.join(migrationsFolder, `${entry.tag}.sql`), "utf8");
    const hash = sha256(sql);
    if (hashes.has(hash)) {
      throw new Error(`Migration SQL hash is duplicated at ${entry.tag}`);
    }
    hashes.add(hash);
    return { idx: entry.idx, when: entry.when, tag: entry.tag, hash };
  });

  return { entries, hashes };
}

export interface MigrationCoverageAssessment {
  ok: boolean;
  missingHashes: string[];
  unknownHashes: string[];
  duplicateDatabaseHashes: string[];
}

/** Exact source/DB receipt parity. Counts alone are deliberately insufficient. */
export function assessMigrationCoverage(
  sourceHashes: ReadonlySet<string>,
  databaseHashes: readonly string[],
): MigrationCoverageAssessment {
  const counts = new Map<string, number>();
  for (const hash of databaseHashes) counts.set(hash, (counts.get(hash) ?? 0) + 1);
  const dbHashSet = new Set(databaseHashes);
  const missingHashes = [...sourceHashes].filter((hash) => !dbHashSet.has(hash)).sort();
  const unknownHashes = [...dbHashSet].filter((hash) => !sourceHashes.has(hash)).sort();
  const duplicateDatabaseHashes = [...counts]
    .filter(([, count]) => count !== 1)
    .map(([hash]) => hash)
    .sort();
  return {
    ok: missingHashes.length === 0 && unknownHashes.length === 0 && duplicateDatabaseHashes.length === 0,
    missingHashes,
    unknownHashes,
    duplicateDatabaseHashes,
  };
}

/**
 * Replit's publish flow applies the development-to-production schema diff before
 * the application container starts. A production receipt ledger can therefore
 * legitimately be behind the checked-in source during the build phase.
 *
 * Unknown or duplicate receipts are still unsafe: they prove the ledger has
 * drifted independently of the source contract and must block publishing.
 */
export function isPrePublishMigrationCoverageSafe(
  assessment: MigrationCoverageAssessment,
): boolean {
  return assessment.unknownHashes.length === 0
    && assessment.duplicateDatabaseHashes.length === 0;
}
