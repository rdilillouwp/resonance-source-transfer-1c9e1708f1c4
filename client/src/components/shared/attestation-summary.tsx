import { CheckCircle, AlertTriangle, Fingerprint } from "lucide-react";
import type { ReportState } from "./session-result-components";

interface AttestationSummaryProps {
  runId?: string;
  protocolVersion?: string;
  integrityScore?: number;
  certificationTier?: string;
  qualityGatePassed?: boolean;
  completedCount?: number;
  routePhaseCount?: number;
  totalRetries?: number;
  status?: string;
  mode?: string;
  // Task #602: five separated report state fields
  reportState?: ReportState | null;
  reportSummary?: string | null;
  // Task #746: plain-language certification depth
  certificationDepth?: "full" | "preliminary" | "none" | null;
  certificationStatusLabel?: string | null;
  certificationStatusDetail?: string | null;
  certificationPendingChecks?: string[] | null;
  // Task #1058: when true, the rendering session is V2-governed (i.e.
  // `publicResponseEnvelope.publicResponse` exists). Under V2 the
  // attestation surface MUST NOT read terminal truth from the legacy
  // V1 fields above (reportState, certificationTier, qualityGatePassed,
  // integrityScore, status). The V2 publicResponse renderer at the
  // ancestor surface owns the terminal verdict UI; this component
  // returns null so the legacy reads are never evaluated for V2 runs.
  isV2Session?: boolean;
}

export function AttestationSummary({
  runId,
  protocolVersion,
  integrityScore,
  certificationTier,
  qualityGatePassed,
  completedCount,
  routePhaseCount,
  totalRetries,
  status,
  mode,
  reportState,
  reportSummary,
  certificationDepth,
  certificationStatusLabel,
  certificationStatusDetail,
  certificationPendingChecks,
  isV2Session,
}: AttestationSummaryProps) {
  // Task #1058: V2 short-circuit — refuse to render any V1-truth content
  // when the surrounding surface has detected a V2 session. Legacy reads
  // (reportState/certificationTier/qualityGatePassed/integrityScore) MUST
  // NOT be evaluated under V2; the V2 publicResponse renderer owns the
  // terminal verdict UI elsewhere on the page.
  if (isV2Session) return null;
  const isComplete = status === "completed";
  const isHardlocked = status === "hardlocked" || status === "hardlocked_reviewable";

  const sufficiencyPassed = isComplete && (completedCount ?? 0) >= (routePhaseCount ?? 1);
  const contradictionFree = isComplete && (totalRetries ?? 0) <= 2;
  const uncertaintyLow = reportState
    ? (reportState.answerQuality === "pass")
    : (qualityGatePassed !== undefined ? qualityGatePassed : (integrityScore ?? 0) >= 80);
  const integrityLocked = isComplete || isHardlocked;

  const checks = [
    { label: "Sufficiency Check", passed: sufficiencyPassed, desc: "All required analysis steps completed" },
    { label: "Contradiction Check", passed: contradictionFree, desc: "Minimal quality re-checks required" },
    { label: "Uncertainty Flag", passed: uncertaintyLow, desc: uncertaintyLow ? "Low uncertainty" : "Elevated uncertainty detected" },
    { label: "Integrity Lock", passed: integrityLocked, desc: integrityLocked ? "Execution record sealed" : "Execution still in progress" },
  ];

  const tierColor = certificationTier === "gold" ? "rgba(255,191,0,0.8)"
    : certificationTier === "silver" ? "rgba(192,192,192,0.8)"
    : certificationTier === "certified" ? "rgba(0,229,255,0.8)"
    : "rgba(255,255,255,0.4)";

  const tierLabel = certificationTier === "gold" ? "Gold"
    : certificationTier === "silver" ? "Silver"
    : certificationTier === "certified" ? "Certified"
    : certificationTier || "Pending";

  // Task #602: derive report state display values
  const rsStructural = reportState?.structuralIntegrity;
  const rsQuality = reportState?.answerQuality;
  const rsCert = reportState?.certificationStatus;
  const rsRelease = reportState?.releaseStatus;

  const structuralColor = rsStructural === "pass" ? "rgba(0,229,255,0.7)"
    : rsStructural === "degraded" ? "rgba(255,191,0,0.8)"
    : rsStructural === "fail" ? "hsl(var(--destructive))"
    : "rgba(255,255,255,0.4)";

  const qualityColor = rsQuality === "pass" ? "rgba(0,229,255,0.7)"
    : rsQuality === "fail" ? "hsl(var(--destructive))"
    : "rgba(255,255,255,0.4)";

  const certColor = rsCert === "certified" ? "rgba(0,229,255,0.7)"
    : rsCert === "uncertified" ? "rgba(255,191,0,0.8)"
    : "rgba(255,255,255,0.4)";

  // Task #746: depth-aware color for the plain-language certification label.
  const depthColor = certificationDepth === "full" ? "rgba(0,229,255,0.85)"
    : certificationDepth === "preliminary" ? "rgba(255,191,0,0.85)"
    : certificationDepth === "none" ? "hsl(var(--destructive))"
    : "rgba(255,255,255,0.5)";

  const releaseColor = rsRelease === "released" ? "rgba(0,229,255,0.7)"
    : rsRelease === "advisory_only" ? "rgba(255,191,0,0.8)"
    : rsRelease === "withheld" ? "hsl(var(--destructive))"
    : "rgba(255,255,255,0.4)";

  return (
    <div className="rounded-xl overflow-hidden" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(0,229,255,0.10)" }} data-testid="attestation-summary">
      <div className="px-4 py-2.5 flex items-center gap-2" style={{ borderBottom: "1px solid rgba(0,229,255,0.06)", background: "rgba(0,229,255,0.02)" }}>
        <Fingerprint className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.6)" }} />
        <span className="font-orbitron text-xs tracking-[0.15em]" style={{ color: "rgba(0,229,255,0.7)" }}>Attestation Summary</span>
      </div>
      <div className="p-4 space-y-3">
        {/* Task #746: prominent plain-language certification status banner */}
        {certificationStatusLabel && (
          <div
            className="rounded-lg px-3 py-2 flex items-start gap-2"
            style={{
              background: certificationDepth === "full"
                ? "rgba(0,229,255,0.06)"
                : certificationDepth === "preliminary"
                  ? "rgba(255,191,0,0.06)"
                  : "rgba(239,68,68,0.05)",
              border: `1px solid ${certificationDepth === "full"
                ? "rgba(0,229,255,0.20)"
                : certificationDepth === "preliminary"
                  ? "rgba(255,191,0,0.25)"
                  : "rgba(239,68,68,0.20)"}`,
            }}
            data-testid="certification-status-banner"
          >
            {certificationDepth === "full"
              ? <CheckCircle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: depthColor }} />
              : <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: depthColor }} />}
            <div className="min-w-0 flex-1">
              <div
                className="text-sm font-semibold font-mono"
                style={{ color: depthColor }}
                data-testid="text-certification-status-label"
              >
                {certificationStatusLabel}
              </div>
              {certificationStatusDetail && (
                <div
                  className="text-[11px] mt-0.5 leading-relaxed"
                  style={{ color: "rgba(255,255,255,0.55)" }}
                  data-testid="text-certification-status-detail"
                >
                  {certificationStatusDetail}
                </div>
              )}
              {certificationPendingChecks && certificationPendingChecks.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5" data-testid="certification-pending-checks">
                  {certificationPendingChecks.map(check => (
                    <span
                      key={check}
                      className="text-[10px] font-mono px-1.5 py-0.5 rounded"
                      style={{ background: "rgba(255,191,0,0.10)", color: "rgba(255,191,0,0.85)", border: "1px solid rgba(255,191,0,0.20)" }}
                      data-testid={`pending-check-${check.toLowerCase().replace(/\s+/g, "-")}`}
                    >
                      {check} pending
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {runId && (
            <div className="space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Run ID</div>
              <div className="text-xs font-mono font-bold truncate" style={{ color: "rgba(0,229,255,0.65)" }} data-testid="text-attestation-run-id">{runId}</div>
            </div>
          )}
          <div className="space-y-0.5">
            <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Mode</div>
            <div className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.65)" }} data-testid="text-attestation-mode">{mode || "Standard"}</div>
          </div>
          <div className="space-y-0.5">
            <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Protocol</div>
            <div className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.65)" }} data-testid="text-attestation-protocol">v{protocolVersion || "1.1"}</div>
          </div>
          <div className="space-y-0.5">
            <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Tier</div>
            <div className="text-xs font-mono font-bold" style={{ color: tierColor }} data-testid="text-attestation-tier">{tierLabel}</div>
          </div>
          <div className="space-y-0.5">
            <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Depth</div>
            <div className="text-xs font-mono font-bold" style={{ color: "rgba(0,229,255,0.65)" }} data-testid="text-attestation-depth">{completedCount ?? 0}/{routePhaseCount ?? 0} steps</div>
          </div>
        </div>

        {/* Task #602: five-field report state rows */}
        {reportState && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2" style={{ borderTop: "1px solid rgba(0,229,255,0.06)" }}>
            <div className="space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Run Status</div>
              <div
                className="text-xs font-mono font-bold capitalize"
                style={{ color: reportState.runStatus === "completed" ? "rgba(0,229,255,0.7)" : reportState.runStatus === "hardlocked" ? "rgba(255,191,0,0.8)" : "rgba(239,68,68,0.8)" }}
                data-testid="text-attestation-run-status"
              >
                {reportState.runStatus}
              </div>
            </div>
            <div className="space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Structural</div>
              <div className="text-xs font-mono font-bold capitalize" style={{ color: structuralColor }} data-testid="text-attestation-structural">{rsStructural === "pass" ? "Intact" : rsStructural === "fail" ? "Failed" : rsStructural || "—"}</div>
            </div>
            <div className="space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Answer Quality</div>
              <div className="text-xs font-mono font-bold capitalize" style={{ color: qualityColor }} data-testid="text-attestation-quality">{rsQuality || "—"}</div>
            </div>
            <div className="space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Certification</div>
              <div className="text-xs font-mono font-bold capitalize" style={{ color: certColor }} data-testid="text-attestation-certification">{rsCert || "—"}</div>
            </div>
            <div className="space-y-0.5">
              <div className="text-[10px] uppercase tracking-wider" style={{ color: "rgba(0,229,255,0.35)" }}>Release Gate</div>
              <div className="text-xs font-mono font-bold capitalize" style={{ color: releaseColor }} data-testid="text-attestation-delivery">{rsRelease?.replace("_", " ") || "—"}</div>
            </div>
          </div>
        )}
        {reportSummary && (
          <div className="text-[11px] font-mono" style={{ color: "rgba(255,255,255,0.45)" }} data-testid="text-attestation-summary-verdict">{reportSummary}</div>
        )}

        <div className="grid grid-cols-2 gap-2" data-testid="attestation-checks">
          {checks.map(c => (
            <div key={c.label} className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg" style={{ background: c.passed ? "rgba(0,229,255,0.04)" : "rgba(255,255,255,0.02)", border: `1px solid ${c.passed ? "rgba(0,229,255,0.10)" : "rgba(255,255,255,0.06)"}` }}>
              {c.passed
                ? <CheckCircle className="w-3 h-3 shrink-0" style={{ color: "rgba(0,229,255,0.7)" }} />
                : <AlertTriangle className="w-3 h-3 shrink-0" style={{ color: "rgba(255,191,0,0.6)" }} />}
              <div className="min-w-0">
                <div className="text-[11px] font-mono font-semibold truncate" style={{ color: c.passed ? "rgba(0,229,255,0.7)" : "rgba(255,255,255,0.5)" }}>{c.label}</div>
                <div className="text-[10px] font-mono truncate" style={{ color: "rgba(255,255,255,0.35)" }}>{c.desc}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
