import React from "react";
import ResonanceShell from "./components/ResonanceShell";
import ResonancePanel from "./components/ResonancePanel";
import ResonanceConeThumb from "./components/ResonanceConeThumb";
import type { ResonanceEngineState } from "./components/ResonanceGyroCone";

type SessionStatus =
  | "COMPLETED"
  | "RUNNING"
  | "SYNTHESIZING"
  | "HARDLOCK"
  | "RETRYING";

type SessionRow = {
  id: string;
  date: string;
  convergence: number;
  insights: number;
  tiers: string;
  duration: string;
  status: SessionStatus;
};

const rows: SessionRow[] = [
  {
    id: "A7A3F-9C11",
    date: "2026-04-06 14:32",
    convergence: 89,
    insights: 24,
    tiers: "10/10",
    duration: "03:42",
    status: "COMPLETED",
  },
  {
    id: "B19EF-22D4",
    date: "2026-04-06 13:07",
    convergence: 71,
    insights: 15,
    tiers: "7/10",
    duration: "02:18",
    status: "RETRYING",
  },
  {
    id: "C03AA-8F72",
    date: "2026-04-06 11:51",
    convergence: 93,
    insights: 31,
    tiers: "10/10",
    duration: "04:05",
    status: "COMPLETED",
  },
  {
    id: "D821C-4A90",
    date: "2026-04-06 10:14",
    convergence: 42,
    insights: 8,
    tiers: "4/10",
    duration: "01:09",
    status: "HARDLOCK",
  },
  {
    id: "E772B-1CE0",
    date: "2026-04-06 09:22",
    convergence: 64,
    insights: 13,
    tiers: "6/10",
    duration: "02:51",
    status: "RUNNING",
  },
];

export default function SessionHistoryV2() {
  return (
    <ResonanceShell
      activeNav="SESSIONS"
      status="RUNNING"
      sessionId="A7A3F-9C11"
      sessionProgress={72}
    >
      <div style={styles.header}>
        <div style={styles.eyebrow}>RESONANCE</div>
        <div style={styles.title}>SESSION HISTORY</div>
        <div style={styles.sub}>
          Archived executions and live processing trails
        </div>
      </div>

      <div style={styles.filterRail}>
        <FilterTab label="ALL" active />
        <FilterTab label="COMPLETED" />
        <FilterTab label="INTERRUPTED" />
        <FilterTab label="ERROR" />
      </div>

      <ResonancePanel title="SESSION INDEX">
        <div style={styles.tableHeader}>
          <div>SESSION</div>
          <div>DATE / TIME</div>
          <div>CONVERGENCE</div>
          <div>INSIGHTS</div>
          <div>TIERS</div>
          <div>DURATION</div>
          <div>STATUS</div>
        </div>

        {rows.map((row) => (
          <div key={row.id} style={styles.tableRow}>
            <div style={styles.sessionCell}>
              <ResonanceConeThumb state={row.status as ResonanceEngineState} />
              <span style={styles.sessionId}>{row.id}</span>
            </div>
            <div style={styles.cellMuted}>{row.date}</div>
            <div style={styles.metricGold}>{row.convergence}%</div>
            <div style={styles.metric}>{row.insights}</div>
            <div style={styles.metric}>{row.tiers}</div>
            <div style={styles.cellMuted}>{row.duration}</div>
            <div>
              <StatusBadge status={row.status} />
            </div>
          </div>
        ))}
      </ResonancePanel>
    </ResonanceShell>
  );
}

function FilterTab({ label, active = false }: { label: string; active?: boolean }) {
  return (
    <div
      style={{
        ...styles.filterTab,
        ...(active ? styles.filterTabActive : {}),
      }}
    >
      {label}
    </div>
  );
}

function StatusBadge({ status }: { status: SessionStatus }) {
  const map: Record<SessionStatus, string> = {
    COMPLETED: "#3BAA5C",
    RUNNING: "#C89B3C",
    SYNTHESIZING: "#8D6BFF",
    HARDLOCK: "#D64646",
    RETRYING: "#D98A29",
  };
  return (
    <span
      style={{
        ...styles.badge,
        borderColor: map[status],
        color: map[status],
      }}
    >
      {status}
    </span>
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

  filterRail: {
    display: "flex",
    gap: 10,
    flexWrap: "wrap",
    marginBottom: 20,
  },

  filterTab: {
    padding: "10px 14px",
    border: "1px solid rgba(255,255,255,.08)",
    background: "rgba(255,255,255,.02)",
    fontSize: 11,
    letterSpacing: "0.16em",
    color: "rgba(231,236,245,.74)",
  },

  filterTabActive: {
    border: "1px solid rgba(200,155,60,.34)",
    background: "rgba(200,155,60,.05)",
    color: "#C89B3C",
  },

  tableHeader: {
    display: "grid",
    gridTemplateColumns: "1.4fr 1.2fr .8fr .7fr .7fr .8fr .9fr",
    gap: 16,
    paddingBottom: 14,
    borderBottom: "1px solid rgba(200,155,60,.14)",
    fontSize: 10,
    letterSpacing: "0.18em",
    color: "rgba(231,236,245,.46)",
  },

  tableRow: {
    display: "grid",
    gridTemplateColumns: "1.4fr 1.2fr .8fr .7fr .7fr .8fr .9fr",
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
    color: "#E7ECF5",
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
    color: "#E7ECF5",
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
