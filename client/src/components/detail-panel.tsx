import { X } from "lucide-react";
import { isValidElement, useEffect } from "react";

interface DetailPanelProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function DetailPanel({ open, onClose, title, subtitle, children }: DetailPanelProps) {
  useEffect(() => {
    if (open) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => { document.body.style.overflow = ""; };
  }, [open]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && open) onClose();
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm transition-opacity"
        onClick={onClose}
        data-testid="detail-panel-backdrop"
      />
      <div
        className="fixed z-[80] inset-0 md:inset-y-0 md:left-auto md:right-0 md:w-[520px] lg:w-[600px] flex flex-col animate-in slide-in-from-right-4 md:slide-in-from-right-8 duration-300"
        style={{
          background: "linear-gradient(180deg, #0c1018 0%, #080c12 100%)",
          borderLeft: "1px solid rgba(45,212,216,0.14)",
        }}
        data-testid="detail-panel"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b shrink-0"
          style={{ borderColor: "rgba(45,212,216,0.12)" }}>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white/85 truncate" data-testid="detail-panel-title">{title}</h2>
            {subtitle && <p className="text-xs font-mono text-white/55 mt-0.5 truncate">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md transition-colors hover:bg-white/5"
            style={{ color: "rgba(45,212,216,0.55)" }}
            data-testid="button-close-detail-panel"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {children}
        </div>
      </div>
    </>
  );
}

export function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-mono uppercase tracking-widest" style={{ color: "rgba(45,212,216,0.55)" }}>{title}</h3>
      <div className="rounded-lg p-3 space-y-2.5" style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.06)" }}>
        {children}
      </div>
    </div>
  );
}

export function DetailField({ label, value, color }: { label: string; value: React.ReactNode; color?: string }) {
  const isEmptyPrimitive = value === null || value === undefined || value === "";
  let safeValue: React.ReactNode = value;
  if (typeof value === "object" && value !== null && !isValidElement(value)) {
    try { safeValue = JSON.stringify(value); } catch { safeValue = String(value); }
  }
  const display = isEmptyPrimitive ? "Pending" : typeof safeValue === "string" || typeof safeValue === "number" ? String(safeValue) : safeValue;
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs font-mono text-white/55 uppercase shrink-0">{label}</span>
      {typeof display === "string" ? (
        <span className={`text-sm font-mono text-right truncate ${color || (display === "Pending" ? "text-white/15" : "text-white/70")}`}>{display}</span>
      ) : (
        <div className={`text-sm font-mono text-right ${color || "text-white/70"}`}>{display}</div>
      )}
    </div>
  );
}
