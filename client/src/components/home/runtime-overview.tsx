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
    <div className="h-full flex flex-col animate-fade-up" style={{ background: "#0b0f14" }}>
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6 sm:space-y-8">

          {/* ── Value Proposition Hero (above the fold) ── */}
          <div className="text-center space-y-4 sm:space-y-5" data-testid="section-hero-value-prop">
            <h1 className="font-orbitron text-[24px] sm:text-[32px] lg:text-[38px] tracking-[0.10em] leading-tight" style={{ color: "rgba(229,233,240,0.97)", textShadow: "0 0 30px rgba(0,229,255,0.15)" }}>
              RESONANCE
            </h1>
            <p className="text-base sm:text-lg font-mono leading-relaxed max-w-xl mx-auto" style={{ color: "rgba(229,233,240,0.90)" }} data-testid="text-hero-headline">
              AI that doesn't tell you what you want to hear. It tells you what holds up.
            </p>
            <p className="text-sm font-mono leading-relaxed max-w-lg mx-auto" style={{ color: "rgba(229,233,240,0.65)" }}>
              Every answer is analyzed before release and labeled based on how well it survives the review process.
            </p>
            <p className="text-sm font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.50)" }}>
              Resonance checks before releasing. Standard AI responds immediately.
            </p>
            <div className="flex flex-col items-center gap-2 pt-1">
              <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                <Button
                  onClick={onGoToExecution}
                  data-testid="button-begin-execution-hero"
                  className="font-orbitron tracking-[0.2em] text-[12px] px-7 sm:px-10 font-bold h-10 sm:h-11 transition-all duration-200 hover:scale-[1.03]"
                  style={{
                    background: "linear-gradient(135deg, #00e5ff 0%, #e5c070 50%, #00e5ff 100%)",
                    color: "#0b0f14",
                    boxShadow: "0 0 28px rgba(0,229,255,0.88), 0 0 56px rgba(0,229,255,0.12), inset 0 1px 0 rgba(255,255,255,0.20)",
                    border: "1px solid rgba(102,240,255,0.50)",
                  }}>
                  <Zap className="w-4 h-4 mr-2" />CHECK YOUR THINKING
                </Button>
                <ExamplePreviewButton />
              </div>
              {!isAuthenticated && (
                <p className="text-[11px] font-mono" style={{ color: "rgba(0,229,255,0.45)" }} data-testid="text-invite-required-hint">
                  Invite code required — click above to enter your code
                </p>
              )}
              <Link
                href="/faq"
                data-testid="link-faq-hero"
                className="text-[12px] font-mono transition-colors duration-150 underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-none rounded-sm"
                style={{ color: "rgba(229,233,240,0.52)" }}
                onMouseOver={e => (e.currentTarget.style.color = "rgba(0,229,255,0.70)")}
                onMouseOut={e => (e.currentTarget.style.color = "rgba(229,233,240,0.52)")}
                onFocus={e => (e.currentTarget.style.color = "rgba(0,229,255,0.70)")}
                onBlur={e => (e.currentTarget.style.color = "rgba(229,233,240,0.52)")}
              >
                Have questions? Read the FAQ →
              </Link>
            </div>
          </div>

          {/* ── Wheel Section — idle preview ── */}
          <div className="flex flex-col items-center space-y-3" data-testid="section-wheel-preview">
            <h2 className="font-orbitron text-[13px] sm:text-[15px] tracking-[0.10em] uppercase leading-snug text-center" style={{ color: "rgba(229,233,240,0.88)" }}>
              See the analysis as it happens
            </h2>
            <p className="text-[12px] font-mono leading-relaxed text-center max-w-md" style={{ color: "rgba(229,233,240,0.55)" }}>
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
            <p className="text-[11px] font-mono text-center" style={{ color: "rgba(229,233,240,0.38)" }} data-testid="text-wheel-idle-hint">
              The wheel becomes live when an analysis starts.
            </p>
          </div>

          {/* ── Structured Report Preview ── */}
          <div data-testid="section-structured-report">
            <div className="text-center mb-5 space-y-2">
              <h2 className="font-orbitron text-[13px] sm:text-[15px] tracking-[0.10em] uppercase leading-snug" style={{ color: "rgba(229,233,240,0.88)" }}>
                Every completed analysis is delivered as a structured decision report — not a chat transcript
              </h2>
              <p className="text-[12px] font-mono leading-relaxed max-w-lg mx-auto" style={{ color: "rgba(229,233,240,0.45)" }}>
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
                  style={{ background: "rgba(0,229,255,0.03)", border: "1px solid rgba(0,229,255,0.08)" }}
                  data-testid={`card-output-block-${n}`}
                >
                  <div
                    className="shrink-0 w-6 h-6 rounded flex items-center justify-center text-[11px] font-mono font-bold leading-none mt-0.5"
                    style={{ background: "rgba(0,229,255,0.10)", border: "1px solid rgba(0,229,255,0.20)", color: "rgba(0,229,255,0.90)" }}
                  >
                    {n}
                  </div>
                  <div className="min-w-0">
                    <div className="font-orbitron text-[11px] tracking-[0.08em] uppercase mb-1 leading-tight" style={{ color: "rgba(0,229,255,0.80)" }}>
                      {name}
                    </div>
                    <p className="text-[12px] font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.55)" }}>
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
            style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.12)" }}
            data-testid="section-verification-trust-bar"
          >
            <div className="shrink-0 flex items-center justify-center w-9 h-9 rounded-lg" style={{ background: "rgba(0,229,255,0.08)", border: "1px solid rgba(0,229,255,0.15)" }}>
              <ShieldCheck className="w-5 h-5" style={{ color: "rgba(0,229,255,0.80)" }} />
            </div>
            <div className="flex-1 min-w-0 space-y-1">
              <div className="font-orbitron text-[12px] tracking-[0.12em] uppercase leading-snug" style={{ color: "rgba(0,229,255,0.90)" }}>
                Every analysis produces a tamper-evident RESONANCE verification record
              </div>
              <p className="text-[12px] font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.55)" }}>
                You can verify that an analysis was produced by RESONANCE and has not been silently altered.
              </p>
            </div>
            <Link
              href="/verify"
              data-testid="link-verify-trust-bar"
              className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-mono text-[12px] font-medium tracking-wide transition-all duration-200 whitespace-nowrap"
              style={{
                border: "1px solid rgba(0,229,255,0.25)",
                color: "rgba(0,229,255,0.85)",
                background: "transparent",
              }}
              onMouseOver={e => {
                (e.currentTarget as HTMLAnchorElement).style.background = "rgba(0,229,255,0.08)";
                (e.currentTarget as HTMLAnchorElement).style.borderColor = "rgba(0,229,255,0.40)";
              }}
              onMouseOut={e => {
                (e.currentTarget as HTMLAnchorElement).style.background = "transparent";
                (e.currentTarget as HTMLAnchorElement).style.borderColor = "rgba(0,229,255,0.25)";
              }}
            >
              Verify an analysis →
            </Link>
          </div>

          {/* ── Brand Plaque (secondary) ── */}
          <div className="metal-plate relative shrink-0 text-center rounded px-3 sm:px-4 py-1.5 sm:py-2" data-testid="resonance-header-plaque">
            {([
              { top: "5px", left: "5px" },
              { top: "5px", right: "5px" },
              { bottom: "5px", left: "5px" },
              { bottom: "5px", right: "5px" },
            ] as {top?:string;bottom?:string;left?:string;right?:string}[]).map((pos, i) => (
              <div key={i} className="absolute w-2 h-2 rounded-full flex items-center justify-center"
                style={{
                  ...pos,
                  background: "radial-gradient(circle at 32% 32%, rgba(0,229,255,0.92), rgba(0,229,255,0.88))",
                  border: "1px solid rgba(0,229,255,0.92)",
                  boxShadow: "inset 0 1px 0 rgba(255,255,255,0.10), inset 0 -1px 0 rgba(0,0,0,0.50), 0 0 6px rgba(0,229,255,0.92), 0 1px 4px rgba(0,0,0,0.60)"
                }}>
                <div className="w-0.5 h-0.5 rounded-full" style={{ background: "rgba(0,229,255,0.70)" }} />
              </div>
            ))}
            <div className="text-center px-2 sm:px-4 leading-snug flex flex-col sm:flex-row sm:flex-wrap justify-center items-center gap-y-0.5">
              <span className="inline-flex items-center whitespace-nowrap">
                <span className="text-[7px] leading-none mr-1.5 align-middle" style={{ color: "rgba(0,229,255,0.60)" }}>◆</span>
                <span className="text-[11px] tracking-wider uppercase" style={{ color: "rgba(229,233,240,0.55)" }}>
                  Structured analytical reasoning
                </span>
              </span>
              <span className="inline-block mx-[5px] sm:mx-[8px] text-[7px] align-middle" style={{ color: "rgba(0,229,255,0.60)" }}>◆</span>
              <span className="whitespace-nowrap text-[11px] tracking-wider uppercase" style={{ color: "rgba(229,233,240,0.55)" }}>
                Contradiction, assumption, and evidence-quality checks
              </span>
              <span className="inline-block mx-[5px] sm:mx-[8px] text-[7px] align-middle" style={{ color: "rgba(0,229,255,0.60)" }}>◆</span>
              <span className="whitespace-nowrap text-[11px] tracking-wider uppercase" style={{ color: "rgba(229,233,240,0.55)" }}>
                Verifiable output certification
              </span>
            </div>
          </div>

          {/* ── What is RESONANCE ── */}
          <div className="space-y-3 text-center" data-testid="section-what-is-resonance">
            <h2 className="font-orbitron text-[12px] tracking-[0.18em] uppercase" style={{ color: "rgba(0,229,255,0.90)" }}>What is RESONANCE</h2>
            <p className="text-sm sm:text-base font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.80)" }}>
              RESONANCE doesn't stop at an answer. It tests whether it holds up.
            </p>
            <div className="text-sm font-mono leading-relaxed space-y-1.5 text-left max-w-md mx-auto" style={{ color: "rgba(229,233,240,0.65)" }}>
              <div className="flex items-start gap-2">
                <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(0,229,255,0.80)" }} />
                <span>It breaks the decision into competing outcomes</span>
              </div>
              <div className="flex items-start gap-2">
                <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(0,229,255,0.80)" }} />
                <span>It exposes assumptions you didn't realize you were making</span>
              </div>
              <div className="flex items-start gap-2">
                <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(0,229,255,0.80)" }} />
                <span>It shows what would change the answer before you act</span>
              </div>
            </div>
            <p className="text-sm font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.55)" }}>
              So you're not relying on a conclusion that hasn't been challenged.
            </p>
            <p className="text-sm font-mono leading-relaxed font-medium" style={{ color: "rgba(229,233,240,0.70)" }}>
              It doesn't assume it's right. It checks.
            </p>
          </div>

          {/* ── How It Works ── */}
          <div className="glass-panel rounded-xl overflow-hidden" style={{ border: "1px solid rgba(0,229,255,0.10)" }} data-testid="section-how-it-works">
            <div className="px-4 py-2.5 border-b flex items-center gap-2" style={{ borderColor: "rgba(0,229,255,0.08)", background: "rgba(0,229,255,0.03)" }}>
              <Terminal className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.90)" }} />
              <span className="font-orbitron text-[12px] tracking-[0.12em] uppercase" style={{ color: "rgba(0,229,255,0.92)" }}>How It Works</span>
            </div>
            <div className="px-4 py-3 space-y-2.5">
              <div className="space-y-1.5">
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                  <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>Describe the decision you're working through — or paste any document, question, or situation</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                  <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>Choose a <span style={{ color: "rgba(0,229,255,0.92)" }}>Focus Area</span> for targeted depth, or leave it on Auto</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                  <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>Hit <span style={{ color: "rgba(0,229,255,0.92)" }}>Analyze</span> — results arrive in minutes depending on depth</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                  <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>You'll see where the answer holds up — and where it doesn't — before you commit</span>
                </div>
              </div>
            </div>
          </div>

          {/* ── Three Primary Pillars (replaces nine equal-weight feature cards) ── */}
          <div className="space-y-3" data-testid="section-three-pillars">
            <div className="text-center mb-4 space-y-1">
              <h2 className="font-orbitron text-[12px] tracking-[0.18em] uppercase" style={{ color: "rgba(251,191,36,0.90)" }}>What RESONANCE does</h2>
              <p className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.50)" }}>
                It doesn't stop at the first answer that sounds right. It shows you what would change the answer before you act on it.
              </p>
            </div>

            {/* Pillar 1 — Challenge the question */}
            <details
              className="rounded-xl overflow-hidden group"
              style={{ border: "1px solid rgba(251,191,36,0.12)", background: "rgba(251,191,36,0.03)" }}
              data-testid="pillar-challenge-the-question"
            >
              <summary
                className="px-4 py-3.5 flex items-center justify-between cursor-pointer select-none list-none"
                style={{ color: "rgba(251,191,36,0.90)" }}
              >
                <div className="flex items-center gap-2.5">
                  <Zap className="w-4 h-4 shrink-0" style={{ color: "rgba(251,191,36,0.80)" }} />
                  <span className="font-orbitron text-[13px] tracking-[0.08em]" data-testid="text-pillar-1-title">Challenge the question</span>
                </div>
                <ChevronDown className="w-4 h-4 shrink-0 transition-transform duration-200 group-open:rotate-180" style={{ color: "rgba(251,191,36,0.55)" }} />
              </summary>
              <div className="px-4 pb-4 space-y-2 text-[13px] font-mono leading-relaxed border-t" style={{ borderColor: "rgba(251,191,36,0.08)", color: "rgba(229,233,240,0.65)" }}>
                <div className="pt-3 flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(251,191,36,0.70)" }} />
                  <span data-testid="text-pillar-1-flags">Flags contradictions, hidden assumptions, and missing context while you're still typing — before analysis begins</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(251,191,36,0.70)" }} />
                  <span data-testid="text-pillar-1-hypotheses">For complex decisions, constructs competing hypotheses before selecting or withholding a recommendation</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(251,191,36,0.70)" }} />
                  <span>Surfaces the assumption most likely to distort the decision — not after you've committed, but before</span>
                </div>
              </div>
            </details>

            {/* Pillar 2 — Check the evidence */}
            <details
              className="rounded-xl overflow-hidden group"
              style={{ border: "1px solid rgba(251,191,36,0.12)", background: "rgba(251,191,36,0.03)" }}
              data-testid="pillar-check-the-evidence"
            >
              <summary
                className="px-4 py-3.5 flex items-center justify-between cursor-pointer select-none list-none"
                style={{ color: "rgba(251,191,36,0.90)" }}
              >
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-4 h-4 shrink-0" style={{ color: "rgba(251,191,36,0.80)" }} />
                  <span className="font-orbitron text-[13px] tracking-[0.08em]" data-testid="text-pillar-2-title">Check the evidence</span>
                </div>
                <ChevronDown className="w-4 h-4 shrink-0 transition-transform duration-200 group-open:rotate-180" style={{ color: "rgba(251,191,36,0.55)" }} />
              </summary>
              <div className="px-4 pb-4 space-y-2 text-[13px] font-mono leading-relaxed border-t" style={{ borderColor: "rgba(251,191,36,0.08)", color: "rgba(229,233,240,0.65)" }}>
                <div className="pt-3 flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(251,191,36,0.70)" }} />
                  <span data-testid="text-pillar-2-retrieval">When a question depends on current external evidence, RESONANCE may retrieve current web or academic sources as part of the analysis — conditional on the question, route, and configuration</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(251,191,36,0.70)" }} />
                  <span>Selected high-impact claims are checked against external sources; contradictions trigger repair, downgrade, or withhold</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(251,191,36,0.70)" }} />
                  <span>Conflicting signals are surfaced and flagged — not smoothed over</span>
                </div>
              </div>
            </details>

            {/* Pillar 3 — Show what could break the answer */}
            <details
              className="rounded-xl overflow-hidden group"
              style={{ border: "1px solid rgba(251,191,36,0.12)", background: "rgba(251,191,36,0.03)" }}
              data-testid="pillar-show-what-could-break"
            >
              <summary
                className="px-4 py-3.5 flex items-center justify-between cursor-pointer select-none list-none"
                style={{ color: "rgba(251,191,36,0.90)" }}
              >
                <div className="flex items-center gap-2.5">
                  <Terminal className="w-4 h-4 shrink-0" style={{ color: "rgba(251,191,36,0.80)" }} />
                  <span className="font-orbitron text-[13px] tracking-[0.08em]" data-testid="text-pillar-3-title">Show what could break the answer</span>
                </div>
                <ChevronDown className="w-4 h-4 shrink-0 transition-transform duration-200 group-open:rotate-180" style={{ color: "rgba(251,191,36,0.55)" }} />
              </summary>
              <div className="px-4 pb-4 space-y-2 text-[13px] font-mono leading-relaxed border-t" style={{ borderColor: "rgba(251,191,36,0.08)", color: "rgba(229,233,240,0.65)" }}>
                <div className="pt-3 flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(251,191,36,0.70)" }} />
                  <span data-testid="text-pillar-3-posture">Explicit confidence posture — the result labels what it can support and what remains uncertain</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(251,191,36,0.70)" }} />
                  <span>Assumptions, unknowns, and failure points are documented in the output — not buried</span>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-1.5 h-1.5 rounded-full mt-2 shrink-0" style={{ background: "rgba(251,191,36,0.70)" }} />
                  <span data-testid="text-pillar-3-withhold">When the signal is insufficient to reach a defensible conclusion, the system withholds rather than guesses</span>
                </div>
              </div>
            </details>
          </div>

          {/* ── Technical Trust Section ── */}
          <div className="glass-panel rounded-xl overflow-hidden" style={{ border: "1px solid rgba(0,229,255,0.10)" }} data-testid="section-technical-trust">
            <div className="px-4 py-2.5 border-b flex items-center gap-2" style={{ borderColor: "rgba(0,229,255,0.08)", background: "rgba(0,229,255,0.03)" }}>
              <ShieldCheck className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.90)" }} />
              <span className="font-orbitron text-[12px] tracking-[0.12em] uppercase" style={{ color: "rgba(0,229,255,0.92)" }}>Trust &amp; Verification</span>
            </div>
            <div className="px-4 py-3 space-y-2.5">
              <div className="flex items-start gap-2">
                <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>
                  Each completed analysis produces a <span style={{ color: "rgba(0,229,255,0.85)" }}>tamper-evident RESONANCE verification record</span> — you can verify that an output has not been altered after it was issued
                </span>
              </div>
              <div className="flex items-start gap-2">
                <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>
                  Contradiction, assumption, and evidence-quality checks run before the result is released
                </span>
              </div>
              <div className="flex items-start gap-2">
                <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>
                  For eligible member accounts, prior validated runs can inform risk checks and confidence calibration. Current evidence always takes precedence.
                </span>
              </div>
              <div className="flex items-start gap-2">
                <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>
                  Your decisions are not sold or shared. Submitted content is stored for your account and sent only to service providers needed to run the analysis
                </span>
              </div>
            </div>
          </div>

          {/* ── Credibility Block ── */}
          <div className="glass-panel rounded-xl overflow-hidden" style={{ border: "1px solid rgba(0,229,255,0.10)" }} data-testid="section-credibility-block">
            <div className="px-4 py-2.5 border-b flex items-center gap-2" style={{ borderColor: "rgba(0,229,255,0.08)", background: "rgba(0,229,255,0.03)" }}>
              <ShieldCheck className="w-3.5 h-3.5" style={{ color: "rgba(0,229,255,0.90)" }} />
              <span className="font-orbitron text-[12px] tracking-[0.12em] uppercase" style={{ color: "rgba(0,229,255,0.92)" }}>Before you commit, see:</span>
            </div>
            <div className="px-4 py-3 space-y-2">
              <div className="flex items-start gap-2">
                <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>what actually matters</span>
              </div>
              <div className="flex items-start gap-2">
                <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>what you're missing</span>
              </div>
              <div className="flex items-start gap-2">
                <div className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0" style={{ background: "rgba(0,229,255,0.92)" }} />
                <span className="text-[13px] font-mono" style={{ color: "rgba(229,233,240,0.72)" }}>what would change the answer</span>
              </div>
            </div>
          </div>

          {/* ── CTA Button ── */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2 pb-4">
            <Button
              onClick={onGoToExecution}
              data-testid="button-begin-execution"
              className="font-orbitron tracking-[0.2em] text-[12px] sm:text-[12px] px-7 sm:px-10 font-bold h-10 sm:h-11 transition-all duration-200 hover:scale-[1.03]"
              style={{
                background: "linear-gradient(135deg, #00e5ff 0%, #e5c070 50%, #00e5ff 100%)",
                color: "#0b0f14",
                boxShadow: "0 0 28px rgba(0,229,255,0.88), 0 0 56px rgba(0,229,255,0.12), inset 0 1px 0 rgba(255,255,255,0.20)",
                border: "1px solid rgba(102,240,255,0.50)",
              }}>
              <Zap className="w-4 h-4 mr-2" />CHECK YOUR THINKING
            </Button>
            <ExamplePreviewButton testId="button-view-example-bottom" />
          </div>

          {/* ── Identity Line ── */}
          <div className="text-center py-2" data-testid="section-identity-line">
            <p className="text-[12px] font-mono" style={{ color: "rgba(229,233,240,0.45)" }}>
              Used by people making decisions they have to stand behind.
            </p>
          </div>

          {/* ── Typical Runtime Stats ── */}
          {(focusedDisplay || fullProtocolDisplay) && (
            <div className="rounded flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 px-3 sm:px-4 py-2" data-testid="section-runtime-stats"
                style={{ border: "1px solid rgba(0,229,255,0.10)", background: "rgba(0,229,255,0.03)" }}>
              <span className="font-mono text-[11px] tracking-[0.14em] uppercase shrink-0" style={{ color: "rgba(0,229,255,0.70)" }}>Typical runtime</span>
              {focusedDisplay && (
                <span className="font-mono text-[12px]" style={{ color: "rgba(229,233,240,0.65)" }} data-testid="stat-focused-runtime">
                  Focused: <span style={{ color: "rgba(0,229,255,0.85)" }}>{focusedDisplay.p50}–{focusedDisplay.p90} min</span>
                  <span className="text-[10px] ml-1" style={{ color: "rgba(229,233,240,0.35)" }}>n={focusedDisplay.sampleCount}</span>
                </span>
              )}
              {fullProtocolDisplay && (
                <span className="font-mono text-[12px]" style={{ color: "rgba(229,233,240,0.65)" }} data-testid="stat-full-protocol-runtime">
                  Full protocol: <span style={{ color: "rgba(0,229,255,0.85)" }}>{fullProtocolDisplay.p50}–{fullProtocolDisplay.p90} min</span>
                  <span className="text-[10px] ml-1" style={{ color: "rgba(229,233,240,0.35)" }}>n={fullProtocolDisplay.sampleCount}</span>
                </span>
              )}
            </div>
          )}

          {/* ── Analysis Modes ── */}
          <div className="rounded flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 px-3 sm:px-4 py-1.5 sm:py-2" data-testid="analysis-categories-overview"
              style={{ border: "1px solid rgba(0,229,255,0.10)", background: "rgba(0,229,255,0.03)" }}>
              <span className="font-mono text-[12px] tracking-[0.18em] uppercase shrink-0 hidden sm:inline"
                style={{ color: "rgba(0,229,255,0.92)" }}>MODES</span>
              {[
                { label: "Psychology", depth: "Focused", time: `${tierTimes.psych.min}–${tierTimes.psych.max}m`, color: "rgba(74,222,128,0.7)", tip: "Core interpretation, emotional depth, and personal insight" },
                { label: "Creative", depth: "Expanded", time: `${tierTimes.creative.min}–${tierTimes.creative.max}m`, color: "rgba(251,191,36,0.8)", tip: "Creative analysis with voice, identity, and artistic depth" },
                { label: "Full", depth: "Comprehensive", time: `${tierTimes.full.min}–${tierTimes.full.max}m`, color: "rgba(0,229,255,0.9)", tip: "Maximum depth: the most comprehensive analysis available" },
              ].map((tier, i) => (
                <Popover key={tier.label}>
                  <PopoverTrigger asChild>
                    <button type="button" className="inline-flex items-center gap-1.5 font-mono text-[12px] cursor-help">
                      {i > 0 && <span className="text-[12px] mr-0.5 hidden sm:inline" style={{ color: "rgba(0,229,255,0.38)" }}>●</span>}
                      <span className="text-white/65">{tier.label}</span>
                      <span className="font-bold text-[12px]" style={{ color: tier.color }}>{tier.time}</span>
                    </button>
                  </PopoverTrigger>
                  <PopoverContent side="bottom" className="font-mono text-[12px] max-w-[220px] px-3 py-2 border-amber-500/20 bg-[#0b1018] text-amber-200/70">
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
