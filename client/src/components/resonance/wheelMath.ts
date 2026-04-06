import type { CategoryDef } from "./wheelTypes";
import {
  PHASE_CATEGORY_MAP, PHASE_ID_CATEGORY_MAP, CATEGORY_ORDER,
} from "./wheelConfig";

export function getPhaseAngle(index: number, total: number): number {
  return (index / total) * 2 * Math.PI - Math.PI / 2;
}

export function classifyPhase(phaseNum: number, label: string, phaseId?: string): string {
  if (phaseId && PHASE_ID_CATEGORY_MAP[phaseId]) return PHASE_ID_CATEGORY_MAP[phaseId];
  if (PHASE_CATEGORY_MAP[phaseNum]) return PHASE_CATEGORY_MAP[phaseNum];
  if (phaseId?.startsWith("psych_")) return "PSYCH";
  if (label.startsWith("P-")) return "PSYCH";
  if (label.startsWith("READ") || label === "VOICE" || label === "TONE") return "READING";
  return "UNCATEGORIZED";
}

export function buildDynamicCategories(activePhaseNums: number[], labels: Record<number, string>, phaseIds?: Record<number, string>): CategoryDef[] {
  const buckets = new Map<string, number[]>();
  for (const num of activePhaseNums) {
    const label = labels[num] ?? `P${num}`;
    const id = phaseIds?.[num];
    const cat = classifyPhase(num, label, id);
    if (!buckets.has(cat)) buckets.set(cat, []);
    buckets.get(cat)!.push(num);
  }
  const result: CategoryDef[] = [];
  for (const name of CATEGORY_ORDER) {
    const phases = buckets.get(name);
    if (phases && phases.length > 0) result.push({ name, phases });
  }
  const uncategorized = buckets.get("UNCATEGORIZED");
  if (uncategorized && uncategorized.length > 0) result.push({ name: "OTHER", phases: uncategorized });
  return result;
}

