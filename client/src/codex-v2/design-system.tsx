import { useState, forwardRef, type ReactNode, type InputHTMLAttributes, type ButtonHTMLAttributes } from "react";
import { Link, useLocation } from "wouter";
import { Activity, Terminal, BarChart3, Layers, Settings, LogOut, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const GOLD = "rgba(207,164,92,";

// ─── Helper: Convert numeric ID to hex session ID (e.g. "A7A3F-9C11") ─────────
export function toHexSessionId(numericId: number): string {
  const hex = numericId.toString(16).toUpperCase().padStart(9, "0");
  return `${hex.slice(0, 5)}-${hex.slice(5)}`;
}

// ─── Wolf Gear Mark SVG ───────────────────────────────────────────────────────
export function WolfGearMark({ size = 32 }: { size?: number }) {
  const cx = size / 2;
  const cy = size / 2;
  const scale = size / 22;
  const rR = 6 * scale;
  const tR = 9.5 * scale;
  const rh = 12 * (Math.PI / 180);
  const th = 8 * (Math.PI / 180);
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} fill="none" aria-hidden="true">
      <circle cx={cx} cy={cy} r={rR} fill="rgba(4,6,10,0.95)" stroke="rgba(207,164,92,0.50)" strokeWidth={0.8 * scale} />
      {Array.from({ length: 8 }, (_, i) => {
        const ba = (i / 8) * 2 * Math.PI;
        return (
          <polygon key={i} fill="rgba(207,164,92,0.65)"
            points={`${cx + rR * Math.cos(ba - rh)},${cy + rR * Math.sin(ba - rh)} ${cx + tR * Math.cos(ba - th)},${cy + tR * Math.sin(ba - th)} ${cx + tR * Math.cos(ba + th)},${cy + tR * Math.sin(ba + th)} ${cx + rR * Math.cos(ba + rh)},${cy + rR * Math.sin(ba + rh)}`}
          />
        );
      })}
      <circle cx={cx} cy={cy} r={2.5 * scale} fill="rgba(4,6,10,0.95)" stroke="rgba(207,164,92,0.55)" strokeWidth={0.7 * scale} />
    </svg>
  );
}

// ─── Corner Brackets ──────────────────────────────────────────────────────────
export function CornerBrackets({ color = "rgba(207,164,92,0.28)", size = 8 }: { color?: string; size?: number }) {
  const s = `${size}px`;
  const base: React.CSSProperties = { position: "absolute", width: s, height: s, pointerEvents: "none" };
  return (
    <>
      <span style={{ ...base, top: 0, left: 0, borderTop: `1.5px solid ${color}`, borderLeft: `1.5px solid ${color}` }} />
      <span style={{ ...base, top: 0, right: 0, borderTop: `1.5px solid ${color}`, borderRight: `1.5px solid ${color}` }} />
      <span style={{ ...base, bottom: 0, left: 0, borderBottom: `1.5px solid ${color}`, borderLeft: `1.5px solid ${color}` }} />
      <span style={{ ...base, bottom: 0, right: 0, borderBottom: `1.5px solid ${color}`, borderRight: `1.5px solid ${color}` }} />
    </>
  );
}

// ─── CodexPanel ───────────────────────────────────────────────────────────────
export function CodexPanel({
  children, className, style, glow, accent, ...props
}: {
  children?: ReactNode;
  className?: string;
  style?: React.CSSProperties;
  glow?: boolean;
  accent?: "blue" | "purple" | "green" | "amber" | "red";
} & React.HTMLAttributes<HTMLDivElement>) {
  const accentRgb = accent === "blue" ? "0,229,255"
    : accent === "purple" ? "168,85,247"
    : accent === "green" ? "52,211,153"
    : accent === "amber" ? "245,158,11"
    : accent === "red" ? "225,29,72"
    : "207,164,92";
  return (
    <div className={cn("relative", className)}
      style={{
        background: "linear-gradient(160deg, #0d1018 0%, #07090e 60%, #08090d 100%)",
        border: `1px solid rgba(${accentRgb},${glow ? 0.28 : 0.16})`,
        boxShadow: glow
          ? `inset 0 1px 0 rgba(${accentRgb},0.10), inset 0 -1px 0 rgba(0,0,0,0.65), 0 6px 32px rgba(0,0,0,0.80), 0 0 20px rgba(${accentRgb},0.06)`
          : `inset 0 1px 0 rgba(207,164,92,0.08), inset 0 -1px 0 rgba(0,0,0,0.65), 0 4px 24px rgba(0,0,0,0.70)`,
        ...style,
      }}
      {...props}
    >
      <CornerBrackets color={`rgba(${accentRgb},0.30)`} />
      {children}
    </div>
  );
}

// ─── CodexButton ──────────────────────────────────────────────────────────────
export const CodexButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
}>(({ children, className, variant = "secondary", size = "md", disabled, style, ...props }, ref) => {
  const sizes = { sm: "text-[9px] px-4 h-7", md: "text-[10px] px-5 h-9", lg: "text-[11px] px-7 h-11" };
  const variants = {
    primary: {
      background: `linear-gradient(135deg, ${GOLD}0.25) 0%, ${GOLD}0.14) 100%)`,
      border: `1px solid ${GOLD}0.52)`,
      color: `${GOLD}0.95)`,
      boxShadow: `0 0 20px ${GOLD}0.14), inset 0 1px 0 ${GOLD}0.10)`,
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
      color: `${GOLD}0.50)`,
      boxShadow: "none",
    },
    danger: {
      background: "rgba(225,29,72,0.08)",
      border: "1px solid rgba(225,29,72,0.28)",
      color: "rgba(225,29,72,0.85)",
      boxShadow: "none",
    },
  };
  const v = variants[variant];
  return (
    <button
      ref={ref}
      disabled={disabled}
      className={cn("inline-flex items-center justify-center gap-2 font-orbitron tracking-widest uppercase transition-all duration-200 shrink-0 relative", sizes[size], className)}
      style={{ ...v, opacity: disabled ? 0.45 : 1, cursor: disabled ? "not-allowed" : "pointer", borderRadius: "2px", ...style }}
      onMouseEnter={e => {
        if (disabled) return;
        if (variant === "primary") (e.currentTarget as HTMLElement).style.boxShadow = `0 0 28px ${GOLD}0.24), inset 0 1px 0 ${GOLD}0.14)`;
        else if (variant === "secondary") { (e.currentTarget as HTMLElement).style.background = `${GOLD}0.10)`; (e.currentTarget as HTMLElement).style.color = `${GOLD}0.92)`; }
        else if (variant === "ghost") { (e.currentTarget as HTMLElement).style.background = `${GOLD}0.05)`; (e.currentTarget as HTMLElement).style.color = `${GOLD}0.75)`; }
      }}
      onMouseLeave={e => {
        if (disabled) return;
        (e.currentTarget as HTMLElement).style.background = v.background;
        (e.currentTarget as HTMLElement).style.color = v.color;
        (e.currentTarget as HTMLElement).style.boxShadow = v.boxShadow;
      }}
      {...props}
    >
      {children}
    </button>
  );
});
CodexButton.displayName = "CodexButton";

// ─── CodexInput ───────────────────────────────────────────────────────────────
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
          <span className="absolute left-3 top-1/2 -translate-y-1/2 flex pointer-events-none" style={{ color: `${GOLD}0.45)` }}>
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
            padding: icon ? "9px 12px 9px 36px" : "9px 12px",
            outline: "none",
            caretColor: `${GOLD}0.80)`,
            ...style,
          }}
          onFocus={e => {
            e.currentTarget.style.borderColor = `${GOLD}0.45)`;
            e.currentTarget.style.boxShadow = `0 0 0 1px ${GOLD}0.14), 0 0 12px ${GOLD}0.05)`;
          }}
          onBlur={e => {
            e.currentTarget.style.borderColor = error ? "rgba(225,29,72,0.45)" : `${GOLD}0.22)`;
            e.currentTarget.style.boxShadow = "none";
          }}
          {...props}
        />
      </div>
      {error && <p className="font-mono text-[9px] tracking-wide" style={{ color: "rgba(225,29,72,0.80)" }}>{error}</p>}
    </div>
  );
});
CodexInput.displayName = "CodexInput";

// ─── CodexStatTile ────────────────────────────────────────────────────────────
export function CodexStatTile({ label, value, sub, color = `${GOLD}0.88)`, icon, testId }: {
  label: string;
  value: ReactNode;
  sub?: string;
  color?: string;
  icon?: ReactNode;
  testId?: string;
}) {
  return (
    <div className="relative p-4" data-testid={testId}
      style={{
        background: "linear-gradient(160deg, #0d1018 0%, #07090e 60%)",
        border: `1px solid ${GOLD}0.16)`,
        borderLeft: `2px solid ${GOLD}0.55)`,
        boxShadow: `inset 0 1px 0 ${GOLD}0.06), 0 4px 20px rgba(0,0,0,0.55)`,
      }}
    >
      <CornerBrackets />
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-mono text-[9px] uppercase tracking-[0.20em] mb-1.5" style={{ color: "rgba(255,255,255,0.30)" }}>{label}</div>
          <div className="font-orbitron text-2xl font-bold leading-none" style={{ color }}>{value}</div>
          {sub && <div className="font-mono text-[9px] mt-1" style={{ color: "rgba(255,255,255,0.28)" }}>{sub}</div>}
        </div>
        {icon && <div className="shrink-0 opacity-35">{icon}</div>}
      </div>
    </div>
  );
}

// ─── CodexTierRail ────────────────────────────────────────────────────────────
const TIER_RAIL_ITEMS = [
  { label: "INPUT ANALYSIS", short: "INPUT" },
  { label: "PATTERN RECOGNITION", short: "PATTERN" },
  { label: "PSYCH INFERENCE I", short: "PSYCH I" },
  { label: "PSYCH INFERENCE II", short: "PSYCH II" },
  { label: "CONSTRAINT AUTHORITY", short: "CONSTNT" },
  { label: "SYNTHESIS", short: "SYNTH" },
];

export function CodexTierRail({ activeTierIndex = -1 }: { activeTierIndex?: number }) {
  return (
    <div className="flex items-stretch overflow-x-auto scrollbar-hide shrink-0"
      style={{ background: "rgba(4,6,9,0.95)", borderBottom: `1px solid ${GOLD}0.10)` }}
    >
      {TIER_RAIL_ITEMS.map((tier, i) => {
        const isActive = i === activeTierIndex;
        const isComplete = activeTierIndex > i;
        return (
          <div key={i} className="flex items-center justify-center gap-1.5 px-3 py-1.5 shrink-0"
            style={{
              borderRight: i < TIER_RAIL_ITEMS.length - 1 ? `1px solid ${GOLD}0.07)` : "none",
              background: isActive ? `${GOLD}0.07)` : "transparent",
              borderBottom: isActive ? `2px solid ${GOLD}0.70)` : "2px solid transparent",
            }}
          >
            <span className="font-mono text-[8px] tracking-[0.12em] uppercase font-bold"
              style={{ color: isActive ? `${GOLD}0.90)` : isComplete ? `${GOLD}0.40)` : "rgba(255,255,255,0.20)" }}
            >
              <span className="hidden lg:inline">{tier.label}</span>
              <span className="lg:hidden">{tier.short}</span>
            </span>
            {isComplete && <span className="text-[8px]" style={{ color: `${GOLD}0.40)` }}>✓</span>}
          </div>
        );
      })}
    </div>
  );
}

// ─── CodexSessionStatus ───────────────────────────────────────────────────────
export function CodexSessionStatus({ progressPct = 0, tiersComplete = 0, tiersTotal = 10, elapsedSeconds = 0, etaSeconds = null, synthesizing = false, runState = "idle" }: {
  progressPct?: number;
  tiersComplete?: number;
  tiersTotal?: number;
  elapsedSeconds?: number;
  etaSeconds?: number | null;
  synthesizing?: boolean;
  runState?: string;
}) {
  const r = 28;
  const circ = 2 * Math.PI * r;
  const dash = circ * (1 - Math.min(1, progressPct / 100));
  const ringColor = synthesizing ? "#a855f7"
    : runState === "hardlocked" || runState === "hardlocked_reviewable" ? "#dc2626"
    : runState === "completed" || runState === "completed_with_errors" ? "#36d7b7"
    : `${GOLD}0.90)`;
  const fmtTime = (secs: number) => `${String(Math.floor(secs / 60)).padStart(2, "0")}:${String(secs % 60).padStart(2, "0")}`;
  return (
    <div className="space-y-3">
      <div className="font-mono text-[9px] tracking-[0.22em] uppercase" style={{ color: `${GOLD}0.40)` }}>SESSION STATUS</div>
      <div className="flex items-center gap-4">
        <div className="relative shrink-0" style={{ width: 72, height: 72 }}>
          <svg width="72" height="72" viewBox="0 0 72 72">
            <circle cx="36" cy="36" r={r} fill="none" stroke={`${GOLD}0.06)`} strokeWidth="3" />
            <circle cx="36" cy="36" r={r} fill="none" stroke={ringColor}
              strokeWidth="3" strokeDasharray={circ} strokeDashoffset={dash}
              strokeLinecap="round" transform="rotate(-90 36 36)"
              className="transition-all duration-700"
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="font-orbitron text-sm font-bold" style={{ color: ringColor }}>
              {Math.round(progressPct)}%
            </span>
          </div>
        </div>
        <div className="flex-1 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9px] uppercase tracking-wider" style={{ color: "rgba(255,255,255,0.30)" }}>Tiers</span>
            <span className="font-mono text-[11px] font-bold" style={{ color: `${GOLD}0.72)` }}>{tiersComplete}/{tiersTotal}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9px] uppercase tracking-wider" style={{ color: "rgba(255,255,255,0.30)" }}>Elapsed</span>
            <span className="font-mono text-[11px]" style={{ color: "rgba(255,255,255,0.58)" }}>{fmtTime(elapsedSeconds)}</span>
          </div>
          {etaSeconds !== null && (
            <div className="flex items-center justify-between">
              <span className="font-mono text-[9px] uppercase tracking-wider" style={{ color: "rgba(255,255,255,0.30)" }}>ETA</span>
              <span className="font-mono text-[11px]" style={{ color: "rgba(255,255,255,0.38)" }}>~{fmtTime(Math.max(0, etaSeconds))}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── CodexTierStatusList ──────────────────────────────────────────────────────
const TIER_COLORS = ["#00e5ff", "#8b5cf6", "#34d399", "#4dd0e1", "#f59e0b", "#a855f7", "#36d7b7", "#60a5fa", "#f87171", "#fbbf24"];
type TierState = "pending" | "active" | "complete" | "hardlock" | "retry";

export function CodexTierStatusList({ tiers }: {
  tiers: Array<{ label: string; progress: number; state: TierState; index: number }>;
}) {
  return (
    <div className="space-y-2">
      <div className="font-mono text-[9px] tracking-[0.22em] uppercase mb-3" style={{ color: `${GOLD}0.40)` }}>TIER STATUS</div>
      {tiers.map((tier, i) => {
        const color = TIER_COLORS[i % TIER_COLORS.length];
        const isActive = tier.state === "active";
        const isComplete = tier.state === "complete";
        const isHardlock = tier.state === "hardlock";
        const isRetry = tier.state === "retry";
        const fillColor = isHardlock ? "#dc2626" : isRetry ? "#f59e0b" : color;
        const stateLabel = isComplete ? "✓" : isHardlock ? "LOCK" : isRetry ? "RETRY" : isActive ? `${Math.round(tier.progress * 100)}%` : "—";
        const filledPct = isComplete ? 100 : Math.round(tier.progress * 100);
        return (
          <div key={i} className="flex items-center gap-2" data-testid={`tier-status-${i}`}>
            <span className="font-mono text-[9px] w-4 text-right shrink-0" style={{ color: `${GOLD}0.25)` }}>{tier.index + 1}</span>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between mb-0.5">
                <span className="font-mono text-[9px] uppercase truncate" style={{ color: isActive ? "rgba(229,233,240,0.85)" : "rgba(229,233,240,0.38)" }}>
                  {tier.label}
                </span>
                <span className="font-mono text-[8px] ml-1 shrink-0" style={{ color: isComplete ? "rgba(54,215,183,0.75)" : isActive ? fillColor : `${GOLD}0.25)` }}>
                  {stateLabel}
                </span>
              </div>
              <div className="h-0.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.06)" }}>
                <div className="h-full rounded-full transition-all duration-700"
                  style={{ width: `${filledPct}%`, background: fillColor, boxShadow: isActive ? `0 0 4px ${fillColor}` : "none" }}
                />
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ─── CodexActivityFeed ────────────────────────────────────────────────────────
export function CodexActivityFeed({ events, maxItems = 8 }: {
  events: Array<{ timestamp: string; message: string; level?: string }>;
  maxItems?: number;
}) {
  const shown = events.slice(0, maxItems);
  return (
    <div>
      <div className="font-mono text-[9px] tracking-[0.22em] uppercase mb-2" style={{ color: `${GOLD}0.40)` }}>LIVE SYSTEM FEED</div>
      <div className="space-y-1 max-h-40 overflow-y-auto scrollbar-hide">
        {shown.length === 0 ? (
          <div className="font-mono text-[9px]" style={{ color: "rgba(255,255,255,0.22)" }}>Awaiting system events…</div>
        ) : (
          shown.map((ev, i) => {
            const color = ev.level === "error" ? "rgba(239,68,68,0.70)"
              : ev.level === "warn" ? "rgba(245,158,11,0.70)"
              : ev.level === "success" ? "rgba(34,197,94,0.70)"
              : "rgba(255,255,255,0.38)";
            return (
              <div key={i} className="flex items-start gap-2">
                <span className="font-mono text-[8px] shrink-0" style={{ color: `${GOLD}0.28)` }}>{ev.timestamp}</span>
                <span className="font-mono text-[9px]" style={{ color }}>{ev.message}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

// ─── CodexConeThumb ───────────────────────────────────────────────────────────
export function CodexConeThumb({ runState = "completed", size = 22 }: { runState?: string; size?: number }) {
  const color = runState === "running" ? "rgba(207,164,92,0.85)"
    : runState === "completed" ? "rgba(54,215,183,0.80)"
    : runState === "hardlocked" || runState === "hardlocked_reviewable" ? "rgba(220,38,38,0.80)"
    : runState === "error" || runState === "failed" ? "rgba(239,68,68,0.75)"
    : "rgba(207,164,92,0.38)";
  return (
    <svg width={size} height={size * 1.1} viewBox="0 0 40 44" fill="none" style={{ flexShrink: 0 }}>
      <line x1="20" y1="2" x2="2" y2="38" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <line x1="20" y1="2" x2="38" y2="38" stroke={color} strokeWidth="2" strokeLinecap="round" />
      <line x1="2" y1="38" x2="38" y2="38" stroke={color} strokeWidth="2" strokeLinecap="round" />
      {[12, 20, 28].map((y, i) => {
        const w = 8 + i * 6;
        return (
          <line key={i} x1={20 - w / 2} y1={y} x2={20 + w / 2} y2={y}
            stroke={color} strokeWidth={1.2} strokeLinecap="round" strokeOpacity={0.6}
          />
        );
      })}
    </svg>
  );
}

// ─── CodexWaveform ────────────────────────────────────────────────────────────
export function CodexWaveform({ active = false, synthesizing = false }: { active?: boolean; synthesizing?: boolean }) {
  const color = synthesizing ? "rgba(168,85,247,0.70)" : "rgba(207,164,92,0.55)";
  const barCount = 20;
  const heights = Array.from({ length: barCount }, (_, i) => Math.abs(Math.sin(i * 0.62)) * 14 + 4);
  return (
    <>
      <style>{`
        @keyframes cwf-pulse {
          0%,100% { transform: scaleY(1); }
          50% { transform: scaleY(0.18); }
        }
      `}</style>
      <div className="flex items-end gap-[2px]" style={{ height: 20 }}>
        {heights.map((h, i) => (
          <div key={i} style={{
            width: 3,
            height: active ? h : 3,
            background: color,
            borderRadius: 1,
            transformOrigin: "bottom",
            animation: active ? `cwf-pulse ${0.8 + (i % 5) * 0.14}s ease-in-out ${(i * 0.055) % 0.55}s infinite` : "none",
            transition: "height 0.4s ease",
          }} />
        ))}
      </div>
    </>
  );
}

// ─── Nav items ────────────────────────────────────────────────────────────────
const PUBLIC_NAV = [
  { key: "overview", label: "OVERVIEW", icon: Activity, path: "/" },
  { key: "sessions", label: "SESSIONS", icon: Terminal, path: "/session-history" },
  { key: "analytics", label: "ANALYTICS", icon: BarChart3, path: "/session-analytics" },
  { key: "intelligence", label: "INTELLIGENCE", icon: Layers, path: "/benchmarks" },
  { key: "settings", label: "SETTINGS", icon: Settings, path: "/profile" },
];

const ADMIN_NAV = [
  { key: "overview", label: "OVERVIEW", icon: Activity, path: "/admin" },
  { key: "sessions", label: "SESSIONS", icon: Terminal, path: "/admin/sessions" },
  { key: "insights", label: "INSIGHTS", icon: BarChart3, path: "/admin/insights" },
  { key: "intelligence", label: "INTELLIGENCE", icon: Layers, path: "/admin/intelligence" },
  { key: "requests", label: "REQUESTS", icon: Users, path: "/admin/requests" },
  { key: "settings", label: "SETTINGS", icon: Settings, path: "/admin/settings" },
];

// ─── CodexSidebar ─────────────────────────────────────────────────────────────
export function CodexSidebar({ onLogout, isAdmin = false, sidebarRunState, sidebarProgressPct }: {
  onLogout?: () => void;
  isAdmin?: boolean;
  sidebarRunState?: string;
  sidebarProgressPct?: number;
}) {
  const [location] = useLocation();
  return (
    <div className="hidden md:flex flex-col shrink-0"
      style={{ width: 200, background: "#050810", borderRight: `1px solid ${GOLD}0.10)`, boxShadow: "2px 0 20px rgba(0,0,0,0.55)" }}
      data-testid="codex-sidebar"
    >
      {/* Wordmark */}
      <div className="flex flex-col items-center py-5 px-4 gap-3" style={{ borderBottom: `1px solid ${GOLD}0.09)` }}>
        <WolfGearMark size={44} />
        <div className="text-center">
          <div className="font-mono text-[8px] tracking-[0.20em] uppercase" style={{ color: `${GOLD}0.45)` }}>
            URBAN WOLF PROTOCOL
          </div>
          <div className="font-orbitron text-sm font-bold tracking-[0.22em] mt-0.5" style={{ color: `${GOLD}0.95)`, textShadow: `0 0 20px ${GOLD}0.16)` }}>
            RESONANCE
          </div>
          <div className="font-mono text-[7px] tracking-[0.16em] uppercase mt-1 italic" style={{ color: `${GOLD}0.22)` }}>
            VERITAS OMNIA VINCIT
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-1 gap-y-0.5 mt-2 px-1">
            {["Recursive Emotional Symbolism", "Output Navigation Architecture", "Neural Cognition Expression"].map((phrase, i) => (
              <span key={phrase} className="flex items-center gap-1">
                {i > 0 && <span style={{ color: `${GOLD}0.22)`, fontSize: 6 }}>◆</span>}
                <span className="font-mono uppercase" style={{ fontSize: 6, letterSpacing: "0.10em", color: `${GOLD}0.22)` }}>{phrase}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 py-3 px-2 space-y-0.5" data-testid="codex-sidebar-nav">
        {(isAdmin ? ADMIN_NAV : PUBLIC_NAV).map(item => {
          const isActive = item.path === "/admin" ? location === "/admin" || location === "/admin/"
            : item.path === "/" ? location === "/"
            : location.startsWith(item.path);
          const Icon = item.icon;
          return (
            <Link
              key={item.key}
              href={item.path}
              data-testid={`nav-${item.key}`}
              className="flex items-center gap-2.5 px-3 py-2.5 rounded-sm transition-all duration-150 relative group"
              style={{
                background: isActive ? `${GOLD}0.07)` : "transparent",
                borderLeft: isActive ? `2px solid ${GOLD}0.62)` : "2px solid transparent",
                color: isActive ? `${GOLD}0.92)` : "rgba(229,233,240,0.42)",
              }}
            >
              {isActive && (
                <div style={{
                  position: "absolute", left: 0, top: 0, bottom: 0, width: "2px",
                  background: `${GOLD}0.70)`,
                  boxShadow: `0 0 8px ${GOLD}0.45)`,
                }} />
              )}
              <Icon className="w-3.5 h-3.5 shrink-0" style={{ color: isActive ? `${GOLD}0.85)` : `${GOLD}0.35)` }} />
              <span className="font-mono text-[10px] tracking-[0.14em] uppercase font-bold">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Session status strip */}
      {sidebarRunState && sidebarRunState !== "idle" && (
        <div className="px-3 py-2.5" style={{ borderTop: `1px solid ${GOLD}0.07)` }}>
          <div className="flex items-center gap-2">
            {/* Progress ring (SVG) */}
            <div className="relative shrink-0" style={{ width: 22, height: 22 }}>
              <svg width="22" height="22" viewBox="0 0 22 22" style={{ transform: "rotate(-90deg)" }}>
                <circle cx="11" cy="11" r="8" fill="none" stroke="rgba(207,164,92,0.10)" strokeWidth="2.5" />
                <circle
                  cx="11" cy="11" r="8" fill="none"
                  stroke={sidebarRunState === "completed" ? "rgba(54,215,183,0.80)" : sidebarRunState === "synthesizing" ? "rgba(168,85,247,0.80)" : `rgba(207,164,92,0.70)`}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray={`${2 * Math.PI * 8}`}
                  strokeDashoffset={`${2 * Math.PI * 8 * (1 - (sidebarProgressPct ?? 0) / 100)}`}
                  style={{ transition: "stroke-dashoffset 0.6s ease" }}
                />
              </svg>
              {sidebarRunState !== "completed" && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-1.5 h-1.5 rounded-full animate-pulse"
                    style={{ background: sidebarRunState === "synthesizing" ? "rgba(168,85,247,0.90)" : `rgba(207,164,92,0.80)` }}
                  />
                </div>
              )}
            </div>
            <div className="min-w-0">
              <div className="font-mono text-[8px] uppercase tracking-[0.18em] truncate"
                style={{ color: sidebarRunState === "completed" ? "rgba(54,215,183,0.75)" : sidebarRunState === "synthesizing" ? "rgba(168,85,247,0.75)" : `rgba(207,164,92,0.65)` }}
              >
                {sidebarRunState === "completed" ? "COMPLETE" : sidebarRunState === "synthesizing" ? "SYNTHESIS" : sidebarRunState === "running" ? "RUNNING" : sidebarRunState.toUpperCase()}
              </div>
              {typeof sidebarProgressPct === "number" && sidebarRunState !== "completed" && (
                <div className="font-mono text-[8px]" style={{ color: "rgba(255,255,255,0.25)" }}>{sidebarProgressPct}%</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Footer */}
      <div className="px-3 py-3 flex items-center gap-2" style={{ borderTop: `1px solid ${GOLD}0.07)` }}>
        {!isAdmin && (
          <Link href="/admin"
            className="flex items-center gap-1.5 px-2 py-1 rounded-sm font-mono text-[9px] uppercase tracking-wider hover:opacity-80 transition-all"
            style={{ color: `${GOLD}0.45)`, border: `1px solid ${GOLD}0.12)` }}
            data-testid="button-admin-panel"
          >
            ADMIN
          </Link>
        )}
        {onLogout && (
          <button
            onClick={onLogout}
            className="flex items-center gap-1.5 px-2 py-1 rounded-sm font-mono text-[9px] uppercase tracking-wider hover:opacity-80 transition-all ml-auto"
            style={{ color: "rgba(229,233,240,0.32)" }}
            data-testid="button-sidebar-logout"
          >
            <LogOut className="w-3 h-3" />
            EXIT
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Mobile Sidebar ───────────────────────────────────────────────────────────
export function CodexMobileSidebar({ open, onClose, onLogout, isAdmin = false }: {
  open: boolean;
  onClose: () => void;
  onLogout?: () => void;
  isAdmin?: boolean;
}) {
  const [location] = useLocation();
  if (!open) return null;
  return (
    <div className="md:hidden fixed inset-0 z-[80]" onClick={onClose}>
      <div className="absolute inset-0 bg-black/70" />
      <div
        className="absolute left-0 top-0 bottom-0 flex flex-col"
        style={{ width: 240, background: "#050810", borderRight: `1px solid ${GOLD}0.10)` }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-5" style={{ borderBottom: `1px solid ${GOLD}0.09)` }}>
          <WolfGearMark size={36} />
          <div>
            <div className="font-mono text-[8px] tracking-[0.18em] uppercase" style={{ color: `${GOLD}0.42)` }}>URBAN WOLF PROTOCOL</div>
            <div className="font-orbitron text-sm font-bold tracking-[0.22em]" style={{ color: `${GOLD}0.95)` }}>RESONANCE</div>
          </div>
        </div>
        <nav className="flex-1 py-3 px-2 space-y-0.5">
          {(isAdmin ? ADMIN_NAV : PUBLIC_NAV).map(item => {
            const isActive = item.path === "/admin" ? location === "/admin" || location === "/admin/"
              : item.path === "/" ? location === "/"
              : location.startsWith(item.path);
            const Icon = item.icon;
            return (
              <Link key={item.key} href={item.path} onClick={onClose}
                className="flex items-center gap-2.5 px-3 py-3 rounded-sm transition-all duration-150"
                style={{
                  background: isActive ? `${GOLD}0.07)` : "transparent",
                  borderLeft: isActive ? `2px solid ${GOLD}0.62)` : "2px solid transparent",
                  color: isActive ? `${GOLD}0.90)` : "rgba(229,233,240,0.52)",
                }}
              >
                <Icon className="w-4 h-4 shrink-0" style={{ color: isActive ? `${GOLD}0.85)` : `${GOLD}0.35)` }} />
                <span className="font-mono text-[11px] tracking-[0.14em] uppercase font-bold">{item.label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="px-3 py-3 space-y-2" style={{ borderTop: `1px solid ${GOLD}0.07)` }}>
          {!isAdmin && (
            <Link href="/admin" onClick={onClose}
              className="flex items-center gap-1.5 px-3 py-2 rounded-sm font-mono text-[10px] uppercase tracking-wider"
              style={{ color: `${GOLD}0.52)`, border: `1px solid ${GOLD}0.14)` }}
            >
              ADMIN PANEL
            </Link>
          )}
          {onLogout && (
            <button onClick={onLogout}
              className="flex items-center gap-1.5 px-3 py-2 rounded-sm font-mono text-[10px] uppercase tracking-wider w-full text-left"
              style={{ color: "rgba(229,233,240,0.38)" }}
            >
              <LogOut className="w-3.5 h-3.5 mr-1" />
              SIGN OUT
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── CodexTopBar ──────────────────────────────────────────────────────────────
export type RunBadgeStatus = "RUNNING" | "SYNTHESIZING" | "HARDLOCK" | "RETRYING" | "READY" | "COMPLETE" | "FAILED" | "KNOWLEDGE GAP";

function getStatusBadgeStyle(status: RunBadgeStatus): { color: string; bg: string; border: string } {
  switch (status) {
    case "RUNNING": return { color: `${GOLD}0.90)`, bg: `${GOLD}0.08)`, border: `${GOLD}0.25)` };
    case "SYNTHESIZING": return { color: "#a855f7", bg: "rgba(168,85,247,0.10)", border: "rgba(168,85,247,0.28)" };
    case "HARDLOCK": return { color: "#dc2626", bg: "rgba(220,38,38,0.10)", border: "rgba(220,38,38,0.28)" };
    case "RETRYING": return { color: "#f59e0b", bg: "rgba(245,158,11,0.10)", border: "rgba(245,158,11,0.25)" };
    case "COMPLETE": return { color: "#36d7b7", bg: "rgba(54,215,183,0.10)", border: "rgba(54,215,183,0.26)" };
    case "FAILED": return { color: "#dc2626", bg: "rgba(220,38,38,0.10)", border: "rgba(220,38,38,0.25)" };
    case "KNOWLEDGE GAP": return { color: "#f59e0b", bg: "rgba(245,158,11,0.10)", border: "rgba(245,158,11,0.25)" };
    default: return { color: `${GOLD}0.55)`, bg: `${GOLD}0.05)`, border: `${GOLD}0.14)` };
  }
}

export function CodexTopBar({ sessionId, status: runBadgeStatus = "READY", onMenuClick }: {
  sessionId?: number | null;
  status?: RunBadgeStatus;
  onMenuClick?: () => void;
}) {
  const badgeStyle = getStatusBadgeStyle(runBadgeStatus);
  return (
    <div className="flex items-center px-4 h-11 shrink-0"
      style={{ background: "rgba(4,6,9,0.97)", borderBottom: `1px solid ${GOLD}0.09)`, boxShadow: `0 1px 0 ${GOLD}0.04)` }}
      data-testid="codex-topbar"
    >
      {/* Mobile menu button */}
      <button className="md:hidden mr-3 flex items-center justify-center w-8 h-8" onClick={onMenuClick}
        style={{ color: `${GOLD}0.50)` }} data-testid="button-mobile-menu"
      >
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
          <line x1="2" y1="5" x2="16" y2="5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="2" y1="9" x2="16" y2="9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="2" y1="13" x2="16" y2="13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>

      {/* Session hex ID or default label */}
      <div className="flex items-center gap-2 flex-1 min-w-0">
        {sessionId ? (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-sm font-mono"
            style={{ background: `${GOLD}0.06)`, border: `1px solid ${GOLD}0.14)` }}
            data-testid="badge-session-hex-id"
          >
            <span className="text-[8px] tracking-widest uppercase" style={{ color: `${GOLD}0.32)` }}>SESSION</span>
            <span className="text-[10px] tracking-[0.18em] font-bold" style={{ color: `${GOLD}0.75)` }}>
              {toHexSessionId(sessionId)}
            </span>
          </div>
        ) : (
          <span className="font-mono text-[9px] tracking-[0.22em] uppercase" style={{ color: `${GOLD}0.28)` }}>
            URBAN WOLF PROTOCOL · RESONANCE
          </span>
        )}
      </div>

      {/* Status badge */}
      <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-sm font-mono text-[9px] tracking-[0.18em] uppercase font-bold"
        style={{ background: badgeStyle.bg, color: badgeStyle.color, border: `1px solid ${badgeStyle.border}`, boxShadow: `0 0 10px ${badgeStyle.color}12` }}
        data-testid="badge-topbar-status"
      >
        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: badgeStyle.color, boxShadow: `0 0 5px ${badgeStyle.color}` }} />
        {runBadgeStatus}
      </div>

      {/* Motto */}
      <div className="hidden lg:block ml-4">
        <span className="font-mono text-[8px] tracking-[0.22em] uppercase italic" style={{ color: `${GOLD}0.20)` }}>
          VERITAS OMNIA VINCIT
        </span>
      </div>
    </div>
  );
}

// ─── CodexShell ───────────────────────────────────────────────────────────────
export function CodexShell({ children, sessionId, topBarStatus = "READY", onLogout, isAdmin = false, hideSidebar = false, sidebarRunState, sidebarProgressPct }: {
  children: ReactNode;
  sessionId?: number | null;
  topBarStatus?: RunBadgeStatus;
  onLogout?: () => void;
  isAdmin?: boolean;
  hideSidebar?: boolean;
  sidebarRunState?: string;
  sidebarProgressPct?: number;
}) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  return (
    <div className="flex h-screen min-h-screen w-full overflow-hidden" style={{ background: "#040609" }} data-testid="codex-shell">
      {/* Background overlay */}
      <div className="fixed inset-0 pointer-events-none" style={{ zIndex: 0, background: "radial-gradient(ellipse at 50% 0%, rgba(207,164,92,0.03) 0%, transparent 60%)" }} />

      {/* Sidebar */}
      {!hideSidebar && <CodexSidebar onLogout={onLogout} isAdmin={isAdmin} sidebarRunState={sidebarRunState} sidebarProgressPct={sidebarProgressPct} />}

      {/* Mobile sidebar */}
      {!hideSidebar && (
        <CodexMobileSidebar open={mobileMenuOpen} onClose={() => setMobileMenuOpen(false)} onLogout={onLogout} isAdmin={isAdmin} />
      )}

      {/* Main column */}
      <div className="flex flex-col flex-1 min-w-0 min-h-0 relative z-10">
        <CodexTopBar sessionId={sessionId} status={topBarStatus} onMenuClick={() => setMobileMenuOpen(true)} />
        <div className="flex-1 min-h-0 overflow-y-auto">
          {children}
        </div>
      </div>
    </div>
  );
}
