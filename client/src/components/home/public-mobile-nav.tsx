import { useState } from "react";
import { MoreHorizontal, X, Activity, Play, Star, BarChart3, Tag, History, LineChart, Brain, ShieldCheck, HelpCircle } from "lucide-react";
import { useKeyboardOpen } from "@/hooks/use-keyboard-open";
import { useLocation } from "wouter";
import { NAV_ITEMS_DATA } from "@shared/constants";
import type { Section } from "./types";

const ICON_MAP: Record<string, typeof Activity> = {
  runtime: Activity,
  execution: Play,
  reviews: Star,
  benchmarks: BarChart3,
  pricing: Tag,
  faq: HelpCircle,
};

const SECTION_KEYS: Set<string> = new Set(["runtime", "execution"]);
const PRIMARY_KEYS = ["runtime", "execution", "reviews"];
const MORE_KEYS = ["benchmarks", "pricing", "faq"];

const primaryItems = NAV_ITEMS_DATA
  .filter(item => PRIMARY_KEYS.includes(item.key))
  .map(item => ({
    key: item.key,
    label: item.label,
    tip: item.tip,
    path: item.path,
    icon: ICON_MAP[item.key] || Activity,
  }));

const moreItems = NAV_ITEMS_DATA
  .filter(item => MORE_KEYS.includes(item.key))
  .map(item => ({
    key: item.key,
    label: item.label,
    tip: item.tip,
    path: item.path,
    icon: ICON_MAP[item.key] || Activity,
  }));

const AUTH_MORE_ITEMS = [
  { key: "history", label: "History", tip: "View your past sessions", path: "/history", icon: History },
  { key: "analytics", label: "Analytics", tip: "Your usage analytics", path: "/analytics", icon: LineChart },
  { key: "memory", label: "Memory", tip: "Manage your memory context", path: "/memory", icon: Brain },
];

const PUBLIC_MORE_ITEMS: Array<{ key: string; label: string; tip: string; path: string; icon: typeof Activity }> = [];

const VERIFY_PRIMARY_ITEM = { key: "verify", label: "Verify", tip: "Verify a certificate", path: "/verify", icon: ShieldCheck };

interface Props {
  activeSection: Section;
  onSelect: (s: Section) => void;
  isAuthenticated?: boolean;
}

export function PublicMobileBottomNav({ activeSection, onSelect, isAuthenticated = false }: Props) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [location, setLocation] = useLocation();
  const keyboardOpen = useKeyboardOpen();

  const visibleMoreItems = [...moreItems, ...PUBLIC_MORE_ITEMS, ...(isAuthenticated ? AUTH_MORE_ITEMS : [])];
  const isMoreActive = visibleMoreItems.some(i => i.path === location);

  const handleNavClick = (key: string, path: string) => {
    if (SECTION_KEYS.has(key)) {
      onSelect(key as Section);
    } else {
      setLocation(path);
    }
  };

  return (
    <>
      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-[60]" onClick={() => setMoreOpen(false)}>
          <div className="absolute inset-0 bg-black/60" />
          <div
            className="absolute bottom-14 left-0 right-0 rounded-t-xl p-3 space-y-1 overflow-y-auto"
            style={{
              background: "linear-gradient(180deg, #0e1420 0%, #080c12 100%)",
              borderTop: "1px solid rgba(45,212,216,0.18)",
              maxHeight: "calc(100dvh - 4rem)",
            }}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-3 pb-2">
              <span
                className="font-mono text-xs tracking-[0.18em] uppercase"
                style={{ color: "rgba(45,212,216,0.45)" }}
              >
                MORE PAGES
              </span>
              <button
                onClick={() => setMoreOpen(false)}
                className="p-1 rounded"
                style={{ color: "rgba(45,212,216,0.50)" }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {visibleMoreItems.map(item => {
              const isItemActive = item.path === location;
              return (
                <button
                  key={item.key}
                  onClick={() => { setMoreOpen(false); handleNavClick(item.key, item.path); }}
                  className="flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors w-full text-left"
                  data-testid={`mobile-more-${item.key}`}
                  style={{
                    color: isItemActive ? "rgba(45,212,216,0.92)" : "rgba(229,233,240,0.65)",
                    background: isItemActive ? "rgba(45,212,216,0.06)" : "transparent",
                  }}
                >
                  <item.icon
                    className="w-4 h-4"
                    style={{ color: "rgba(45,212,216,0.35)" }}
                  />
                  <div className="flex flex-col min-w-0">
                    <span className="text-sm font-medium">{item.label}</span>
                    <span
                      className="text-xs font-mono leading-tight mt-0.5"
                      style={{ color: "rgba(229,233,240,0.28)" }}
                    >
                      {item.tip}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 border-t transition-transform duration-200"
        data-keyboard-hidden={keyboardOpen || undefined}
        aria-hidden={keyboardOpen || undefined}
        data-testid="public-mobile-bottom-nav"
        style={{
          background: "linear-gradient(180deg, #0c1018 0%, #080c12 100%)",
          borderColor: "rgba(45,212,216,0.14)",
          boxShadow: "0 -2px 16px rgba(0,0,0,0.60)",
          ...(keyboardOpen ? { transform: "translateY(100%)" } : {}),
        }}
      >
        <div className="flex items-center justify-around h-14 px-1">
          {[...primaryItems, VERIFY_PRIMARY_ITEM].map(item => {
            const isActive = SECTION_KEYS.has(item.key)
              ? location === "/" && activeSection === item.key
              : item.path === location;
            return (
              <button
                key={item.key}
                onClick={() => handleNavClick(item.key, item.path)}
                className="flex flex-col items-center justify-center gap-0 px-1.5 py-1 rounded-md transition-colors"
                data-testid={`public-mobile-nav-${item.key}`}
                style={{
                  color: isActive ? "rgba(45,212,216,0.92)" : "rgba(229,233,240,0.65)",
                  background: isActive ? "rgba(45,212,216,0.06)" : "transparent",
                }}
              >
                <item.icon className="w-3.5 h-3.5" />
                <span className="text-[10px] sm:text-[12px] font-mono tracking-wide uppercase leading-tight mt-0.5 truncate max-w-[60px] sm:max-w-none text-center">
                  {item.label}
                </span>
                <span
                  className="text-[9px] sm:text-xs font-mono leading-tight truncate max-w-[60px] sm:max-w-none text-center"
                  style={{ color: isActive ? "rgba(45,212,216,0.45)" : "rgba(229,233,240,0.22)" }}
                >
                  {item.tip}
                </span>
              </button>
            );
          })}
          <button
            onClick={() => setMoreOpen(o => !o)}
            className="flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-md transition-colors"
            data-testid="button-public-mobile-more"
            style={{
              color: (moreOpen || isMoreActive) ? "rgba(45,212,216,0.92)" : "rgba(229,233,240,0.65)",
              background: (moreOpen || isMoreActive) ? "rgba(45,212,216,0.06)" : "transparent",
            }}
          >
            <MoreHorizontal className="w-4 h-4" />
            <span className="text-xs font-mono tracking-wide uppercase">More</span>
          </button>
        </div>
      </nav>
    </>
  );
}
