import { useState } from "react";
import { Shield, Lock, CheckCircle2, AlertTriangle, Info, AlertCircle, ArrowLeftRight, RotateCcw, ChevronDown, ChevronUp, Globe } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import type { RunState } from "@/lib/buildFullRunReport";
import { getDeliveryTierBanner } from "@shared/delivery-tier";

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
  publicOutcome,
  testId = "badge-session-status",
}: {
  status: string;
  integrityScore?: number;
  qualityGatePassed?: boolean;
  outputStatus?: "delivered" | "withheld" | "missing" | "partial" | "failed_structural" | null;
  /** Task #992 — when present this is the SOLE authority for the badge.
   *  All other inputs (status, integrityScore, qualityGatePassed,
   *  outputStatus) are kept only as the legacy fallback path for runs
   *  that pre-date the resolver wiring. Three kinds map directly to the
   *  three badge surfaces: certified / advisory / refused. */
  publicOutcome?: {
    kind: "delivered_certified" | "delivered_grounded_certified" | "delivered_advisory" | "withheld_refused";
    title: string;
    groundedAt?: string | null;
  } | null;
  testId?: string;
}) {
  // Task #992 — canonical Public Outcome wins. Legacy heuristics below
  // are only consulted when the resolver did not attach an outcome.
  if (publicOutcome) {
    if (publicOutcome.kind === "delivered_grounded_certified") {
      return (
        <span
          className="inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1 rounded-full"
          style={{
            background: "rgba(34,197,94,0.15)",
            border: "1px solid rgba(34,197,94,0.4)",
            color: "rgba(74,222,128,0.95)",
          }}
          data-testid={testId}
        >
          <Globe className="w-3.5 h-3.5" /> {publicOutcome.title}
          {publicOutcome.groundedAt && (
            <span style={{ fontSize: "10px", fontWeight: 400, opacity: 0.8, marginLeft: 4 }}>
              {new Date(publicOutcome.groundedAt).toLocaleDateString()}
            </span>
          )}
        </span>
      );
    }
    if (publicOutcome.kind === "delivered_certified") {
      return (
        <span className="inline-flex items-center gap-1.5">
          <span
            className="inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1 rounded-full"
            style={{
              background: "rgba(0,229,255,0.15)",
              border: "1px solid rgba(0,229,255,0.3)",
              color: "#00e5ff",
            }}
            data-testid={testId}
          >
            <CheckCircle2 className="w-3.5 h-3.5" /> {publicOutcome.title}
          </span>
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Info className="w-3.5 h-3.5 cursor-help shrink-0" style={{ color: "rgba(0,229,255,0.45)" }} />
              </TooltipTrigger>
              <TooltipContent className="max-w-[260px] text-xs leading-relaxed">
                Certified means this analysis passed RESONANCE internal consistency, structure, and integrity checks. It does not guarantee factual accuracy.
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </span>
      );
    }
    if (publicOutcome.kind === "delivered_advisory") {
      return (
        <span
          className="inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1 rounded-full"
          style={{
            background: "rgba(245,158,11,0.10)",
            border: "1px solid rgba(245,158,11,0.45)",
            color: "rgba(245,158,11,0.95)",
          }}
          data-testid={testId}
        >
          <AlertTriangle className="w-3.5 h-3.5" /> {publicOutcome.title}
        </span>
      );
    }
    // withheld_refused
    return (
      <span
        className="inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1 rounded-full"
        style={{
          background: "rgba(239,68,68,0.10)",
          border: "1px solid rgba(239,68,68,0.4)",
          color: "rgba(239,68,68,0.95)",
        }}
        data-testid={testId}
      >
        <AlertTriangle className="w-3.5 h-3.5" /> {publicOutcome.title}
      </span>
    );
  }

  // task #2021 — do not coerce null score to 0; null means unknown.
  // Constraint A: no publicState prop here — certified state is inferred
  // from publicOutcome?.kind above; legacy path gets null = unknown.
  const score = integrityScore;
  const qualityPassed = qualityGatePassed != null
    ? qualityGatePassed
    : score != null
    ? score >= 70
    : null;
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
      <span className="inline-flex items-center gap-1.5">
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
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Info className="w-3.5 h-3.5 cursor-help shrink-0" style={{ color: "rgba(0,229,255,0.45)" }} />
            </TooltipTrigger>
            <TooltipContent className="max-w-[260px] text-xs leading-relaxed">
              Certified means this analysis passed RESONANCE internal consistency, structure, and integrity checks. It does not guarantee factual accuracy.
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </span>
    );
  }
  // Task #753: distinct visual state for runs that completed with output but
  // had at least one required-enforcement layer fall back (degraded trust).
  if (status === "degraded" || status === "completed_with_errors") {
    return (
      <span
        className="inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1 rounded-full"
        style={{
          background: "rgba(245,158,11,0.10)",
          border: "1px dashed rgba(245,158,11,0.55)",
          color: "rgba(245,158,11,0.95)",
        }}
        title="One or more required-enforcement layers fell back; trust degraded."
        data-testid={testId}
      >
        <AlertTriangle className="w-3.5 h-3.5" /> Degraded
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
  integrityScore: number | null;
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
  runState?: RunState | null;
  /** Task #911 — when present, banner tier and copy come from this canonical
   *  assessment instead of the legacy heuristic. */
  terminalAssessment?: {
    delivery_tier: "certified" | "grounded_certified" | "advisory" | "withheld";
    usable_answer_exists: boolean;
    certification_passed: boolean;
  } | null;
  /** Task #992 — canonical Public Outcome. When present this is the
   *  authoritative source for banner kind, summary, advisory causes, and
   *  the optional provenance line. Every non-canonical fallback is kept
   *  only for runs that pre-date the resolver wiring. */
  publicOutcome?: {
    kind: "delivered_certified" | "delivered_grounded_certified" | "delivered_advisory" | "withheld_refused";
    title: string;
    summary: string;
    advisoryCauses: string[];
    provenanceNote?: string;
    refusalReasonCode?: string | null;
    refusalSummary?: string;
  } | null;
  answerPathComplete?: boolean;
  certificationPathComplete?: boolean;
  // Task #753: degradation propagation — when this run took a fail-open at any
  // required-enforcement layer, surface the sanitized layer list and
  // human-readable reasons so users can understand why trust was downgraded.
  trustClass?: "certified" | "degraded" | null;
  fallenBackLayers?: string[] | null;
  degradationSummary?: string[] | null;
}

/**
 * Derive Answer Confidence deterministically from report state and integrity score.
 * HIGH = answerQuality strong/passed and integrity meets certified threshold (>=75)
 * MODERATE = answerQuality acceptable/usable and no blocking failure
 * LOW = degraded answerQuality, very low integrity, or FAILED state
 */
function deriveAnswerConfidence(params: {
  runState: RunState;
  reportState?: ReportState | null;
  integrityScore: number | null | undefined;
  qualityGatePassed?: boolean | null;
}): "HIGH" | "MODERATE" | "LOW" {
  const { runState, reportState, integrityScore, qualityGatePassed } = params;
  if (runState === "withheld") return "LOW";

  const CERTIFICATION_THRESHOLD = 75;
  const aq = reportState?.answerQuality;
  const qgPassed = qualityGatePassed != null
    ? qualityGatePassed
    : integrityScore != null
    ? integrityScore >= 70
    : true;

  if ((aq === "pass" || (!aq && qgPassed)) && integrityScore != null && integrityScore >= CERTIFICATION_THRESHOLD) return "HIGH";
  if (aq === "fail" || (integrityScore != null && integrityScore < 30)) return "LOW";
  return "MODERATE";
}

export function CertificationSeal({
  data,
  testId = "certification-seal",
  isV2Session,
  suppressLegacyTerminalReads,
}: {
  data: CertificationSealData;
  testId?: string;
  // V2 session → render null (page-root publicResponse owns the verdict UI).
  isV2Session?: boolean;
  // Also render null while the publicResponse query is in flight, so V2
  // sessions never expose the legacy seal for a paint.
  suppressLegacyTerminalReads?: boolean;
}) {
  if (isV2Session || suppressLegacyTerminalReads) return null;
  // task #2021 — do not coerce null score to 0; null = unknown.
  // Certified-optimism is handled via publicOutcome?.kind (Constraint A).
  const score = data.integrityScore;

  // Task #992 — canonical Public Outcome is the sole authority when
  // present. It collapses to one of three kinds and we map kind →
  // RunState here so downstream styling continues to work without
  // duplicating the resolver logic on the client.
  //   delivered_certified → certified
  //   delivered_advisory  → advisory
  //   withheld_refused    → withheld
  // Task #911 fallback (terminalAssessment) preserved for runs that
  // pre-date the /view publicOutcome wiring.
  const outcomeKind = data.publicOutcome?.kind;
  const runState: RunState = (
    outcomeKind === "delivered_certified" ? "certified" :
    outcomeKind === "delivered_grounded_certified" ? "certified" :
    outcomeKind === "delivered_advisory" ? "advisory" :
    outcomeKind === "withheld_refused" ? "withheld" :
    null
  )
    ?? data.terminalAssessment?.delivery_tier
    ?? data.runState
    ?? (() => {
      const rs = data.reportState;
      const isCompleted = data.status === "completed";
      const qgPassed = rs ? rs.answerQuality === "pass" : (data.trustSignals?.qualityGatePassed ?? (score != null && score >= 70));
      const answerOut = rs
        ? (rs.releaseStatus === "released" || rs.releaseStatus === "advisory_only")
        : (data.outputStatus === "delivered" || !data.outputStatus);
      if (!answerOut || rs?.runStatus === "failed") return "withheld";
      if (isCompleted && qgPassed && score != null && score >= 75) return "certified";
      if (isCompleted) return "advisory";
      return "withheld";
    })();

  const answerConfidence = deriveAnswerConfidence({
    runState,
    reportState: data.reportState,
    integrityScore: score,
    qualityGatePassed: data.trustSignals?.qualityGatePassed,
  });

  const isCertified = runState === "certified";
  const isProvisional = runState === "advisory";

  const bgColor = isCertified
    ? "rgba(0,229,255,0.04)"
    : isProvisional
    ? "rgba(245,158,11,0.04)"
    : "rgba(239,68,68,0.04)";
  const borderColor = isCertified
    ? "rgba(0,229,255,0.15)"
    : isProvisional
    ? "rgba(245,158,11,0.15)"
    : "rgba(239,68,68,0.15)";
  const iconBorderClass = isCertified
    ? "border-[#00e5ff]/40"
    : isProvisional
    ? "border-amber-400/40"
    : "border-destructive/40";
  const iconBg = isCertified
    ? "rgba(0,229,255,0.06)"
    : isProvisional
    ? "rgba(245,158,11,0.06)"
    : "rgba(239,68,68,0.06)";
  const iconShadow = isCertified
    ? "0 0 20px rgba(0,229,255,0.12)"
    : isProvisional
    ? "0 0 20px rgba(245,158,11,0.08)"
    : "0 0 20px rgba(239,68,68,0.08)";
  const titleColor = isCertified
    ? "#00e5ff"
    : isProvisional
    ? "rgba(245,158,11,0.9)"
    : "hsl(var(--destructive))";

  // Task #911 — when the canonical assessment is present, banner title
  // and subtitle come exclusively from the shared DELIVERY_TIER_BANNERS
  // table (via getDeliveryTierBanner) so every surface — seal, view page,
  // PDF, exports — shows identical wording. Falls back to legacy strings
  // only when the kill switch is off.
  const usingCanonicalAssessment = !!data.terminalAssessment;
  const banner = usingCanonicalAssessment ? getDeliveryTierBanner(runState) : null;
  // Task #992: when the canonical Public Outcome is on the payload, its
  // title/summary copy wins. Falls back through the same chain used
  // before for older runs.
  const titleText = data.publicOutcome?.title
    ?? (banner ? banner.headline
      : (isCertified ? "Certified Result"
        : isProvisional ? "Provisional Result"
        : "Run Failed"));

  const subtitleText = data.publicOutcome?.summary
    ?? (banner ? banner.explanation
      : (isCertified
          ? "Full reasoning and validation completed successfully."
          : isProvisional
          ? "A usable answer was reached, but full protocol validation did not complete."
          : "The system did not reach a trustworthy result."));

  const confidenceColor = answerConfidence === "HIGH"
    ? "#22c55e"
    : answerConfidence === "MODERATE"
    ? "#f59e0b"
    : "#ef4444";
  const runStateLabelColor = isCertified ? "#00e5ff" : isProvisional ? "rgba(245,158,11,0.9)" : "#ef4444";

  return (
    <div
      className="rounded-xl overflow-hidden"
      style={{ border: `1px solid ${borderColor}`, background: bgColor }}
      data-testid={testId}
    >
      {/* Top banner */}
      <div className="flex items-center gap-4 px-4 py-3">
        <div
          className={`w-12 h-12 rounded-full border-2 flex items-center justify-center shrink-0 ${iconBorderClass}`}
          style={{ background: iconBg, boxShadow: iconShadow }}
        >
          {isCertified ? (
            <Shield className="w-5 h-5" style={{ color: "#00e5ff" }} />
          ) : isProvisional ? (
            <AlertTriangle className="w-5 h-5" style={{ color: "rgba(245,158,11,0.85)" }} />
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
      </div>

      {/* Task #753: Degradation panel — only renders when the run took a
          required-enforcement fail-open. Lists the sanitized fallen-back
          layers and (when available) the human-readable summary lines. */}
      {(data.trustClass === "degraded" || (data.fallenBackLayers?.length ?? 0) > 0) && (
        <div
          className="px-4 py-3 text-xs"
          style={{
            borderTop: `1px solid ${borderColor}`,
            background: "rgba(245,158,11,0.04)",
            color: "rgba(255,255,255,0.7)",
          }}
          data-testid="seal-degradation-panel"
        >
          <div
            className="font-bold mb-1.5 flex items-center gap-1.5"
            style={{ color: "rgba(245,158,11,0.95)" }}
            data-testid="degradation-heading"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            Confidence reduced — some checks ran with limitations
          </div>
          {data.degradationSummary && data.degradationSummary.length > 0 ? (
            <ul className="list-disc list-inside space-y-0.5" data-testid="degradation-summary-list">
              {data.degradationSummary.map((line, idx) => (
                <li key={idx} data-testid={`degradation-summary-${idx}`} style={{ color: "rgba(255,255,255,0.6)" }}>
                  {line}
                </li>
              ))}
            </ul>
          ) : (
            <ul className="list-disc list-inside space-y-0.5" data-testid="degradation-layers-list">
              {(data.fallenBackLayers ?? []).map((layer, idx) => (
                <li key={idx} data-testid={`degradation-layer-${idx}`} style={{ color: "rgba(255,255,255,0.55)" }}>
                  <span className="font-mono">{layer}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Task #992 — Public Outcome provenance line. Renders ONLY when the
          canonical resolver attached one (snapshot recovery materially drove
          the body AND the run would otherwise be withheld). Suppressed in
          every other case so cosmetic snapshot reads never leak into UI. */}
      {data.publicOutcome?.provenanceNote && (
        <div
          className="px-4 py-2 text-xs"
          style={{
            borderTop: `1px solid ${borderColor}`,
            background: "rgba(245,158,11,0.03)",
            color: "rgba(255,255,255,0.6)",
          }}
          data-testid="seal-provenance-line"
        >
          {data.publicOutcome.provenanceNote}
        </div>
      )}

      {/* Three separate labeled rows */}
      <div
        className="grid grid-cols-3 gap-px"
        style={{ borderTop: `1px solid ${borderColor}` }}
        data-testid="seal-state-rows"
      >
        {/* Run State */}
        <div
          className="px-4 py-2.5 flex flex-col gap-0.5"
          style={{ background: "rgba(0,0,0,0.15)" }}
          data-testid="seal-run-state"
        >
          <span className="text-[9px] font-mono uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.3)" }}>
            Run State
          </span>
          <span className="text-xs font-bold font-mono tracking-wide" style={{ color: runStateLabelColor }}>
            {runState}
          </span>
        </div>

        {/* Answer Confidence */}
        <div
          className="px-4 py-2.5 flex flex-col gap-0.5"
          style={{ background: "rgba(0,0,0,0.15)", borderLeft: `1px solid ${borderColor}` }}
          data-testid="seal-answer-confidence"
        >
          <span className="text-[9px] font-mono uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.3)" }}>
            Answer Confidence
          </span>
          <span className="text-xs font-bold font-mono tracking-wide" style={{ color: confidenceColor }}>
            {answerConfidence}
          </span>
        </div>

        {/* Analysis Score */}
        <div
          className="px-4 py-2.5 flex flex-col gap-0.5"
          style={{ background: "rgba(0,0,0,0.15)", borderLeft: `1px solid ${borderColor}` }}
          data-testid="seal-protocol-integrity"
        >
          <span className="text-[9px] font-mono uppercase tracking-widest" style={{ color: "rgba(255,255,255,0.3)" }}>
            Analysis Score
          </span>
          <span className="text-xs font-bold font-mono tracking-wide" style={{ color: score == null ? "rgba(255,255,255,0.40)" : score >= 75 ? "#22c55e" : score >= 50 ? "#f59e0b" : "#ef4444" }}>
            {score != null ? score : "—"}<span className="font-normal opacity-50">/100</span>
          </span>
          <span className="text-[9px] font-mono leading-tight mt-0.5" style={{ color: "rgba(255,255,255,0.22)" }}>
            How completely this analysis passed RESONANCE integrity checks
          </span>
        </div>
      </div>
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
    constraints.push(`Ran with reduced scope — ${routePhaseCount} steps total`);
  }
  if (isIncomplete) {
    constraints.push(`${completedCount} of ${routePhaseCount} steps completed`);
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
