/**
 * Task #653: Snapshot Diff Visualizer
 *
 * Pure diffSnapshots(a, b) function that does deep field-by-field comparison
 * (including arrays and nested objects) and returns { changedFields[], before{}, after{} }.
 * changedFields reports full dot-notation / bracket-notation paths for nested diffs,
 * e.g. "deliveredPayloadSnapshot.synthesizedOutput", "advisoryWarnings[2]".
 *
 * No recomputation — reads from stored terminalTruthSnapshot only.
 */

export interface SnapshotDiffResult {
  changedFields: string[];
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((item, i) => deepEqual(item, b[i]));
  }
  if (Array.isArray(a) || Array.isArray(b)) return false;
  if (typeof a === "object" && typeof b === "object") {
    const keysA = Object.keys(a as object);
    const keysB = Object.keys(b as object);
    if (keysA.length !== keysB.length) return false;
    return keysA.every(k => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return false;
}

function collectPaths(
  a: unknown,
  b: unknown,
  prefix: string,
  paths: string[],
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): void {
  if (deepEqual(a, b)) return;

  const isObjA = a !== null && typeof a === "object" && !Array.isArray(a);
  const isObjB = b !== null && typeof b === "object" && !Array.isArray(b);
  const isArrA = Array.isArray(a);
  const isArrB = Array.isArray(b);

  if (isObjA && isObjB) {
    const allKeys = new Set([
      ...Object.keys(a as object),
      ...Object.keys(b as object),
    ]);
    for (const key of allKeys) {
      const childPath = prefix ? `${prefix}.${key}` : key;
      const valA = (a as Record<string, unknown>)[key];
      const valB = (b as Record<string, unknown>)[key];
      collectPaths(valA, valB, childPath, paths, before, after);
    }
    return;
  }

  if (isArrA && isArrB) {
    const maxLen = Math.max((a as unknown[]).length, (b as unknown[]).length);
    for (let i = 0; i < maxLen; i++) {
      const childPath = prefix ? `${prefix}[${i}]` : `[${i}]`;
      const valA = (a as unknown[])[i];
      const valB = (b as unknown[])[i];
      collectPaths(valA, valB, childPath, paths, before, after);
    }
    return;
  }

  paths.push(prefix);
  before[prefix] = a;
  after[prefix] = b;
}

export function diffSnapshots(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
): SnapshotDiffResult {
  const changedFields: string[] = [];
  const before: Record<string, unknown> = {};
  const after: Record<string, unknown> = {};

  const allKeys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of allKeys) {
    collectPaths(a[key], b[key], key, changedFields, before, after);
  }

  return { changedFields, before, after };
}
