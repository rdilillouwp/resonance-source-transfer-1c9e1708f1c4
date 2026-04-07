import React from "react";
import ResonanceShell from "./components/ResonanceShell";
import ResonancePanel from "./components/ResonancePanel";

const tierData = [
  { label: "INPUT ANALYSIS", value: 98, color: "#27C2D6" },
  { label: "PATTERN RECOGNITION", value: 93, color: "#C89B3C" },
  { label: "PSYCH INFERENCE I", value: 88, color: "#8D6BFF" },
  { label: "PSYCH INFERENCE II", value: 84, color: "#5AD1A7" },
  { label: "CONSTRAINT AUTHORITY", value: 91, color: "#D98A29" },
  { label: "SYNTHESIS", value: 94, color: "#3BAA5C" },
];

export default function AnalyticsV2() {
  return (
    <ResonanceShell
      activeNav="ANALYTICS"
      status="RUNNING"
      sessionId="A7A3F-9C11"
      sessionProgress={89}
    >
      <div style={styles.header}>
        <div style={styles.eyebrow}>RESONANCE</div>
        <div style={styles.title}>SESSION ANALYTICS</div>
        <div style={styles.sub}>
          System metrics, convergence quality, and tier performance
        </div>
      </div>

      <div style={styles.tabRail}>
        <Tab label="OVERVIEW" active />
        <Tab label="TIER BREAKDOWN" />
        <Tab label="INSIGHTS" />
        <Tab label="SYSTEM METRICS" />
      </div>

      <div style={styles.topGrid}>
        <ResonancePanel title="CONVERGENCE">
          <div style={styles.ringWrap}>
            <RingGauge value={89} color="#C89B3C" />
            <div>
              <div style={styles.bigMetric}>89%</div>
              <div style={styles.metricSub}>overall alignment</div>
            </div>
          </div>
        </ResonancePanel>

        <ResonancePanel title="SYNTHESIS QUALITY">
          <div style={styles.ringWrap}>
            <RingGauge value={94} color="#8D6BFF" />
            <div>
              <div style={styles.bigMetric}>94%</div>
              <div style={styles.metricSub}>harmonic convergence</div>
            </div>
          </div>
        </ResonancePanel>

        <ResonancePanel title="SYSTEM EFFICIENCY">
          <div style={styles.statStack}>
            <StatLine label="AVG PROCESS TIME" value="03:42" />
            <StatLine label="INSIGHT DENSITY" value="24" />
            <StatLine label="THROUGHPUT" value="HIGH" />
          </div>
        </ResonancePanel>
      </div>

      <div style={styles.midGrid}>
        <ResonancePanel title="TIER PERFORMANCE">
          <div style={styles.barList}>
            {tierData.map((tier) => (
              <div key={tier.label} style={styles.barRow}>
                <div style={styles.barLabel}>{tier.label}</div>
                <div style={styles.barTrack}>
                  <div
                    style={{
                      ...styles.barFill,
                      width: `${tier.value}%`,
                      background: tier.color,
                    }}
                  />
                </div>
                <div style={{ ...styles.barValue, color: tier.color }}>
                  {tier.value}%
                </div>
              </div>
            ))}
          </div>
        </ResonancePanel>

        <ResonancePanel title="CONVERGENCE OVER TIME">
          <ChartPlaceholder />
        </ResonancePanel>
      </div>

      <div style={styles.bottomGrid}>
        <ResonancePanel title="SESSION SUMMARY">
          <div style={styles.summaryText}>
            Resonance achieved strong convergence across all primary tiers.
            Pattern recognition and synthesis output remained stable, while
            psych inference bands showed moderate variance before final
            alignment resolved. No hardlock conditions were detected.
          </div>
        </ResonancePanel>

        <ResonancePanel title="INSIGHT SNAPSHOT">
          <div style={styles.statStack}>
            <StatLine label="PRIMARY INSIGHTS" value="24" />
            <StatLine label="SECONDARY SIGNALS" value="11" />
            <StatLine label="ANOMALIES" value="02" />
          </div>
        </ResonancePanel>
      </div>
    </ResonanceShell>
  );
}

function Tab({ label, active = false }: { label: string; active?: boolean }) {
  return (
    <div
      style={{
        ...styles.tab,
        ...(active ? styles.tabActive : {}),
      }}
    >
      {label}
    </div>
  );
}

function RingGauge({ value, color }: { value: number; color: string }) {
  const size = 90;
  const stroke = 7;
  const radius = (size - stroke) / 2;
  const c = 2 * Math.PI * radius;
  const offset = c - (value / 100) * c;

  return (
    <svg width={size} height={size}>
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="rgba(255,255,255,.10)"
        strokeWidth={stroke}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeDasharray={c}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

function StatLine({ label, value }: { label: string; value: string }) {
  return (
    <div style={styles.statLine}>
      <div style={styles.statLabel}>{label}</div>
      <div style={styles.statValue}>{value}</div>
    </div>
  );
}

function ChartPlaceholder() {
  return (
    <svg viewBox="0 0 420 180" style={{ width: "100%", height: 180, display: "block" }}>
      <rect x="0" y="0" width="420" height="180" fill="transparent" />
      {[0, 1, 2, 3].map((i) => (
        <line
          key={i}
          x1="0"
          y1={30 + i * 35}
          x2="420"
          y2={30 + i * 35}
          stroke="rgba(255,255,255,.08)"
          strokeWidth="1"
        />
      ))}
      <path
        d="M 10 142 C 70 118, 110 126, 150 96 S 235 54, 300 74 S 360 58, 410 34"
        fill="none"
        stroke="#C89B3C"
        strokeWidth="3"
      />
      <path
        d="M 10 152 C 70 136, 120 142, 180 122 S 260 104, 340 90 S 390 76, 410 70"
        fill="none"
        stroke="rgba(39,194,214,.8)"
        strokeWidth="2"
      />
    </svg>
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
    lineHeight: 1.06,
    fontWeight: 700,
    marginBottom: 8,
    color: "#E7ECF5",
  },

  sub: {
    fontSize: 13,
    color: "rgba(231,236,245,.66)",
  },

  tabRail: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
    marginBottom: 22,
  },

  tab: {
    padding: "10px 14px",
    border: "1px solid rgba(255,255,255,.08)",
    background: "rgba(255,255,255,.02)",
    fontSize: 11,
    letterSpacing: "0.16em",
    color: "rgba(231,236,245,.74)",
  },

  tabActive: {
    border: "1px solid rgba(200,155,60,.34)",
    background: "rgba(200,155,60,.05)",
    color: "#C89B3C",
  },

  topGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(3, minmax(0,1fr))",
    gap: 18,
    marginBottom: 18,
  },

  midGrid: {
    display: "grid",
    gridTemplateColumns: "1.1fr .9fr",
    gap: 18,
    marginBottom: 18,
  },

  bottomGrid: {
    display: "grid",
    gridTemplateColumns: "1.2fr .8fr",
    gap: 18,
  },

  ringWrap: {
    display: "flex",
    alignItems: "center",
    gap: 16,
  },

  bigMetric: {
    fontSize: 28,
    fontWeight: 700,
    color: "#E7ECF5",
    marginBottom: 4,
  },

  metricSub: {
    fontSize: 12,
    color: "rgba(231,236,245,.60)",
  },

  statStack: {
    display: "flex",
    flexDirection: "column",
    gap: 12,
  },

  statLine: {
    borderLeft: "2px solid rgba(200,155,60,.34)",
    paddingLeft: 10,
  },

  statLabel: {
    fontSize: 10,
    letterSpacing: "0.16em",
    color: "rgba(231,236,245,.46)",
    marginBottom: 5,
  },

  statValue: {
    fontSize: 20,
    fontWeight: 700,
    color: "#E7ECF5",
  },

  barList: {
    display: "flex",
    flexDirection: "column",
    gap: 14,
  },

  barRow: {
    display: "grid",
    gridTemplateColumns: "1.2fr 1fr 52px",
    gap: 12,
    alignItems: "center",
  },

  barLabel: {
    fontSize: 12,
    color: "#E7ECF5",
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

  summaryText: {
    fontSize: 13,
    lineHeight: 1.75,
    color: "rgba(231,236,245,.72)",
  },
};
