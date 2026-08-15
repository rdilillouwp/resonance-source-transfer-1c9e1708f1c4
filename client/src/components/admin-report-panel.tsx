import { useState, useEffect } from "react";
import {
  FileText, BarChart3, GitBranch, Activity, RefreshCw, AlertOctagon,
  Inbox, Shield, Map, ChevronDown, ChevronRight, Eye,
  CheckCircle2, XCircle, AlertTriangle, Target,
} from "lucide-react";
import { PHASE_INFO } from "@shared/constants";
import type { TerminalAssessment, DeliveryTier } from "@shared/delivery-tier";

interface PhaseTimelineEntry {
  phaseNumber: number | string;
  state: "complete" | "retry" | "hardlock" | "skipped" | "pending" | "processing";
  retries: number;
  externalConstraintRetries?: number;
}

/** Task #2699 — four-segment timing breakdown sourced from the phases endpoint. */
interface PhaseTimingSegments {
  phaseId?: string;
  llm_duration_ms: number | null;
  validation_duration_ms: number | null;
  queue_wait_ms: number | null;
  retry_backoff_ms: number | null;
  total_phase_duration_ms: number | null;
}

interface SessionProof {
  runId?: string;
  protocolVersion?: string;
  inputHash?: string;
  executionHash?: string;
  validationResult?: string;
  hashChain?: {
    proofVersion?: number;
    chain?: string[];
    rootHash?: string;
    steps?: unknown[];
  };
}

interface ContradictionFlag {
  id?: string;
  tension?: string;
  assumptionMade?: string;
  alternativeInterpretation?: string;
  sourcePhases?: string[];
}

interface TrustSignals {
  confidenceLevel?: string;
  confidenceJustification?: string | null;
  uncertaintyAnalysis?: {
    assumptions?: string[];
    unknowns?: string[];
    failurePoints?: string[];
  };
  qualityGatePassed?: boolean;
  simulatedMemoryNote?: string | null;
  valuePerRunScore?: number;
  contradictionFlags?: ContradictionFlag[];
}

interface SelfCorrectionReport {
  autoCorrected?: boolean;
  recoveryReason?: string | null;
  correctionApplied?: string | null;
  recoverabilityScore?: number | null;
  missingElements?: string[];
  correctionChangedOutcome?: boolean;
}

interface DecisionStateAudit {
  authorityState?: unknown;
  pressureState?: unknown;
  overrideAuditTrail?: unknown[];
}

export interface AdminSessionData {
  sessionId: number;
  status: "completed" | "hardlocked";
  provider?: string;
  routeProfile?: string;
  protocolOutput?: string | null;
  adminRawOutput?: string | null;
  userInput?: string | null;
  integrityScore?: number | null;
  certificationTier?: string | null;
  proof?: SessionProof | null;
  phaseTimeline?: PhaseTimelineEntry[];
  totalRetries?: number;
  externalConstraintRetries?: number;
  contentRetries?: number;
  completedCount?: number;
  routePhaseCount?: number;
  hardlockReason?: string | null;
  autoCorrected?: boolean;
  autoCorrectionNote?: string | null;
  selfCorrectionReport?: SelfCorrectionReport | null;
  displayMode?: string;
  renderedCompressionLevel?: string;
  trustSignals?: TrustSignals;
  outputStatus?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null;
  deliveryState?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null;
  failureReason?: string | null;
  // Task #602: five separated report state fields (must match ReportStateFields in report-state.ts)
  reportState?: {
    runStatus: "completed" | "running" | "failed" | "hardlocked" | "pending";
    structuralIntegrity: "pass" | "degraded" | "fail";
    answerQuality: "pass" | "provisional" | "fail";
    certificationStatus: "certified" | "uncertified";
    releaseStatus: "released" | "advisory_only" | "withheld";
  } | null;
  reportSummary?: string | null;
  // Task #747: plain-language certification depth (mirrors on-screen Attestation Summary)
  certificationDepth?: "full" | "preliminary" | "none" | null;
  certificationStatusLabel?: string | null;
  certificationStatusDetail?: string | null;
  certificationPendingChecks?: string[] | null;
  decisionStateAudit?: DecisionStateAudit | null;
  decisionConvergence?: {
    status: "ok" | "failed";
    reason?: string;
    synthesizedOutputHash: string;
    primaryDecision: string;
    preNormalizationWinner: string;
    postNormalizationWinner: string;
    rejectedAlternative: string | null;
    rejectionReason: string | null;
    hardBlockedDecisions: string[];
    divergenceFlag: boolean;
    divergenceReasons: string[];
    justification: string;
    dominantConstraint: string;
    sequentialMode: boolean;
    classifyDecisionTypeMatch: boolean;
    rawScoreBeforeSequentialBonus: number | null;
    allScores: Array<{
      decisionClass: string;
      reversibility: number;
      rawScore: number;
      normalizedScore: number;
      hardBlocked: boolean;
    }>;
    executedAtMs: number;
  } | null;
  // Task #911 / #923: canonical three-tier delivery assessment.
  terminalAssessment?: TerminalAssessment | null;
  // Task #1311: source document attached to this session (PDF/text uploaded separately from typed prompt).
  sourceDocumentMeta?: {
    id: number;
    filename: string;
    charCount: number;
    mimeType: string;
    uploadedAt: string | Date;
  } | null;
}

interface AdminReportPanelProps {
  data: AdminSessionData;
  onViewAsUser: () => void;
  viewingAsUser: boolean;
}

type IconComponent = React.ComponentType<{ className?: string; style?: React.CSSProperties }>;

function AdminField({
  label,
  value,
  mono = true,
  valueColor,
  testId,
}: {
  label: string;
  value: React.ReactNode;
  mono?: boolean;
  valueColor?: string;
  testId?: string;
}) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="flex flex-col gap-0.5 mb-3">
      <span className="text-[10px] uppercase tracking-widest font-medium" style={{ color: "rgba(45,212,216,0.40)" }}>
        {label}
      </span>
      <div
        className={`text-sm ${mono ? "font-mono" : ""} leading-relaxed`}
        style={{ color: valueColor || "rgba(255,255,255,0.78)" }}
        data-testid={testId}
      >
        {value}
      </div>
    </div>
  );
}

function AdminList({ label, items }: { label: string; items: string[] }) {
  if (!items || items.length === 0) return null;
  return (
    <div className="mb-3">
      <span className="text-[10px] uppercase tracking-widest font-medium block mb-1.5" style={{ color: "rgba(45,212,216,0.40)" }}>
        {label}
      </span>
      <ul className="space-y-1">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2 text-sm font-mono" style={{ color: "rgba(255,255,255,0.65)" }}>
            <span className="shrink-0 mt-1.5 w-1 h-1 rounded-full" style={{ background: "rgba(45,212,216,0.35)" }} />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function AdminSection({
  icon: Icon,
  title,
  subtitle,
  children,
  testId,
  defaultOpen = false,
}: {
  icon: IconComponent;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  testId?: string;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div
      className="rounded-xl overflow-hidden mb-4"
      style={{ background: "rgba(45,212,216,0.025)", border: "1px solid rgba(45,212,216,0.12)" }}
      data-testid={testId}
    >
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-3 px-5 py-3.5 text-left transition-opacity hover:opacity-80"
        aria-expanded={open}
      >
        <div
          className="w-7 h-7 rounded-md flex items-center justify-center shrink-0"
          style={{ background: "rgba(45,212,216,0.07)", border: "1px solid rgba(45,212,216,0.15)" }}
        >
          <Icon className="w-3.5 h-3.5" style={{ color: "rgba(45,212,216,0.80)" }} />
        </div>
        <div className="flex-1 text-left">
          <div className="font-orbitron text-xs font-bold tracking-[0.15em] uppercase" style={{ color: "rgba(45,212,216,0.88)" }}>
            {title}
          </div>
          {subtitle && (
            <div className="text-[10px] font-mono mt-0.5" style={{ color: "rgba(255,255,255,0.30)" }}>
              {subtitle}
            </div>
          )}
        </div>
        {open
          ? <ChevronDown className="w-4 h-4 shrink-0" style={{ color: "rgba(45,212,216,0.40)" }} />
          : <ChevronRight className="w-4 h-4 shrink-0" style={{ color: "rgba(45,212,216,0.40)" }} />}
      </button>
      {open && (
        <div className="px-5 pb-5 border-t" style={{ borderColor: "rgba(45,212,216,0.06)" }}>
          <div className="pt-4">
            {children}
          </div>
        </div>
      )}
    </div>
  );
}

function RawTraceToggle({ adminRawOutput }: { adminRawOutput?: string | null }) {
  const [open, setOpen] = useState(false);
  if (!adminRawOutput) return null;
  return (
    <div className="mt-3">
      <button
        onClick={() => setOpen(v => !v)}
        className="flex items-center gap-1.5 transition-opacity hover:opacity-70"
        style={{ color: "rgba(255,165,0,0.55)", background: "none", border: "none", cursor: "pointer", fontFamily: "ui-monospace, monospace", fontSize: "10px", letterSpacing: "0.05em" }}
        data-testid="toggle-raw-trace"
      >
        {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        Raw phase trace
      </button>
      {open && (
        <pre
          className="text-xs font-mono leading-relaxed rounded-lg p-4 overflow-auto mt-2"
          style={{
            background: "rgba(255,165,0,0.025)",
            color: "rgba(255,255,255,0.52)",
            border: "1px solid rgba(255,165,0,0.09)",
            maxHeight: "520px",
            whiteSpace: "pre-wrap",
            wordBreak: "break-word",
          }}
          data-testid="admin-raw-trace-text"
        >
          {adminRawOutput}
        </pre>
      )}
    </div>
  );
}

function Section1FinalDecision({ data }: { data: AdminSessionData }) {
  return (
    <AdminSection icon={FileText} title="Final Decision Output" subtitle="User-facing answer — identical to what the public sees" testId="admin-section-1-decision" defaultOpen>
      <AdminField label="Session Status" value={data.status} />
      <AdminField label="Output Status" value={data.outputStatus ?? "N/A"} />
      <AdminField label="Display Mode" value={data.displayMode} />
      <AdminField label="Rendered Compression Level" value={data.renderedCompressionLevel} />
      {data.protocolOutput ? (
        <div>
          <span className="text-[10px] uppercase tracking-widest font-medium block mb-2" style={{ color: "rgba(45,212,216,0.40)" }}>
            Final Answer
          </span>
          <pre
            className="text-xs font-mono leading-relaxed rounded-lg p-4 overflow-auto"
            style={{
              background: "rgba(0,0,0,0.35)",
              color: "rgba(255,255,255,0.70)",
              border: "1px solid rgba(45,212,216,0.08)",
              maxHeight: "400px",
              whiteSpace: "pre-wrap",
              wordBreak: "break-word",
            }}
            data-testid="admin-protocol-output-text"
          >
            {data.protocolOutput}
          </pre>
          <RawTraceToggle adminRawOutput={data.adminRawOutput} />
        </div>
      ) : (
        <div className="space-y-2">
          <div className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>
            No protocol output available for this session.
          </div>
          <RawTraceToggle adminRawOutput={data.adminRawOutput} />
        </div>
      )}
    </AdminSection>
  );
}

function Section2ConfidenceBreakdown({ data }: { data: AdminSessionData }) {
  const ts = data.trustSignals;
  const level = ts?.confidenceLevel;
  const justification = ts?.confidenceJustification;
  const uncertaintyAnalysis = ts?.uncertaintyAnalysis;
  const qgPassed = ts?.qualityGatePassed;
  const score = data.integrityScore;
  const valueScore = ts?.valuePerRunScore;

  const levelColor = level === "High" ? "#22c55e" : level === "Low" ? "#ef4444" : "#facc15";

  return (
    <AdminSection icon={BarChart3} title="Confidence Breakdown" subtitle="Numeric score, category, certainty drivers, uncertainty sources" testId="admin-section-2-confidence">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        {level && (
          <div
            className="rounded-lg px-3 py-2.5 text-center"
            style={{ background: `${levelColor}10`, border: `1px solid ${levelColor}30` }}
            data-testid="admin-confidence-level"
          >
            <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Confidence</div>
            <div className="text-sm font-bold font-mono" style={{ color: levelColor }}>{level}</div>
          </div>
        )}
        <div
          className="rounded-lg px-3 py-2.5 text-center"
          style={{ background: "rgba(45,212,216,0.05)", border: "1px solid rgba(45,212,216,0.15)" }}
          data-testid="admin-integrity-score"
        >
          <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Completion</div>
          <div className="text-sm font-bold font-mono" style={{ color: "rgba(45,212,216,0.85)" }}>{score ?? 0}%</div>
        </div>
        {qgPassed !== undefined && (
          <div
            className="rounded-lg px-3 py-2.5 text-center"
            style={{
              background: qgPassed ? "rgba(34,197,94,0.06)" : "rgba(239,68,68,0.06)",
              border: `1px solid ${qgPassed ? "rgba(34,197,94,0.20)" : "rgba(239,68,68,0.20)"}`,
            }}
            data-testid="admin-quality-gate"
          >
            <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Quality Gate</div>
            <div className="text-sm font-bold font-mono" style={{ color: qgPassed ? "#22c55e" : "#ef4444" }}>{qgPassed ? "PASS" : "FAIL"}</div>
          </div>
        )}
        {valueScore !== undefined && (
          <div
            className="rounded-lg px-3 py-2.5 text-center"
            style={{ background: "rgba(45,212,216,0.05)", border: "1px solid rgba(45,212,216,0.15)" }}
            data-testid="admin-value-score"
          >
            <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Value Score</div>
            <div className="text-sm font-bold font-mono" style={{ color: "rgba(45,212,216,0.85)" }}>{valueScore}/100</div>
          </div>
        )}
      </div>

      {justification && <AdminField label="How Confidence Was Determined" value={justification} mono={false} />}
      {uncertaintyAnalysis?.assumptions && uncertaintyAnalysis.assumptions.length > 0 && (
        <AdminList label="Certainty Drivers (Assumptions Made)" items={uncertaintyAnalysis.assumptions} />
      )}
      {uncertaintyAnalysis?.unknowns && uncertaintyAnalysis.unknowns.length > 0 && (
        <AdminList label="Uncertainty Sources (Key Unknowns)" items={uncertaintyAnalysis.unknowns} />
      )}
      {uncertaintyAnalysis?.failurePoints && uncertaintyAnalysis.failurePoints.length > 0 && (
        <AdminList label="Failure Points" items={uncertaintyAnalysis.failurePoints} />
      )}
      {ts?.simulatedMemoryNote && <AdminField label="Simulated Memory Note" value={ts.simulatedMemoryNote} />}
    </AdminSection>
  );
}

function Section3StabilityConflict({ data }: { data: AdminSessionData }) {
  const contradictionFlags = data.trustSignals?.contradictionFlags ?? [];
  const decisionStateAudit = data.decisionStateAudit;
  const overrideAuditTrail = decisionStateAudit?.overrideAuditTrail ?? [];
  const authorityState = decisionStateAudit?.authorityState;
  const pressureState = decisionStateAudit?.pressureState;

  return (
    <AdminSection icon={GitBranch} title="Decision Stability + Conflict Analysis" subtitle="Stability across reasoning paths, competing conclusions, internal disagreement" testId="admin-section-3-stability">
      {contradictionFlags.length > 0 ? (
        <div className="space-y-3 mb-4">
          <span className="text-[10px] uppercase tracking-widest font-medium block" style={{ color: "rgba(45,212,216,0.40)" }}>
            Contradiction Flags ({contradictionFlags.length})
          </span>
          {contradictionFlags.map((flag, i) => (
            <div
              key={flag.id ?? i}
              className="rounded-lg p-3"
              style={{ background: "rgba(250,204,21,0.04)", border: "1px solid rgba(250,204,21,0.12)" }}
              data-testid={`admin-contradiction-${i}`}
            >
              <div className="text-xs font-mono font-bold mb-1" style={{ color: "rgba(250,204,21,0.8)" }}>
                Tension: {flag.tension}
              </div>
              <div className="text-xs font-mono mb-0.5" style={{ color: "rgba(255,255,255,0.55)" }}>
                Assumption made: {flag.assumptionMade}
              </div>
              <div className="text-xs font-mono mb-0.5" style={{ color: "rgba(255,255,255,0.45)" }}>
                Alternative interpretation: {flag.alternativeInterpretation}
              </div>
              {flag.sourcePhases && flag.sourcePhases.length > 0 && (
                <div className="text-[11px] font-mono mt-1" style={{ color: "rgba(45,212,216,0.35)" }}>
                  Source phases: {flag.sourcePhases.join(", ")}
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="mb-3 text-sm font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>
          No contradiction flags recorded. Reasoning paths converged without detected internal disagreement.
        </div>
      )}

      {authorityState !== undefined && authorityState !== null && (
        <div className="mb-3">
          <span className="text-[10px] uppercase tracking-widest font-medium block mb-1.5" style={{ color: "rgba(45,212,216,0.40)" }}>
            Authority State
          </span>
          <pre
            className="text-[11px] font-mono rounded p-3 overflow-auto"
            style={{ background: "rgba(0,0,0,0.25)", color: "rgba(255,255,255,0.55)", border: "1px solid rgba(45,212,216,0.07)", maxHeight: "150px" }}
          >
            {JSON.stringify(authorityState, null, 2)}
          </pre>
        </div>
      )}

      {pressureState !== undefined && pressureState !== null && (
        <div className="mb-3">
          <span className="text-[10px] uppercase tracking-widest font-medium block mb-1.5" style={{ color: "rgba(45,212,216,0.40)" }}>
            Pressure State
          </span>
          <pre
            className="text-[11px] font-mono rounded p-3 overflow-auto"
            style={{ background: "rgba(0,0,0,0.25)", color: "rgba(255,255,255,0.55)", border: "1px solid rgba(45,212,216,0.07)", maxHeight: "150px" }}
          >
            {JSON.stringify(pressureState, null, 2)}
          </pre>
        </div>
      )}

      {overrideAuditTrail.length > 0 && (
        <div>
          <span className="text-[10px] uppercase tracking-widest font-medium block mb-1.5" style={{ color: "rgba(45,212,216,0.40)" }}>
            Override Audit Trail ({overrideAuditTrail.length} events)
          </span>
          <div className="space-y-1.5">
            {overrideAuditTrail.map((entry, i) => (
              <div
                key={i}
                className="text-[11px] font-mono px-3 py-1.5 rounded"
                style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.08)", color: "rgba(255,255,255,0.55)" }}
                data-testid={`admin-override-${i}`}
              >
                {JSON.stringify(entry)}
              </div>
            ))}
          </div>
        </div>
      )}
    </AdminSection>
  );
}

function getPhaseStatusLabel(state: string): { label: string; color: string } {
  switch (state) {
    case "complete": return { label: "PASS", color: "rgba(45,212,216,0.95)" };
    case "retry": return { label: "RETRY", color: "rgba(255,191,0,0.85)" };
    case "hardlock": return { label: "FAIL", color: "rgba(255,92,92,0.85)" };
    case "skipped": return { label: "SKIPPED", color: "rgba(255,255,255,0.30)" };
    case "pending": return { label: "PENDING", color: "rgba(255,255,255,0.20)" };
    default: return { label: state.toUpperCase(), color: "rgba(255,255,255,0.40)" };
  }
}

/** Task #2699 — format a millisecond count for compact display in the trace. */
function fmtMs(ms: number | null | undefined): string {
  if (ms == null) return "—";
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function Section4ExecutionTrace({
  phaseTimeline,
  phaseTimingsMap,
}: {
  phaseTimeline: PhaseTimelineEntry[];
  phaseTimingsMap: Record<string, PhaseTimingSegments>;
}) {
  return (
    <AdminSection icon={Activity} title="Execution Trace" subtitle="Phase-by-phase list: PASS / RETRY / FAIL / SKIPPED per phase" testId="admin-section-4-trace">
      {phaseTimeline.length === 0 ? (
        <div className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>No phase timeline data available.</div>
      ) : (
        <div className="space-y-0.5" data-testid="admin-execution-trace-list">
          {phaseTimeline.map((phase, idx) => {
            const { label, color } = getPhaseStatusLabel(phase.state);
            const phaseNum = typeof phase.phaseNumber === "number" ? phase.phaseNumber : idx + 1;
            const phaseKey = String(phaseNum);
            const phaseInfo = PHASE_INFO[phaseKey];
            const phaseName = phaseInfo?.name ?? `Phase ${phaseNum}`;
            const isDimPhase = phase.state === "skipped" || phase.state === "pending";
            // Task #2699 — resolve timing data by phaseId (e.g. "phase_1") or
            // by sequential index so data still shows when phaseId is absent.
            const phaseId = (phase as { phaseId?: string }).phaseId;
            const timings = phaseId
              ? phaseTimingsMap[phaseId] ?? phaseTimingsMap[`phase_${phaseNum}`]
              : phaseTimingsMap[`phase_${phaseNum}`];
            const hasTimings = timings && timings.total_phase_duration_ms != null;

            return (
              <div
                key={idx}
                className="rounded overflow-hidden"
                style={{ background: "rgba(0,0,0,0.20)", border: "1px solid rgba(255,255,255,0.04)" }}
                data-testid={`admin-trace-phase-${phaseNum}`}
              >
                <div className="flex items-center gap-3 px-3 py-2">
                  <div
                    className="w-6 h-6 rounded flex items-center justify-center text-[11px] font-mono font-bold shrink-0"
                    style={{
                      background: isDimPhase ? "rgba(255,255,255,0.05)" : color,
                      color: isDimPhase ? "rgba(255,255,255,0.35)" : "#0a0e14",
                    }}
                  >
                    {phaseNum}
                  </div>
                  <div
                    className="text-[11px] font-mono font-bold shrink-0 w-14"
                    style={{ color }}
                  >
                    {label}
                  </div>
                  <div className="text-[11px] font-mono flex-1 truncate" style={{ color: "rgba(255,255,255,0.55)" }}>
                    {phaseName}
                  </div>
                  {hasTimings && (
                    <div
                      className="text-[10px] font-mono shrink-0 px-1.5 py-0.5 rounded"
                      style={{ color: "rgba(45,212,216,0.55)", background: "rgba(45,212,216,0.04)" }}
                      data-testid={`admin-trace-total-ms-${phaseNum}`}
                    >
                      {fmtMs(timings!.total_phase_duration_ms)}
                    </div>
                  )}
                  {phase.retries > 0 && (
                    <div
                      className="text-[10px] font-mono shrink-0 px-1.5 py-0.5 rounded"
                      style={{
                        background: (phase.externalConstraintRetries ?? 0) >= phase.retries
                          ? "rgba(96,165,250,0.08)"
                          : "rgba(255,191,0,0.08)",
                        color: (phase.externalConstraintRetries ?? 0) >= phase.retries
                          ? "rgba(96,165,250,0.7)"
                          : "rgba(255,191,0,0.75)",
                        border: `1px solid ${(phase.externalConstraintRetries ?? 0) >= phase.retries
                          ? "rgba(96,165,250,0.15)"
                          : "rgba(255,191,0,0.15)"}`,
                      }}
                      data-testid={`admin-trace-retries-${phaseNum}`}
                    >
                      ×{phase.retries}{(phase.externalConstraintRetries ?? 0) > 0 ? " (†ext)" : ""}
                    </div>
                  )}
                </div>
                {/* Task #2699 — four-segment timing breakdown row */}
                {hasTimings && (
                  <div
                    className="flex items-center gap-3 px-3 pb-2 pl-12"
                    data-testid={`admin-trace-timing-${phaseNum}`}
                  >
                    <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.30)" }}>
                      llm {fmtMs(timings!.llm_duration_ms)}
                    </span>
                    <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.18)" }}>·</span>
                    <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.30)" }}>
                      val {fmtMs(timings!.validation_duration_ms)}
                    </span>
                    <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.18)" }}>·</span>
                    <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.30)" }}>
                      wait {fmtMs(timings!.queue_wait_ms)}
                    </span>
                    <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.18)" }}>·</span>
                    <span className="text-[10px] font-mono" style={{ color: "rgba(255,255,255,0.30)" }}>
                      backoff {fmtMs(timings!.retry_backoff_ms)}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </AdminSection>
  );
}

function Section5RetryLog({ data }: { data: AdminSessionData }) {
  const totalRetries = data.totalRetries ?? 0;
  const externalConstraintRetries = data.externalConstraintRetries ?? 0;
  const contentRetries = data.contentRetries ?? 0;
  const phaseTimeline = data.phaseTimeline ?? [];

  const phasesWithRetries = phaseTimeline.filter(p => p.retries > 0);

  return (
    <AdminSection icon={RefreshCw} title="Retry + Correction Log" subtitle="Retry count, per-retry reason, resolution outcome" testId="admin-section-5-retry">
      <div className="grid grid-cols-3 gap-3 mb-4">
        <div className="rounded-lg px-3 py-2.5 text-center" style={{ background: "rgba(255,191,0,0.05)", border: "1px solid rgba(255,191,0,0.15)" }}>
          <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Total Retries</div>
          <div className="text-lg font-bold font-mono" style={{ color: "rgba(255,191,0,0.85)" }} data-testid="admin-total-retries">{totalRetries}</div>
        </div>
        <div className="rounded-lg px-3 py-2.5 text-center" style={{ background: "rgba(96,165,250,0.05)", border: "1px solid rgba(96,165,250,0.15)" }}>
          <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>External Constraint</div>
          <div className="text-lg font-bold font-mono" style={{ color: "rgba(96,165,250,0.80)" }} data-testid="admin-external-retries">{externalConstraintRetries}</div>
        </div>
        <div className="rounded-lg px-3 py-2.5 text-center" style={{ background: "rgba(239,68,68,0.05)", border: "1px solid rgba(239,68,68,0.15)" }}>
          <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Content Retries</div>
          <div className="text-lg font-bold font-mono" style={{ color: "rgba(239,68,68,0.80)" }} data-testid="admin-content-retries">{contentRetries}</div>
        </div>
      </div>

      {phasesWithRetries.length === 0 ? (
        <div className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>No retries recorded. All phases passed on first attempt.</div>
      ) : (
        <div className="space-y-2">
          <span className="text-[10px] uppercase tracking-widest font-medium block" style={{ color: "rgba(45,212,216,0.40)" }}>
            Phases Requiring Retries
          </span>
          {phasesWithRetries.map((phase, idx) => {
            const phaseNum = typeof phase.phaseNumber === "number" ? phase.phaseNumber : idx + 1;
            const phaseKey = String(phaseNum);
            const phaseInfo = PHASE_INFO[phaseKey];
            const phaseName = phaseInfo?.name ?? `Phase ${phaseNum}`;
            const extCount = phase.externalConstraintRetries ?? 0;
            const isExternal = extCount >= phase.retries;
            const isPartialExternal = extCount > 0 && !isExternal;

            return (
              <div
                key={idx}
                className="rounded-lg p-3"
                style={{ background: "rgba(0,0,0,0.20)", border: "1px solid rgba(255,255,255,0.06)" }}
                data-testid={`admin-retry-phase-${phaseNum}`}
              >
                <div className="flex items-center gap-2 mb-1">
                  <div
                    className="w-5 h-5 rounded text-[10px] font-mono font-bold flex items-center justify-center shrink-0"
                    style={{ background: "rgba(255,191,0,0.15)", color: "rgba(255,191,0,0.85)" }}
                  >
                    {phaseNum}
                  </div>
                  <span className="text-xs font-mono font-semibold" style={{ color: "rgba(255,255,255,0.70)" }}>{phaseName}</span>
                  <span className="ml-auto text-xs font-mono font-bold" style={{ color: "rgba(255,191,0,0.85)" }}>
                    ×{phase.retries}
                  </span>
                </div>
                <div className="text-[11px] font-mono pl-7" style={{ color: "rgba(255,255,255,0.45)" }}>
                  {isExternal
                    ? `${phase.retries} external constraint ${phase.retries === 1 ? "retry" : "retries"} — not penalized (rule-based enforcement, not content failure)`
                    : isPartialExternal
                      ? `${phase.retries} ${phase.retries === 1 ? "retry" : "retries"} total — ${extCount} external constraint, ${phase.retries - extCount} content ${phase.retries - extCount === 1 ? "retry" : "retries"}`
                      : `${phase.retries} content ${phase.retries === 1 ? "retry" : "retries"} — quality standards not met on first attempt`}
                </div>
                <div className="text-[11px] font-mono pl-7 mt-0.5" style={{ color: phase.state === "complete" ? "rgba(45,212,216,0.55)" : "rgba(255,92,92,0.55)" }}>
                  Resolution: {phase.state === "complete" ? "Passed after retries" : phase.state === "hardlock" ? "Failed — hardlock triggered" : phase.state === "skipped" ? "Skipped after retries" : "Pending"}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </AdminSection>
  );
}

function Section6FailureLimitation({ data }: { data: AdminSessionData }) {
  const hardlockReason = data.hardlockReason;
  const phaseTimeline = data.phaseTimeline ?? [];
  const failedPhases = phaseTimeline.filter(p => p.state === "hardlock");
  const uncertaintyAnalysis = data.trustSignals?.uncertaintyAnalysis;

  return (
    <AdminSection icon={AlertOctagon} title="Failure &amp; Limitation Analysis" subtitle="Failure modes, blind spots, dependency conditions, edge cases" testId="admin-section-6-failure">
      {hardlockReason && (
        <div className="mb-4 rounded-lg p-3" style={{ background: "rgba(239,68,68,0.05)", border: "1px solid rgba(239,68,68,0.15)" }}>
          <div className="text-[10px] uppercase tracking-widest mb-1" style={{ color: "rgba(239,68,68,0.60)" }}>Hardlock Reason</div>
          <div className="text-sm font-mono" style={{ color: "rgba(255,255,255,0.70)" }} data-testid="admin-hardlock-reason">{hardlockReason}</div>
        </div>
      )}

      {failedPhases.length > 0 ? (
        <div className="mb-4">
          <span className="text-[10px] uppercase tracking-widest font-medium block mb-2" style={{ color: "rgba(45,212,216,0.40)" }}>
            Phases That Failed ({failedPhases.length})
          </span>
          {failedPhases.map((phase, idx) => {
            const phaseNum = typeof phase.phaseNumber === "number" ? phase.phaseNumber : idx;
            const phaseKey = String(phaseNum);
            const phaseInfo = PHASE_INFO[phaseKey];
            return (
              <div key={idx} className="flex gap-2 items-start mb-1.5" data-testid={`admin-failed-phase-${phaseNum}`}>
                <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: "rgba(239,68,68,0.65)" }} />
                <span className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.60)" }}>
                  Phase {phaseNum}: {phaseInfo?.name ?? `Phase ${phaseNum}`}
                  {phase.retries > 0 && ` (after ${phase.retries} ${phase.retries === 1 ? "retry" : "retries"})`}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="mb-3 text-sm font-mono" style={{ color: "rgba(255,255,255,0.35)" }}>
          No phase failures recorded. All executed phases resolved.
        </div>
      )}

      {uncertaintyAnalysis?.failurePoints && uncertaintyAnalysis.failurePoints.length > 0 && (
        <AdminList label="Dependency Conditions / Failure Points" items={uncertaintyAnalysis.failurePoints} />
      )}

      {data.failureReason && <AdminField label="Output Failure Reason" value={data.failureReason} />}

      <div className="mt-2">
        <span className="text-[10px] uppercase tracking-widest font-medium block mb-1.5" style={{ color: "rgba(45,212,216,0.40)" }}>
          System-Level Edge Cases (Applicable to All Sessions)
        </span>
        <ul className="space-y-1">
          {[
            "Model output may vary across sessions even with identical input — controlled via seeded prompt constraints",
            "External constraint retries are rule-enforced and do not reflect content quality degradation",
            "Skipped phases are bypassed based on route profile — not all phases are required for every route",
            "Confidence level is derived from multiple signals including validator results and uncertainty analysis",
          ].map((point, i) => (
            <li key={i} className="flex gap-2 text-[11px] font-mono" style={{ color: "rgba(255,255,255,0.45)" }}>
              <span className="shrink-0 mt-1.5 w-1 h-1 rounded-full" style={{ background: "rgba(255,255,255,0.20)" }} />
              {point}
            </li>
          ))}
        </ul>
      </div>
    </AdminSection>
  );
}

// Task #923 — Surface canonical TerminalAssessment so admins can see
// at a glance *why* a run landed in PROVISIONAL vs FAILED, and whether
// the failure was on the answer path or the certification path.
const DELIVERY_TIER_COLORS: Record<DeliveryTier, { fg: string; bg: string; border: string; icon: typeof CheckCircle2 }> = {
  certified:          { fg: "rgba(45,212,216,0.90)",  bg: "rgba(45,212,216,0.06)",   border: "rgba(45,212,216,0.25)",   icon: CheckCircle2 },
  advisory:           { fg: "rgba(255,191,0,0.90)",  bg: "rgba(255,191,0,0.06)",   border: "rgba(255,191,0,0.25)",   icon: AlertTriangle },
  withheld:           { fg: "rgba(239,68,68,0.90)",  bg: "rgba(239,68,68,0.06)",   border: "rgba(239,68,68,0.25)",   icon: XCircle },
};

function Section6bDeliveryTier({ data }: { data: AdminSessionData }) {
  const ta = data.terminalAssessment;
  if (!ta) return null;
  const tone = DELIVERY_TIER_COLORS[ta.delivery_tier];
  const ToneIcon = tone.icon;
  return (
    <AdminSection
      icon={Target}
      title="Delivery Tier &amp; Blocking Failures"
      subtitle="Canonical tier + answer-path vs cert-path failure split (Task #911 / #923)"
      testId="admin-section-6b-delivery-tier"
      defaultOpen
    >
      <div
        className="rounded-lg px-3 py-2 flex items-start gap-2 mb-4"
        style={{ background: tone.bg, border: `1px solid ${tone.border}` }}
        data-testid="admin-delivery-tier-banner"
      >
        <ToneIcon className="w-4 h-4 mt-0.5 shrink-0" style={{ color: tone.fg }} />
        <div className="min-w-0 flex-1">
          <div
            className="text-sm font-semibold font-mono"
            style={{ color: tone.fg }}
            data-testid="admin-delivery-tier-label"
          >
            Delivery Tier: {ta.delivery_tier}
          </div>
          <div
            className="text-[11px] mt-0.5 leading-relaxed"
            style={{ color: "rgba(255,255,255,0.55)" }}
          >
            Usable answer: <span data-testid="admin-delivery-tier-usable">{ta.usable_answer_exists ? "Yes" : "No"}</span>
            {" · "}
            Certification passed: <span data-testid="admin-delivery-tier-cert">{ta.certification_passed ? "Yes" : "No"}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
        <div
          className="rounded-lg p-3"
          style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.15)" }}
          data-testid="admin-answer-critical-failures"
        >
          <div className="text-[10px] uppercase tracking-widest mb-1.5" style={{ color: "rgba(239,68,68,0.85)" }}>
            Answer-Critical Failures ({ta.answer_critical_failures.length})
          </div>
          <div className="text-[10px] mb-2" style={{ color: "rgba(255,255,255,0.40)" }}>
            Destroy usability → route to FAILED.
          </div>
          {ta.answer_critical_failures.length === 0 ? (
            <div className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.40)" }}>None</div>
          ) : (
            <ul className="space-y-1">
              {ta.answer_critical_failures.map((f, i) => (
                <li key={i} className="flex gap-2 text-xs font-mono" style={{ color: "rgba(255,255,255,0.78)" }} data-testid={`admin-answer-critical-${i}`}>
                  <span className="shrink-0 mt-1.5 w-1 h-1 rounded-full" style={{ background: "rgba(239,68,68,0.55)" }} />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div
          className="rounded-lg p-3"
          style={{ background: "rgba(255,191,0,0.04)", border: "1px solid rgba(255,191,0,0.15)" }}
          data-testid="admin-non-answer-critical-failures"
        >
          <div className="text-[10px] uppercase tracking-widest mb-1.5" style={{ color: "rgba(255,191,0,0.90)" }}>
            Non-Answer-Critical Failures ({ta.non_answer_critical_failures.length})
          </div>
          <div className="text-[10px] mb-2" style={{ color: "rgba(255,255,255,0.40)" }}>
            Block certification but preserve usability → route to PROVISIONAL.
          </div>
          {ta.non_answer_critical_failures.length === 0 ? (
            <div className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.40)" }}>None</div>
          ) : (
            <ul className="space-y-1">
              {ta.non_answer_critical_failures.map((f, i) => (
                <li key={i} className="flex gap-2 text-xs font-mono" style={{ color: "rgba(255,255,255,0.78)" }} data-testid={`admin-non-answer-critical-${i}`}>
                  <span className="shrink-0 mt-1.5 w-1 h-1 rounded-full" style={{ background: "rgba(255,191,0,0.55)" }} />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div
        className="rounded-lg p-3"
        style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(45,212,216,0.10)" }}
        data-testid="admin-blocking-failures"
      >
        <div className="text-[10px] uppercase tracking-widest mb-1.5" style={{ color: "rgba(45,212,216,0.65)" }}>
          All Blocking Failures (union — {ta.blocking_failures.length})
        </div>
        {ta.blocking_failures.length === 0 ? (
          <div className="text-xs font-mono" style={{ color: "rgba(255,255,255,0.40)" }}>None</div>
        ) : (
          <ul className="space-y-1">
            {ta.blocking_failures.map((f, i) => (
              <li key={i} className="flex gap-2 text-xs font-mono" style={{ color: "rgba(255,255,255,0.65)" }} data-testid={`admin-blocking-${i}`}>
                <span className="shrink-0 mt-1.5 w-1 h-1 rounded-full" style={{ background: "rgba(45,212,216,0.40)" }} />
                <span>{f}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AdminSection>
  );
}

function Section7InputSufficiency({ data }: { data: AdminSessionData }) {
  const uncertaintyAnalysis = data.trustSignals?.uncertaintyAnalysis;
  const selfCorrectionReport = data.selfCorrectionReport;
  const autoCorrected = data.autoCorrected;
  const autoCorrectionNote = data.autoCorrectionNote;

  return (
    <AdminSection icon={Inbox} title="Input Sufficiency" subtitle="Input adequacy, assumptions required, missing or ambiguous inputs" testId="admin-section-7-input">
      <div className="flex items-center gap-2 mb-4">
        {autoCorrected ? (
          <div className="flex items-center gap-2 rounded-lg px-3 py-2" style={{ background: "rgba(255,191,0,0.06)", border: "1px solid rgba(255,191,0,0.15)" }}>
            <AlertTriangle className="w-3.5 h-3.5" style={{ color: "rgba(255,191,0,0.70)" }} />
            <span className="text-sm font-mono" style={{ color: "rgba(255,191,0,0.85)" }}>
              Input was auto-corrected before execution
              {autoCorrectionNote ? ` — ${autoCorrectionNote}` : ""}
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-lg px-3 py-2" style={{ background: "rgba(45,212,216,0.04)", border: "1px solid rgba(45,212,216,0.12)" }}>
            <CheckCircle2 className="w-3.5 h-3.5" style={{ color: "rgba(45,212,216,0.70)" }} />
            <span className="text-sm font-mono" style={{ color: "rgba(45,212,216,0.80)" }}>Input accepted without modification</span>
          </div>
        )}
      </div>

      {uncertaintyAnalysis?.assumptions && uncertaintyAnalysis.assumptions.length > 0 && (
        <AdminList label="Assumptions Required to Proceed" items={uncertaintyAnalysis.assumptions} />
      )}

      {uncertaintyAnalysis?.unknowns && uncertaintyAnalysis.unknowns.length > 0 && (
        <AdminList label="Missing or Ambiguous Inputs (Key Unknowns)" items={uncertaintyAnalysis.unknowns} />
      )}

      {selfCorrectionReport && (
        <div className="mt-3">
          <span className="text-[10px] uppercase tracking-widest font-medium block mb-2" style={{ color: "rgba(45,212,216,0.40)" }}>
            Self-Correction Details
          </span>
          {selfCorrectionReport.recoveryReason && (
            <AdminField label="Recovery Reason" value={selfCorrectionReport.recoveryReason} />
          )}
          {selfCorrectionReport.correctionApplied && (
            <AdminField label="Correction Applied" value={selfCorrectionReport.correctionApplied} />
          )}
          {selfCorrectionReport.missingElements && selfCorrectionReport.missingElements.length > 0 && (
            <AdminList label="Missing Elements Detected" items={selfCorrectionReport.missingElements} />
          )}
          <AdminField
            label="Correction Changed Outcome"
            value={selfCorrectionReport.correctionChangedOutcome ? "Yes — task type was reclassified" : "No — original classification preserved"}
          />
          {selfCorrectionReport.recoverabilityScore !== null && selfCorrectionReport.recoverabilityScore !== undefined && (
            <AdminField label="Recoverability Score" value={`${selfCorrectionReport.recoverabilityScore}/100`} />
          )}
        </div>
      )}

      {data.sourceDocumentMeta && (
        <div className="mt-3">
          <span className="text-[10px] uppercase tracking-widest font-medium block mb-1.5" style={{ color: "rgba(45,212,216,0.40)" }}>
            Attached Source Document
          </span>
          <div
            className="flex flex-wrap items-center gap-2 text-[11px] font-mono rounded-lg px-3 py-2"
            style={{ background: "rgba(0,0,0,0.25)", border: "1px solid rgba(255,255,255,0.06)" }}
            data-testid="admin-source-document-meta"
          >
            <span style={{ color: "rgba(255,255,255,0.75)" }}>{data.sourceDocumentMeta.filename}</span>
            <span style={{ color: "rgba(255,255,255,0.25)" }}>·</span>
            <span style={{ color: "rgba(255,255,255,0.45)" }}>{data.sourceDocumentMeta.charCount.toLocaleString()} chars</span>
            <span style={{ color: "rgba(255,255,255,0.25)" }}>·</span>
            <span style={{ color: "rgba(255,255,255,0.30)" }}>ID #{data.sourceDocumentMeta.id}</span>
          </div>
        </div>
      )}
      {data.userInput && (
        <div className="mt-3">
          <span className="text-[10px] uppercase tracking-widest font-medium block mb-1.5" style={{ color: "rgba(45,212,216,0.40)" }}>
            Original User Input (Full)
          </span>
          <pre
            className="text-[11px] font-mono rounded-lg p-3 overflow-auto"
            style={{
              background: "rgba(0,0,0,0.25)",
              color: "rgba(255,255,255,0.55)",
              border: "1px solid rgba(255,255,255,0.06)",
              maxHeight: "200px",
              whiteSpace: "pre-wrap",
            }}
            data-testid="admin-user-input-full"
          >
            {data.userInput}
          </pre>
        </div>
      )}
    </AdminSection>
  );
}

function Section8Certification({ data }: { data: AdminSessionData }) {
  const proof = data.proof;
  const ts = data.trustSignals;
  const integrityScore = data.integrityScore ?? 0;
  const certTier = data.certificationTier;
  const qgPassed = ts?.qualityGatePassed;
  const completedCount = data.completedCount ?? 0;
  const routePhaseCount = data.routePhaseCount ?? 0;

  // Task #602: five separated report state fields
  const rs = data.reportState;
  const structuralColor = rs?.structuralIntegrity === "pass" ? "rgba(45,212,216,0.85)"
    : rs?.structuralIntegrity === "degraded" ? "rgba(255,191,0,0.85)"
    : rs?.structuralIntegrity === "fail" ? "hsl(var(--destructive))"
    : "rgba(255,255,255,0.5)";
  const qualityColor = rs?.answerQuality === "pass" ? "rgba(34,197,94,0.90)"
    : rs?.answerQuality === "fail" ? "rgba(239,68,68,0.85)"
    : "rgba(255,255,255,0.5)";
  const certColor = rs?.certificationStatus === "certified" ? "rgba(45,212,216,0.85)"
    : rs?.certificationStatus === "uncertified" ? "rgba(239,68,68,0.85)"
    : "rgba(255,255,255,0.5)";
  const deliveryColor = rs?.releaseStatus === "released" ? "rgba(45,212,216,0.85)"
    : rs?.releaseStatus === "advisory_only" ? "rgba(255,191,0,0.85)"
    : rs?.releaseStatus === "withheld" ? "rgba(239,68,68,0.85)"
    : "rgba(255,255,255,0.5)";

  // Task #747: plain-language certification depth banner — mirrors on-screen Attestation Summary.
  const certDepth = data.certificationDepth;
  const certLabel = data.certificationStatusLabel;
  const certDetail = data.certificationStatusDetail;
  const certPending = data.certificationPendingChecks ?? [];
  const depthAccent = certDepth === "full" ? "rgba(45,212,216,0.85)"
    : certDepth === "preliminary" ? "rgba(255,191,0,0.85)"
    : certDepth === "none" ? "rgba(239,68,68,0.85)"
    : "rgba(255,255,255,0.5)";
  const depthBg = certDepth === "full" ? "rgba(45,212,216,0.06)"
    : certDepth === "preliminary" ? "rgba(255,191,0,0.06)"
    : certDepth === "none" ? "rgba(239,68,68,0.05)"
    : "rgba(255,255,255,0.02)";
  const depthBorder = certDepth === "full" ? "rgba(45,212,216,0.20)"
    : certDepth === "preliminary" ? "rgba(255,191,0,0.25)"
    : certDepth === "none" ? "rgba(239,68,68,0.20)"
    : "rgba(255,255,255,0.08)";

  return (
    <AdminSection icon={Shield} title="System Validation / Certification" subtitle="Full certification data and quality gate results" testId="admin-section-8-certification">
      {certLabel && (
        <div
          className="rounded-lg px-3 py-2 flex items-start gap-2 mb-4"
          style={{ background: depthBg, border: `1px solid ${depthBorder}` }}
          data-testid="admin-certification-status-banner"
        >
          {certDepth === "full"
            ? <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" style={{ color: depthAccent }} />
            : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: depthAccent }} />}
          <div className="min-w-0 flex-1">
            <div
              className="text-sm font-semibold font-mono"
              style={{ color: depthAccent }}
              data-testid="admin-text-certification-status-label"
            >
              {certLabel}
            </div>
            {certDetail && (
              <div
                className="text-[11px] mt-0.5 leading-relaxed"
                style={{ color: "rgba(255,255,255,0.55)" }}
                data-testid="admin-text-certification-status-detail"
              >
                {certDetail}
              </div>
            )}
            {certPending.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1.5" data-testid="admin-certification-pending-checks">
                {certPending.map(check => (
                  <span
                    key={check}
                    className="text-[10px] font-mono px-1.5 py-0.5 rounded"
                    style={{ background: "rgba(255,191,0,0.10)", color: "rgba(255,191,0,0.85)", border: "1px solid rgba(255,191,0,0.20)" }}
                    data-testid={`admin-pending-check-${check.toLowerCase().replace(/\s+/g, "-")}`}
                  >
                    {check} pending
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
        <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(45,212,216,0.04)", border: "1px solid rgba(45,212,216,0.12)" }}>
          <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Completion Score</div>
          <div className="text-base font-bold font-mono" style={{ color: "rgba(45,212,216,0.85)" }}>{integrityScore}%</div>
        </div>
        <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(45,212,216,0.04)", border: "1px solid rgba(45,212,216,0.12)" }}>
          <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Phases Completed</div>
          <div className="text-base font-bold font-mono" style={{ color: "rgba(45,212,216,0.85)" }}>{completedCount}/{routePhaseCount}</div>
        </div>
        {certTier && (
          <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(45,212,216,0.04)", border: "1px solid rgba(45,212,216,0.12)" }}>
            <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Certification Tier</div>
            <div className="text-base font-bold font-mono" style={{ color: "rgba(45,212,216,0.85)" }}>{certTier}</div>
          </div>
        )}
      </div>

      {/* Task #602: five-field report state breakdown */}
      {rs && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(45,212,216,0.08)" }}>
            <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Run Status</div>
            <div className="text-sm font-bold font-mono capitalize" style={{ color: "rgba(45,212,216,0.75)" }} data-testid="admin-run-status">{rs.runStatus.replace("_", " ")}</div>
          </div>
          <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(45,212,216,0.08)" }}>
            <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Structural Integrity</div>
            <div className="text-sm font-bold font-mono capitalize" style={{ color: structuralColor }} data-testid="admin-structural-integrity">{rs.structuralIntegrity === "pass" ? "Intact" : rs.structuralIntegrity === "fail" ? "Failed" : rs.structuralIntegrity}</div>
          </div>
          <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(45,212,216,0.08)" }}>
            <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Answer Quality</div>
            <div className="text-sm font-bold font-mono uppercase" style={{ color: qualityColor }} data-testid="admin-answer-quality">{rs.answerQuality}</div>
          </div>
          <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(45,212,216,0.08)" }}>
            <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Certification Status</div>
            <div className="text-sm font-bold font-mono capitalize" style={{ color: certColor }} data-testid="admin-certification-status">{rs.certificationStatus}</div>
          </div>
        </div>
      )}

      <div
        className="mb-4 rounded-lg p-3"
        style={{
          background: qgPassed ? "rgba(34,197,94,0.04)" : "rgba(239,68,68,0.04)",
          border: `1px solid ${qgPassed ? "rgba(34,197,94,0.15)" : "rgba(239,68,68,0.15)"}`,
        }}
      >
        <div className="flex items-center gap-2 mb-1">
          {qgPassed
            ? <CheckCircle2 className="w-4 h-4" style={{ color: "rgba(34,197,94,0.75)" }} />
            : <XCircle className="w-4 h-4" style={{ color: "rgba(239,68,68,0.70)" }} />}
          <span className="text-sm font-mono font-bold" style={{ color: qgPassed ? "rgba(34,197,94,0.90)" : "rgba(239,68,68,0.85)" }}>
            Quality Gate {qgPassed ? "PASSED" : "FAILED / NOT MET"}
          </span>
        </div>
        <div className="text-[11px] font-mono pl-6" style={{ color: "rgba(255,255,255,0.45)" }}>
          {qgPassed
            ? "Output meets quality standards. All mandatory validators passed. Completion threshold reached."
            : "Output did not fully satisfy quality gate requirements. Review validator results and completion score for specifics."}
        </div>
      </div>

      <div className="space-y-2">
        {proof?.runId && <AdminField label="Run ID" value={proof.runId} />}
        {proof?.protocolVersion && <AdminField label="Protocol Version" value={proof.protocolVersion} />}
        {data.provider && <AdminField label="Provider" value={data.provider} />}
        {proof?.inputHash && <AdminField label="Input Hash" value={proof.inputHash} />}
        {proof?.executionHash && <AdminField label="Execution Hash" value={proof.executionHash} />}
        {proof?.hashChain?.rootHash && <AdminField label="Root Hash" value={proof.hashChain.rootHash} />}
        {proof?.hashChain?.chain && (
          <AdminField label="Hash Chain Length" value={`${proof.hashChain.chain.length} steps`} />
        )}
        {proof?.validationResult && <AdminField label="Validation Result" value={proof.validationResult} />}
        {data.routeProfile && <AdminField label="Route Profile" value={data.routeProfile} />}
        {certTier && <AdminField label="Certification Tier" value={certTier} />}
        {/* Task #602: Answer Delivery = explicit PASS/FAIL from delivery state; Release Gate = quality-governed */}
        {data.outputStatus && (
          <AdminField
            label="Answer Delivery"
            value={data.outputStatus === "delivered" ? "PASS" : data.outputStatus === "withheld" ? "FAIL — Withheld" : data.outputStatus === "missing" ? "FAIL — Missing" : data.outputStatus === "partial" ? "PARTIAL" : "FAIL — Structural"}
            valueColor={data.outputStatus === "delivered" ? "rgba(45,212,216,0.75)" : "rgba(239,68,68,0.75)"}
            testId="admin-answer-delivery"
          />
        )}
        {rs && <AdminField label="Release Gate" value={rs.releaseStatus.replace("_", " ")} valueColor={deliveryColor} testId="admin-release-gate" />}
        {data.reportSummary && <AdminField label="Report Verdict" value={data.reportSummary} />}
      </div>
    </AdminSection>
  );
}

function Section9SignalMap({ data }: { data: AdminSessionData }) {
  const ts = data.trustSignals;
  const confLevel = ts?.confidenceLevel ?? "";
  const confRaw = confLevel.toLowerCase();
  const isHigh = confRaw.includes("high");
  const isLow = confRaw.includes("low");

  const decisionLabel = data.status === "hardlocked" ? "Provisional" : isHigh ? "Clear" : isLow ? "Unclear" : "Mixed";
  const stabilityLabel = isHigh ? "Stable" : isLow ? "Fragile" : "Conditional";
  const pressureLabel = isHigh ? "Resilient" : isLow ? "Fragile" : "Moderate";

  const signals: Array<{ label: string; value: string; color: string; definition: string }> = [
    {
      label: "Decision",
      value: decisionLabel,
      color: data.status === "hardlocked" ? "rgba(255,191,0,0.85)" : isHigh ? "rgba(45,212,216,0.90)" : isLow ? "rgba(239,68,68,0.80)" : "rgba(45,212,216,0.80)",
      definition: "Decision reflects the overall protocol output status: Clear = unambiguous high-confidence output; Mixed = moderate confidence with caveats; Unclear = low confidence requiring review; Provisional = output held pending quality verification.",
    },
    {
      label: "Confidence",
      value: confLevel || (isHigh ? "High" : isLow ? "Low" : "Medium"),
      color: isHigh ? "rgba(34,197,94,0.90)" : isLow ? "rgba(239,68,68,0.80)" : "rgba(250,204,21,0.85)",
      definition: "Confidence is derived from the protocol's uncertainty analysis, quality gate result, and validator pass rate. High = all signals aligned; Medium = some uncertainty present; Low = significant unknowns or validator failures.",
    },
    {
      label: "Stability",
      value: stabilityLabel,
      color: isHigh ? "rgba(34,197,94,0.90)" : isLow ? "rgba(239,68,68,0.80)" : "rgba(250,204,21,0.85)",
      definition: "Stability measures whether the decision would hold under different but plausible reasoning paths. Stable = high convergence across paths; Conditional = path-dependent; Fragile = easily reversed by alternative interpretations.",
    },
    {
      label: "Pressure",
      value: pressureLabel,
      color: isHigh ? "rgba(34,197,94,0.90)" : isLow ? "rgba(239,68,68,0.80)" : "rgba(250,204,21,0.85)",
      definition: "Pressure indicates resistance to external challenge or new information. Resilient = holds under adversarial inputs; Moderate = may shift with significant counter-evidence; Fragile = vulnerable to reframing or incomplete inputs.",
    },
  ];

  return (
    <AdminSection icon={Map} title="Signal Map" subtitle="Decision, Confidence, Stability, Pressure — each defined once" testId="admin-section-9-signal-map">
      <div className="space-y-3">
        {signals.map(({ label, value, color, definition }) => (
          <div
            key={label}
            className="rounded-lg p-3"
            style={{ background: "rgba(0,0,0,0.20)", border: "1px solid rgba(255,255,255,0.06)" }}
            data-testid={`admin-signal-${label.toLowerCase()}`}
          >
            <div className="flex items-center gap-3 mb-1.5">
              <span className="text-[10px] uppercase tracking-widest font-medium w-20 shrink-0" style={{ color: "rgba(255,255,255,0.35)" }}>
                {label}
              </span>
              <span
                className="text-sm font-mono font-bold px-2 py-0.5 rounded-full"
                style={{
                  color,
                  background: color.replace(/0\.\d{2}\)$/, "0.08)"),
                  border: `1px solid ${color.replace(/0\.\d{2}\)$/, "0.20)")}`,
                }}
              >
                {value}
              </span>
            </div>
            <div className="text-[11px] font-mono leading-relaxed" style={{ color: "rgba(255,255,255,0.42)" }}>
              {definition}
            </div>
          </div>
        ))}
      </div>
    </AdminSection>
  );
}

function Section10ConvergenceEngine({ data }: { data: AdminSessionData }) {
  const conv = data.decisionConvergence;
  if (!conv) return null;

  const failed = conv.status === "failed";
  const diverged = !failed && conv.divergenceFlag;
  const winner = conv.postNormalizationWinner;
  const primary = conv.primaryDecision;
  const sortedScores = [...(conv.allScores ?? [])].sort((a, b) => b.normalizedScore - a.normalizedScore);

  const accentColor = failed
    ? "rgba(239,68,68,0.85)"
    : diverged
    ? "rgba(250,204,21,0.85)"
    : "rgba(34,197,94,0.85)";

  const statusLabel = failed ? "ENGINE FAILED" : diverged ? "DIVERGENCE DETECTED" : "CONVERGED";
  const StatusIcon = failed ? XCircle : diverged ? AlertTriangle : CheckCircle2;

  return (
    <AdminSection
      icon={Target}
      title="Decision Convergence Engine"
      subtitle="Deterministic post-synthesis scoring across all decision classes"
      testId="admin-section-10-convergence"
    >
      <div
        className="flex items-center gap-3 mb-4 rounded-lg px-3 py-2.5"
        style={{
          background: failed ? "rgba(239,68,68,0.05)" : diverged ? "rgba(250,204,21,0.05)" : "rgba(34,197,94,0.05)",
          border: `1px solid ${accentColor.replace("0.85)", "0.20)")}`,
        }}
      >
        <StatusIcon className="w-4 h-4 shrink-0" style={{ color: accentColor }} />
        <span className="text-sm font-mono font-bold" style={{ color: accentColor }}>{statusLabel}</span>
        {failed && conv.reason && (
          <span className="text-[11px] font-mono ml-2" style={{ color: "rgba(255,255,255,0.45)" }}>{conv.reason}</span>
        )}
      </div>

      {!failed && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-4">
            <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(0,0,0,0.20)", border: "1px solid rgba(255,255,255,0.06)" }}>
              <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Convergence Winner</div>
              <div className="text-base font-bold font-mono" style={{ color: "rgba(45,212,216,0.90)" }}>{winner}</div>
            </div>
            <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(0,0,0,0.20)", border: "1px solid rgba(255,255,255,0.06)" }}>
              <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Classified Output</div>
              <div className="text-base font-bold font-mono" style={{ color: primary === winner ? "rgba(34,197,94,0.85)" : "rgba(250,204,21,0.85)" }}>
                {primary}
                {primary !== winner && <span className="text-[10px] ml-1 text-yellow-400/60">≠ winner</span>}
              </div>
            </div>
            <div className="rounded-lg px-3 py-2.5" style={{ background: "rgba(0,0,0,0.20)", border: "1px solid rgba(255,255,255,0.06)" }}>
              <div className="text-[10px] uppercase tracking-widest mb-0.5" style={{ color: "rgba(255,255,255,0.35)" }}>Mode</div>
              <div className="text-base font-bold font-mono" style={{ color: "rgba(255,255,255,0.65)" }}>
                {conv.sequentialMode ? "Sequential" : "Concurrent"}
              </div>
            </div>
          </div>

          {conv.preNormalizationWinner !== conv.postNormalizationWinner && (
            <div
              className="mb-4 rounded-lg px-3 py-2 text-[11px] font-mono"
              style={{ background: "rgba(250,204,21,0.06)", border: "1px solid rgba(250,204,21,0.15)", color: "rgba(250,204,21,0.80)" }}
              data-testid="convergence-pre-post-divergence"
            >
              Pre-normalization winner: <strong>{conv.preNormalizationWinner}</strong> → Post-normalization winner: <strong>{conv.postNormalizationWinner}</strong>
            </div>
          )}

          {conv.divergenceFlag && conv.divergenceReasons.length > 0 && (
            <div className="mb-4 space-y-1">
              <div className="text-[10px] uppercase tracking-widest font-medium mb-1" style={{ color: "rgba(250,204,21,0.45)" }}>Divergence Reasons</div>
              {conv.divergenceReasons.map((r, i) => (
                <div key={i} className="text-[11px] font-mono pl-2" style={{ color: "rgba(250,204,21,0.70)" }}>• {r}</div>
              ))}
            </div>
          )}

          {conv.justification && (
            <div
              className="mb-4 rounded-lg px-3 py-2.5"
              style={{ background: "rgba(0,0,0,0.20)", border: "1px solid rgba(255,255,255,0.06)" }}
              data-testid="convergence-justification"
            >
              <div className="text-[10px] uppercase tracking-widest mb-1.5" style={{ color: "rgba(45,212,216,0.40)" }}>Justification</div>
              <div className="text-[12px] font-mono leading-relaxed" style={{ color: "rgba(255,255,255,0.70)" }}>{conv.justification}</div>
            </div>
          )}

          {sortedScores.length > 0 && (
            <div className="mb-4">
              <div className="text-[10px] uppercase tracking-widest font-medium mb-2" style={{ color: "rgba(45,212,216,0.40)" }}>Score Breakdown</div>
              <div className="space-y-1.5">
                {sortedScores.map((s, i) => {
                  const pct = Math.round(s.normalizedScore * 100);
                  const isWinner = s.decisionClass === winner;
                  return (
                    <div
                      key={s.decisionClass}
                      className="flex items-center gap-3 rounded-lg px-2.5 py-1.5"
                      data-testid={`convergence-score-${s.decisionClass}`}
                      style={{
                        background: isWinner ? "rgba(34,197,94,0.05)" : s.hardBlocked ? "rgba(239,68,68,0.04)" : "rgba(0,0,0,0.15)",
                        border: `1px solid ${isWinner ? "rgba(34,197,94,0.18)" : s.hardBlocked ? "rgba(239,68,68,0.15)" : "rgba(255,255,255,0.04)"}`,
                        opacity: s.hardBlocked ? 0.55 : 1,
                      }}
                    >
                      <span className="text-[10px] font-mono text-white/30 w-4 shrink-0">{i + 1}</span>
                      <span className="text-[11px] font-mono w-28 shrink-0" style={{ color: isWinner ? "rgba(34,197,94,0.85)" : "rgba(255,255,255,0.60)" }}>
                        {s.decisionClass}
                        {s.hardBlocked && <span className="text-red-400 ml-1 text-[9px]">BLOCKED</span>}
                      </span>
                      <div className="flex-1 h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${pct}%`,
                            background: isWinner ? "rgba(34,197,94,0.70)" : "rgba(45,212,216,0.35)",
                          }}
                        />
                      </div>
                      <span className="text-[11px] font-mono w-10 text-right shrink-0" style={{ color: "rgba(255,255,255,0.50)" }}>
                        {pct}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {conv.hardBlockedDecisions.length > 0 && (
            <div className="mb-3">
              <div className="text-[10px] uppercase tracking-widest font-medium mb-1" style={{ color: "rgba(239,68,68,0.45)" }}>Hard-Blocked Decisions</div>
              <div className="text-[11px] font-mono" style={{ color: "rgba(239,68,68,0.70)" }}>
                {conv.hardBlockedDecisions.join(", ")} — downside_risk≥0.85 AND control≤0.30
              </div>
            </div>
          )}

          {conv.rejectedAlternative && conv.rejectionReason && (
            <AdminField
              label="Rejected Alternative"
              value={`${conv.rejectedAlternative} — ${conv.rejectionReason.replace(/_/g, " ")}`}
            />
          )}

          {conv.synthesizedOutputHash && (
            <AdminField label="Output Hash (SHA-256)" value={conv.synthesizedOutputHash.slice(0, 32) + "…"} />
          )}
        </>
      )}
    </AdminSection>
  );
}

export function AdminReportPanel({ data, onViewAsUser }: AdminReportPanelProps) {
  const phaseTimeline = data.phaseTimeline ?? [];

  // Task #2699 — fetch four-segment timing breakdown from the phases endpoint
  // and build a phaseId → timing record for Section4ExecutionTrace.
  const [phaseTimingsMap, setPhaseTimingsMap] = useState<Record<string, PhaseTimingSegments>>({});
  useEffect(() => {
    if (!data.sessionId) return;
    fetch(`/api/sessions/${data.sessionId}/phases`)
      .then(r => r.ok ? r.json() : null)
      .then((body: { phases?: Array<{ phaseId?: string; phaseTimings?: PhaseTimingSegments }> } | null) => {
        if (!body?.phases) return;
        const m: Record<string, PhaseTimingSegments> = {};
        for (const p of body.phases) {
          if (p.phaseId && p.phaseTimings) m[p.phaseId] = p.phaseTimings;
        }
        setPhaseTimingsMap(m);
      })
      .catch(() => { /* non-fatal — timing breakdown is best-effort */ });
  }, [data.sessionId]);

  return (
    <div
      className="rounded-2xl overflow-hidden"
      style={{ background: "rgba(0,4,12,0.85)", border: "2px solid rgba(45,212,216,0.22)" }}
      data-testid="admin-report-panel"
    >
      <div
        className="px-6 py-4 flex items-center justify-between"
        style={{ borderBottom: "1px solid rgba(45,212,216,0.12)", background: "rgba(45,212,216,0.04)" }}
      >
        <div className="flex items-center gap-3">
          <Shield className="w-5 h-5" style={{ color: "#2DD4D8" }} />
          <div>
            <div className="font-orbitron text-sm font-bold tracking-[0.2em] uppercase" style={{ color: "#2DD4D8" }}>
              Admin Report
            </div>
            <div className="text-[10px] font-mono mt-0.5" style={{ color: "rgba(45,212,216,0.45)" }}>
              Full system transparency — session #{data.sessionId}
            </div>
          </div>
        </div>
        <button
          onClick={onViewAsUser}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-mono transition-colors hover:opacity-80"
          style={{
            background: "rgba(45,212,216,0.08)",
            border: "1px solid rgba(45,212,216,0.20)",
            color: "rgba(45,212,216,0.80)",
          }}
          data-testid="button-view-as-user"
        >
          <Eye className="w-3.5 h-3.5" />
          View as User
        </button>
      </div>

      <div className="p-5 space-y-0">
        <Section1FinalDecision data={data} />
        <Section2ConfidenceBreakdown data={data} />
        <Section3StabilityConflict data={data} />
        <Section4ExecutionTrace phaseTimeline={phaseTimeline} phaseTimingsMap={phaseTimingsMap} />
        <Section5RetryLog data={data} />
        <Section6FailureLimitation data={data} />
        <Section6bDeliveryTier data={data} />
        <Section7InputSufficiency data={data} />
        <Section8Certification data={data} />
        <Section9SignalMap data={data} />
        <Section10ConvergenceEngine data={data} />
      </div>
    </div>
  );
}
