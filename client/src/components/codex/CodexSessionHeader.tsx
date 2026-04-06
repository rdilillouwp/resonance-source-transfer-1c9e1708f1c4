import { cn } from "@/lib/utils";

interface CodexSessionHeaderProps {
  title: string;
  subtitle?: string;
  badge?: {
    label: string;
    state: "active" | "complete" | "pending" | "retry" | "hardlock";
  };
  right?: React.ReactNode;
  className?: string;
}

export function CodexSessionHeader({
  title,
  subtitle,
  badge,
  right,
  className,
}: CodexSessionHeaderProps) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-4 px-5 py-4",
        className
      )}
      style={{
        borderBottom: "1px solid rgba(207,164,92,0.10)",
        background: "linear-gradient(180deg, rgba(13,16,24,0.95) 0%, rgba(7,9,14,0.95) 100%)",
      }}
    >
      <div className="flex items-center gap-3 min-w-0">
        {badge && (
          <span className={`codex-badge-${badge.state} shrink-0`} data-testid={`badge-session-${badge.state}`}>
            {badge.label}
          </span>
        )}
        <div className="min-w-0">
          <h2
            className="font-orbitron text-[13px] font-bold tracking-[0.12em] uppercase truncate"
            style={{ color: "rgba(207,164,92,0.90)", textShadow: "0 0 20px rgba(207,164,92,0.14)" }}
            data-testid="heading-session-title"
          >
            {title}
          </h2>
          {subtitle && (
            <p
              className="font-mono text-[9px] tracking-[0.12em] uppercase mt-0.5 truncate"
              style={{ color: "rgba(207,164,92,0.38)" }}
              data-testid="text-session-subtitle"
            >
              {subtitle}
            </p>
          )}
        </div>
      </div>

      {right && (
        <div className="flex items-center gap-2 shrink-0">
          {right}
        </div>
      )}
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
    <div
      className={cn("flex items-center justify-between gap-4 mb-6", className)}
    >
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
