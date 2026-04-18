import { AlertTriangle, HelpCircle, Loader2, Plus, Sparkles, Zap } from "lucide-react";
import type { LiveInputAnalysis } from "@/hooks/use-live-input-analyzer";

interface Props {
  analysis: LiveInputAnalysis;
  loading: boolean;
  hasFlags: boolean;
  disabled?: boolean;
  onInsertClarification?: (text: string) => void;
}

const DIFFICULTY_LABEL: Record<string, { label: string; tone: string; bg: string; border: string }> = {
  trivial: { label: "Trivial", tone: "rgba(180,180,180,0.85)", bg: "rgba(180,180,180,0.08)", border: "rgba(180,180,180,0.18)" },
  express: { label: "Likely Express depth", tone: "rgba(74,222,128,0.85)", bg: "rgba(74,222,128,0.08)", border: "rgba(74,222,128,0.20)" },
  analyze: { label: "Likely Analyze depth", tone: "rgba(0,229,255,0.85)", bg: "rgba(0,229,255,0.08)", border: "rgba(0,229,255,0.22)" },
  deep: { label: "Likely Deep depth", tone: "rgba(168,130,255,0.9)", bg: "rgba(168,130,255,0.08)", border: "rgba(168,130,255,0.22)" },
};

export function LiveInputPanel({ analysis, loading, hasFlags, disabled, onInsertClarification }: Props) {
  if (disabled) return null;
  if (!loading && !hasFlags && analysis.skipped) return null;

  const diff = DIFFICULTY_LABEL[analysis.difficultyEstimate] || DIFFICULTY_LABEL.express;

  return (
    <div
      data-testid="panel-live-input"
      className="rounded-xl overflow-hidden animate-fade-up"
      style={{ border: "1px solid rgba(0,229,255,0.18)", background: "rgba(0,229,255,0.025)" }}
    >
      <div
        className="px-4 py-2.5 flex items-center justify-between gap-3"
        style={{ borderBottom: "1px solid rgba(0,229,255,0.10)", background: "rgba(0,229,255,0.04)" }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: "rgba(0,229,255,0.7)" }} />
          <span className="text-[11px] font-mono uppercase tracking-wider truncate" style={{ color: "rgba(0,229,255,0.7)" }}>
            Live Input Analysis
          </span>
          {loading && (
            <Loader2 className="w-3 h-3 animate-spin shrink-0" style={{ color: "rgba(0,229,255,0.55)" }} data-testid="live-input-loading" />
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {analysis.inevitable && (
            <span
              data-testid="badge-live-inevitable"
              className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded"
              style={{ background: "rgba(168,130,255,0.10)", color: "rgba(168,130,255,0.85)", border: "1px solid rgba(168,130,255,0.20)" }}
              title="The outcome looks structurally pre-determined"
            >
              Inevitable
            </span>
          )}
          <span
            data-testid="badge-live-difficulty"
            className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded inline-flex items-center gap-1"
            style={{ background: diff.bg, color: diff.tone, border: `1px solid ${diff.border}` }}
          >
            <Zap className="w-2.5 h-2.5" />
            {diff.label}
          </span>
        </div>
      </div>
      <div className="px-4 py-3 space-y-2.5">
        {!hasFlags && !loading && (
          <p className="text-xs" style={{ color: "rgba(255,255,255,0.55)" }} data-testid="text-live-clean">
            Looks clear — no contradictions, missing context, or hidden assumptions detected. You can submit when ready.
          </p>
        )}
        {analysis.contradictions.length > 0 && (
          <FlagSection
            kind="contradiction"
            items={analysis.contradictions}
            label="Possible Contradictions"
            description="Premises that may oppose each other"
            color="rgba(239,68,68,0.85)"
            bg="rgba(239,68,68,0.06)"
            border="rgba(239,68,68,0.18)"
            Icon={AlertTriangle}
            onInsertClarification={onInsertClarification}
          />
        )}
        {analysis.assumptions.length > 0 && (
          <FlagSection
            kind="assumption"
            items={analysis.assumptions}
            label="Implicit Assumptions"
            description="Beliefs the analysis would silently inherit"
            color="rgba(255,193,7,0.85)"
            bg="rgba(255,193,7,0.05)"
            border="rgba(255,193,7,0.18)"
            Icon={HelpCircle}
            onInsertClarification={onInsertClarification}
          />
        )}
        {analysis.missingContext.length > 0 && (
          <FlagSection
            kind="missing"
            items={analysis.missingContext}
            label="Missing Context"
            description="Specifics that would sharpen the analysis"
            color="rgba(59,130,246,0.85)"
            bg="rgba(59,130,246,0.05)"
            border="rgba(59,130,246,0.18)"
            Icon={Plus}
            onInsertClarification={onInsertClarification}
          />
        )}
        {hasFlags && (
          <p className="text-[10px] font-mono pt-1" style={{ color: "rgba(255,255,255,0.4)" }}>
            These are guidance, not gates. Submit anyway, or add detail and we'll re-analyze.
          </p>
        )}
      </div>
    </div>
  );
}

interface FlagSectionProps {
  kind: string;
  items: Array<{ id: string; text: string }>;
  label: string;
  description: string;
  color: string;
  bg: string;
  border: string;
  Icon: typeof AlertTriangle;
  onInsertClarification?: (text: string) => void;
}

function FlagSection({ kind, items, label, description, color, bg, border, Icon, onInsertClarification }: FlagSectionProps) {
  return (
    <div className="space-y-1.5" data-testid={`live-section-${kind}`}>
      <div className="flex items-center gap-1.5">
        <Icon className="w-3 h-3" style={{ color }} />
        <span className="text-[10px] font-mono uppercase tracking-wider" style={{ color }}>{label}</span>
        <span className="text-[10px]" style={{ color: "rgba(255,255,255,0.35)" }}>· {description}</span>
      </div>
      <ul className="space-y-1">
        {items.map((item) => (
          <li
            key={item.id}
            data-testid={`live-flag-${kind}-${item.id}`}
            className="flex items-start gap-2 px-2.5 py-1.5 rounded-md"
            style={{ background: bg, border: `1px solid ${border}` }}
          >
            <span className="text-[12px] flex-1 min-w-0" style={{ color: "rgba(255,255,255,0.78)" }}>
              {item.text}
            </span>
            {onInsertClarification && (
              <button
                type="button"
                onClick={() => onInsertClarification(item.text)}
                data-testid={`button-insert-${kind}-${item.id}`}
                className="text-[10px] font-mono uppercase tracking-wider shrink-0 px-1.5 py-0.5 rounded transition-colors hover:bg-white/[0.06]"
                style={{ color: "rgba(255,255,255,0.45)", border: "1px solid rgba(255,255,255,0.08)" }}
                title="Insert into your prompt as a clarification"
              >
                + add
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
