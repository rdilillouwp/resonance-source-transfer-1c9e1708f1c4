import { useState } from "react";
import { Shield, Lock, CheckCircle2, AlertTriangle, Info, AlertCircle, ArrowLeftRight, RotateCcw, ChevronDown, ChevronUp } from "lucide-react";

interface PhaseTimelineEntry {
  phaseNumber: number | string;
  state: "complete" | "retry" | "hardlock" | "skipped" | "pending" | "processing" | "timed_out";
  retries: number;
  externalConstraintRetries?: number;
}

const PHASE_STATE_COLORS: Record<string, string> = {
  complete: "rgba(0,229,255,0.6)",
  retry: "rgba(255,193,7,0.6)",
  hardlock: "rgba(239,68,68,0.6)",
  timed_out: "rgba(255,140,0,0.6)",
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
  integrityScore,
  qualityGatePassed,
  outputStatus,
  testId = "badge-session-status",
}: {
  status: string;
  integrityScore?: number;
  qualityGatePassed?: boolean;
  outputStatus?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null;
  testId?: string;
}) {
  const score = integrityScore ?? 0;
  const qualityPassed = qualityGatePassed ?? (score >= 70);
  const hasOutput = outputStatus === "delivered";

  if (status === "completed" && (outputStatus === "withheld" || outputStatus === "missing" || outputStatus === "partial" || outputStatus === "failed_structural")) {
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
        <AlertTriangle className="w-3.5 h-3.5" /> Pending Review
      </span>
    );
  }
  if (status === "completed" && qualityPassed && hasOutput) {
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
        <CheckCircle2 className="w-3.5 h-3.5" /> Certified
      </span>
    );
  }
  if (status === "completed") {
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
        <AlertCircle className="w-3.5 h-3.5" /> Review Recommended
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
        <AlertTriangle className="w-3.5 h-3.5" /> Pending Review
      </span>
    );
  }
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
      <AlertCircle className="w-3.5 h-3.5" /> Review Recommended
    </span>
  );
}

// Task #602: five separated report state fields (must match ReportStateFields in report-state.ts)
export interface ReportState {
  runStatus: "completed" | "running" | "failed" | "hardlocked" | "pending";
  structuralIntegrity: "pass" | "degraded" | "fail";
  answerQuality: "pass" | "provisional" | "fail";
  certificationStatus: "certified" | "uncertified";
  releaseStatus: "released" | "advisory_only" | "withheld";
}

interface CertificationSealData {
  status: "completed" | "hardlocked" | "knowledge_gap" | string;
  integrityScore: number;
  createdAt: string;
  sessionId: number;
  autoCorrected?: boolean;
  autoCorrectionNote?: string | null;
  proof?: { runId?: string } | null;
  trustSignals?: {
    confidenceLevel?: string;
    qualityGatePassed?: boolean;
    valuePerRunScore?: number;
  };
  outputStatus?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null;
  failureReason?: string | null;
  reportState?: ReportState | null;
  reportSummary?: string | null;
}

export function CertificationSeal({
  data,
  testId = "certification-seal",
}: {
  data: CertificationSealData;
  testId?: string;
}) {
  const isCompleted = data.status === "completed";
  const isKnowledgeGap = data.status === "knowledge_gap";

  // Task #602: prefer five-field report state when available
  const rs = data.reportState;
  const hasOutput = rs
    ? (rs.releaseStatus === "released" || rs.releaseStatus === "advisory_only")
    : (data.outputStatus === "delivered" || !data.outputStatus);
  const score = data.integrityScore ?? 0;
  const qualityGatePassed = rs
    ? (rs.answerQuality === "pass")
    : (data.trustSignals?.qualityGatePassed ?? (score >= 70));
  const isCertified = rs
    ? (rs.certificationStatus === "certified" && rs.releaseStatus === "released")
    : (isCompleted && qualityGatePassed && hasOutput);
  const isOutputWithheld = rs
    ? (rs.releaseStatus === "withheld")
    : (isCompleted && (data.outputStatus === "withheld" || data.outputStatus === "failed_structural"));
  const isOutputPartial = isCompleted && !rs && data.outputStatus === "partial";
  const isOutputMissing = rs
    ? (rs.runStatus === "failed" || rs.runStatus === "pending")
    : (isCompleted && data.outputStatus === "missing");
  const isAdvisoryOnly = rs?.releaseStatus === "advisory_only";
  const isCompletedNeedsReview = isCompleted && !isCertified && !isOutputWithheld && !isOutputMissing && !isOutputPartial && !isAdvisoryOnly;
  const confidenceLevel = data.trustSignals?.confidenceLevel;

  const bgColor = isCertified
    ? "rgba(0,229,255,0.04)"
    : isCompletedNeedsReview || isKnowledgeGap
    ? "rgba(255,191,0,0.04)"
    : "rgba(239,68,68,0.04)";
  const borderColor = isCertified
    ? "rgba(0,229,255,0.15)"
    : isCompletedNeedsReview || isKnowledgeGap
    ? "rgba(255,191,0,0.15)"
    : "rgba(239,68,68,0.15)";
  const iconBorderClass = isCertified
    ? "border-[#00e5ff]/40"
    : isCompletedNeedsReview || isKnowledgeGap
    ? "border-amber-400/40"
    : "border-destructive/40";
  const iconBg = isCertified
    ? "rgba(0,229,255,0.06)"
    : isCompletedNeedsReview || isKnowledgeGap
    ? "rgba(255,191,0,0.06)"
    : "rgba(239,68,68,0.06)";
  const iconShadow = isCertified
    ? "0 0 20px rgba(0,229,255,0.12)"
    : isCompletedNeedsReview || isKnowledgeGap
    ? "0 0 20px rgba(255,191,0,0.08)"
    : "0 0 20px rgba(239,68,68,0.08)";
  const titleColor = isCertified
    ? "#00e5ff"
    : isCompletedNeedsReview || isKnowledgeGap
    ? "rgba(255,191,0,0.9)"
    : "hsl(var(--destructive))";
  const titleText = isCertified
    ? "Validated Analysis"
    : isAdvisoryOnly
    ? "Advisory Only"
    : isOutputWithheld || isOutputMissing || isOutputPartial || isKnowledgeGap
    ? "Pending Review"
    : isCompletedNeedsReview
    ? "Review Recommended"
    : "Review Recommended";

  const subtitleText = isCertified
    ? (data.reportSummary || "Strong result — safe to act")
    : isAdvisoryOnly
    ? "Lower confidence than usual — treat conclusions as directional, not definitive"
    : isOutputWithheld
    ? "Output not available for this session — try running a new analysis"
    : isOutputMissing || isOutputPartial || isKnowledgeGap
    ? "Analysis is still pending completion"
    : isCompletedNeedsReview
    ? "Valid result, but review key assumptions before acting"
    : "Valid result, but review key assumptions before acting";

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
        ) : isCompletedNeedsReview ? (
          <AlertCircle className="w-5 h-5" style={{ color: "rgba(255,191,0,0.8)" }} />
        ) : isKnowledgeGap ? (
          <AlertTriangle className="w-5 h-5" style={{ color: "rgba(255,191,0,0.7)" }} />
        ) : (
          <Lock className="w-5 h-5 text-destructive/70" />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className="font-orbitron text-sm tracking-[0.15em] font-bold"
            style={{ color: titleColor }}
            data-testid="seal-title"
          >
            {titleText}
          </span>
        </div>
        <div className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.45)" }} data-testid="seal-subtitle">
          {subtitleText}
        </div>
        <div className="text-xs mt-1" style={{ color: "rgba(255,255,255,0.22)" }}>
          {new Date(data.createdAt).toLocaleDateString()} ·{" "}
          {data.proof?.runId || `Session #${data.sessionId}`}
        </div>
      </div>
      <CertificationBadge status={data.status} integrityScore={data.integrityScore} qualityGatePassed={data.trustSignals?.qualityGatePassed} outputStatus={data.outputStatus} />
    </div>
  );
}

export function AtAGlanceBar({
  items,
  testId = "at-a-glance-summary",
}: {
  items: { label: string; value: string; color?: string }[];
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
      {items.map(({ label, value, color }) => (
        <div key={label} className="flex items-center gap-1.5" data-testid={`glance-${label.toLowerCase()}`}>
          <span className="text-[11px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>
            {label}
          </span>
          <span className="text-sm font-bold font-mono" style={{ color: color || "rgba(0,229,255,0.7)" }}>
            {value}
          </span>
        </div>
      ))}
    </div>
  );
}

const CONFIDENCE_COLORS: Record<string, { bg: string; border: string; text: string; glow: string }> = {
  High: {
    bg: "rgba(34,197,94,0.06)",
    border: "rgba(34,197,94,0.25)",
    text: "#22c55e",
    glow: "0 0 12px rgba(34,197,94,0.15)",
  },
  Medium: {
    bg: "rgba(250,204,21,0.06)",
    border: "rgba(250,204,21,0.25)",
    text: "#facc15",
    glow: "0 0 12px rgba(250,204,21,0.12)",
  },
  Low: {
    bg: "rgba(239,68,68,0.06)",
    border: "rgba(239,68,68,0.25)",
    text: "#ef4444",
    glow: "0 0 12px rgba(239,68,68,0.12)",
  },
};

export function ConfidenceSeal({
  level,
  justification,
  qualityGatePassed,
  testId = "confidence-seal",
}: {
  level: string;
  justification?: string | null;
  qualityGatePassed?: boolean;
  testId?: string;
}) {
  const colors = CONFIDENCE_COLORS[level] || CONFIDENCE_COLORS.Medium;
  const icon = level === "High" ? CheckCircle2 : level === "Low" ? AlertCircle : Info;
  const Icon = icon;

  return (
    <div
      className="flex items-center gap-3 rounded-lg px-4 py-2.5"
      style={{ background: colors.bg, border: `1px solid ${colors.border}`, boxShadow: colors.glow }}
      data-testid={testId}
    >
      <div
        className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
        style={{ border: `1.5px solid ${colors.border}`, background: colors.bg }}
      >
        <Icon className="w-4 h-4" style={{ color: colors.text }} />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className="text-xs font-bold uppercase tracking-[0.15em] font-mono"
            style={{ color: colors.text }}
            data-testid="confidence-level-text"
          >
            {level} Confidence
          </span>
        </div>
        {justification && (
          <p className="text-xs mt-0.5" style={{ color: "rgba(255,255,255,0.45)" }} data-testid="confidence-justification">
            {justification}
          </p>
        )}
      </div>
    </div>
  );
}

export function UncertaintySection({
  assumptions,
  unknowns,
  failurePoints,
  simulatedMemoryNote,
  testId = "uncertainty-section",
  defaultExpanded,
}: {
  assumptions?: string[];
  unknowns?: string[];
  failurePoints?: string[];
  simulatedMemoryNote?: string | null;
  testId?: string;
  defaultExpanded?: boolean;
}) {
  const isDesktop = typeof window !== "undefined" && window.innerWidth >= 768;
  const [expanded, setExpanded] = useState(defaultExpanded !== undefined ? defaultExpanded : isDesktop);

  const hasContent = (assumptions && assumptions.length > 0) ||
    (unknowns && unknowns.length > 0) ||
    (failurePoints && failurePoints.length > 0) ||
    simulatedMemoryNote;

  const keyAssumption = (assumptions && assumptions.length > 0)
    ? assumptions[0]
    : (unknowns && unknowns.length > 0)
    ? unknowns[0]
    : (failurePoints && failurePoints.length > 0)
    ? failurePoints[0]
    : null;
  const hasMoreDetail = (assumptions && assumptions.length > 1) ||
    (assumptions && assumptions.length > 0 && ((unknowns && unknowns.length > 0) || (failurePoints && failurePoints.length > 0))) ||
    (unknowns && unknowns.length > 1) ||
    (unknowns && unknowns.length > 0 && failurePoints && failurePoints.length > 0) ||
    (failurePoints && failurePoints.length > 1) ||
    !!simulatedMemoryNote;

  return (
    <div
      className="rounded-lg overflow-hidden"
      style={{
        background: "rgba(250,204,21,0.03)",
        border: "1px solid rgba(250,204,21,0.1)",
      }}
      data-testid={testId}
    >
      <div className="px-4 py-3">
        <div className="flex items-center gap-2 mb-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(250,204,21,0.5)" }} />
          <span
            className="text-xs font-bold uppercase tracking-[0.15em] font-mono"
            style={{ color: "rgba(250,204,21,0.6)" }}
          >
            Limitations &amp; Assumptions
          </span>
        </div>
        <p className="text-xs" style={{ color: "rgba(255,255,255,0.55)" }} data-testid="limitations-key-assumption">
          <span style={{ color: "rgba(250,204,21,0.5)" }}>This depends on:</span>{" "}
          {keyAssumption || "available context remaining stable"}
        </p>
        {hasMoreDetail && (
          <button
            onClick={() => setExpanded(!expanded)}
            className="flex items-center gap-1 mt-2 text-[11px] transition-opacity hover:opacity-80"
            style={{ color: "rgba(250,204,21,0.5)" }}
            data-testid="button-toggle-limitations"
          >
            {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            {expanded ? "Show less" : "Show full details"}
          </button>
        )}
      </div>
      {expanded && (
        <div
          className="px-4 pb-3 space-y-3"
          style={{ borderTop: "1px solid rgba(250,204,21,0.07)" }}
          data-testid="limitations-detail"
        >
          {assumptions && assumptions.length > 0 && (
            <div data-testid="uncertainty-assumptions" className="pt-3">
              <span className="text-[10px] uppercase tracking-wider font-mono" style={{ color: "rgba(255,255,255,0.3)" }}>
                Assumptions Made
              </span>
              <ul className="mt-1 space-y-0.5">
                {assumptions.map((a, i) => (
                  <li key={i} className="text-xs" style={{ color: "rgba(255,255,255,0.45)" }}>• {a}</li>
                ))}
              </ul>
            </div>
          )}
          {unknowns && unknowns.length > 0 && (
            <div data-testid="uncertainty-unknowns">
              <span className="text-[10px] uppercase tracking-wider font-mono" style={{ color: "rgba(255,255,255,0.3)" }}>
                Key Unknowns
              </span>
              <ul className="mt-1 space-y-0.5">
                {unknowns.map((u, i) => (
                  <li key={i} className="text-xs" style={{ color: "rgba(255,255,255,0.45)" }}>• {u}</li>
                ))}
              </ul>
            </div>
          )}
          {failurePoints && failurePoints.length > 0 && (
            <div data-testid="uncertainty-failure-points">
              <span className="text-[10px] uppercase tracking-wider font-mono" style={{ color: "rgba(255,255,255,0.3)" }}>
                Potential Failure Points
              </span>
              <ul className="mt-1 space-y-0.5">
                {failurePoints.map((f, i) => (
                  <li key={i} className="text-xs" style={{ color: "rgba(255,255,255,0.45)" }}>• {f}</li>
                ))}
              </ul>
            </div>
          )}
          {simulatedMemoryNote && (
            <div
              className="text-xs px-2 py-1.5 rounded"
              style={{ background: "rgba(239,68,68,0.06)", color: "rgba(239,68,68,0.7)", border: "1px solid rgba(239,68,68,0.12)" }}
              data-testid="simulated-memory-note"
            >
              {simulatedMemoryNote}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function ValuePerRunBadge({
  score,
  testId = "value-per-run-badge",
}: {
  score: number;
  testId?: string;
}) {
  const color = score >= 70 ? "#22c55e" : score >= 40 ? "#facc15" : "#ef4444";
  const bg = score >= 70 ? "rgba(34,197,94,0.08)" : score >= 40 ? "rgba(250,204,21,0.08)" : "rgba(239,68,68,0.08)";
  const border = score >= 70 ? "rgba(34,197,94,0.2)" : score >= 40 ? "rgba(250,204,21,0.2)" : "rgba(239,68,68,0.2)";

  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-mono font-bold px-2 py-0.5 rounded-full"
      style={{ background: bg, color, border: `1px solid ${border}` }}
      data-testid={testId}
    >
      {score}
    </span>
  );
}

export function ScopeConstraintsBanner({
  routePhaseCount,
  completedCount,
  valuePerRunScore,
  confidenceLevel,
  testId = "scope-constraints-banner",
}: {
  routePhaseCount: number;
  completedCount: number;
  valuePerRunScore?: number;
  confidenceLevel?: string;
  testId?: string;
}) {
  const isReduced = routePhaseCount < 7;
  const isIncomplete = completedCount < routePhaseCount;
  const isLowValue = valuePerRunScore !== undefined && valuePerRunScore < 40;
  const isLowConfidence = confidenceLevel === "Low";

  if (!isReduced && !isIncomplete && !isLowValue && !isLowConfidence) return null;

  const constraints: string[] = [];
  if (isReduced) {
    constraints.push(`Analysis ran with ${routePhaseCount}-phase route (reduced scope)`);
  }
  if (isIncomplete) {
    constraints.push(`${completedCount} of ${routePhaseCount} phases completed`);
  }
  if (isLowValue) {
    constraints.push(`Value score: ${valuePerRunScore}/100 — output depth may be limited`);
  }
  if (isLowConfidence) {
    constraints.push("Low confidence — conclusions should be treated as preliminary");
  }

  return (
    <div
      className="rounded-lg px-4 py-2.5 space-y-1"
      style={{
        background: "rgba(255,255,255,0.02)",
        border: "1px solid rgba(255,255,255,0.08)",
      }}
      data-testid={testId}
    >
      <div className="flex items-center gap-2">
        <Info className="w-3.5 h-3.5" style={{ color: "rgba(255,255,255,0.3)" }} />
        <span
          className="text-[10px] font-bold uppercase tracking-[0.15em] font-mono"
          style={{ color: "rgba(255,255,255,0.35)" }}
        >
          Scope &amp; Value Boundaries
        </span>
      </div>
      {constraints.map((c, i) => (
        <p key={i} className="text-xs" style={{ color: "rgba(255,255,255,0.4)" }} data-testid={`scope-constraint-${i}`}>
          • {c}
        </p>
      ))}
    </div>
  );
}

interface ContradictionFlagData {
  id: string;
  tension: string;
  assumptionMade: string;
  alternativeInterpretation: string;
  sourcePhases: string[];
}

export function ContradictionFlagsPanel({
  flags,
  testId = "contradiction-flags",
  onRerunWithAlternative,
}: {
  flags: ContradictionFlagData[];
  testId?: string;
  onRerunWithAlternative?: (flag: ContradictionFlagData) => void;
}) {
  if (!flags || flags.length === 0) return null;

  return (
    <div
      className="rounded-lg overflow-hidden"
      style={{
        background: "rgba(255,255,255,0.02)",
        border: "1px solid rgba(255,193,7,0.15)",
      }}
      data-testid={testId}
    >
      <div
        className="px-4 py-2.5 flex items-center gap-2"
        style={{ borderBottom: "1px solid rgba(255,193,7,0.10)", background: "rgba(255,193,7,0.03)" }}
      >
        <ArrowLeftRight className="w-3.5 h-3.5" style={{ color: "rgba(255,193,7,0.6)" }} />
        <span
          className="text-[10px] font-bold uppercase tracking-[0.15em] font-mono"
          style={{ color: "rgba(255,193,7,0.5)" }}
        >
          Contradiction Flags
        </span>
        <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.3)" }}>
          ({flags.length})
        </span>
      </div>
      <div className="divide-y" style={{ borderColor: "rgba(255,255,255,0.04)" }}>
        {flags.map((flag, idx) => (
          <div key={flag.id || idx} className="px-4 py-3 space-y-1.5" data-testid={`contradiction-flag-${flag.id || idx}`}>
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" style={{ color: "rgba(255,193,7,0.5)" }} />
              <p className="text-xs font-medium" style={{ color: "rgba(255,255,255,0.7)" }}>
                {flag.tension}
              </p>
            </div>
            <div className="ml-5 space-y-1">
              <p className="text-[11px]" style={{ color: "rgba(255,255,255,0.45)" }}>
                <span className="font-mono text-[10px] uppercase tracking-wider" style={{ color: "rgba(255,255,255,0.3)" }}>Assumption: </span>
                {flag.assumptionMade}
              </p>
              {flag.alternativeInterpretation && (
                <p className="text-[11px]" style={{ color: "rgba(255,255,255,0.40)" }}>
                  <span className="font-mono text-[10px] uppercase tracking-wider" style={{ color: "rgba(255,255,255,0.3)" }}>Alternative: </span>
                  {flag.alternativeInterpretation}
                </p>
              )}
              {flag.sourcePhases && flag.sourcePhases.length > 0 && (
                <div className="flex items-center gap-1 mt-1">
                  <span className="text-[9px] font-mono uppercase tracking-wider" style={{ color: "rgba(255,255,255,0.2)" }}>Sources:</span>
                  {flag.sourcePhases.map((phase, pi) => (
                    <span key={pi} className="text-[9px] font-mono px-1.5 py-0.5 rounded" style={{ background: "rgba(255,255,255,0.04)", color: "rgba(255,255,255,0.3)" }}>
                      {phase}
                    </span>
                  ))}
                </div>
              )}
              {flag.alternativeInterpretation && onRerunWithAlternative && (
                <button
                  data-testid={`button-rerun-alternative-${flag.id || idx}`}
                  onClick={() => onRerunWithAlternative(flag)}
                  className="flex items-center gap-1.5 mt-1.5 px-2.5 py-1.5 rounded text-[10px] font-mono uppercase tracking-wider transition-colors"
                  style={{
                    background: "rgba(255,193,7,0.06)",
                    border: "1px solid rgba(255,193,7,0.15)",
                    color: "rgba(255,193,7,0.6)",
                  }}
                >
                  <RotateCcw className="w-3 h-3" />
                  Re-run with alternative interpretation
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
