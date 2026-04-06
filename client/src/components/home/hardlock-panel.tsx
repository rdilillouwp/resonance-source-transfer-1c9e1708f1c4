import { Lock } from "lucide-react";

export function HardlockPanel({
  hardlockReason,
  isAdmin,
  phaseNumber,
}: {
  hardlockReason: string | null;
  isAdmin?: boolean;
  phaseNumber?: number | null;
}) {
  const reason = hardlockReason?.trim() ||
    "The quality review determined that this content cannot be processed to completion. The analysis has concluded without output release.";

  return (
    <div
      className="rounded-xl overflow-hidden animate-fade-up"
      style={{
        background: "rgba(10,4,4,0.97)",
        border: "2px solid rgba(220,38,38,0.55)",
        boxShadow: "0 0 32px rgba(220,38,38,0.18), inset 0 0 40px rgba(220,38,38,0.04)",
      }}
      data-testid="panel-hardlock"
    >
      {/* ── Red header bar ── */}
      <div
        className="px-5 py-4 flex items-center gap-3"
        style={{
          background: "rgba(220,38,38,0.12)",
          borderBottom: "1px solid rgba(220,38,38,0.30)",
        }}
      >
        <Lock className="w-5 h-5 shrink-0" style={{ color: "#dc2626" }} />
        <div className="flex-1 min-w-0">
          <div
            className="font-orbitron text-[13px] uppercase tracking-[0.20em] font-bold"
            style={{ color: "#ef4444" }}
            data-testid="text-hardlock-header"
          >
            SYSTEM HARDLOCKED
          </div>
        </div>
        <div
          className="font-mono text-[9px] uppercase tracking-widest px-2 py-0.5 rounded"
          style={{ color: "rgba(220,38,38,0.70)", background: "rgba(220,38,38,0.12)", border: "1px solid rgba(220,38,38,0.25)" }}
        >
          TERMINAL
        </div>
      </div>

      {/* ── Body ── */}
      <div className="px-5 py-4 space-y-4">
        {/* Reason text — shown in full, always */}
        <div>
          <div className="font-mono text-[9px] uppercase tracking-[0.18em] mb-2" style={{ color: "rgba(220,38,38,0.55)" }}>
            HARDLOCK REASON
          </div>
          <p
            className="font-mono text-[12px] leading-relaxed"
            style={{ color: "rgba(229,233,240,0.80)" }}
            data-testid="text-hardlock-reason"
          >
            {reason}
          </p>
        </div>

        {/* Output withheld line */}
        <div
          className="flex items-center gap-3 px-3 py-2.5 rounded"
          style={{ background: "rgba(220,38,38,0.08)", border: "1px solid rgba(220,38,38,0.20)" }}
          data-testid="text-hardlock-withheld"
        >
          <span className="font-mono text-[11px] font-bold" style={{ color: "#dc2626" }}>✕</span>
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wider" style={{ color: "rgba(220,38,38,0.85)" }}>
            OUTPUT WITHHELD
            {phaseNumber != null ? ` — analysis terminated at phase ${phaseNumber}` : " — analysis terminated"}
          </span>
        </div>

        {/* What this means */}
        <div>
          <div className="font-mono text-[9px] uppercase tracking-[0.18em] mb-2" style={{ color: "rgba(220,38,38,0.45)" }}>
            WHAT THIS MEANS
          </div>
          {isAdmin ? (
            <p className="font-mono text-[11px] leading-relaxed" style={{ color: "rgba(229,233,240,0.55)" }}>
              The protocol's quality-gate has classified this content as un-releasable. All phase outputs have been retained in the session trace. Review the execution manifest above for the phase where the hardlock condition was triggered. No certified output has been committed to the delivery queue.
            </p>
          ) : (
            <p className="font-mono text-[11px] leading-relaxed" style={{ color: "rgba(229,233,240,0.55)" }}>
              The multi-layer review protocol could not certify this content for release. This is an irreversible decision — the analysis engine has terminated without producing output. You may rephrase, reduce ambiguity, or narrow the scope of your request and try again.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
