import { Shield, Lock, CheckCircle2, AlertTriangle } from "lucide-react";

interface PhaseTimelineEntry {
  phaseNumber: number | string;
  state: "complete" | "retry" | "hardlock" | "skipped" | "pending" | "processing";
  retries: number;
  externalConstraintRetries?: number;
}

const PHASE_STATE_COLORS: Record<string, string> = {
  complete: "rgba(0,229,255,0.6)",
  retry: "rgba(255,193,7,0.6)",
  hardlock: "rgba(239,68,68,0.6)",
  skipped: "rgba(255,255,255,0.2)",
  pending: "rgba(255,255,255,0.15)",
  processing: "rgba(0,229,255,0.4)",
};

export function PhaseTimelineStrip({
  phaseTimeline,
  testId = "phase-timeline",
}: {
  phaseTimeline: PhaseTimelineEntry[];
  testId?: string;
}) {
  if (!phaseTimeline || phaseTimeline.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2" data-testid={testId}>
      {phaseTimeline.map((phase, idx) => {
        const color = PHASE_STATE_COLORS[phase.state] || "rgba(255,255,255,0.2)";
        return (
          <div
            key={idx}
            className="flex items-center gap-1.5 rounded px-2 py-1"
            style={{ background: "rgba(255,255,255,0.03)", border: `1px solid ${color}` }}
            data-testid={`phase-entry-${idx}`}
          >
            <div className="w-2 h-2 rounded-full" style={{ background: color }} />
            <span className="text-sm font-mono" style={{ color }}>
              P{phase.phaseNumber}
            </span>
            {phase.retries > 0 && (
              <span className="text-[10px]" style={{ color: "rgba(255,255,255,0.3)" }}>
                ×{phase.retries}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function CertificationBadge({
  status,
  testId = "badge-session-status",
}: {
  status: string;
  testId?: string;
}) {
  if (status === "completed") {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1 rounded-full"
        style={{
          background: "rgba(0,229,255,0.15)",
          border: "1px solid rgba(0,229,255,0.3)",
          color: "#00e5ff",
        }}
        data-testid={testId}
      >
        <CheckCircle2 className="w-3.5 h-3.5" /> Approved
      </span>
    );
  }
  if (status === "knowledge_gap") {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1 rounded-full"
        style={{
          background: "rgba(255,191,0,0.12)",
          border: "1px solid rgba(255,191,0,0.3)",
          color: "rgba(255,191,0,0.9)",
        }}
        data-testid={testId}
      >
        <AlertTriangle className="w-3.5 h-3.5" /> Incomplete
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1 rounded-full bg-red-950/40 border border-destructive/30 text-destructive"
      data-testid={testId}
    >
      <Lock className="w-3.5 h-3.5" /> Needs Review
    </span>
  );
}

interface CertificationSealData {
  status: "completed" | "hardlocked" | "knowledge_gap" | string;
  integrityScore: number;
  createdAt: string;
  sessionId: number;
  autoCorrected?: boolean;
  autoCorrectionNote?: string | null;
  proof?: { runId?: string } | null;
}

export function CertificationSeal({
  data,
  testId = "certification-seal",
}: {
  data: CertificationSealData;
  testId?: string;
}) {
  const isCertified = data.status === "completed";
  const isKnowledgeGap = data.status === "knowledge_gap";

  const bgColor = isCertified
    ? "rgba(0,229,255,0.04)"
    : isKnowledgeGap
    ? "rgba(255,191,0,0.04)"
    : "rgba(239,68,68,0.04)";
  const borderColor = isCertified
    ? "rgba(0,229,255,0.15)"
    : isKnowledgeGap
    ? "rgba(255,191,0,0.15)"
    : "rgba(239,68,68,0.15)";
  const iconBorderClass = isCertified
    ? "border-[#00e5ff]/40"
    : isKnowledgeGap
    ? "border-amber-400/40"
    : "border-destructive/40";
  const iconBg = isCertified
    ? "rgba(0,229,255,0.06)"
    : isKnowledgeGap
    ? "rgba(255,191,0,0.06)"
    : "rgba(239,68,68,0.06)";
  const iconShadow = isCertified
    ? "0 0 20px rgba(0,229,255,0.12)"
    : isKnowledgeGap
    ? "0 0 20px rgba(255,191,0,0.08)"
    : "0 0 20px rgba(239,68,68,0.08)";
  const titleColor = isCertified
    ? "#00e5ff"
    : isKnowledgeGap
    ? "rgba(255,191,0,0.9)"
    : "hsl(var(--destructive))";
  const titleText = isCertified
    ? data.autoCorrected
      ? "VALIDATED WITH AUTO-RECOVERY"
      : "APPROVED"
    : isKnowledgeGap
    ? "INCOMPLETE"
    : "NEEDS REVIEW";

  return (
    <div
      className="flex items-center gap-4 rounded-xl px-4 py-3"
      style={{ background: bgColor, border: `1px solid ${borderColor}` }}
      data-testid={testId}
    >
      <div
        className={`w-12 h-12 rounded-full border-2 flex items-center justify-center shrink-0 ${iconBorderClass}`}
        style={{ background: iconBg, boxShadow: iconShadow }}
      >
        {isCertified ? (
          <Shield className="w-5 h-5" style={{ color: "#00e5ff" }} />
        ) : isKnowledgeGap ? (
          <AlertTriangle className="w-5 h-5" style={{ color: "rgba(255,191,0,0.7)" }} />
        ) : (
          <Lock className="w-5 h-5 text-destructive/70" />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className="font-orbitron text-sm tracking-[0.2em] font-bold"
            style={{ color: titleColor }}
          >
            {titleText}
          </span>
          <span className="text-sm" style={{ color: "rgba(255,255,255,0.3)" }}>
            Quality: {data.integrityScore}%
          </span>
          {data.autoCorrected && data.autoCorrectionNote && (
            <span
              className="text-xs px-2 py-0.5 rounded-full"
              style={{
                background: "rgba(255,191,0,0.08)",
                color: "rgba(255,191,0,0.7)",
                border: "1px solid rgba(255,191,0,0.15)",
              }}
              data-testid="auto-correction-badge"
            >
              {data.autoCorrectionNote}
            </span>
          )}
        </div>
        <div className="text-sm mt-0.5" style={{ color: "rgba(255,255,255,0.25)" }}>
          {new Date(data.createdAt).toLocaleDateString()} ·{" "}
          {data.proof?.runId || `Session #${data.sessionId}`}
        </div>
      </div>
      <CertificationBadge status={data.status} />
    </div>
  );
}

export function AtAGlanceBar({
  items,
  testId = "at-a-glance-summary",
}: {
  items: { label: string; value: string }[];
  testId?: string;
}) {
  return (
    <div
      className="flex flex-wrap gap-x-6 gap-y-2 rounded-lg px-4 py-2.5"
      style={{
        background: "rgba(0,229,255,0.02)",
        border: "1px solid rgba(0,229,255,0.08)",
      }}
      data-testid={testId}
    >
      {items.map(({ label, value }) => (
        <div key={label} className="flex items-center gap-1.5" data-testid={`glance-${label.toLowerCase()}`}>
          <span className="text-[11px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>
            {label}
          </span>
          <span className="text-sm font-bold font-mono" style={{ color: "rgba(0,229,255,0.7)" }}>
            {value}
          </span>
        </div>
      ))}
    </div>
  );
}
