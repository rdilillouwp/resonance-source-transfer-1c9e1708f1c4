import { useState } from "react";
import { MoreHorizontal, X, Activity, History, BarChart3, Layers, Settings } from "lucide-react";
import { useKeyboardOpen } from "@/hooks/use-keyboard-open";
import { useLocation } from "wouter";
import type { Section } from "./types";

const PRIMARY_NAV: { key: string; label: string; tip: string; section?: Section; path?: string; icon: typeof Activity }[] = [
  { key: "overview",  icon: Activity,  label: "Overview",  tip: "Protocol",          section: "runtime" },
  { key: "sessions",  icon: History,   label: "Sessions",  tip: "History",            path: "/session-history" },
  { key: "analytics", icon: BarChart3, label: "Analytics", tip: "Metrics",            path: "/session-analytics" },
];

const MORE_NAV: { key: string; label: string; tip: string; path: string; icon: typeof Activity }[] = [
  { key: "intelligence", icon: Layers,   label: "Intelligence", tip: "Benchmarks and quality comparison", path: "/benchmarks" },
  { key: "settings",     icon: Settings, label: "Settings",     tip: "Profile and account settings",      path: "/profile" },
];

interface Props {
  activeSection: Section;
  onSelect: (s: Section) => void;
}

export function PublicMobileBottomNav({ activeSection, onSelect }: Props) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [location, setLocation] = useLocation();
  const keyboardOpen = useKeyboardOpen();

  const handleNavClick = (item: typeof PRIMARY_NAV[0] | typeof MORE_NAV[0]) => {
    if ("section" in item && item.section) {
      onSelect(item.section);
      if (location !== "/") setLocation("/");
    } else if (item.path) {
      setLocation(item.path);
    }
  };

  const isPrimaryActive = (item: typeof PRIMARY_NAV[0]) => {
    if (item.section) return activeSection === item.section && location === "/";
    if (item.path) return location === item.path;
    return false;
  };

  return (
    <>
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-[60]" onClick={() => setMoreOpen(false)}>
          <div className="absolute inset-0 bg-black/70" />
          <div
            className="absolute bottom-14 left-0 right-0 rounded-t-sm p-3 space-y-0.5 overflow-y-auto"
            style={{
              background: "linear-gradient(180deg, #0d1018 0%, #07090e 100%)",
              borderTop: "1px solid rgba(207,164,92,0.18)",
              maxHeight: "calc(100dvh - 4rem)",
            }}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-3 pb-2.5 pt-1">
              <span
                className="font-orbitron text-[9px] tracking-[0.22em] uppercase font-semibold"
                style={{ color: "rgba(207,164,92,0.42)" }}
              >
                MORE PAGES
              </span>
              <button
                onClick={() => setMoreOpen(false)}
                className="p-1 rounded-sm transition-colors"
                style={{ color: "rgba(207,164,92,0.45)" }}
                data-testid="button-mobile-more-close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="codex-divider mx-3 mb-1" />
            {MORE_NAV.map(item => (
              <button
                key={item.key}
                onClick={() => { setMoreOpen(false); handleNavClick(item); }}
                className="flex items-center gap-3 px-3 py-2.5 rounded-sm transition-colors w-full text-left"
                data-testid={`mobile-more-${item.key}`}
                style={{
                  color: "rgba(207,164,92,0.65)",
                  background: "transparent",
                }}
                onMouseEnter={e => (e.currentTarget.style.background = "rgba(207,164,92,0.06)")}
                onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
              >
                <item.icon
                  className="w-4 h-4 shrink-0"
                  style={{ color: "rgba(207,164,92,0.40)" }}
                />
                <div className="flex flex-col min-w-0">
                  <span className="text-sm font-mono font-medium tracking-wider uppercase text-[11px]" style={{ color: "rgba(207,164,92,0.75)" }}>
                    {item.label}
                  </span>
                  <span
                    className="text-[9px] font-mono leading-tight mt-0.5"
                    style={{ color: "rgba(207,164,92,0.30)" }}
                  >
                    {item.tip}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 border-t transition-transform duration-200"
        data-keyboard-hidden={keyboardOpen || undefined}
        aria-hidden={keyboardOpen || undefined}
        data-testid="public-mobile-bottom-nav"
        style={{
          background: "linear-gradient(180deg, #0c1018 0%, #070a0e 100%)",
          borderColor: "rgba(207,164,92,0.14)",
          boxShadow: "0 -2px 20px rgba(0,0,0,0.70), inset 0 1px 0 rgba(207,164,92,0.06)",
          ...(keyboardOpen ? { transform: "translateY(100%)" } : {}),
        }}
      >
        <div className="flex items-center justify-around h-14 px-1">
          {PRIMARY_NAV.map(item => {
            const isActive = isPrimaryActive(item);
            return (
              <button
                key={item.key}
                onClick={() => handleNavClick(item)}
                className="flex flex-col items-center justify-center gap-0 px-1.5 py-1 rounded-sm transition-all duration-200"
                data-testid={`public-mobile-nav-${item.key}`}
                style={{
                  color: isActive ? "rgba(207,164,92,0.92)" : "rgba(207,164,92,0.38)",
                  background: isActive ? "rgba(207,164,92,0.07)" : "transparent",
                  borderLeft: isActive ? "2px solid rgba(207,164,92,0.60)" : "2px solid transparent",
                }}
              >
                <item.icon className="w-3.5 h-3.5" />
                <span className="text-[10px] sm:text-[12px] font-mono tracking-wide uppercase leading-tight mt-0.5 truncate max-w-[60px] sm:max-w-none text-center">
                  {item.label}
                </span>
                <span
                  className="text-[8px] font-mono leading-tight truncate max-w-[60px] sm:max-w-none text-center"
                  style={{ color: isActive ? "rgba(207,164,92,0.45)" : "rgba(207,164,92,0.22)" }}
                >
                  {item.tip}
                </span>
              </button>
            );
          })}
          <button
            onClick={() => setMoreOpen(o => !o)}
            className="flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-sm transition-all duration-200"
            data-testid="button-public-mobile-more"
            style={{
              color: moreOpen ? "rgba(207,164,92,0.90)" : "rgba(207,164,92,0.38)",
              background: moreOpen ? "rgba(207,164,92,0.07)" : "transparent",
            }}
          >
            <MoreHorizontal className="w-4 h-4" />
            <span className="text-[10px] font-mono tracking-wide uppercase">More</span>
          </button>
        </div>
      </nav>
    </>
  );
}
