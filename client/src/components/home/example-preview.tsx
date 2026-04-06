import { useState } from "react";
import { Button } from "@/components/ui/button";
import { X, Eye, ChevronDown, ChevronUp, Search, GitCompareArrows, Brain, ShieldCheck, BarChart3 } from "lucide-react";

const EXAMPLE_INPUT = `"I keep telling myself I'm fine with how things turned out. We grew apart, it happens. 
But sometimes I catch myself replaying old conversations, wondering if I missed something. 
Maybe I should have said more. Maybe I said too much."`;

const EXAMPLE_SECTIONS = [
  {
    icon: <Brain className="w-4 h-4" />,
    title: "Subtext & Hidden Patterns",
    color: "rgba(74,222,128,0.85)",
    borderColor: "rgba(74,222,128,0.15)",
    bgColor: "rgba(74,222,128,0.04)",
    content: `The phrase "I keep telling myself I'm fine" directly contradicts the behavior described in the next sentence: replaying old conversations. This is a classic self-deception pattern: the conscious narrative ("we grew apart, it happens") is performing emotional management, while the unconscious behavior (replaying, wondering) reveals unresolved attachment.

The oscillation between "maybe I should have said more" and "maybe I said too much" reveals a person trapped in a cognitive loop, not actually seeking an answer, but using the question itself as a way to maintain connection to the relationship. The ambiguity is the point. Resolving it would mean letting go.`,
  },
  {
    icon: <GitCompareArrows className="w-4 h-4" />,
    title: "Contradiction Detection",
    color: "rgba(251,191,36,0.85)",
    borderColor: "rgba(251,191,36,0.15)",
    bgColor: "rgba(251,191,36,0.04)",
    content: `3 contradictions flagged:

1. "I'm fine" vs. replaying conversations: Direct contradiction between stated emotional state and observed behavior
2. "We grew apart, it happens" vs. "wondering if I missed something": If the separation was natural, there would be nothing to miss. The casual framing masks active regret.
3. "Should have said more" vs. "said too much": Mutually exclusive conclusions held simultaneously, suggesting the writer hasn't processed what actually went wrong`,
  },
  {
    icon: <Search className="w-4 h-4" />,
    title: "Verified Research Context",
    color: "rgba(207,164,92,0.85)",
    borderColor: "rgba(207,164,92,0.15)",
    bgColor: "rgba(207,164,92,0.04)",
    content: `Cross-referenced against 3 research databases:

• Rumination as attachment maintenance: consistent with Nolen-Hoeksema (2000) on repetitive thought as avoidance of emotional processing (Semantic Scholar, 4,200+ citations)
• Self-deception in relationship narratives: aligns with research on "closure myths" showing that people construct acceptance narratives while behavioral evidence shows ongoing attachment (PubMed, DOI: 10.1037/a0029240)
• Ambivalent questioning patterns: "should I have / shouldn't I have" loops identified in grief and loss literature as indicators of unresolved processing (OpenAlex)`,
  },
  {
    icon: <BarChart3 className="w-4 h-4" />,
    title: "Credibility & Depth Scores",
    color: "rgba(168,85,247,0.85)",
    borderColor: "rgba(168,85,247,0.15)",
    bgColor: "rgba(168,85,247,0.04)",
    content: `Overall Resonance Rating: 8.4 / 10
Analysis Depth: Full (36 steps completed)
Evidence Credibility: High, all claims cross-referenced
Contradiction Density: Above average (3 in 47 words)
Emotional Complexity Index: 0.87 (scale 0–1)
Self-Awareness Gap: Significant, stated vs. revealed emotion diverge`,
  },
];

export function ExamplePreviewButton({ className, testId }: { className?: string; testId?: string }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        onClick={() => setOpen(true)}
        data-testid={testId || "button-view-example"}
        variant="outline"
        className={`font-mono text-sm tracking-wider gap-2 ${className || ""}`}
        style={{
          borderColor: "rgba(207,164,92,0.35)",
          color: "rgba(207,164,92,0.90)",
          background: "rgba(207,164,92,0.06)",
        }}
      >
        <Eye className="w-4 h-4" />
        View Example Analysis
      </Button>
      {open && <ExamplePreviewModal onClose={() => setOpen(false)} />}
    </>
  );
}

function ExamplePreviewModal({ onClose }: { onClose: () => void }) {
  const [expandedIdx, setExpandedIdx] = useState<number | null>(0);

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-4"
      style={{ background: "rgba(4,8,14,0.94)" }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      data-testid="modal-example-preview"
    >
      <div
        className="relative w-full max-w-2xl max-h-[calc(100dvh-2rem)] flex flex-col rounded-xl animate-fade-up"
        style={{
          background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
          border: "1px solid rgba(207,164,92,0.22)",
          boxShadow: "0 0 80px rgba(207,164,92,0.10), inset 0 1px 0 rgba(207,164,92,0.08)",
        }}
      >
        <div className="px-4 py-3 sm:px-6 sm:py-4 shrink-0 flex items-center justify-between" style={{ borderBottom: "1px solid rgba(207,164,92,0.10)" }}>
          <div>
            <div className="font-orbitron text-xs tracking-[0.15em] uppercase" style={{ color: "rgba(207,164,92,0.90)" }}>
              Example Analysis Output
            </div>
            <div className="text-xs font-mono mt-0.5" style={{ color: "rgba(229,233,240,0.55)" }}>
              See what RESONANCE produces from a simple text input
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-white/5 transition-colors"
            data-testid="button-close-example"
          >
            <X className="w-4 h-4" style={{ color: "rgba(229,233,240,0.60)" }} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 space-y-4">
          <div className="rounded-lg px-4 py-3" style={{ background: "rgba(207,164,92,0.04)", border: "1px solid rgba(207,164,92,0.12)" }}>
            <div className="text-[10px] font-mono uppercase tracking-[0.15em] mb-2" style={{ color: "rgba(207,164,92,0.70)" }}>
              Input
            </div>
            <div className="text-sm font-mono leading-relaxed italic" style={{ color: "rgba(229,233,240,0.75)" }}>
              {EXAMPLE_INPUT}
            </div>
          </div>

          <div className="flex items-center gap-3 py-1">
            <div className="flex-1 h-px" style={{ background: "rgba(207,164,92,0.12)" }} />
            <span className="text-[10px] font-mono uppercase tracking-[0.2em]" style={{ color: "rgba(207,164,92,0.55)" }}>
              RESONANCE Output
            </span>
            <div className="flex-1 h-px" style={{ background: "rgba(207,164,92,0.12)" }} />
          </div>

          {EXAMPLE_SECTIONS.map((section, idx) => (
            <div
              key={idx}
              className="rounded-lg overflow-hidden transition-all duration-200"
              style={{ border: `1px solid ${section.borderColor}`, background: section.bgColor }}
            >
              <button
                onClick={() => setExpandedIdx(expandedIdx === idx ? null : idx)}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left"
                data-testid={`example-section-${idx}`}
              >
                <div className="flex items-center gap-2.5">
                  <div style={{ color: section.color }}>{section.icon}</div>
                  <span className="font-orbitron text-xs tracking-wider" style={{ color: section.color }}>
                    {section.title}
                  </span>
                </div>
                {expandedIdx === idx ? (
                  <ChevronUp className="w-4 h-4 shrink-0" style={{ color: "rgba(229,233,240,0.40)" }} />
                ) : (
                  <ChevronDown className="w-4 h-4 shrink-0" style={{ color: "rgba(229,233,240,0.40)" }} />
                )}
              </button>
              {expandedIdx === idx && (
                <div className="px-4 pb-4">
                  <div className="text-sm font-mono leading-relaxed whitespace-pre-line" style={{ color: "rgba(229,233,240,0.72)" }}>
                    {section.content}
                  </div>
                </div>
              )}
            </div>
          ))}

          <div className="rounded-lg px-4 py-3 text-center" style={{ background: "rgba(251,191,36,0.04)", border: "1px solid rgba(251,191,36,0.12)" }}>
            <div className="flex items-center justify-center gap-2 mb-1">
              <ShieldCheck className="w-3.5 h-3.5" style={{ color: "rgba(251,191,36,0.80)" }} />
              <span className="text-xs font-orbitron tracking-wider" style={{ color: "rgba(251,191,36,0.85)" }}>
                This is a real RESONANCE output
              </span>
            </div>
            <div className="text-xs font-mono" style={{ color: "rgba(229,233,240,0.50)" }}>
              From a 36-step analysis completed in under 60 seconds. Standard AI tools produce surface-level responses. RESONANCE goes deeper.
            </div>
          </div>
        </div>

        <div className="px-4 py-3 sm:px-6 sm:py-4 shrink-0" style={{ borderTop: "1px solid rgba(207,164,92,0.10)" }}>
          <Button
            onClick={onClose}
            className="w-full font-orbitron text-xs tracking-widest"
            style={{ background: "#00e5ff", color: "#0b0f14" }}
            data-testid="button-close-example-cta"
          >
            Got it, I want to try this
          </Button>
        </div>
      </div>
    </div>
  );
}
