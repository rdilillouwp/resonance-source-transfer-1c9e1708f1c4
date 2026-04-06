import type { PhaseState, CategoryDef } from "./wheelTypes";

export interface ConeTier {
  index: number;
  total: number;
  label: string;
  categoryName: string;
  color: string;
  glow: string;
  dim: string;
  progress: number;
  state: "pending" | "active" | "complete" | "retry" | "hardlock";
  phaseCount: number;
}

export const CONE_TIER_COLORS = [
  { color: "#00e5ff", glow: "rgba(0,229,255,0.55)",   dim: "rgba(0,229,255,0.10)"   },
  { color: "#36d7b7", glow: "rgba(54,215,183,0.55)",  dim: "rgba(54,215,183,0.10)"  },
  { color: "#1a9980", glow: "rgba(26,153,128,0.55)",  dim: "rgba(26,153,128,0.10)"  },
  { color: "#f59e0b", glow: "rgba(245,158,11,0.55)",  dim: "rgba(245,158,11,0.10)"  },
  { color: "#4dd0e1", glow: "rgba(77,208,225,0.55)",  dim: "rgba(77,208,225,0.10)"  },
  { color: "#e11d48", glow: "rgba(225,29,72,0.55)",   dim: "rgba(225,29,72,0.10)"   },
  { color: "#be185d", glow: "rgba(190,24,93,0.55)",   dim: "rgba(190,24,93,0.10)"   },
  { color: "#a855f7", glow: "rgba(168,85,247,0.55)",  dim: "rgba(168,85,247,0.10)"  },
  { color: "#c026d3", glow: "rgba(192,38,211,0.55)",  dim: "rgba(192,38,211,0.10)"  },
  { color: "#fbbf24", glow: "rgba(251,191,36,0.55)",  dim: "rgba(251,191,36,0.10)"  },
] as const;

const CAT_BASE: Record<string, number> = {
  READING: 0, ANALYSIS: 1, STRUCTURE: 3,
  REVIEW: 4, QUALITY: 5, PSYCH: 7, OTHER: 0,
};

const SPLIT_CATS = new Set(["ANALYSIS", "QUALITY", "PSYCH"]);

export function buildConeTiers(
  PHASE_CATEGORIES: CategoryDef[],
  getState: (n: number) => PhaseState,
  activePhaseNum: number | null,
  synthesizing: boolean,
  synthesisPassed: boolean,
): ConeTier[] {
  const raw: Omit<ConeTier, "index" | "total" | "label" | "categoryName">[] = [];
  const catNames: string[] = [];

  for (const cat of PHASE_CATEGORIES) {
    const shouldSplit = SPLIT_CATS.has(cat.name) && cat.phases.length >= 4;
    if (shouldSplit) {
      const mid = Math.ceil(cat.phases.length / 2);
      raw.push(makeTier(cat.phases.slice(0, mid), cat.name, 0, getState, activePhaseNum, synthesizing));
      catNames.push(`${cat.name} A`);
      raw.push(makeTier(cat.phases.slice(mid), cat.name, 1, getState, activePhaseNum, synthesizing));
      catNames.push(`${cat.name} B`);
    } else {
      raw.push(makeTier(cat.phases, cat.name, 0, getState, activePhaseNum, synthesizing));
      catNames.push(cat.name);
    }
  }

  raw.push({
    color: CONE_TIER_COLORS[9].color,
    glow:  CONE_TIER_COLORS[9].glow,
    dim:   CONE_TIER_COLORS[9].dim,
    progress: synthesisPassed ? 1 : synthesizing ? 0.5 : 0,
    state:    synthesisPassed ? "complete" : synthesizing ? "active" : "pending",
    phaseCount: 1,
  });
  catNames.push("SYNTHESIS");

  const total = raw.length;
  return raw.map((t, i) => ({
    ...t,
    index: i,
    total,
    categoryName: catNames[i] ?? "",
    label: catNames[i] ?? `Layer ${i + 1}`,
  }));
}

function makeTier(
  phases: number[],
  catName: string,
  half: number,
  getState: (n: number) => PhaseState,
  activePhaseNum: number | null,
  synthesizing: boolean,
): Omit<ConeTier, "index" | "total" | "label" | "categoryName"> {
  const done = phases.filter(p => getState(p) === "complete").length;
  const progress = phases.length > 0 ? done / phases.length : 0;
  const isActive   = !synthesizing && activePhaseNum !== null && phases.includes(activePhaseNum);
  const hasRetry   = phases.some(p => getState(p) === "retry");
  const hasHardlock = phases.some(p => getState(p) === "hardlock");

  let state: ConeTier["state"];
  if (hasHardlock) state = "hardlock";
  else if (hasRetry) state = "retry";
  else if (isActive) state = "active";
  else if (done === phases.length && phases.length > 0) state = "complete";
  else state = "pending";

  const ci = Math.min(9, (CAT_BASE[catName] ?? 0) + half);
  return {
    color: CONE_TIER_COLORS[ci].color,
    glow:  CONE_TIER_COLORS[ci].glow,
    dim:   CONE_TIER_COLORS[ci].dim,
    progress, state, phaseCount: phases.length,
  };
}
