import { useState } from "react";
import { Lock, AlertTriangle, ChevronUp, ChevronDown } from "lucide-react";

export function HardlockPanel({ hardlockReason, isAdmin }: { hardlockReason: string | null; isAdmin?: boolean; phaseNumber?: number }) {
  const [expanded, setExpanded] = useState(false);

  if (isAdmin) {
    return (
      <div className="glass-panel rounded-xl p-4 space-y-3 border-destructive/20 bg-red-950/10 animate-fade-up" data-testid="panel-hardlock">
        <div className="flex items-start gap-3">
          <Lock className="w-5 h-5 text-destructive shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="text-sm font-bold text-destructive font-mono mb-1">Analysis Terminated: Output Withheld</div>
            <div className="text-xs text-white/55 leading-relaxed">
              {hardlockReason ?? "The quality review determined that this content cannot be processed to completion. The analysis has concluded without output release."}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg animate-fade-up" style={{ background: "rgba(239,68,68,0.03)", border: "1px solid rgba(239,68,68,0.10)" }} data-testid="panel-hardlock">
      <button
        data-testid="button-hardlock-expand"
        onClick={() => setExpanded(v => !v)}
        aria-label={expanded ? "Collapse protocol review details" : "Expand protocol review details"}
        aria-expanded={expanded}
        className="w-full flex items-center gap-2.5 px-3 py-2.5 text-left hover:opacity-80 transition-opacity"
      >
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(239,68,68,0.5)" }} />
        <span className="text-[12px] font-mono font-semibold flex-1" style={{ color: "rgba(239,68,68,0.65)" }}>
          Protocol review did not complete
        </span>
        {expanded ? <ChevronUp className="w-3 h-3" style={{ color: "rgba(239,68,68,0.35)" }} /> : <ChevronDown className="w-3 h-3" style={{ color: "rgba(239,68,68,0.35)" }} />}
      </button>
      {expanded && (
        <div className="px-3 pb-3 space-y-2 border-t" style={{ borderColor: "rgba(239,68,68,0.06)" }}>
          <p className="text-[12px] text-white/55 leading-relaxed pt-2">
            {hardlockReason ?? "The quality review could not certify this output. The standard AI response is shown above instead."}
          </p>
          <p className="text-[12px] text-white/55 leading-relaxed">
            <span className="text-white/55 font-medium">What does this mean?</span> The multi-layer review could not clear this content for certified output. The response above comes directly from the AI model without multi-layer validation.
          </p>
          <p className="text-[12px] text-white/55 leading-relaxed">
            <span className="text-white/55 font-medium">What to do next:</span> You may rephrase, reduce ambiguity, or narrow the scope of your request and try again.
          </p>
        </div>
      )}
    </div>
  );
}
