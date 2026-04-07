import React from "react";

export default function ResonancePanel({
  title,
  eyebrow,
  children,
  style,
  tall = false,
}: {
  title?: string;
  eyebrow?: string;
  children: React.ReactNode;
  style?: React.CSSProperties;
  tall?: boolean;
}) {
  return (
    <div
      style={{
        ...styles.panel,
        ...(tall ? styles.tall : {}),
        ...style,
      }}
    >
      {(eyebrow || title) && (
        <div style={styles.header}>
          {eyebrow ? <div style={styles.eyebrow}>{eyebrow}</div> : null}
          {title ? <div style={styles.title}>{title}</div> : null}
        </div>
      )}
      {children}
    </div>
  );
}

export function ResonanceMetric({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div style={styles.metric}>
      <div style={styles.metricLabel}>{label}</div>
      <div style={styles.metricValue}>{value}</div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    border: "1px solid rgba(200,155,60,.18)",
    background:
      "linear-gradient(180deg, rgba(255,255,255,.03), rgba(255,255,255,.015))",
    padding: 18,
  },

  tall: {
    minHeight: 420,
  },

  header: {
    marginBottom: 14,
  },

  eyebrow: {
    fontSize: 10,
    letterSpacing: "0.22em",
    color: "rgba(231,236,245,.46)",
    marginBottom: 6,
  },

  title: {
    fontSize: 12,
    letterSpacing: "0.22em",
    color: "#c89b3c",
  },

  metric: {
    borderLeft: "2px solid rgba(200,155,60,.34)",
    paddingLeft: 10,
  },

  metricLabel: {
    fontSize: 10,
    letterSpacing: "0.16em",
    color: "rgba(231,236,245,.46)",
    marginBottom: 6,
  },

  metricValue: {
    fontSize: 18,
    color: "#e7ecf5",
    fontWeight: 700,
  },
};
