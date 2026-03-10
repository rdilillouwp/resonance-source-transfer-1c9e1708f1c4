export interface RuntimeSpine {
  phaseId: string;
  phaseName: string;
  locks: {
    tonePrimary?: string;
    identityTier?: string;
    legalTier?: string;
  };
  keyFindings: string;
  reloadTriggers: string[];
  mustConsult: string[];
}

export function extractSpineFromOutput(
  phaseId: string,
  phaseName: string,
  output: string,
  validatorFailures: string[],
  priorPhaseIds: string[]
): RuntimeSpine {
  return {
    phaseId,
    phaseName,
    locks: extractLocks(output),
    keyFindings: extractKeyFindings(output),
    reloadTriggers: deriveReloadTriggers(validatorFailures, output),
    mustConsult: priorPhaseIds,
  };
}

function extractKeyFindings(output: string): string {
  const headingPattern = /^#{1,3}\s*(conclusion|verdict|key\s+finding|summary|assessment|finding|result|determination|risk\s+assessment|final\s+assessment|core\s+finding|primary\s+finding|analytical\s+verdict)s?\s*:?\s*$/im;

  const match = output.match(headingPattern);
  if (match && match.index !== undefined) {
    const afterHeading = output.slice(match.index + match[0].length).trim();
    const nextHeadingOffset = afterHeading.search(/^#{1,3}\s+\w/m);
    const content = nextHeadingOffset > 0
      ? afterHeading.slice(0, nextHeadingOffset)
      : afterHeading.slice(0, 3000);
    if (content.trim().length > 80) {
      return content.trim();
    }
  }

  return output.slice(-2000).trim();
}

function extractLocks(output: string): RuntimeSpine["locks"] {
  const locks: RuntimeSpine["locks"] = {};

  const toneMatch = output.match(/\b(G[1-9])\b/);
  if (toneMatch) locks.tonePrimary = toneMatch[1];

  const tierMatch = output.match(/\b(T[1-3]|Tier\s+[1-3])\b/i);
  if (tierMatch) locks.identityTier = tierMatch[1];

  const legalMatch = output.match(/\b(Green|Yellow|Orange|Red)\s+(tier|flag|level|rating|zone)/i);
  if (legalMatch) locks.legalTier = legalMatch[1];

  return locks;
}

function deriveReloadTriggers(validatorFailures: string[], output: string): string[] {
  const triggers: string[] = [];

  if (validatorFailures.length > 0) triggers.push("validation_failure");

  if (/\b(uncertain|unclear|ambiguous|cannot\s+determine|insufficient\s+information|unable\s+to\s+assess)\b/i.test(output)) {
    triggers.push("low_confidence");
  }

  if (/\b(contradiction|conflicts?\s+with|inconsistent\s+with|however\s+this\s+contradicts?)\b/i.test(output)) {
    triggers.push("potential_contradiction");
  }

  if (/\b(tone\s+shift|register\s+change|unexpected\s+tone|tone\s+drift)\b/i.test(output)) {
    triggers.push("tone_drift");
  }

  return triggers;
}

export function formatSpineForContext(spine: RuntimeSpine, index: number): string {
  const lockParts = Object.entries(spine.locks)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`);

  const lines: string[] = [
    `--- Prior Analysis Block ${index + 1} [${spine.phaseName}] ---`,
  ];

  if (lockParts.length > 0) {
    lines.push(`LOCKS: ${lockParts.join(" | ")}`);
  }

  if (spine.reloadTriggers.length > 0) {
    lines.push(`SIGNALS: ${spine.reloadTriggers.join(", ")}`);
  }

  lines.push("KEY FINDINGS:");
  lines.push(spine.keyFindings);
  lines.push("");

  return lines.join("\n");
}
