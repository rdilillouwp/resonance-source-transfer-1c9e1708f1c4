import React from "react";
import ResonanceShell from "./components/ResonanceShell";
import ResonancePanel, { ResonanceMetric } from "./components/ResonancePanel";

export default function AdminDashboardV2() {
  return (
    <ResonanceShell
      activeNav="INTELLIGENCE"
      status="RUNNING"
      sessionId="A7A3F-9C11"
      sessionProgress={72}
    >
      <div style={styles.header}>
        <div style={styles.eyebrow}>RESONANCE ADMIN</div>
        <div style={styles.title}>EXECUTION COMMAND</div>
        <div style={styles.sub}>
          System-wide activity, session velocity, and tier performance.
        </div>
      </div>

      <div style={styles.stats}>
        <StatTile label="SESSIONS" value="1,284" />
        <StatTile label="COMPLETION RATE" value="92%" />
        <StatTile label="AVG PROCESS TIME" value="03:42" />
        <StatTile label="INSIGHTS GENERATED" value="24,118" />
      </div>

      <div style={styles.grid}>
        <ResonancePanel title="EXECUTION OVERVIEW" tall>
          <div style={styles.chartBox}>
            <div style={styles.chartLineGold} />
            <div style={styles.chartLineCyan} />
          </div>
        </ResonancePanel>

        <ResonancePanel title="ACTIVITY FEED" tall>
          <div style={styles.feed}>
            {[
              "14:32 — Session A7A3F-9C11 entered synthesis",
              "14:27 — Pattern cluster resolved",
              "14:19 — New operator login authorized",
              "14:11 — Session C03AA-8F72 completed",
              "14:05 — Retry event cleared on tier 3",
            ].map((x) => (
              <div key={x} style={styles.feedItem}>
                {x}
              </div>
            ))}
          </div>
        </ResonancePanel>
      </div>

      <div style={styles.grid}>
        <ResonancePanel title="INTELLIGENCE TREND">
          <div style={styles.chartBoxSmall}>
            <div style={styles.chartLineGold} />
          </div>
        </ResonancePanel>

        <ResonancePanel title="TIER PERFORMANCE">
          <div style={styles.barList}>
            {[
              ["INPUT ANALYSIS", 98, "#27C2D6"],
              ["PATTERN RECOGNITION", 94, "#C89B3C"],
              ["PSYCH INFERENCE I", 88, "#8D6BFF"],
              ["PSYCH INFERENCE II", 84, "#5AD1A7"],
            ].map(([label, value, color]) => (
              <div key={String(label)} style={styles.barRow}>
                <div style={styles.barLabel}>{label}</div>
                <div style={styles.barTrack}>
                  <div
                    style={{
                      ...styles.barFill,
                      width: `${value}%`,
                      background: String(color),
                    }}
                  />
                </div>
                <div style={{ ...styles.barValue, color: String(color) }}>
                  {String(value)}%
                </div>
              </div>
            ))}
          </div>
        </ResonancePanel>
      </div>
    </ResonanceShell>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  return (
    <ResonancePanel>
      <ResonanceMetric label={label} value={value} />
    </ResonancePanel>
  );
}

const styles: Record<string, React.CSSProperties> = {
  header: {
    marginBottom: 20,
  },

  eyebrow: {
    fontSize: 11,
    letterSpacing: "0.24em",
    color: "rgba(231,236,245,.46)",
    marginBottom: 8,
  },

  title: {
    fontSize: 34,
    fontWeight: 700,
    marginBottom: 8,
    color: "#e7ecf5",
  },

  sub: {
    fontSize: 13,
    color: "rgba(231,236,245,.66)",
  },

  stats: {
    display: "grid",
    gridTemplateColumns: "repeat(4, minmax(0,1fr))",
    gap: 18,
    marginBottom: 18,
  },

  grid: {
    display: "grid",
    gridTemplateColumns: "1.2fr .8fr",
    gap: 18,
    marginBottom: 18,
  },

  chartBox: {
    height: 260,
    position: "relative",
    background:
      "linear-gradient(180deg, rgba(255,255,255,.02), rgba(255,255,255,0))",
    overflow: "hidden",
  },

  chartBoxSmall: {
    height: 180,
    position: "relative",
    background:
      "linear-gradient(180deg, rgba(255,255,255,.02), rgba(255,255,255,0))",
    overflow: "hidden",
  },

  chartLineGold: {
    position: "absolute",
    left: 16,
    right: 16,
    top: "55%",
    height: 3,
    background:
      "linear-gradient(90deg, transparent 0%, #c89b3c 15%, #c89b3c 80%, transparent 100%)",
    transform: "skewY(-12deg)",
    boxShadow: "0 0 18px rgba(200,155,60,.25)",
  },

  chartLineCyan: {
    position: "absolute",
    left: 16,
    right: 16,
    top: "70%",
    height: 2,
    background:
      "linear-gradient(90deg, transparent 0%, #27c2d6 18%, #27c2d6 72%, transparent 100%)",
    transform: "skewY(-7deg)",
    boxShadow: "0 0 14px rgba(39,194,214,.22)",
  },

  feed: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },

  feedItem: {
    fontSize: 12,
    color: "rgba(231,236,245,.72)",
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
  },

  barList: {
    display: "flex",
    flexDirection: "column",
    gap: 14,
  },

  barRow: {
    display: "grid",
    gridTemplateColumns: "1.1fr 1fr 52px",
    gap: 12,
    alignItems: "center",
  },

  barLabel: {
    fontSize: 12,
    color: "#e7ecf5",
    letterSpacing: "0.08em",
  },

  barTrack: {
    height: 9,
    background: "rgba(255,255,255,.08)",
    overflow: "hidden",
  },

  barFill: {
    height: "100%",
  },

  barValue: {
    fontSize: 12,
    fontWeight: 700,
    textAlign: "right",
  },
};
