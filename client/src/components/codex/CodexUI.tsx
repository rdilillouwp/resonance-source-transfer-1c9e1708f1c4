import { cn } from "@/lib/utils";
import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes, type ButtonHTMLAttributes, type ReactNode } from "react";

const GOLD = "rgba(207,164,92,";
const BRASS = "rgba(168,128,58,";

export function CodexPanel({
  children,
  className,
  style,
  glow,
  accent,
  ...props
}: {
  children?: ReactNode;
  className?: string;
  style?: React.CSSProperties;
  glow?: boolean;
  accent?: "blue" | "purple" | "green" | "amber" | "red";
} & React.HTMLAttributes<HTMLDivElement>) {
  const accentColor = accent === "blue" ? "0,229,255"
    : accent === "purple" ? "168,85,247"
    : accent === "green" ? "52,211,153"
    : accent === "amber" ? "245,158,11"
    : accent === "red" ? "225,29,72"
    : "207,164,92";

  return (
    <div
      className={cn("relative", className)}
      style={{
        background: "linear-gradient(160deg, #0d1018 0%, #07090e 60%, #08090d 100%)",
        border: `1px solid rgba(${accentColor},${glow ? 0.28 : 0.18})`,
        boxShadow: glow
          ? `inset 0 1px 0 rgba(${accentColor},0.10), inset 0 -1px 0 rgba(0,0,0,0.65), 0 6px 32px rgba(0,0,0,0.80), 0 0 0 1px rgba(${accentColor},0.04), 0 0 20px rgba(${accentColor},0.06)`
          : `inset 0 1px 0 rgba(207,164,92,0.10), inset 0 -1px 0 rgba(0,0,0,0.65), 0 6px 32px rgba(0,0,0,0.80), 0 0 0 1px rgba(207,164,92,0.04)`,
        ...style,
      }}
      {...props}
    >
      <CornerBrackets color={`rgba(${accentColor},0.35)`} />
      {children}
    </div>
  );
}

export function CornerBrackets({ color = "rgba(207,164,92,0.35)", size = 10 }: { color?: string; size?: number }) {
  const s = `${size}px`;
  const base: React.CSSProperties = {
    position: "absolute",
    width: s,
    height: s,
    pointerEvents: "none",
  };
  const borderColor = color;
  return (
    <>
      <span style={{ ...base, top: 0, left: 0, borderTop: `1.5px solid ${borderColor}`, borderLeft: `1.5px solid ${borderColor}` }} />
      <span style={{ ...base, top: 0, right: 0, borderTop: `1.5px solid ${borderColor}`, borderRight: `1.5px solid ${borderColor}` }} />
      <span style={{ ...base, bottom: 0, left: 0, borderBottom: `1.5px solid ${borderColor}`, borderLeft: `1.5px solid ${borderColor}` }} />
      <span style={{ ...base, bottom: 0, right: 0, borderBottom: `1.5px solid ${borderColor}`, borderRight: `1.5px solid ${borderColor}` }} />
    </>
  );
}

export const CodexButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
}>(({ children, className, variant = "secondary", size = "md", disabled, ...props }, ref) => {
  const base = "inline-flex items-center justify-center gap-2 font-orbitron tracking-widest uppercase transition-all duration-200 shrink-0 relative";

  const sizes = {
    sm: "text-[9px] px-4 h-7",
    md: "text-[10px] px-5 h-9",
    lg: "text-[11px] px-7 h-11",
  };

  const variants = {
    primary: {
      background: `linear-gradient(135deg, ${GOLD}0.28) 0%, ${GOLD}0.16) 100%)`,
      border: `1px solid ${GOLD}0.55)`,
      color: `${GOLD}0.95)`,
      boxShadow: `0 0 20px ${GOLD}0.18), inset 0 1px 0 ${GOLD}0.12)`,
    },
    secondary: {
      background: `${GOLD}0.06)`,
      border: `1px solid ${GOLD}0.22)`,
      color: `${GOLD}0.75)`,
      boxShadow: `inset 0 1px 0 ${GOLD}0.06)`,
    },
    ghost: {
      background: "transparent",
      border: `1px solid ${GOLD}0.12)`,
      color: `${GOLD}0.55)`,
      boxShadow: "none",
    },
    danger: {
      background: "rgba(225,29,72,0.08)",
      border: "1px solid rgba(225,29,72,0.30)",
      color: "rgba(225,29,72,0.88)",
      boxShadow: "inset 0 1px 0 rgba(225,29,72,0.06)",
    },
  };

  return (
    <button
      ref={ref}
      disabled={disabled}
      className={cn(base, sizes[size], className)}
      style={{
        ...variants[variant],
        opacity: disabled ? 0.45 : 1,
        cursor: disabled ? "not-allowed" : "pointer",
        borderRadius: "2px",
      }}
      onMouseEnter={e => {
        if (disabled) return;
        if (variant === "primary") {
          e.currentTarget.style.boxShadow = `0 0 32px ${GOLD}0.28), inset 0 1px 0 ${GOLD}0.18)`;
        } else if (variant === "secondary") {
          e.currentTarget.style.background = `${GOLD}0.10)`;
          e.currentTarget.style.color = `${GOLD}0.92)`;
        } else if (variant === "ghost") {
          e.currentTarget.style.background = `${GOLD}0.06)`;
          e.currentTarget.style.color = `${GOLD}0.80)`;
        }
      }}
      onMouseLeave={e => {
        if (disabled) return;
        const v = variants[variant];
        e.currentTarget.style.background = v.background;
        e.currentTarget.style.color = v.color;
        e.currentTarget.style.boxShadow = v.boxShadow;
      }}
      {...props}
    >
      {children}
    </button>
  );
});
CodexButton.displayName = "CodexButton";

export const CodexInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  icon?: ReactNode;
  error?: string;
}>(({ label, icon, error, className, style, ...props }, ref) => {
  return (
    <div className="space-y-1">
      {label && (
        <label className="block font-mono text-[9px] tracking-[0.20em] uppercase" style={{ color: `${GOLD}0.50)` }}>
          {label}
        </label>
      )}
      <div className="relative">
        {icon && (
          <span className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: `${GOLD}0.45)`, display: "flex" }}>
            {icon}
          </span>
        )}
        <input
          ref={ref}
          className={cn("w-full font-mono text-sm transition-all duration-200", className)}
          style={{
            background: "rgba(4,6,9,0.80)",
            border: error ? "1px solid rgba(225,29,72,0.45)" : `1px solid ${GOLD}0.22)`,
            borderRadius: "2px",
            color: "rgba(229,233,240,0.88)",
            padding: icon ? "8px 12px 8px 36px" : "8px 12px",
            outline: "none",
            caretColor: `${GOLD}0.80)`,
            ...style,
          }}
          onFocus={e => {
            e.currentTarget.style.borderColor = `${GOLD}0.45)`;
            e.currentTarget.style.boxShadow = `0 0 0 1px ${GOLD}0.15), 0 0 12px ${GOLD}0.06)`;
          }}
          onBlur={e => {
            e.currentTarget.style.borderColor = error ? "rgba(225,29,72,0.45)" : `${GOLD}0.22)`;
            e.currentTarget.style.boxShadow = "none";
          }}
          {...props}
        />
      </div>
      {error && (
        <p className="font-mono text-[9px] tracking-wide" style={{ color: "rgba(225,29,72,0.80)" }}>
          {error}
        </p>
      )}
    </div>
  );
});
CodexInput.displayName = "CodexInput";

export const CodexTextarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label?: string;
}>(({ label, className, style, ...props }, ref) => {
  return (
    <div className="space-y-1">
      {label && (
        <label className="block font-mono text-[9px] tracking-[0.20em] uppercase" style={{ color: `${GOLD}0.50)` }}>
          {label}
        </label>
      )}
      <textarea
        ref={ref}
        className={cn("w-full font-mono text-sm transition-all duration-200 resize-none", className)}
        style={{
          background: "rgba(4,6,9,0.80)",
          border: `1px solid ${GOLD}0.22)`,
          borderRadius: "2px",
          color: "rgba(229,233,240,0.88)",
          padding: "10px 12px",
          outline: "none",
          caretColor: `${GOLD}0.80)`,
          ...style,
        }}
        onFocus={e => {
          e.currentTarget.style.borderColor = `${GOLD}0.45)`;
          e.currentTarget.style.boxShadow = `0 0 0 1px ${GOLD}0.15), 0 0 12px ${GOLD}0.06)`;
        }}
        onBlur={e => {
          e.currentTarget.style.borderColor = `${GOLD}0.22)`;
          e.currentTarget.style.boxShadow = "none";
        }}
        {...props}
      />
    </div>
  );
});
CodexTextarea.displayName = "CodexTextarea";

export function CodexStateCard({
  label,
  value,
  subvalue,
  state,
  size = "md",
  icon,
  className,
}: {
  label: string;
  value: ReactNode;
  subvalue?: ReactNode;
  state?: "active" | "complete" | "pending" | "retry" | "hardlock" | "neutral";
  size?: "sm" | "md" | "lg";
  icon?: ReactNode;
  className?: string;
}) {
  const stateColor = state === "active" ? "0,229,255"
    : state === "complete" ? "54,215,183"
    : state === "retry" ? "245,158,11"
    : state === "hardlock" ? "225,29,72"
    : "207,164,92";

  const stateOpacity = state === "pending" ? 0.12 : 0.22;
  const dotColor = state === "active" ? "rgba(0,229,255,0.90)"
    : state === "complete" ? "rgba(54,215,183,0.90)"
    : state === "retry" ? "rgba(245,158,11,0.90)"
    : state === "hardlock" ? "rgba(225,29,72,0.90)"
    : state === "neutral" ? "rgba(229,233,240,0.30)"
    : "rgba(207,164,92,0.55)";

  const valueSizes = { sm: "text-lg", md: "text-2xl", lg: "text-3xl" };

  return (
    <div
      className={cn("relative p-3", className)}
      style={{
        background: `linear-gradient(135deg, rgba(${stateColor},${stateOpacity * 0.3}) 0%, rgba(7,9,14,0.95) 100%)`,
        border: `1px solid rgba(${stateColor},${stateOpacity})`,
        borderRadius: "2px",
        boxShadow: state === "active" ? `0 0 16px rgba(${stateColor},0.08)` : undefined,
      }}
    >
      <CornerBrackets color={`rgba(${stateColor},${stateOpacity * 1.5})`} size={8} />
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 mb-1">
            {state && state !== "neutral" && (
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{
                  background: dotColor,
                  boxShadow: state === "active" ? `0 0 6px ${dotColor}` : undefined,
                }}
              />
            )}
            <span
              className="font-mono text-[8px] tracking-[0.20em] uppercase"
              style={{ color: `rgba(${stateColor},0.55)` }}
            >
              {label}
            </span>
          </div>
          <div
            className={cn("font-orbitron font-bold leading-none", valueSizes[size])}
            style={{ color: `rgba(${stateColor},0.92)`, textShadow: state === "active" ? `0 0 16px rgba(${stateColor},0.30)` : undefined }}
          >
            {value}
          </div>
          {subvalue && (
            <div className="font-mono text-[9px] mt-1" style={{ color: `rgba(${stateColor},0.45)` }}>
              {subvalue}
            </div>
          )}
        </div>
        {icon && (
          <div className="shrink-0 opacity-50">
            {icon}
          </div>
        )}
      </div>
    </div>
  );
}

export function CodexDivider({ label, className }: { label?: string; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <div className="flex-1 h-px" style={{ background: `linear-gradient(90deg, transparent, ${GOLD}0.20), transparent)` }} />
      {label && (
        <span className="font-mono text-[8px] tracking-[0.24em] uppercase shrink-0" style={{ color: `${GOLD}0.35)` }}>
          {label}
        </span>
      )}
      <div className="flex-1 h-px" style={{ background: `linear-gradient(90deg, transparent, ${GOLD}0.20), transparent)` }} />
    </div>
  );
}

export function CodexLabel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn("font-mono text-[8px] tracking-[0.22em] uppercase", className)}
      style={{ color: `${GOLD}0.45)` }}
    >
      {children}
    </span>
  );
}

export function CodexSectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("codex-section-header", className)}>
      {children}
    </div>
  );
}

export function CodexBadge({
  children,
  state = "pending",
}: {
  children: ReactNode;
  state?: "active" | "complete" | "pending" | "retry" | "hardlock";
}) {
  const cls = state === "active" ? "codex-badge-active"
    : state === "complete" ? "codex-badge-complete"
    : state === "retry" ? "codex-badge-retry"
    : state === "hardlock" ? "codex-badge-hardlock"
    : "codex-badge-pending";

  return <span className={cls}>{children}</span>;
}

export function CodexTierBar({
  label,
  progress,
  color,
  state,
  index,
}: {
  label: string;
  progress: number;
  color: string;
  state: "active" | "complete" | "pending" | "retry" | "hardlock";
  index: number;
}) {
  const stateLabel = state === "active" ? `${Math.round(progress * 100)}%`
    : state === "complete" ? "COMPLETE"
    : state === "retry" ? "RETRY"
    : state === "hardlock" ? "LOCKED"
    : "PENDING";

  const trackColor = state === "pending" ? "rgba(207,164,92,0.06)" : `${color}22`;
  const fillColor = state === "hardlock" ? "rgba(225,29,72,0.65)"
    : state === "retry" ? "rgba(245,158,11,0.65)"
    : color;

  return (
    <div className="flex items-center gap-2.5" data-testid={`tier-bar-${index}`}>
      <span
        className="font-mono text-[8px] tracking-wider shrink-0 w-4 text-right"
        style={{ color: "rgba(207,164,92,0.28)" }}
      >
        {index + 1}
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-0.5">
          <span
            className="font-mono text-[9px] tracking-[0.08em] uppercase truncate"
            style={{ color: state === "pending" ? "rgba(207,164,92,0.30)" : "rgba(229,233,240,0.72)" }}
          >
            {label}
          </span>
          <span
            className="font-mono text-[8px] tracking-wider ml-2 shrink-0"
            style={{
              color: state === "active" ? color : state === "complete" ? "rgba(54,215,183,0.80)" : "rgba(207,164,92,0.30)",
            }}
          >
            {stateLabel}
          </span>
        </div>
        <div className="h-1 rounded-sm overflow-hidden" style={{ background: trackColor }}>
          <div
            className="h-full rounded-sm transition-all duration-700"
            style={{
              width: `${Math.round(progress * 100)}%`,
              background: fillColor,
              boxShadow: state === "active" ? `0 0 8px ${fillColor}` : undefined,
            }}
          />
        </div>
      </div>
    </div>
  );
}

export function CodexReadout({
  label,
  value,
  unit,
  dim,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  dim?: boolean;
}) {
  return (
    <div className="text-center">
      <div className="font-mono text-[7px] tracking-[0.22em] uppercase mb-0.5" style={{ color: `${GOLD}0.38)` }}>
        {label}
      </div>
      <div className="flex items-baseline justify-center gap-0.5">
        <span
          className="font-orbitron text-base leading-none"
          style={{ color: dim ? `${GOLD}0.38)` : `${GOLD}0.90)` }}
        >
          {value}
        </span>
        {unit && (
          <span className="font-mono text-[8px]" style={{ color: `${GOLD}0.40)` }}>
            {unit}
          </span>
        )}
      </div>
    </div>
  );
}
