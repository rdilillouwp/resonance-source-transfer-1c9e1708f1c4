import { useState, useEffect } from "react";
import { Keyboard, X, Monitor, Smartphone, MousePointer, Navigation } from "lucide-react";

interface ShortcutItem {
  keys?: string[];
  description: string;
}

interface TipItem {
  description: string;
  icon?: "mouse" | "navigation";
}

const KEYBOARD_SHORTCUTS: ShortcutItem[] = [
  { keys: ["⌘/Ctrl", "K"], description: "Focus Command Input" },
  { keys: ["⌘/Ctrl", "E"], description: "Toggle Express / Analyze mode" },
  { keys: ["Esc"], description: "Close overlays & dialogs" },
];

const UI_TIPS: TipItem[] = [
  { description: "Click the engine wheel during analysis to view the phase detail timeline", icon: "mouse" },
  { description: "Expand 'Advanced Options' under the input to access provider and model settings", icon: "mouse" },
  { description: "Use the sidebar to switch between Analyze, Reviews, and Benchmarks sections", icon: "navigation" },
  { description: "Select a Focus Area before analyzing to target a specific analytical dimension", icon: "mouse" },
  { description: "Click the gear icon in the sidebar to access Admin settings (if available)", icon: "navigation" },
];

const MOBILE_TIPS: TipItem[] = [
  { description: "Tap the hamburger menu to open the sidebar navigation", icon: "navigation" },
  { description: "Tap the engine wheel during analysis to see phase details", icon: "mouse" },
  { description: "Swipe up on the results area to scroll through your analysis output", icon: "navigation" },
  { description: "Use the sidebar to switch between Analyze, Reviews, and Benchmarks", icon: "navigation" },
  { description: "Select a Focus Area before analyzing to narrow the analytical depth", icon: "mouse" },
  { description: "Tap 'Advanced Options' to reveal provider and model configuration", icon: "mouse" },
];

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => {
      const narrowViewport = window.matchMedia("(max-width: 767px)").matches;
      const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
      setIsMobile(narrowViewport && coarsePointer);
    };
    check();
    window.addEventListener("resize", check);
    return () => window.removeEventListener("resize", check);
  }, []);
  return isMobile;
}

function TipIcon({ type }: { type?: "mouse" | "navigation" }) {
  if (type === "mouse") return <MousePointer className="w-3 h-3 flex-shrink-0" style={{ color: "rgba(0,229,255,0.50)" }} />;
  if (type === "navigation") return <Navigation className="w-3 h-3 flex-shrink-0" style={{ color: "rgba(0,229,255,0.50)" }} />;
  return null;
}

export function KeyboardShortcutsHint({ onClick }: { onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      data-testid="button-keyboard-shortcuts"
      aria-label="Keyboard shortcuts"
      className="w-full flex items-center gap-2 text-[11px] font-mono tracking-[0.1em] uppercase py-1.5 rounded-sm transition-colors duration-200 hover:bg-[rgba(0,229,255,0.05)]"
      style={{ color: "rgba(0,229,255,0.55)" }}
      onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
      onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.55)")}
    >
      <Keyboard className="w-3 h-3" />
      <span>Shortcuts</span>
      <span
        className="ml-auto text-[10px] font-mono px-1.5 py-0.5 rounded"
        style={{
          background: "rgba(0,229,255,0.08)",
          border: "1px solid rgba(0,229,255,0.15)",
          color: "rgba(0,229,255,0.55)",
        }}
      >
        ?
      </span>
    </button>
  );
}

export function KeyboardShortcutsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const isMobile = useIsMobile();

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-3 sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        className="relative w-full max-w-sm rounded-xl overflow-hidden animate-fade-up max-h-[85vh] flex flex-col"
        style={{
          background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
          border: "1px solid rgba(0,229,255,0.22)",
          boxShadow: "0 0 60px rgba(0,229,255,0.08)",
        }}
        onClick={e => e.stopPropagation()}
        data-testid="sheet-keyboard-shortcuts"
      >
        <div
          className="px-4 sm:px-5 py-3 sm:py-4 flex items-center justify-between flex-shrink-0"
          style={{ borderBottom: "1px solid rgba(0,229,255,0.10)" }}
        >
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 flex-shrink-0" style={{ color: "#00e5ff" }} />
            <span
              className="text-[11px] sm:text-[12px] font-mono uppercase tracking-[0.18em] font-bold"
              style={{ color: "rgba(0,229,255,0.80)" }}
            >
              {isMobile ? "Tips & Navigation" : "Shortcuts & Tips"}
            </span>
          </div>
          <button
            onClick={onClose}
            className="text-white/40 hover:text-white/65 transition-colors"
            data-testid="button-close-shortcuts"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1 px-4 sm:px-5 py-3 sm:py-4 space-y-4">
          {!isMobile && (
            <div data-testid="section-keyboard-shortcuts">
              <div className="flex items-center gap-2 mb-2.5">
                <Monitor className="w-3 h-3" style={{ color: "rgba(0,229,255,0.60)" }} />
                <span
                  className="text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.15em] font-semibold"
                  style={{ color: "rgba(0,229,255,0.65)" }}
                >
                  Keyboard Shortcuts
                </span>
              </div>
              <div className="space-y-1">
                {KEYBOARD_SHORTCUTS.map((shortcut, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between py-1.5 sm:py-2"
                    data-testid={`shortcut-row-${i}`}
                  >
                    <span
                      className="text-[12px] sm:text-[13px] font-mono"
                      style={{ color: "rgba(229,233,240,0.70)" }}
                    >
                      {shortcut.description}
                    </span>
                    <div className="flex items-center gap-1 flex-shrink-0 ml-2">
                      {shortcut.keys?.map((key, j) => (
                        <span key={j}>
                          <kbd
                            className="text-[10px] sm:text-[11px] font-mono px-1.5 sm:px-2 py-0.5 sm:py-1 rounded"
                            style={{
                              background: "rgba(0,229,255,0.08)",
                              border: "1px solid rgba(0,229,255,0.20)",
                              color: "rgba(0,229,255,0.80)",
                            }}
                          >
                            {key}
                          </kbd>
                          {j < (shortcut.keys?.length ?? 0) - 1 && (
                            <span className="mx-0.5 text-white/25 text-xs">+</span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div data-testid={isMobile ? "section-mobile-tips" : "section-ui-tips"}>
            <div className="flex items-center gap-2 mb-2.5">
              {isMobile ? (
                <Smartphone className="w-3 h-3" style={{ color: "rgba(0,229,255,0.60)" }} />
              ) : (
                <MousePointer className="w-3 h-3" style={{ color: "rgba(0,229,255,0.60)" }} />
              )}
              <span
                className="text-[10px] sm:text-[11px] font-mono uppercase tracking-[0.15em] font-semibold"
                style={{ color: "rgba(0,229,255,0.65)" }}
              >
                {isMobile ? "Touch & Navigation Tips" : "Quick Actions"}
              </span>
            </div>
            <div className="space-y-1">
              {(isMobile ? MOBILE_TIPS : UI_TIPS).map((tip, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 py-1.5 sm:py-2"
                  data-testid={`tip-row-${i}`}
                >
                  <div className="mt-0.5">
                    <TipIcon type={tip.icon} />
                  </div>
                  <span
                    className="text-[12px] sm:text-[13px] font-mono leading-relaxed"
                    style={{ color: "rgba(229,233,240,0.70)" }}
                  >
                    {tip.description}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
