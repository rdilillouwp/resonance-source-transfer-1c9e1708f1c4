import { useState } from "react";
import { HelpCircle, X } from "lucide-react";

export function WheelLegend() {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative inline-flex">
      <button
        onClick={() => setOpen(!open)}
        data-testid="button-wheel-legend"
        className="shrink-0 inline-flex items-center justify-center w-6 h-6 rounded-full border transition-colors cursor-help"
        style={{
          borderColor: open ? "rgba(45,212,216,0.45)" : "rgba(45,212,216,0.12)",
          background: open ? "rgba(255,255,255,0.06)" : "transparent",
        }}
        aria-label="Engine legend"
        aria-expanded={open}
      >
        <HelpCircle
          className="w-3.5 h-3.5 transition-colors"
          style={{ color: open ? "rgba(45,212,216,0.88)" : "rgba(45,212,216,0.45)" }}
        />
      </button>

      {open && (
        <div
          className="absolute z-50 top-8 left-1/2 -translate-x-1/2 w-[280px] rounded-xl animate-fade-up"
          style={{
            background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
            border: "1px solid rgba(45,212,216,0.20)",
            boxShadow: "0 8px 32px rgba(0,0,0,0.55), 0 0 12px rgba(45,212,216,0.07)",
          }}
          data-testid="panel-wheel-legend"
        >
          <div
            className="px-3.5 py-2.5 flex items-center justify-between"
            style={{ borderBottom: "1px solid rgba(255,255,255,0.06)" }}
          >
            <span
              className="text-[10px] font-mono uppercase tracking-[0.18em]"
              style={{ color: "rgba(45,212,216,0.85)" }}
            >
              Engine Structure
            </span>
            <button
              onClick={() => setOpen(false)}
              className="text-white/35 hover:text-white/60 transition-colors"
              data-testid="button-close-wheel-legend"
              aria-label="Close legend"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
          <div className="px-3.5 py-3 space-y-2.5">
            <LegendRow
              ring="Center"
              color="rgba(45,212,216,0.92)"
              description="Core engine: drives the analysis process"
            />
            <LegendRow
              ring="Inner Rings"
              color="rgba(45,212,216,0.75)"
              description="Analysis layers: structural, symbolic, and contextual passes"
            />
            <LegendRow
              ring="Outer Rings"
              color="rgba(45,212,216,0.55)"
              description="Output and verification: quality assurance and validation"
            />
            <div
              className="h-px"
              style={{ background: "rgba(255,255,255,0.06)" }}
            />
            <p
              className="text-[11px] font-mono leading-relaxed"
              style={{ color: "rgba(169,176,184,0.65)" }}
            >
              Segments illuminate as each step completes. The progress arc tracks overall completion. Click the engine during a run to return to the overview.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function LegendRow({
  ring,
  color,
  description,
}: {
  ring: string;
  color: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <div
        className="w-2.5 h-2.5 rounded-full shrink-0 mt-0.5"
        style={{
          background: color,
          boxShadow: `0 0 6px ${color}`,
        }}
      />
      <div>
        <span
          className="text-[11px] font-mono font-semibold block"
          style={{ color: "rgba(229,233,240,0.85)" }}
        >
          {ring}
        </span>
        <span
          className="text-[11px] font-mono leading-relaxed"
          style={{ color: "rgba(169,176,184,0.75)" }}
        >
          {description}
        </span>
      </div>
    </div>
  );
}
