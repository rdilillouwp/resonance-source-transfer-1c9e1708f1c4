import React from "react";
import ResonanceShell from "./components/ResonanceShell";
import ResonancePanel from "./components/ResonancePanel";
import ResonanceConeThumb from "./components/ResonanceConeThumb";
import type { ResonanceEngineState } from "./components/ResonanceGyroCone";

type Row = {
  id: string;
  date: string;
  status: ResonanceEngineState;
  convergence: number;
  tiers: string;
  duration: string;
};

const rows: Row[] = [
  { id: "A7A3F-9C11", date: "2026-04-06 14:32", status: "RUNNING", convergence: 72, tiers: "6/10", duration: "02:31" },
  { id: "B19EF-22D4", date: "2026-04-06 13:07", status: "RETRYING", convergence: 71, tiers: "7/10", duration: "02:18" },
  { id: "C03AA-8F72", date: "2026-04-06 11:51", status: "COMPLETED", convergence: 93, tiers: "10/10", duration: "04:05" },
  { id: "D821C-4A90", date: "2026-04-06 10:14", status: "HARDLOCK", convergence: 42, tiers: "4/10", duration: "01:09" },
  { id: "E772B-1CE0", date: "2026-04-06 09:22", status: "SYNTHESIZING", convergence: 84, tiers: "9/10", duration: "03:54" },
];

export default function AdminSessionsHubV2() {
  return (
    <ResonanceShell
      activeNav="SESSIONS"
      status="RUNNING"
      sessionId="A7A3F-9C11"
      sessionProgress={72}
    >
      <div style={styles.header}>
        <div style={styles.eyebrow}>RESONANCE ADMIN</div>
        <div style={styles.title}>SESSIONS HUB</div>
        <div style={styles.sub}>
          Monitor live and archived executions across the system.
        </div>
      </div>

      <ResonancePanel title="ACTIVE / ARCHIVED SESSIONS">
        <div style={styles.tableHeader}>
          <div>SESSION</div>
          <div>DATE / TIME</div>
          <div>STATUS</div>
          <div>CONVERGENCE</div>
          <div>TIERS</div>
          <div>DURATION</div>
        </div>

        {rows.map((row) => (
          <div key={row.id} style={styles.row}>
            <div style={styles.sessionCell}>
              <ResonanceConeThumb state={row.status} />
              <span style={styles.sessionId}>{row.id}</span>
            </div>
            <div style={styles.cellMuted}>{row.date}</div>
            <div>
              <span
                style={{
                  ...styles.badge,
                  color: colorFor(row.status),
                  borderColor: colorFor(row.status),
                }}
              >
                {row.status}
              </span>
            </div>
            <div style={styles.metricGold}>{row.convergence}%</div>
            <div style={styles.metric}>{row.tiers}</div>
            <div style={styles.cellMuted}>{row.duration}</div>
          </div>
        ))}
      </ResonancePanel>
    </ResonanceShell>
  );
}

function colorFor(status: ResonanceEngineState) {
  switch (status) {
    case "RUNNING":
      return "#C89B3C";
    case "SYNTHESIZING":
      return "#8D6BFF";
    case "RETRYING":
      return "#D98A29";
    case "HARDLOCK":
      return "#D64646";
    case "COMPLETED":
      return "#3BAA5C";
    default:
      return "#27C2D6";
  }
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

  tableHeader: {
    display: "grid",
    gridTemplateColumns: "1.25fr 1.2fr .9fr .8fr .7fr .8fr",
    gap: 16,
    paddingBottom: 14,
    borderBottom: "1px solid rgba(200,155,60,.14)",
    fontSize: 10,
    letterSpacing: "0.18em",
    color: "rgba(231,236,245,.46)",
  },

  row: {
    display: "grid",
    gridTemplateColumns: "1.25fr 1.2fr .9fr .8fr .7fr .8fr",
    gap: 16,
    padding: "16px 0",
    borderBottom: "1px solid rgba(255,255,255,.05)",
    alignItems: "center",
  },

  sessionCell: {
    display: "flex",
    alignItems: "center",
    gap: 12,
  },

  sessionId: {
    color: "#e7ecf5",
    fontSize: 13,
    letterSpacing: "0.12em",
  },

  cellMuted: {
    color: "rgba(231,236,245,.62)",
    fontSize: 13,
  },

  metricGold: {
    color: "#C89B3C",
    fontWeight: 700,
    fontSize: 14,
  },

  metric: {
    color: "#e7ecf5",
    fontSize: 14,
    fontWeight: 600,
  },

  badge: {
    display: "inline-block",
    border: "1px solid",
    padding: "6px 10px",
    fontSize: 10,
    letterSpacing: "0.16em",
    fontWeight: 700,
  },
};
