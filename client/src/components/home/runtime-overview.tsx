import { useRuntimeStats } from "@/hooks/use-runtime-stats";
import { Terminal, Zap, BarChart3, Shield, Activity, Brain, GitCompareArrows, Sparkles } from "lucide-react";
import { useMemo } from "react";
import { ExamplePreviewButton } from "./example-preview";
import { CodexGyroCone } from "@/components/resonance/CodexGyroCone";
import { CodexPanel, CodexButton, CodexDivider } from "@/components/codex/CodexUI";

const GOLD = "rgba(207,164,92,";

const TIER_CHIPS = [
  { label: "INPUT ANALYSIS", color: "rgba(0,229,255," },
  { label: "PATTERN RECOGNITION", color: "rgba(168,85,247," },
  { label: "PSYCHIC INFERENCE", color: "rgba(129,140,248," },
  { label: "SYNTHESIS", color: "rgba(207,164,92," },
];

const FEATURE_CARDS = [
  {
    icon: Brain,
    title: "Recursive Analysis",
    desc: "Multi-layer signal decomposition that surfaces what surface-level AI consistently misses.",
    color: "rgba(0,229,255,",
  },
  {
    icon: Shield,
    title: "Verified Findings",
    desc: "Every claim checked against Semantic Scholar, PubMed, OpenAlex, CrossRef and PLOS in real time.",
    color: "rgba(54,215,183,",
  },
  {
    icon: GitCompareArrows,
    title: "Contradiction Detection",
    desc: "Automatically flags conflicting evidence and logical inconsistencies within your content.",
    color: "rgba(168,85,247,",
  },
  {
    icon: Sparkles,
    title: "Smart Refinement",
    desc: "Detects weak or ambiguous inputs and strengthens them before analysis begins.",
    color: "rgba(245,158,11,",
  },
  {
    icon: Activity,
    title: "Adaptive Memory",
    desc: "Learns from past runs to improve future results — more precise with each session.",
    color: "rgba(207,164,92,",
  },
  {
    icon: BarChart3,
    title: "Credibility Scoring",
    desc: "Every finding scored across 12 dimensions: source reliability, logic, evidence chain, and more.",
    color: "rgba(129,140,248,",
  },
];

export function RuntimeOverviewSection({ onGoToExecution }: { onGoToExecution: () => void }) {
  const { tierTimes } = useRuntimeStats();
  const idleEngineSize = useMemo(() => {
    const w = typeof window !== "undefined" ? window.innerWidth : 1024;
    if (w < 480) return 260;
    if (w < 640) return Math.min(w - 48, 300);
    if (w < 1024) return 340;
    return 380;
  }, []);

  return (
    <div className="h-full flex flex-col" style={{ background: "#040609" }}>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6 sm:space-y-8">

          {/* ── Page Header ── */}
          <div className="text-center space-y-2" data-testid="section-hero-value-prop">
            <div
              className="font-orbitron text-[10px] tracking-[0.35em] uppercase mb-3"
              style={{ color: `${GOLD}0.55)` }}
              data-testid="text-urban-wolf-protocol"
            >
              URBAN WOLF PROTOCOL
            </div>
            <h1
              className="font-orbitron text-[28px] sm:text-[38px] tracking-[0.10em] leading-tight font-bold"
              style={{
                color: "rgba(229,233,240,0.95)",
                textShadow: "0 0 40px rgba(207,164,92,0.14)",
              }}
            >
              RESONANCE
            </h1>
            <p
              className="font-mono text-sm sm:text-base leading-relaxed max-w-xl mx-auto"
              style={{ color: "rgba(229,233,240,0.65)" }}
              data-testid="text-hero-headline"
            >
              Decision-grade analysis. Multi-tier verification. Insights that go 10× deeper than standard AI.
            </p>
          </div>

          {/* ── Tier Chips (like reference image top row) ── */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {TIER_CHIPS.map((chip) => (
              <span
                key={chip.label}
                className="font-mono text-[9px] tracking-[0.18em] uppercase px-2.5 py-1 rounded-sm"
                style={{
                  background: `${chip.color}0.06)`,
                  border: `1px solid ${chip.color}0.22)`,
                  color: `${chip.color}0.80)`,
                }}
              >
                {chip.label}
              </span>
            ))}
          </div>

          {/* ── Cone Centerpiece ── */}
          <div
            className="flex flex-col items-center py-4"
            style={{
              background: "radial-gradient(ellipse at 50% 55%, rgba(207,164,92,0.04) 0%, transparent 65%)",
            }}
          >
            <CodexGyroCone size={idleEngineSize} />

            {/* Tagline below cone */}
            <div className="mt-6 text-center">
              <div className="font-orbitron text-[11px] tracking-[0.22em] uppercase mb-1" style={{ color: `${GOLD}0.55)` }}>
                CODEX DECISION ENGINE
              </div>
              <p className="font-mono text-[11px]" style={{ color: "rgba(229,233,240,0.38)" }}>
                "Truth is not found. It is assembled."
              </p>
            </div>
          </div>

          {/* ── CTA ── */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <CodexButton
              variant="primary"
              size="lg"
              onClick={onGoToExecution}
              data-testid="button-begin-execution-hero"
            >
              <Zap className="w-4 h-4" />
              START ANALYZING
            </CodexButton>
            <ExamplePreviewButton />
          </div>

          <CodexDivider label="ANALYSIS MODES" />

          {/* ── Analysis Mode Cards ── */}
          <div className="grid grid-cols-3 gap-3 sm:gap-4" data-testid="analysis-categories-overview">
            {[
              { label: "Psychology", depth: "Focused", time: `${tierTimes.psych.min}–${tierTimes.psych.max}m`, color: "rgba(74,222,128," },
              { label: "Creative", depth: "Expanded", time: `${tierTimes.creative.min}–${tierTimes.creative.max}m`, color: "rgba(251,191,36," },
              { label: "Full", depth: "Comprehensive", time: `${tierTimes.full.min}–${tierTimes.full.max}m`, color: "rgba(207,164,92," },
            ].map((tier) => (
              <CodexPanel key={tier.label} className="p-3 text-center">
                <div className="font-orbitron text-[10px] tracking-wider uppercase mb-1" style={{ color: `${tier.color}0.75)` }}>
                  {tier.label}
                </div>
                <div className="font-orbitron text-lg font-bold" style={{ color: `${tier.color}0.92)` }}>
                  {tier.time}
                </div>
                <div className="font-mono text-[9px] uppercase tracking-wider mt-0.5" style={{ color: "rgba(229,233,240,0.30)" }}>
                  {tier.depth}
                </div>
              </CodexPanel>
            ))}
          </div>

          <CodexDivider label="HOW IT WORKS" />

          {/* ── How It Works — Protocol Steps ── */}
          <CodexPanel className="p-4 space-y-3" data-testid="section-how-it-works">
            {[
              "Paste any text, upload a document, or describe something personal",
              "Choose a Focus Area for targeted depth, or leave it on Auto",
              "Select a Content Type so the engine knows what it's reading",
              `Hit Analyze and results arrive in ${tierTimes.express.min}–${tierTimes.full.max} minutes depending on depth`,
            ].map((step, i) => (
              <div key={i} className="flex items-start gap-3">
                <div
                  className="w-5 h-5 rounded-sm flex items-center justify-center shrink-0 mt-0.5"
                  style={{
                    background: `${GOLD}0.08)`,
                    border: `1px solid ${GOLD}0.20)`,
                  }}
                >
                  <span className="font-orbitron text-[9px] font-bold" style={{ color: `${GOLD}0.70)` }}>{i + 1}</span>
                </div>
                <span className="font-mono text-[12px] sm:text-sm leading-relaxed" style={{ color: "rgba(229,233,240,0.72)" }}>
                  {step}
                </span>
              </div>
            ))}
          </CodexPanel>

          <CodexDivider label="CAPABILITIES" />

          {/* ── Feature Cards ── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" data-testid="section-what-makes-different">
            {FEATURE_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <CodexPanel
                  key={card.title}
                  className="p-3 space-y-2"
                  data-testid={`card-${card.title.toLowerCase().replace(/\s+/g, "-")}`}
                >
                  <div className="flex items-center gap-2">
                    <div
                      className="w-7 h-7 rounded-sm flex items-center justify-center shrink-0"
                      style={{
                        background: `${card.color}0.08)`,
                        border: `1px solid ${card.color}0.18)`,
                      }}
                    >
                      <Icon className="w-3.5 h-3.5" style={{ color: `${card.color}0.75)` }} />
                    </div>
                    <span className="font-orbitron text-[10px] tracking-wider uppercase" style={{ color: `${card.color}0.88)` }}>
                      {card.title}
                    </span>
                  </div>
                  <p className="font-mono text-[11px] leading-relaxed" style={{ color: "rgba(229,233,240,0.55)" }}>
                    {card.desc}
                  </p>
                </CodexPanel>
              );
            })}
          </div>

          {/* ── Bottom CTA ── */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2 pb-4">
            <CodexButton
              variant="primary"
              size="lg"
              onClick={onGoToExecution}
              data-testid="button-begin-execution"
            >
              <Zap className="w-4 h-4" />
              START ANALYZING
            </CodexButton>
            <ExamplePreviewButton testId="button-view-example-bottom" />
          </div>

          {/* ── Brand Plaque ── */}
          <div
            className="text-center py-3 px-6 rounded-sm"
            data-testid="resonance-header-plaque"
            style={{
              border: `1px solid ${GOLD}0.10)`,
              background: `${GOLD}0.02)`,
            }}
          >
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
              {[
                "Recursive Emotional Symbolism",
                "Output Navigation Architecture",
                "Neural Cognition Expression",
              ].map((label, i) => (
                <span key={label} className="flex items-center gap-2">
                  {i > 0 && <span className="text-[8px]" style={{ color: `${GOLD}0.30)` }}>◆</span>}
                  <span className="font-mono text-[11px] tracking-wider uppercase" style={{ color: "rgba(229,233,240,0.40)" }}>
                    {label}
                  </span>
                </span>
              ))}
            </div>
          </div>

        </div>
      </div>
    </div>
  );
}
