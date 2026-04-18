import { useState } from "react";
import { ChevronDown, ChevronRight, Sparkles } from "lucide-react";
import type { NarrationEntry, NarrationKind } from "@shared/canonical-types";

const KIND_LABELS: Record<NarrationKind, string> = {
  pre_scan: "Pre-scan",
  self_correction: "Self-correction",
  inevitability: "Inevitability check",
  constraint_extraction: "Constraint extraction",
  evidence_grounding: "Evidence grounding",
  phase_skipped: "Phases skipped",
  fallback: "Fallback path",
  confidence_backing: "Confidence backing",
};

const KIND_COLOR: Record<NarrationKind, string> = {
  pre_scan: "rgba(168,85,247,0.7)",
  self_correction: "rgba(251,191,36,0.7)",
  inevitability: "rgba(244,114,182,0.7)",
  constraint_extraction: "rgba(0,229,255,0.7)",
  evidence_grounding: "rgba(34,197,94,0.7)",
  phase_skipped: "rgba(148,163,184,0.7)",
  fallback: "rgba(239,68,68,0.7)",
  confidence_backing: "rgba(96,165,250,0.7)",
};

export interface NarrationSidebarProps {
  entries: NarrationEntry[] | null | undefined;
  title?: string;
  defaultOpen?: boolean;
}

export function NarrationSidebar({ entries, title = "How this answer was reached", defaultOpen = true }: NarrationSidebarProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) return null;
  const toggleEntry = (key: string) => setExpanded(prev => ({ ...prev, [key]: !prev[key] }));

  return (
    <div
      className="rounded-xl overflow-hidden mb-6"
      style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(0,229,255,0.15)" }}
      data-testid="section-narration-sidebar"
    >
      <button
        onClick={() => setOpen(!open)}
        className="w-full px-4 py-3 flex items-center gap-2 text-left"
        style={{ borderBottom: open ? "1px solid rgba(0,229,255,0.08)" : "none", background: "rgba(0,229,255,0.02)" }}
        data-testid="button-toggle-narration"
      >
        {open ? <ChevronDown className="w-4 h-4" style={{ color: "rgba(0,229,255,0.6)" }} /> : <ChevronRight className="w-4 h-4" style={{ color: "rgba(0,229,255,0.6)" }} />}
        <Sparkles className="w-4 h-4" style={{ color: "rgba(0,229,255,0.6)" }} />
        <span className="font-orbitron text-sm tracking-wider" style={{ color: "rgba(0,229,255,0.7)" }}>{title}</span>
        <span className="ml-auto text-xs" style={{ color: "rgba(255,255,255,0.4)" }} data-testid="text-narration-count">{list.length} step{list.length === 1 ? "" : "s"}</span>
      </button>
      {open && (
        <ol className="p-4 space-y-3" data-testid="list-narration-entries">
          {list.map((e, idx) => {
            const key = String(e.id || idx);
            const isExpanded = !!expanded[key];
            const hasMore = !!e.detail;
            return (
              <li key={key} className="flex gap-3" data-testid={`narration-entry-${key}`}>
                <div className="shrink-0 mt-1.5 w-2 h-2 rounded-full" style={{ background: KIND_COLOR[e.kind] || "rgba(255,255,255,0.4)" }} />
                <div className="flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => hasMore && toggleEntry(key)}
                    className="text-left w-full"
                    style={{ cursor: hasMore ? "pointer" : "default" }}
                    data-testid={`button-narration-expand-${key}`}
                    aria-expanded={isExpanded}
                  >
                    <div className="text-[10px] uppercase tracking-wider mb-0.5 flex items-center gap-1" style={{ color: KIND_COLOR[e.kind] || "rgba(255,255,255,0.5)" }} data-testid={`narration-kind-${key}`}>
                      {KIND_LABELS[e.kind] || e.kind}
                      {e.phase && <span className="opacity-60">— {e.phase}</span>}
                      {hasMore && (
                        isExpanded
                          ? <ChevronDown className="w-3 h-3 ml-auto opacity-70" />
                          : <ChevronRight className="w-3 h-3 ml-auto opacity-70" />
                      )}
                    </div>
                    <div className="text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.8)" }} data-testid={`narration-summary-${key}`}>
                      {e.summary}
                    </div>
                  </button>
                  {hasMore && isExpanded && (
                    <div className="text-xs mt-1 font-mono leading-relaxed" style={{ color: "rgba(255,255,255,0.45)" }} data-testid={`narration-detail-${key}`}>
                      {e.detail}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
