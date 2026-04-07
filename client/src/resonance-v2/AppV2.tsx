import React from "react";
import ResonanceShell from "./components/ResonanceShell";
import ResonancePanel, { ResonanceMetric } from "./components/ResonancePanel";
import ResonanceGyroCone, {
  type ResonanceEngineState,
} from "./components/ResonanceGyroCone";
import "./components/engine.css";

type Tier = {
  id: number;
  label: string;
  progress: number;
  state: "pending" | "active" | "complete" | "retry" | "hardlock";
};

export default function AppV2() {
  const engineState: ResonanceEngineState = "RUNNING";

  const tiers: Tier[] = [
    { id: 1, label: "INPUT ANALYSIS", progress: 100, state: "complete" },
    { id: 2, label: "PATTERN RECOGNITION", progress: 100, state: "complete" },
    { id: 3, label: "PSYCH INFERENCE I", progress: 86, state: "active" },
    { id: 4, label: "PSYCH INFERENCE II", progress: 0, state: "pending" },
    { id: 5, label: "CONSTRAINT AUTHORITY", progress: 0, state: "pending" },
    { id: 6, label: "SYNTHESIS", progress: 0, state: "pending" },
  ];

  const overall = Math.round(
    tiers.reduce((a, t) => a + t.progress, 0) / tiers.length
  );

  return (
    <ResonanceShell
      activeNav="OVERVIEW"
      status={engineState}
      sessionId="A7A3F-9C11"
      sessionProgress={overall}
    >
      <div style={styles.headerBlock}>
        <div style={styles.eyebrow}>LIVE EXECUTION</div>
        <div style={styles.headerTitle}>
          PROCESSING — The Resonance is thinking.
        </div>
        <div style={styles.headerSub}>SESSION A7A3F-9C11</div>
      </div>

      <TierRail tiers={tiers} />

      <div style={styles.heroWrap}>
        <div style={styles.engineCol}>
          <ResonancePanel style={{ padding: 0 }}>
            <ResonanceGyroCone
              state={engineState}
              ringCount={8}
              activeIndex={2}
              overall={overall}
            />
          </ResonancePanel>

          <ResonancePanel title="SESSION STATUS">
            <div style={styles.statusGrid}>
              <div>
                <div style={styles.statusPercent}>{overall}%</div>
                <div style={styles.statusSub}>overall convergence</div>
              </div>

              <div style={styles.metricGrid}>
                <ResonanceMetric label="TIERS COMPLETE" value="2 / 6" />
                <ResonanceMetric label="ELAPSED" value="02:31" />
                <ResonanceMetric label="ETA" value="01:14" />
              </div>
            </div>

            <div style={styles.synthesisText}>
              SYNTHESIS IN PROGRESS — All tiers pulling in harmonic convergence...
            </div>
          </ResonancePanel>

          <ResonancePanel title="CURRENT FOCUS">
            <div style={styles.focusTitle}>PSYCH INFERENCE I</div>
            <div style={styles.focusBody}>
              Active resonance modeling, contradiction tracing, and emotional
              pattern consolidation are underway.
            </div>
          </ResonancePanel>

          <ResonancePanel title="LIVE SYSTEM FEED">
            <div style={styles.feedList}>
              {[
                "02:31 — Pattern recognition locked",
                "02:28 — Resonance cluster elevated",
                "02:19 — Constraint thread opened",
                "02:06 — Inference band activated",
              ].map((e) => (
                <div key={e} style={styles.feedItem}>
                  {e}
                </div>
              ))}
            </div>
          </ResonancePanel>
        </div>

        <div style={styles.statusCol}>
          <ResonancePanel title="TIER STATUS" tall>
            {tiers.map((tier) => {
              const color =
                tier.state === "complete"
                  ? "#3baa5c"
                  : tier.state === "active"
                  ? "#c89b3c"
                  : tier.state === "retry"
                  ? "#d98a29"
                  : tier.state === "hardlock"
                  ? "#d64646"
                  : "rgba(255,255,255,.18)";

              return (
                <div key={tier.id} style={styles.tierRow}>
                  <div style={styles.tierRowTop}>
                    <div style={styles.tierNameWrap}>
                      <span style={styles.tierIndex}>{tier.id}</span>
                      <span style={styles.tierName}>{tier.label}</span>
                    </div>
                    <span style={{ ...styles.tierPct, color }}>
                      {tier.progress}%
                    </span>
                  </div>

                  <div style={styles.progressTrack}>
                    <div
                      style={{
                        ...styles.progressFill,
                        width: `${tier.progress}%`,
                        background: color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </ResonancePanel>
        </div>
      </div>
    </ResonanceShell>
  );
}

function TierRail({ tiers }: { tiers: Tier[] }) {
  return (
    <div style={styles.tierRail}>
      {tiers.map((tier) => (
        <div
          key={tier.id}
          style={{
            ...styles.tierTab,
            ...(tier.state === "active" ? styles.tierTabActive : {}),
          }}
        >
          <span style={styles.tierTabNum}>{tier.id}</span>
          <span>{tier.label}</span>
        </div>
      ))}
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  headerBlock: {
    marginBottom: 18,
  },

  eyebrow: {
    fontSize: 11,
    letterSpacing: "0.24em",
    color: "rgba(231,236,245,.48)",
    marginBottom: 8,
  },

  headerTitle: {
    fontSize: 30,
    lineHeight: 1.1,
    color: "#e7ecf5",
    marginBottom: 6,
    fontWeight: 700,
  },

  headerSub: {
    fontSize: 12,
    color: "rgba(231,236,245,.52)",
    letterSpacing: "0.16em",
  },

  tierRail: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
    marginBottom: 20,
  },

  tierTab: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "10px 12px",
    border: "1px solid rgba(255,255,255,.08)",
    background: "rgba(255,255,255,.02)",
    color: "rgba(231,236,245,.72)",
    fontSize: 11,
    letterSpacing: "0.12em",
  },

  tierTabActive: {
    border: "1px solid rgba(200,155,60,.34)",
    color: "#c89b3c",
    background: "rgba(200,155,60,.05)",
  },

  tierTabNum: {
    width: 18,
    height: 18,
    borderRadius: "50%",
    border: "1px solid currentColor",
    display: "grid",
    placeItems: "center",
    fontSize: 10,
  },

  heroWrap: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1.55fr) minmax(320px, .9fr)",
    gap: 22,
    alignItems: "start",
  },

  engineCol: {
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
    gap: 18,
  },

  statusCol: {
    minWidth: 0,
  },

  statusGrid: {
    display: "grid",
    gridTemplateColumns: "160px 1fr",
    gap: 20,
    alignItems: "start",
  },

  statusPercent: {
    color: "#c89b3c",
    fontSize: 40,
    fontWeight: 700,
    lineHeight: 1,
    marginBottom: 8,
  },

  statusSub: {
    fontSize: 12,
    color: "rgba(231,236,245,.60)",
    letterSpacing: "0.12em",
  },

  metricGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, minmax(0,1fr))",
    gap: 14,
  },

  synthesisText: {
    marginTop: 16,
    fontSize: 12,
    color: "rgba(231,236,245,.72)",
    lineHeight: 1.6,
  },

  focusTitle: {
    fontSize: 18,
    color: "#e7ecf5",
    fontWeight: 700,
    marginBottom: 8,
  },

  focusBody: {
    fontSize: 13,
    lineHeight: 1.65,
    color: "rgba(231,236,245,.72)",
  },

  feedList: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },

  feedItem: {
    fontSize: 12,
    color: "rgba(231,236,245,.72)",
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
  },

  tierRow: {
    marginBottom: 16,
  },

  tierRowTop: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    gap: 10,
  },

  tierNameWrap: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    minWidth: 0,
  },

  tierIndex: {
    width: 22,
    height: 22,
    borderRadius: "50%",
    border: "1px solid rgba(200,155,60,.32)",
    display: "grid",
    placeItems: "center",
    color: "#c89b3c",
    fontSize: 11,
    flex: "0 0 auto",
  },

  tierName: {
    fontSize: 12,
    letterSpacing: "0.10em",
    color: "#e7ecf5",
  },

  tierPct: {
    fontSize: 12,
    fontWeight: 700,
    flex: "0 0 auto",
  },

  progressTrack: {
    height: 8,
    background: "rgba(255,255,255,.07)",
    overflow: "hidden",
  },

  progressFill: {
    height: "100%",
  },
};
