import { useLocation } from "wouter";
import { BarChart3, ArrowRight } from "lucide-react";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { LegalFooterLinks } from "@/components/legal-footer";

export default function BenchmarksPage() {
  const [, setLocation] = useLocation();

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ background: "linear-gradient(180deg, #06080c 0%, #0a0e14 40%, #0d1117 100%)" }}
      data-testid="page-benchmarks"
    >
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-16">
        <div className="max-w-lg w-full text-center space-y-8">

          <div className="flex justify-center">
            <div
              className="w-14 h-14 rounded-xl flex items-center justify-center"
              style={{
                background: "rgba(0,229,255,0.06)",
                border: "1px solid rgba(0,229,255,0.18)",
                boxShadow: "0 0 28px rgba(0,229,255,0.06)",
              }}
            >
              <BarChart3 className="w-6 h-6" style={{ color: "rgba(0,229,255,0.70)" }} />
            </div>
          </div>

          <div className="space-y-1">
            <div className="font-orbitron text-[11px] tracking-[0.3em] uppercase mb-4" style={{ color: "rgba(0,229,255,0.50)" }}>
              RESONANCE
            </div>
            <h1
              className="font-orbitron text-xl sm:text-2xl tracking-[0.08em] leading-snug"
              style={{ color: "rgba(229,233,240,0.92)" }}
              data-testid="text-benchmarks-heading"
            >
              Benchmark evidence cases are being reviewed
            </h1>
          </div>

          <p className="text-sm font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.55)" }} data-testid="text-benchmarks-description">
            This section will show documented comparisons between standard AI first-pass output and RESONANCE output on real prompts — including failure cases, hardlock triggers, and structured answer quality.
          </p>

          <button
            onClick={() => setLocation("/")}
            data-testid="link-analyze-from-benchmarks"
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg font-mono text-[13px] font-semibold tracking-wide transition-all duration-200 hover:scale-[1.02]"
            style={{
              background: "rgba(0,229,255,0.08)",
              border: "1px solid rgba(0,229,255,0.25)",
              color: "rgba(0,229,255,0.90)",
              boxShadow: "0 0 16px rgba(0,229,255,0.06)",
            }}
            onMouseEnter={e => {
              (e.currentTarget as HTMLButtonElement).style.background = "rgba(0,229,255,0.13)";
              (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(0,229,255,0.40)";
            }}
            onMouseLeave={e => {
              (e.currentTarget as HTMLButtonElement).style.background = "rgba(0,229,255,0.08)";
              (e.currentTarget as HTMLButtonElement).style.borderColor = "rgba(0,229,255,0.25)";
            }}
          >
            Analyze with RESONANCE
            <ArrowRight className="w-3.5 h-3.5" />
          </button>

        </div>
      </div>

      <div className="px-4 pb-6">
        <LegalFooterLinks />
        <PatentNoticeFooter />
      </div>
    </div>
  );
}
