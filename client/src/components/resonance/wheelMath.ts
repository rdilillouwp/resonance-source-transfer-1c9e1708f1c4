import type { CategoryDef, CategoryRingLayout, DataFlowParticle } from "./wheelTypes";
import {
  PHASE_CATEGORY_MAP, CATEGORY_ORDER, RING_START_R, RING_THICKNESS, RING_GAP,
  CX, CY, PHASE_RING_OUTER_R,
} from "./wheelConfig";

export function getPhaseAngle(index: number, total: number): number {
  return (index / total) * 2 * Math.PI - Math.PI / 2;
}

export function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
}

export function toRoman(n: number): string {
  const vals = [1000,900,500,400,100,90,50,40,10,9,5,4,1];
  const syms = ["M","CM","D","CD","C","XC","L","XL","X","IX","V","IV","I"];
  let result = "";
  for (let i = 0; i < vals.length; i++) {
    while (n >= vals[i]) { result += syms[i]; n -= vals[i]; }
  }
  return result;
}

export function classifyPhase(phaseNum: number, label: string): string {
  if (PHASE_CATEGORY_MAP[phaseNum]) return PHASE_CATEGORY_MAP[phaseNum];
  if (label.startsWith("P-")) return "PSYCH";
  if (label.startsWith("READ") || label === "VOICE" || label === "TONE") return "READING";
  return "UNCATEGORIZED";
}

export function buildDynamicCategories(activePhaseNums: number[], labels: Record<number, string>): CategoryDef[] {
  const buckets = new Map<string, number[]>();
  for (const num of activePhaseNums) {
    const label = labels[num] ?? `P${num}`;
    const cat = classifyPhase(num, label);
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

export function buildCategoryRings(categoryCount: number): CategoryRingLayout[] {
  const rings: CategoryRingLayout[] = [];
  for (let i = 0; i < categoryCount; i++) {
    const innerR = RING_START_R + i * (RING_THICKNESS + RING_GAP);
    rings.push({
      innerR,
      outerR: innerR + RING_THICKNESS,
      midR: innerR + RING_THICKNESS / 2,
    });
  }
  return rings;
}

export function buildDataFlowParticles(): DataFlowParticle[] {
  const particles: DataFlowParticle[] = [];
  for (let i = 0; i < 12; i++) {
    particles.push({
      baseAngle: (i / 12) * 360,
      speed: 0.02 + (i % 3) * 0.008,
      radius: PHASE_RING_OUTER_R + 4 + (i % 4) * 3,
      size: 1.2 + (i % 3) * 0.4,
    });
  }
  return particles;
}

export function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number, largeArcFlag?: number): string {
  const large = largeArcFlag ?? ((endAngle - startAngle) > Math.PI ? 1 : 0);
  return `M ${cx + r * Math.cos(startAngle)} ${cy + r * Math.sin(startAngle)} A ${r} ${r} 0 ${large} 1 ${cx + r * Math.cos(endAngle)} ${cy + r * Math.sin(endAngle)}`;
}

export function describeSegment(cx: number, cy: number, outerR: number, innerR: number, startAngle: number, endAngle: number): string {
  const arcSpan = endAngle - startAngle;
  const largeArc = arcSpan > Math.PI ? 1 : 0;
  return `M ${cx + outerR * Math.cos(startAngle)} ${cy + outerR * Math.sin(startAngle)} A ${outerR} ${outerR} 0 ${largeArc} 1 ${cx + outerR * Math.cos(endAngle)} ${cy + outerR * Math.sin(endAngle)} L ${cx + innerR * Math.cos(endAngle)} ${cy + innerR * Math.sin(endAngle)} A ${innerR} ${innerR} 0 ${largeArc} 0 ${cx + innerR * Math.cos(startAngle)} ${cy + innerR * Math.sin(startAngle)} Z`;
}

export function computeArrowGeometry(cx: number, cy: number, tipR: number, baseR: number, angle: number, arrowSize: number) {
  const perp = angle + Math.PI / 2;
  const back = angle + Math.PI;
  const tipX = cx + tipR * Math.cos(angle);
  const tipY = cy + tipR * Math.sin(angle);
  const baseX = cx + baseR * Math.cos(angle);
  const baseY = cy + baseR * Math.sin(angle);
  const leftX = tipX + arrowSize * 0.5 * Math.cos(perp) + arrowSize * Math.cos(back);
  const leftY = tipY + arrowSize * 0.5 * Math.sin(perp) + arrowSize * Math.sin(back);
  const rightX = tipX - arrowSize * 0.5 * Math.cos(perp) + arrowSize * Math.cos(back);
  const rightY = tipY - arrowSize * 0.5 * Math.sin(perp) + arrowSize * Math.sin(back);
  return { tipX, tipY, baseX, baseY, leftX, leftY, rightX, rightY };
}
