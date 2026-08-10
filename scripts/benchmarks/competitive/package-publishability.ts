/**
 * Pure publishability computation for the official control benchmark packager.
 *
 * Extracted into its own module so it can be unit-tested independently of
 * package-control-run.ts, which has module-level process.exit side effects
 * (requireArg CLI parsing).
 */

import { isPlaceholderProvenance } from "./run-artifact";

export interface ComputePackagePublishabilityOpts {
  /** Prior manifest publishability set by orchestrator stages (e.g. H4 veto). */
  priorPublishable: boolean | undefined;
  priorReason: string;
  auditPassed: boolean;
  sourceTreeClean: boolean;
  sourceFilesChangedDuringRun: string[];
  headSha: string;
}

export interface PackagePublishabilityResult {
  publishable: boolean;
  publishabilityReason: string;
}

/**
 * Compute the final publishability for a packaged run.
 *
 * A prior veto from the orchestrator (priorPublishable === false) is
 * irreversible: packaging never upgrades a run that was already marked
 * non-publishable, regardless of whether audit/source checks pass.
 *
 * This function is pure and exported so it can be unit-tested independently
 * of the packager's file I/O.
 */
export function computePackagePublishability(
  opts: ComputePackagePublishabilityOpts,
): PackagePublishabilityResult {
  const {
    priorPublishable,
    priorReason,
    auditPassed,
    sourceTreeClean,
    sourceFilesChangedDuringRun,
    headSha,
  } = opts;

  const priorVetoed = priorPublishable === false;

  const packagerPublishable =
    auditPassed &&
    sourceTreeClean &&
    sourceFilesChangedDuringRun.length === 0 &&
    !isPlaceholderProvenance(headSha);

  const packagerReason = !auditPassed
    ? "Audit did not pass"
    : !sourceTreeClean
    ? "Working tree was not clean at run start"
    : sourceFilesChangedDuringRun.length > 0
    ? `Source files changed during run: ${sourceFilesChangedDuringRun.join(", ")}`
    : "All conditions met";

  if (priorVetoed) {
    // Orchestrator veto is irreversible.  Append packager reason only when
    // packaging also fails, to give operators the full picture.
    const extraReason =
      !packagerPublishable && packagerReason !== priorReason
        ? `; ${packagerReason}`
        : "";
    return {
      publishable: false,
      publishabilityReason: priorReason + extraReason,
    };
  }

  return {
    publishable: packagerPublishable,
    publishabilityReason: packagerReason,
  };
}
