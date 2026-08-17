/**
 * Canonical reader for `adaptiveIntelligence.degradedSubsystems`.
 *
 * `mergeAdaptiveSubsystemEntry` is the only atomic nested writer for this
 * object.  Finalization and tests share this reader so the PostgreSQL round
 * trip is proven against the exact shape consumed by certification.
 */
export function listDegradedSubsystems(
  adaptiveIntelligence: Record<string, unknown> | null | undefined,
): string[] {
  const raw = adaptiveIntelligence?.degradedSubsystems;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];

  return Object.entries(raw as Record<string, unknown>)
    .filter(([, value]) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      return (value as { degraded?: unknown }).degraded === true;
    })
    .map(([name]) => name)
    .sort();
}
