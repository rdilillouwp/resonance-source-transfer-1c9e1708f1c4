import React from "react";
import type { ResonanceEngineState } from "./ResonanceGyroCone";

export function toHexSessionId(input: number | string): string {
  const n =
    typeof input === "number"
      ? input
      : Number(String(input).replace(/\D/g, "")) || 0;

  const hex = n.toString(16).toUpperCase().padStart(9, "0");
  return `${hex.slice(0, 5)}-${hex.slice(5, 9)}`;
}

export function statusColor(status: ResonanceEngineState) {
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
    case "READY":
    default:
      return "#27C2D6";
  }
}

export default function ResonanceShell({
  children,
  title = "RESONANCE",
  subtitle = "Urban Wolf Protocol",
  motto = "VERITAS OMNIA VINCIT",
  sessionId = "A7A3F-9C11",
  sessionProgress = 72,
  status = "RUNNING",
  navItems = ["OVERVIEW", "SESSIONS", "ANALYTICS", "INTELLIGENCE", "SETTINGS"],
  activeNav = "OVERVIEW",
  topbarRight,
}: {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  motto?: string;
  sessionId?: string;
  sessionProgress?: number;
  status?: ResonanceEngineState;
  navItems?: string[];
  activeNav?: string;
  topbarRight?: React.ReactNode;
}) {
  return (
    <div style={styles.app}>
      <aside style={styles.sidebar}>
        <div>
          <div style={styles.brandBlock}>
            <div style={styles.wolfBadge}>◈</div>
            <div>
              <div style={styles.brand}>{title}</div>
              <div style={styles.brandSub}>{subtitle}</div>
              <div style={styles.brandMotto}>{motto}</div>
            </div>
          </div>

          <nav style={styles.nav}>
            {navItems.map((item) => (
              <div
                key={item}
                style={{
                  ...styles.navItem,
                  ...(item === activeNav ? styles.navItemActive : {}),
                }}
              >
                {item}
              </div>
            ))}
          </nav>
        </div>

        <div style={styles.sidebarStatus}>
          <div style={styles.sidebarStatusLabel}>CURRENT SESSION</div>
          <div style={styles.sidebarRingWrap}>
            <MiniRing progress={sessionProgress} />
            <div>
              <div style={styles.sidebarStatusValue}>{sessionProgress}%</div>
              <div
                style={{
                  ...styles.sidebarStatusSub,
                  color: statusColor(status),
                }}
              >
                {status}
              </div>
            </div>
          </div>
        </div>
      </aside>

      <div style={styles.main}>
        <div style={styles.topbar}>
          <div style={styles.topbarLeft}>
            <span style={styles.sessionId}>{sessionId}</span>
            <StatusBadge state={status} />
          </div>
          <div style={styles.topbarRight}>{topbarRight ?? motto}</div>
        </div>

        <div style={styles.content}>{children}</div>
      </div>
    </div>
  );
}

export function StatusBadge({ state }: { state: ResonanceEngineState }) {
  const color = statusColor(state);
  return (
    <span
      style={{
        ...styles.badge,
        borderColor: color,
        color,
        boxShadow: `0 0 14px ${hexToRgba(color, 0.22)}`,
      }}
    >
      {state}
    </span>
  );
}

export function MiniRing({
  progress,
  size = 56,
}: {
  progress: number;
  size?: number;
}) {
  const stroke = 5;
  const radius = (size - stroke) / 2;
  const c = 2 * Math.PI * radius;
  const offset = c - (progress / 100) * c;

  return (
    <svg width={size} height={size}>
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="rgba(255,255,255,.12)"
        strokeWidth={stroke}
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="#c89b3c"
        strokeWidth={stroke}
        strokeDasharray={c}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
    </svg>
  );
}

function hexToRgba(hex: string, alpha: number) {
  const raw = hex.replace("#", "");
  const bigint = parseInt(raw, 16);
  const r = (bigint >> 16) & 255;
  const g = (bigint >> 8) & 255;
  const b = bigint & 255;
  return `rgba(${r},${g},${b},${alpha})`;
}

const styles: Record<string, React.CSSProperties> = {
  app: {
    minHeight: "100vh",
    display: "flex",
    background:
      "radial-gradient(circle at 58% 16%, rgba(39,194,214,.10), transparent 18%), linear-gradient(180deg, #04070d 0%, #070b14 100%)",
    color: "#e7ecf5",
    fontFamily:
      'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },

  sidebar: {
    width: 260,
    borderRight: "1px solid rgba(200,155,60,.18)",
    padding: "26px 18px",
    display: "flex",
    flexDirection: "column",
    justifyContent: "space-between",
    background:
      "linear-gradient(180deg, rgba(255,255,255,.01), rgba(255,255,255,0)), rgba(8,12,20,.68)",
    backdropFilter: "blur(10px)",
  },

  brandBlock: {
    display: "flex",
    alignItems: "center",
    gap: 14,
    marginBottom: 34,
  },

  wolfBadge: {
    width: 42,
    height: 42,
    borderRadius: "50%",
    border: "1px solid rgba(200,155,60,.46)",
    display: "grid",
    placeItems: "center",
    color: "#c89b3c",
    fontSize: 18,
    boxShadow: "0 0 20px rgba(39,194,214,.12)",
  },

  brand: {
    fontSize: 22,
    letterSpacing: "0.32em",
    color: "#c89b3c",
    fontWeight: 700,
  },

  brandSub: {
    fontSize: 11,
    color: "rgba(231,236,245,.72)",
    letterSpacing: "0.14em",
    marginTop: 4,
  },

  brandMotto: {
    fontSize: 10,
    color: "rgba(231,236,245,.36)",
    letterSpacing: "0.18em",
    marginTop: 8,
  },

  nav: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
  },

  navItem: {
    padding: "12px 14px",
    border: "1px solid transparent",
    color: "rgba(231,236,245,.72)",
    letterSpacing: "0.16em",
    fontSize: 12,
    cursor: "pointer",
  },

  navItemActive: {
    color: "#c89b3c",
    border: "1px solid rgba(200,155,60,.30)",
    background: "rgba(200,155,60,.06)",
  },

  sidebarStatus: {
    border: "1px solid rgba(200,155,60,.20)",
    padding: 14,
    background: "rgba(255,255,255,.02)",
  },

  sidebarStatusLabel: {
    fontSize: 10,
    letterSpacing: "0.18em",
    color: "rgba(231,236,245,.46)",
    marginBottom: 10,
  },

  sidebarRingWrap: {
    display: "flex",
    alignItems: "center",
    gap: 12,
  },

  sidebarStatusValue: {
    color: "#c89b3c",
    fontSize: 22,
    fontWeight: 700,
  },

  sidebarStatusSub: {
    fontSize: 11,
    letterSpacing: "0.16em",
  },

  main: {
    flex: 1,
    minWidth: 0,
    display: "flex",
    flexDirection: "column",
  },

  topbar: {
    minHeight: 58,
    borderBottom: "1px solid rgba(200,155,60,.15)",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    padding: "0 26px",
    background: "rgba(10,14,24,.55)",
    backdropFilter: "blur(8px)",
  },

  topbarLeft: {
    display: "flex",
    alignItems: "center",
    gap: 14,
  },

  sessionId: {
    fontSize: 13,
    letterSpacing: "0.18em",
    color: "#e7ecf5",
  },

  topbarRight: {
    fontSize: 11,
    letterSpacing: "0.22em",
    color: "rgba(231,236,245,.42)",
  },

  badge: {
    border: "1px solid",
    padding: "6px 10px",
    fontSize: 10,
    letterSpacing: "0.18em",
    fontWeight: 700,
  },

  content: {
    flex: 1,
    padding: 24,
    minWidth: 0,
  },
};
