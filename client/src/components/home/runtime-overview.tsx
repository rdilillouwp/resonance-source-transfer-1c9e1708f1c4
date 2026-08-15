import { useRuntimeStats } from "@/hooks/use-runtime-stats";
import CircularProtocolEngine from "@/components/CircularProtocolEngine";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Terminal, Zap, ShieldCheck, ChevronDown } from "lucide-react";
import { useMemo } from "react";
import { Link } from "wouter";
import { WheelLegend } from "./wheel-legend";
import { ExamplePreviewButton } from "./example-preview";
import type { PhaseTimelineEntry } from "@/components/resonance/wheelTypes";

// Six idle arcs representing the six public-safe functional stages.
// All in "pending" state — no fake completion, percentages, or active analysis.
// phaseNumbers chosen as the canonical start of each stage group.
const IDLE_STAGE_ARCS: PhaseTimelineEntry[] = [
  { phaseNumber: 1,  state: "pending" },
  { phaseNumber: 5,  state: "pending" },
  { phaseNumber: 11, state: "pending" },
  { phaseNumber: 16, state: "pending" },
  { phaseNumber: 21, state: "pending" },
  { phaseNumber: 27, state: "pending" },
];

export function RuntimeOverviewSection({ onGoToExecution, isAuthenticated, isAdmin = false }: { onGoToExecution: () => void; isAuthenticated?: boolean; isAdmin?: boolean }) {
  const { tierTimes, focusedDisplay, fullProtocolDisplay } = useRuntimeStats();
  const idleEngineSize = useMemo(() => {
    const w = typeof window !== "undefined" ? window.innerWidth : 1024;
    if (w < 480) return 260;
    if (w < 640) return Math.min(w - 48, 320);
    if (w < 1024) return 360;
    return 400;
  }, []);

  return (
    <div className="animate-fade-up">
      <div>
        <div className="max-w-2xl mx-auto space-y-8 sm:space-y-10">

          {/* ── Value Proposition Hero (above the fold) ── */}
          <div className="text-center space-y-4 sm:space-y-5" data-testid="section-hero-value-prop">
            <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight text-[#F5F6F7]">
              RESONANCE
            </h1>
            <p className="text-lg sm:text-xl leading-relaxed max-w-xl mx-auto text-[#F5F6F7]" data-testid="text-hero-headline">
              AI that doesn't tell you what you want to hear. It tells you what holds up.
            </p>
            <p className="text-base leading-relaxed max-w-lg mx-auto text-[#A9B0B8]">
              Every answer is analyzed before release and labeled based on how well it survives the review process.
            </p>
            <p className="text-sm leading-relaxed text-[#707983]">
              Resonance checks before releasing. Standard AI responds immediately.
            </p>
            <div className="flex flex-col items-center gap-2 pt-1">
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                <Button
                  onClick={onGoToExecution}
                  data-testid="button-begin-execution-hero"
                  className="bg-[#2DD4D8] hover:bg-[#2DD4D8]/90 text-[#0B0D10] font-semibold px-8 h-11 transition-all duration-150 hover:scale-[1.02]"
                >
                  <Zap className="w-4 h-4 mr-2" />Check your thinking
                </Button>
                <ExamplePreviewButton />
              </div>
              {!isAuthenticated && (
                <p className="text-xs" style={{ color: "rgba(45,212,216,0.45)" }} data-testid="text-invite-required-hint">
                  Invite code required — click above to enter your code
                </p>
              )}
              <Link
                href="/faq"
                data-testid="link-faq-hero"
                className="text-sm transition-colors duration-150 underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none rounded-sm"
                style={{ color: "rgba(169,176,184,0.80)" }}
                onMouseOver={e => (e.currentTarget.style.color = "rgba(45,212,216,0.70)")}
                onMouseOut={e => (e.currentTarget.style.color = "rgba(169,176,184,0.80)")}
                onFocus={e => (e.currentTarget.style.color = "rgba(45,212,216,0.70)")}
                onBlur={e => (e.currentTarget.style.color = "rgba(169,176,184,0.80)")}
              >
                Have questions? Read the FAQ →
              </Link>
            </div>
          </div>

          {/* ── Wheel Section — idle preview ── */}
          <div className="flex flex-col items-center space-y-3" data-testid="section-wheel-preview">
            <h2 className="text-lg font-semibold tracking-tight text-center text-[#F5F6F7]">
              See the analysis as it happens
            </h2>
            <p className="text-sm leading-relaxed text-center max-w-md text-[#A9B0B8]">
              When an analysis starts, the wheel tracks each stage in real time — from interpreting your input through to validating the result and preparing your report.
            </p>
            <div className="flex justify-end w-full px-2 mb-1">
              <WheelLegend />
            </div>
            <CircularProtocolEngine
              phaseTimeline={IDLE_STAGE_ARCS}
              runState="idle"
              completedCount={0}
              size={idleEngineSize}
              isAdmin={isAdmin}
            />
            <p className="text-xs text-center text-[#707983]" data-testid="text-wheel-idle-hint">
              The wheel becomes live when an analysis starts.
            </p>
          </div>

          {/* ── Structured Report Preview ── */}
          <div data-testid="section-structured-report">
            <div className="text-center mb-5 space-y-2">
              <h2 className="text-lg font-semibold tracking-tight text-[#F5F6F7]">
                Every completed analysis is a structured decision report — not a chat transcript
              </h2>
              <p className="text-sm leading-relaxed max-w-lg mx-auto text-[#707983]">
                Depending on the question and outcome, a report may include some or all of the sections below. The schema is conditional — not every section appears in every result.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {([
                { n: 1, name: "Answer", desc: "The clearest recommendation or conclusion the system can support." },
                { n: 2, name: "Confidence", desc: "How strongly the system can stand behind the result." },
                { n: 3, name: "Why", desc: "The reasoning behind the recommendation." },
                { n: 4, name: "What weakens it", desc: "The biggest uncertainty or evidence gap." },
                { n: 5, name: "What you may be getting wrong", desc: "The assumption most likely to distort the decision." },
                { n: 6, name: "What would change it", desc: "The condition that would reverse or materially alter the answer." },
                { n: 7, name: "What I need from you", desc: "Any missing information needed for a stronger result." },
              ] as { n: number; name: string; desc: string }[]).map(({ n, name, desc }) => (
                <div
                  key={n}
                  className="rounded-lg p-3.5 flex items-start gap-3"
                  style={{ background: "rgba(45,212,216,0.04)", border: "1px solid rgba(255,255,255,0.06)" }}
                  data-testid={`card-output-block-${n}`}
                >
                  <div
                    className="shrink-0 w-6 h-6 rounded flex items-center justify-center text-xs font-bold leading-none mt-0.5"
                    style={{ background: "rgba(45,212,216,0.10)", border: "1px solid rgba(45,212,216,0.20)", color: "rgba(45,212,216,0.90)" }}
                  >
                    {n}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium uppercase tracking-wide mb-1 leading-tight text-[#2DD4D8]">
                      {name}
                    </div>
                    <p className="text-xs leading-relaxed text-[#A9B0B8]">
                      {desc}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* ── Verification Trust Bar ── */}
          <div
            className="rounded-xl px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-start sm:items-center gap-4"
            style={{ background: "rgba(45,212,216,0.05)", border: "1px solid rgba(255,255,255,0.08)" }}
            data-testid="section-verification-trust-bar"
          >
            <div className="shrink-0 flex items-center justify-center w-9 h-9 rounded-lg" style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(45,212,216,0.10)" }}>
              <ShieldCheck className="w-5 h-5" style={{ color: "rgba(45,212,216,0.80)" }} />
            </div>
            <div className="flex-1 min-w-0 space-y-1">
              <div className="text-sm font-medium text-[#F5F6F7]">
                Every analysis produces a tamper-evident RESONANCE verification record
              </div>
              <p className="text-sm leading-relaxed text-[#A9B0B8]">
                You can verify that an analysis was produced by RESONANCE and has not been silently altered.
              </p>
            </div>
            <Link
              href="/verify"
              data-testid="link-verify-trust-bar"
              className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 whitespace-nowrap border border-[#2DD4D8]/30 text-[#2DD4D8] hover:bg-[#2DD4D8]/8"
              style={{
                border: "1px solid rgba(45,212,216,0.30)",
                color: "rgba(45,212,216,0.85)",
                background: "transparent",
              }}
              onMouseOver={e => {
                (e.currentTarget as HTMLAnchorElement).style.background = "rgba(255,255,255,0.06)";
                (e.currentTarget as HTMLAnchorElement).style.borderColor = "rgba(45,212,216,0.50)";
              }}
              onMouseOut={e => {
                (e.currentTarget as HTMLAnchorElement).style.background = "transparent";
                (e.currentTarget as HTMLAnchorElement).style.borderColor = "rgba(45,212,216,0.30)";
              }}
            >
              Verify an analysis →
            </Link>
          </div>

          {/* ── Feature callout bar ── */}
          <div className="rounded-xl border border-white/8 bg-white/3 px-5 py-4 flex flex-col sm:flex-row sm:flex-wrap justify-center items-center gap-x-8 gap-y-3 text-center" data-testid="resonance-header-plaque">
            {[
              "Structured analytical reasoning",
              "Contradiction, assumption & evidence-quality checks",
              "Verifiable output certification",
            ].map((item) => (
              <span key={item} className="flex items-center gap-2 text-sm text-[#A9B0B8]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#2DD4D8] shrink-0" />
                {item}
              </span>
            ))}
          </div>

          {/* ── What is RESONANCE ── */}
          <div className="space-y-4 text-center" data-testid="section-what-is-resonance">
            <h2 className="text-lg font-semibold tracking-tight text-[#2DD4D8]">What is RESONANCE</h2>
            <p className="text-base leading-relaxed text-[#F5F6F7]">
              RESONANCE doesn't stop at an answer. It tests whether it holds up.
            </p>
            <div className="text-sm leading-relaxed space-y-2 text-left max-w-md mx-auto text-[#A9B0B8]">
              {[
                "It breaks the decision into competing outcomes",
                "It exposes assumptions you didn't realize you were making",
                "It shows what would change the answer before you act",
              ].map(item => (
                <div key={item} className="flex items-start gap-2.5">
                  <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 bg-[#2DD4D8]" />
                  <span>{item}</span>
                </div>
              ))}
            </div>
            <p className="text-sm leading-relaxed text-[#A9B0B8]">
              So you're not relying on a conclusion that hasn't been challenged.
            </p>
            <p className="text-sm leading-relaxed font-medium text-[#F5F6F7]">
              It doesn't assume it's right. It checks.
            </p>
          </div>

          {/* ── How It Works ── */}
          <div className="rounded-xl border border-white/8 overflow-hidden" data-testid="section-how-it-works">
            <div className="px-4 py-2.5 border-b border-white/6 bg-white/3 flex items-center gap-2">
              <Terminal className="w-3.5 h-3.5 text-[#2DD4D8]" />
              <span className="text-sm font-medium text-[#F5F6F7]">How it works</span>
            </div>
            <div className="px-4 py-4 space-y-3">
              {[
                "Describe the decision you're working through — or paste any document, question, or situation",
                <>Choose a <span className="text-[#2DD4D8]">Focus Area</span> for targeted depth, or leave it on Auto</>,
                <>Hit <span className="text-[#2DD4D8]">Analyze</span> — results arrive in minutes depending on depth</>,
                "You'll see where the answer holds up — and where it doesn't — before you commit",
              ].map((item, i) => (
                <div key={i} className="flex items-start gap-2.5">
                  <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 bg-[#2DD4D8]" />
                  <span className="text-sm text-[#A9B0B8] leading-relaxed">{item}</span>
                </div>
              ))}
            </div>
          </div>

          {/* ── Three Primary Pillars (replaces nine equal-weight feature cards) ── */}
          <div className="space-y-3" data-testid="section-three-pillars">
            <div className="text-center mb-4 space-y-1">
              <h2 className="text-lg font-semibold tracking-tight text-[#D4AF37]">What RESONANCE does</h2>
              <p className="text-sm text-[#A9B0B8]">
                It doesn't stop at the first answer that sounds right. It shows you what would change the answer before you act on it.
              </p>
            </div>

            {/* Pillar 1 — Challenge the question */}
            <details
              className="rounded-xl overflow-hidden group"
              style={{ border: "1px solid rgba(255,255,255,0.08)", background: "rgba(212,175,55,0.04)" }}
              data-testid="pillar-challenge-the-question"
            >
              <summary
                className="px-4 py-3.5 flex items-center justify-between cursor-pointer select-none list-none"
                style={{ color: "rgba(212,175,55,0.90)" }}
              >
                <div className="flex items-center gap-2.5">
                  <Zap className="w-4 h-4 shrink-0" style={{ color: "rgba(212,175,55,0.80)" }} />
                  <span className="text-sm font-medium text-[#F5F6F7]" data-testid="text-pillar-1-title">Challenge the question</span>
                </div>
                <ChevronDown className="w-4 h-4 shrink-0 transition-transform duration-200 group-open:rotate-180" style={{ color: "rgba(212,175,55,0.55)" }} />
              </summary>
              <div className="px-4 pb-4 space-y-2.5 text-sm leading-relaxed border-t border-white/6" style={{ borderColor: "rgba(255,255,255,0.06)", color: "rgba(245,246,247,0.65)" }}>
                <div className="pt-3 flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(212,175,55,0.70)" }} />
                  <span data-testid="text-pillar-1-flags">Flags contradictions, hidden assumptions, and missing context while you're still typing — before analysis begins</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(212,175,55,0.70)" }} />
                  <span data-testid="text-pillar-1-hypotheses">For complex decisions, constructs competing hypotheses before selecting or withholding a recommendation</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(212,175,55,0.70)" }} />
                  <span>Surfaces the assumption most likely to distort the decision — not after you've committed, but before</span>
                </div>
              </div>
            </details>

            {/* Pillar 2 — Check the evidence */}
            <details
              className="rounded-xl overflow-hidden group"
              style={{ border: "1px solid rgba(255,255,255,0.08)", background: "rgba(212,175,55,0.04)" }}
              data-testid="pillar-check-the-evidence"
            >
              <summary
                className="px-4 py-3.5 flex items-center justify-between cursor-pointer select-none list-none"
                style={{ color: "rgba(212,175,55,0.90)" }}
              >
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: "rgba(212,175,55,0.80)" }} />
                  <span className="text-sm font-medium text-[#F5F6F7]" data-testid="text-pillar-2-title">Check the evidence</span>
                </div>
                <ChevronDown className="w-4 h-4 shrink-0 transition-transform duration-200 group-open:rotate-180" style={{ color: "rgba(212,175,55,0.55)" }} />
              </summary>
              <div className="px-4 pb-4 space-y-2.5 text-sm leading-relaxed border-t border-white/6" style={{ borderColor: "rgba(255,255,255,0.06)", color: "rgba(245,246,247,0.65)" }}>
                <div className="pt-3 flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(212,175,55,0.70)" }} />
                  <span data-testid="text-pillar-2-retrieval">When a question depends on current external evidence, RESONANCE may retrieve current web or academic sources as part of the analysis — conditional on the question, route, and configuration</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(212,175,55,0.70)" }} />
                  <span>Selected high-impact claims are checked against external sources; contradictions trigger repair, downgrade, or withhold</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(212,175,55,0.70)" }} />
                  <span>Conflicting signals are surfaced and flagged — not smoothed over</span>
                </div>
              </div>
            </details>

            {/* Pillar 3 — Show what could break the answer */}
            <details
              className="rounded-xl overflow-hidden group"
              style={{ border: "1px solid rgba(255,255,255,0.08)", background: "rgba(212,175,55,0.04)" }}
              data-testid="pillar-show-what-could-break"
            >
              <summary
                className="px-4 py-3.5 flex items-center justify-between cursor-pointer select-none list-none"
                style={{ color: "rgba(212,175,55,0.90)" }}
              >
                <div className="flex items-center gap-2.5">
                  <Terminal className="w-4 h-4 shrink-0" style={{ color: "rgba(212,175,55,0.80)" }} />
                  <span className="text-sm font-medium text-[#F5F6F7]" data-testid="text-pillar-3-title">Show what could break the answer</span>
                </div>
                <ChevronDown className="w-4 h-4 shrink-0 transition-transform duration-200 group-open:rotate-180" style={{ color: "rgba(212,175,55,0.55)" }} />
              </summary>
              <div className="px-4 pb-4 space-y-2.5 text-sm leading-relaxed border-t border-white/6" style={{ borderColor: "rgba(255,255,255,0.06)", color: "rgba(245,246,247,0.65)" }}>
                <div className="pt-3 flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(212,175,55,0.70)" }} />
                  <span data-testid="text-pillar-3-posture">Explicit confidence posture — the result labels what it can support and what remains uncertain</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(212,175,55,0.70)" }} />
                  <span>Assumptions, unknowns, and failure points are documented in the output — not buried</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(212,175,55,0.70)" }} />
                  <span data-testid="text-pillar-3-withhold">When the signal is insufficient to reach a defensible conclusion, the system withholds rather than guesses</span>
                </div>
              </div>
            </details>
          </div>

          {/* ── Technical Trust Section ── */}
          <div className="rounded-xl border border-white/8 overflow-hidden" data-testid="section-technical-trust">
            <div className="px-4 py-2.5 border-b border-white/6 bg-white/3 flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-[#2DD4D8]" />
              <span className="text-sm font-medium text-[#F5F6F7]">Trust & Verification</span>
            </div>
            <div className="px-4 py-4 space-y-3">
              {[
                <>Each completed analysis produces a <span className="text-[#2DD4D8]">tamper-evident RESONANCE verification record</span> — you can verify that an output has not been altered after it was issued</>,
                "Contradiction, assumption, and evidence-quality checks run before the result is released",
                "For eligible member accounts, prior validated runs can inform risk checks and confidence calibration. Current evidence always takes precedence.",
                "Your decisions are not sold or shared. Submitted content is stored for your account and sent only to service providers needed to run the analysis",
              ].map((item, i) => (
                <div key={i} className="flex items-start gap-2.5">
                  <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 bg-[#2DD4D8]" />
                  <span className="text-sm text-[#A9B0B8] leading-relaxed">{item}</span>
                </div>
              ))}
            </div>
          </div>

          {/* ── Credibility Block ── */}
          <div className="rounded-xl border border-white/8 px-5 py-4" data-testid="section-credibility-block">
            <p className="text-sm font-medium text-[#F5F6F7] mb-3">Before you commit, see:</p>
            <div className="space-y-2">
              {["what actually matters", "what you're missing", "what would change the answer"].map(item => (
                <div key={item} className="flex items-center gap-2.5">
                  <div className="w-1.5 h-1.5 rounded-full shrink-0 bg-[#2DD4D8]" />
                  <span className="text-sm text-[#A9B0B8]">{item}</span>
                </div>
              ))}
            </div>
          </div>

          {/* ── CTA Button ── */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2 pb-4">
            <Button
              onClick={onGoToExecution}
              data-testid="button-begin-execution"
              className="bg-[#2DD4D8] hover:bg-[#2DD4D8]/90 text-[#0B0D10] font-semibold px-8 h-11 transition-all duration-150 hover:scale-[1.02]"
            >
              <Zap className="w-4 h-4 mr-2" />Check your thinking
            </Button>
            <ExamplePreviewButton testId="button-view-example-bottom" />
          </div>

          {/* ── Identity Line ── */}
          <div className="text-center py-2" data-testid="section-identity-line">
            <p className="text-sm text-[#707983]">
              Used by people making decisions they have to stand behind.
            </p>
          </div>

          {/* ── Typical Runtime Stats ── */}
          {(focusedDisplay || fullProtocolDisplay) && (
            <div className="rounded-xl flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 px-4 py-3" data-testid="section-runtime-stats"
                style={{ border: "1px solid rgba(255,255,255,0.07)", background: "rgba(45,212,216,0.04)" }}>
              <span className="text-xs font-medium tracking-widest uppercase shrink-0 text-[#2DD4D8]">Typical runtime</span>
              {focusedDisplay && (
                <span className="text-sm text-[#A9B0B8]" data-testid="stat-focused-runtime">
                  Focused: <span className="text-[#2DD4D8]">{focusedDisplay.p50}–{focusedDisplay.p90} min</span>
                  <span className="text-xs ml-1 text-[#707983]">n={focusedDisplay.sampleCount}</span>
                </span>
              )}
              {fullProtocolDisplay && (
                <span className="text-sm text-[#A9B0B8]" data-testid="stat-full-protocol-runtime">
                  Full protocol: <span className="text-[#2DD4D8]">{fullProtocolDisplay.p50}–{fullProtocolDisplay.p90} min</span>
                  <span className="text-xs ml-1 text-[#707983]">n={fullProtocolDisplay.sampleCount}</span>
                </span>
              )}
            </div>
          )}

          {/* ── Analysis Modes ── */}
          <div className="rounded-xl flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 px-4 py-3" data-testid="analysis-categories-overview"
              style={{ border: "1px solid rgba(255,255,255,0.07)", background: "rgba(45,212,216,0.04)" }}>
              <span className="text-xs font-medium tracking-widest uppercase shrink-0 hidden sm:inline text-[#2DD4D8]">Modes</span>
              {[
                { label: "Psychology", depth: "Focused", time: `${tierTimes.psych.min}–${tierTimes.psych.max}m`, color: "rgba(74,222,128,0.7)", tip: "Core interpretation, emotional depth, and personal insight" },
                { label: "Creative", depth: "Expanded", time: `${tierTimes.creative.min}–${tierTimes.creative.max}m`, color: "rgba(251,191,36,0.8)", tip: "Creative analysis with voice, identity, and artistic depth" },
                { label: "Full", depth: "Comprehensive", time: `${tierTimes.full.min}–${tierTimes.full.max}m`, color: "rgba(45,212,216,0.9)", tip: "Maximum depth: the most comprehensive analysis available" },
              ].map((tier, i) => (
                <Popover key={tier.label}>
                  <PopoverTrigger asChild>
                    <button type="button" className="inline-flex items-center gap-1.5 text-sm cursor-help">
                      {i > 0 && <span className="text-[12px] mr-0.5 hidden sm:inline" style={{ color: "rgba(45,212,216,0.38)" }}>●</span>}
                      <span className="text-white/65">{tier.label}</span>
                      <span className="font-bold text-[12px]" style={{ color: tier.color }}>{tier.time}</span>
                    </button>
                  </PopoverTrigger>
                  <PopoverContent side="bottom" className="text-xs max-w-[220px] px-3 py-2 border-white/10 bg-[#131720] text-[#A9B0B8]">
                    {tier.tip}
                  </PopoverContent>
                </Popover>
              ))}
            </div>

        </div>
      </div>
    </div>
  );
}
