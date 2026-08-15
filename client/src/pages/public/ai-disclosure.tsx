import { useLocation, Link } from "wouter";
import { ArrowLeft } from "lucide-react";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { LegalFooterLinks } from "@/components/legal-footer";
import {
  CERTIFIED_DEFINITION,
  ADVISORY_DEFINITION,
  WITHHELD_DEFINITION,
} from "@/lib/copy-constants";

export default function AIDisclosurePage() {
  const [, setLocation] = useLocation();

  return (
    <div
      className="min-h-screen"
      style={{ background: "linear-gradient(180deg, #06080c 0%, #0a0e14 40%, #0d1117 100%)" }}
      data-testid="page-ai-disclosure"
    >
      <div className="max-w-3xl mx-auto px-4 py-12">
        <button
          onClick={() => setLocation("/")}
          className="flex items-center gap-1.5 text-xs text-white/40 hover:text-muted-foreground transition-colors mb-8"
          data-testid="button-back-home"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Home
        </button>

        <h1
          className="text-3xl font-semibold mb-2"
          style={{ color: "rgba(45,212,216,0.9)" }}
          data-testid="text-ai-disclosure-title"
        >
          AI & Data Disclosure
        </h1>
        <p className="text-sm text-white/40 mb-10">
          Last updated: June 2026
        </p>

        <div className="space-y-8 text-sm text-muted-foreground leading-relaxed">
          <section>
            <p>
              RESONANCE is an analytical system built on top of AI language models that reasons through, executes, and verifies its own analysis before delivering a result. This disclosure explains how the system works, what it can and cannot do, and your responsibilities when using it.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-not-professional">1. Not Professional Advice</h2>
            <p className="mb-3">
              RESONANCE outputs do not constitute and should not be relied upon as:
            </p>
            <ul className="list-disc list-inside space-y-1.5 text-muted-foreground ml-2">
              <li>Legal advice or legal analysis</li>
              <li>Medical or health advice</li>
              <li>Financial or investment advice</li>
              <li>Therapeutic, psychological, or psychiatric care</li>
              <li>Career guidance from a qualified professional</li>
              <li>Relationship or personal counseling</li>
              <li>Any other form of licensed professional advice</li>
            </ul>
            <p className="mt-3">
              Always consult qualified, licensed professionals for decisions in these areas. For personal, relationship, and career questions in particular: Resonance can offer an analytical perspective, but it does not know your full circumstances, and the responsibility for any decision remains entirely yours.
            </p>
            <p className="mt-3 text-amber-400/70">
              If you are experiencing distress or have concerns about your mental health, please reach out to a qualified mental health professional. This system is not a substitute for professional care.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-direct-language">2. Why Our Outputs Sound More Direct Than Other AI</h2>
            <p className="mb-3">
              Most AI tools hedge their answers because they have no mechanism for checking whether an answer holds up. Resonance is different in one specific way: it analyzes an answer before releasing it and labels the result based on what survives that review.
            </p>
            <p className="mb-3">
              When Resonance gives you a direct answer, it means: <span className="text-foreground/80">this is the strongest analytical position the system reached under its review process.</span> It does not mean:
            </p>
            <ul className="list-disc list-inside space-y-1.5 text-muted-foreground ml-2">
              <li>Every fact in the answer is guaranteed correct</li>
              <li>The answer has been reviewed by a human expert</li>
              <li>The answer is certain, complete, or free of error</li>
              <li>You should act on it without applying your own judgment</li>
            </ul>
            <p className="mt-3">
              A direct answer is a position, not a guarantee. The label on the output (Certified, Advisory, or Withheld) tells you how well that position held up under the system's review — not whether every underlying fact is true.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-outcome-labels">3. What the Outcome Labels Mean</h2>
            <p className="mb-3">
              Every completed analysis is labeled with one of three outcome states. These are process labels — they describe what happened inside the system's review, not whether every underlying fact in the output has been independently verified.
            </p>
            <ul className="list-disc list-inside space-y-2.5 text-muted-foreground ml-2">
              <li>
                <span className="text-foreground/70 font-bold">Certified</span> — {CERTIFIED_DEFINITION}
              </li>
              <li>
                <span className="text-foreground/70 font-bold">Advisory</span> — {ADVISORY_DEFINITION}
              </li>
              <li>
                <span className="text-foreground/70 font-bold">Withheld</span> — {WITHHELD_DEFINITION}
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-what-resonance-does-not">4. What Resonance Does NOT Do</h2>
            <ul className="list-disc list-inside space-y-1.5 text-muted-foreground ml-2">
              <li><span className="text-foreground/70">Does not guarantee facts.</span> A Certified output means the system's internal checks passed — not that every claim in the output is correct.</li>
              <li><span className="text-foreground/70">Does not predict the future.</span> Any forward-looking statement in an output is an analytical assessment, not a forecast.</li>
              <li><span className="text-foreground/70">Does not replace professionals.</span> No output from this system substitutes for legal, medical, financial, therapeutic, or other licensed professional counsel.</li>
              <li><span className="text-foreground/70">Does not make decisions for you.</span> Resonance presents the strongest position it can support. What you do with that position is entirely your responsibility.</li>
              <li><span className="text-foreground/70">Does not have unconditional access to real-time information.</span> When a question depends on current external evidence, RESONANCE may retrieve current web or academic sources as part of the analysis. This is conditional on the question, route, configuration, and provider availability. Outside of retrieval-eligible routes, the system works only with what is in the input and what the underlying AI models were trained on.</li>
              <li><span className="text-foreground/70">Does not guarantee uniqueness.</span> Similar inputs may produce similar outputs for different users.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-ai-generated">5. AI-Generated Outputs</h2>
            <p className="mb-3">
              All analytical outputs produced by RESONANCE are AI-generated. This means:
            </p>
            <ul className="list-disc list-inside space-y-1.5 text-muted-foreground ml-2">
              <li>Outputs reflect AI processing, not human expert judgment.</li>
              <li>While the system applies multiple analytical steps and review checks, outputs may contain inaccuracies, omissions, or errors.</li>
              <li>The system does not claim human-level cognition, consciousness, or guaranteed accuracy.</li>
              <li>Outputs should be treated as analytical tools to inform your thinking — not as authoritative conclusions.</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-structured-process">6. How the Review Process Works</h2>
            <p className="mb-3">
              Resonance checks an answer before releasing it. The system works through an ordered series of analytical steps — examining reasoning, looking for unsupported conclusions and contradictions, and labeling the result based on what survives. This is the process difference between Resonance and a standard AI tool.
            </p>
            <p>
              The structured nature of the process does not guarantee completeness or correctness. Complex, ambiguous, or novel content may challenge the system in ways that produce incomplete or unexpected results.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-user-responsibility">7. User Responsibility</h2>
            <p className="mb-3">
              You are solely responsible for:
            </p>
            <ul className="list-disc list-inside space-y-1.5 text-muted-foreground ml-2">
              <li>How you interpret the outputs provided by the system</li>
              <li>Any decisions or actions you take based on those outputs</li>
              <li>Verifying facts independently before relying on them</li>
              <li>Understanding that AI-generated content has inherent limitations and is never a complete substitute for professional or personal judgment</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-data-handling">8. How Your Data Is Handled</h2>
            <p className="mb-3">
              In the interest of transparency:
            </p>
            <ul className="list-disc list-inside space-y-1.5 text-muted-foreground ml-2">
              <li>Your submitted content is stored and processed to deliver your analysis results.</li>
              <li>Your content is never sold to third parties.</li>
              <li>Your content is not shared with other users or third parties, except as required for processing (e.g., AI model providers) or legal compliance.</li>
              <li>Interaction patterns, performance data, and aggregated usage signals may be used to improve system functionality, routing, and behavior.</li>
              <li>Your specific inputs and individual results are private to your account.</li>
            </ul>
            <p className="mt-3">
              For full details, see our <Link href="/privacy" className="underline" style={{ color: "rgba(45,212,216,0.85)" }} data-testid="link-privacy-from-disclosure">Privacy Policy</Link>.
            </p>
          </section>

          <section>
            <h2 className="text-lg font-bold text-foreground/80 mb-3" data-testid="text-section-verification">9. Verification & Traceability</h2>
            <p>
              Resonance attaches a structured record to each completed analysis, including a run identifier and a cryptographic reference that supports verification. These records allow you to review the analytical path behind a result and confirm that an output has not been altered after it was issued. Traceability does not guarantee that the conclusions are correct — it means the system's reasoning is documented and reviewable.
            </p>
          </section>
        </div>

        <div className="mt-12 pt-6 border-t border-white/10">
          <p className="text-xs text-white/40 text-center">
            See also: <Link href="/terms" className="underline" style={{ color: "rgba(45,212,216,0.65)" }} data-testid="link-terms-from-disclosure">Terms of Use</Link> · <Link href="/privacy" className="underline" style={{ color: "rgba(45,212,216,0.65)" }} data-testid="link-privacy-from-disclosure-2">Privacy Policy</Link>
          </p>
        </div>

        <LegalFooterLinks />
        <PatentNoticeFooter />
      </div>
    </div>
  );
}
