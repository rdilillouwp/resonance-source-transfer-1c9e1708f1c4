import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";

type RunState = "active" | "complete" | "pending" | "retry" | "hardlock" | "synthesizing" | "live";

interface CodexSessionHeaderProps {
  title: string;
  subtitle?: string;
  sessionId?: string;
  runState?: {
    label: string;
    state: RunState;
  };
  showTagline?: boolean;
  onBack?: () => void;
  right?: React.ReactNode;
  className?: string;
}

const STATE_STYLES: Record<RunState, string> = {
  active:       "codex-badge-active",
  complete:     "codex-badge-complete",
  pending:      "codex-badge-pending",
  retry:        "codex-badge-retry",
  hardlock:     "codex-badge-hardlock",
  synthesizing: "codex-badge-active",
  live:         "codex-badge-complete",
};

export function CodexSessionHeader({
  title,
  subtitle,
  sessionId,
  runState,
  showTagline = false,
  onBack,
  right,
  className,
}: CodexSessionHeaderProps) {
  return (
    <div
      className={cn("flex items-center justify-between gap-3 px-4 py-3", className)}
      style={{
        borderBottom: "1px solid rgba(207,164,92,0.10)",
        background: "linear-gradient(180deg, rgba(13,16,24,0.98) 0%, rgba(7,9,14,0.98) 100%)",
        minHeight: "52px",
      }}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        {onBack && (
          <button
            onClick={onBack}
            className="shrink-0 flex items-center justify-center w-7 h-7 rounded-sm transition-all duration-200"
            style={{
              background: "rgba(207,164,92,0.05)",
              border: "1px solid rgba(207,164,92,0.14)",
              color: "rgba(207,164,92,0.55)",
            }}
            onMouseEnter={e => {
              e.currentTarget.style.background = "rgba(207,164,92,0.10)";
              e.currentTarget.style.color = "rgba(207,164,92,0.85)";
            }}
            onMouseLeave={e => {
              e.currentTarget.style.background = "rgba(207,164,92,0.05)";
              e.currentTarget.style.color = "rgba(207,164,92,0.55)";
            }}
            data-testid="button-session-back"
            aria-label="Go back"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
        )}

        {runState && (
          <span
            className={STATE_STYLES[runState.state]}
            data-testid={`badge-run-state-${runState.state}`}
          >
            {runState.label}
          </span>
        )}

        <div className="min-w-0 flex-1">
          <h2
            className="font-orbitron text-[12px] font-bold tracking-[0.12em] uppercase truncate"
            style={{ color: "rgba(207,164,92,0.90)", textShadow: "0 0 20px rgba(207,164,92,0.12)" }}
            data-testid="heading-session-title"
          >
            {title}
          </h2>
          <div className="flex items-center gap-2 mt-0.5">
            {subtitle && (
              <span
                className="font-mono text-[9px] tracking-[0.10em] uppercase truncate"
                style={{ color: "rgba(207,164,92,0.35)" }}
                data-testid="text-session-subtitle"
              >
                {subtitle}
              </span>
            )}
            {sessionId && (
              <span
                className="font-mono text-[8px] tracking-[0.08em] shrink-0"
                style={{
                  color: "rgba(207,164,92,0.22)",
                  fontVariantNumeric: "tabular-nums",
                }}
                data-testid="text-session-id"
              >
                #{sessionId.slice(0, 8).toUpperCase()}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {right}
        {showTagline && (
          <span
            className="hidden sm:block font-mono text-[7px] tracking-[0.20em] uppercase"
            style={{ color: "rgba(207,164,92,0.18)" }}
            data-testid="text-veritas-tagline"
          >
            VERITAS OMNIA VINCIT
          </span>
        )}
      </div>
    </div>
  );
}

interface CodexPageHeaderProps {
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  className?: string;
}

export function CodexPageHeader({
  icon,
  title,
  subtitle,
  actions,
  className,
}: CodexPageHeaderProps) {
  return (
    <div className={cn("flex items-center justify-between gap-4 mb-6", className)}>
      <div className="flex items-center gap-3">
        {icon && (
          <div
            className="w-9 h-9 rounded-sm flex items-center justify-center shrink-0"
            style={{
              background: "rgba(207,164,92,0.06)",
              border: "1px solid rgba(207,164,92,0.16)",
            }}
          >
            {icon}
          </div>
        )}
        <div>
          <h1
            className="font-orbitron text-base font-bold tracking-[0.10em] uppercase"
            style={{ color: "rgba(207,164,92,0.92)", textShadow: "0 0 24px rgba(207,164,92,0.14)" }}
            data-testid="heading-page-title"
          >
            {title}
          </h1>
          {subtitle && (
            <p
              className="font-mono text-[9px] tracking-[0.14em] uppercase mt-0.5"
              style={{ color: "rgba(207,164,92,0.38)" }}
              data-testid="text-page-subtitle"
            >
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {actions && (
        <div className="flex items-center gap-2 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}
