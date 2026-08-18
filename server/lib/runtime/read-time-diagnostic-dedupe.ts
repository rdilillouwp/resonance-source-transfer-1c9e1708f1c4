/**
 * Bounded process-local dedupe for diagnostics emitted from read endpoints.
 * Read traffic must never create an unbounded audit-log write amplifier.
 */
const MAX_ENTRIES = 2048;
const fingerprints = new Map<string, string>();

export function shouldEmitReadTimeDiagnostic(
  scope: string,
  sessionId: number,
  fingerprint: string,
): boolean {
  const key = `${scope}:${sessionId}`;
  const previous = fingerprints.get(key);
  if (previous === fingerprint) return false;
  if (fingerprints.size >= MAX_ENTRIES && !fingerprints.has(key)) {
    const oldest = fingerprints.keys().next().value as string | undefined;
    if (oldest) fingerprints.delete(oldest);
  }
  fingerprints.set(key, fingerprint);
  return true;
}

export function resetReadTimeDiagnosticDedupeForTests(): void {
  fingerprints.clear();
}
