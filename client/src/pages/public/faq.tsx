import { useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, ChevronDown } from "lucide-react";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { LegalFooterLinks } from "@/components/legal-footer";
import {
  CERTIFIED_DEFINITION,
  ADVISORY_DEFINITION,
  WITHHELD_DEFINITION,
} from "@/lib/copy-constants";

interface FAQItem {
  q: string;
  a: string | string[];
}

interface FAQSection {
  id: string;
  title: string;
  items: FAQItem[];
}

const FAQ_SECTIONS: FAQSection[] = [
  {
    id: "what-it-is",
    title: "Understanding Resonance",
    items: [
      {
        q: "What is Resonance?",
        a: "Most AI tries to be agreeable — it generates the most plausible-sounding answer and delivers it. Resonance does something different: it checks whether an answer actually holds up before releasing it, then tells you what survives the review. The result is labeled based on how well it stood up — not on how confident the AI sounds.",
      },
      {
        q: "Why not just use ChatGPT, Claude, or Gemini?",
        a: [
          "Those are good tools. Resonance is not a replacement for them — it's a different kind of tool for a different purpose.",
          "Standard AI generates an answer and stops. It has no internal check for whether that answer is well-supported, contradicts something else it said, or contains unsupported conclusions. For everyday use, that's often fine.",
          "Resonance takes the answer, runs it through an ordered series of analytical steps — looking for weak reasoning, unsupported claims, and contradictions — and then labels the result based on what survives. When the evidence isn't strong enough, it says so instead of inventing confidence it doesn't have.",
          "If you want a fast general answer, standard AI is the right tool. If you want to know how well an answer holds up under scrutiny, that's what Resonance is for.",
        ],
      },
      {
        q: "Why does Resonance sound more direct than other AI?",
        a: [
          "Because it's designed to take a position when the evidence supports one — not to hedge by default.",
          "When Resonance gives you a direct answer, it means: this is the strongest analytical position the system reached under its review process. It does not mean the answer is guaranteed to be correct, complete, or professionally verified. A direct answer is a position, not a promise.",
          "The outcome label (Certified, Advisory, or Withheld) tells you how well that position held up — giving you the information you need to decide how much weight to put on it.",
        ],
      },
      {
        q: "What do Certified, Advisory, and Withheld mean?",
        a: [
          `Certified — ${CERTIFIED_DEFINITION}`,
          `Advisory — ${ADVISORY_DEFINITION}`,
          `Withheld — ${WITHHELD_DEFINITION}`,
        ],
      },
      {
        q: "What does Resonance NOT do?",
        a: [
          "Does not guarantee facts. A Certified output means the system's internal checks passed — not that every claim in the output has been independently verified.",
          "Does not predict the future. Forward-looking statements are analytical assessments, not forecasts.",
          "Does not replace professionals. No output from this system substitutes for legal, medical, financial, therapeutic, or other licensed professional counsel.",
          "Does not make decisions for you. Resonance presents the strongest supportable position. What you do with that is entirely your responsibility.",
          "Does not know things outside its evidence. It works with what's in the input and what the underlying AI models know — no real-time data access.",
          "Does not use a superior AI model. The comparison panel shows the same underlying AI provider used directly on one side and with Resonance's review process on the other. The difference is process, not model quality.",
        ],
      },
    ],
  },
  {
    id: "how-it-works",
    title: "How the Analysis Works",
    items: [
      {
        q: "What actually happens when I submit something?",
        a: "The system works through an ordered set of analytical steps. Each step examines a different dimension of the reasoning — looking at structure, consistency, evidence support, and contradictions. Each step must pass before the next begins. At the end, the output is assembled and labeled with an outcome state based on what survived.",
      },
      {
        q: "Does the system ever skip steps?",
        a: "Steps designed for a specific content type are skipped when they are not relevant — for example, a step built for regulatory content would not run on a creative question. Required analytical steps are never skipped. Optional steps may be bypassed based on content type.",
      },
      {
        q: "What happens when the system finds weak reasoning?",
        a: "It does not pass weak reasoning forward and build on it. If a step produces output that does not meet the required standard, the system either flags it (which can result in an Advisory outcome) or stops the run entirely (which results in a Withheld or Hardlocked outcome). The goal is to surface the limitation rather than bury it in confident-sounding language.",
      },
      {
        q: "What is the Standard AI side of the comparison panel?",
        a: "The Standard AI side shows a direct, unvalidated single-pass call to the same underlying AI provider — no review, no post-processing. It responds immediately. The Resonance side shows the result of running that same question through the analytical process. The difference is process behavior only, not model quality or capability.",
      },
    ],
  },
  {
    id: "outcome-states",
    title: "Outcome States and What They Mean",
    items: [
      {
        q: "What does it mean when a result is Certified?",
        a: `${CERTIFIED_DEFINITION} It means the system's internal review found no disqualifying issues — not that the answer is a guaranteed fact. You should still apply your own judgment and verify facts independently before acting on any output.`,
      },
      {
        q: "What does it mean when a result is Advisory?",
        a: `${ADVISORY_DEFINITION} Advisory is not a failure — it's an honest label. The system found useful analytical direction but not enough support to label the result Certified. An Advisory output is still a meaningful result; it tells you where additional scrutiny is warranted.`,
      },
      {
        q: "What does Withheld mean — did the AI refuse?",
        a: "Withheld means the system determined it could not produce a responsible answer given the input and the evidence. It is a governed outcome, not a refusal. A system that produces a confident-sounding answer even when it cannot support one is more dangerous than a system that declines. Withheld states tell you clearly that this question, with this evidence, did not meet the threshold — which is useful information in itself.",
      },
      {
        q: "What is a Hardlock?",
        a: "A Hardlock occurs when a foundational analytical step produces output that cannot be validated. Rather than continuing to build on a failed foundation, the system stops the run and records the outcome. You'll see a clear explanation of why the run didn't complete, without any internal system details exposed.",
      },
    ],
  },
  {
    id: "certificates",
    title: "Certificates and Verification",
    items: [
      {
        q: "What is a decision certificate?",
        a: "A structured record produced at the end of each analysis. It captures the outcome state, a summary of the reasoning, and a cryptographic identifier that confirms the output has not been altered since it was issued. Certificates are designed to be retained as a record of the analytical process.",
      },
      {
        q: "What does 'Reproduce Execution' mean?",
        a: "A feature that lets you re-run the same analysis against the same input and verify that the result is consistent with the recorded certificate. It supports the claim that Resonance outputs are not one-time artifacts — they can be checked.",
      },
      {
        q: "Can certificates be used as audit evidence?",
        a: "Certificates are designed to be retained and referenced as structured records of AI-assisted analysis. Whether a certificate constitutes legally admissible evidence in a specific context depends on the jurisdiction and applicable rules — Resonance does not make legal admissibility claims.",
      },
    ],
  },
  {
    id: "limitations",
    title: "Limitations and Responsible Use",
    items: [
      {
        q: "Does Resonance track whether its outputs were correct?",
        a: "Yes. The platform includes a feedback mechanism that lets users report whether an analysis outcome proved to be accurate or inaccurate over time. These reports are aggregated and used to assess system performance across content types.",
      },
      {
        q: "Can I rely on a Certified output for a legal or financial decision?",
        a: "No. Certified is a process label, not a professional certification. It means the system's internal checks passed — not that the output has been reviewed by a lawyer, financial adviser, or other licensed professional. Always consult qualified professionals for decisions in those areas.",
      },
      {
        q: "Is the system designed to support AI governance and compliance requirements?",
        a: "Resonance is designed to support the documentation, traceability, and human oversight requirements that characterize responsible AI use. It produces auditable records of AI-assisted analysis and maintains a clear outcome-labeling system. Whether a specific deployment satisfies regulatory requirements in a given jurisdiction is a legal determination that requires qualified legal advice.",
      },
    ],
  },
  {
    id: "integration-api",
    title: "Integration and API",
    items: [
      {
        q: "Does Resonance have an API?",
        a: "Yes. Resonance offers a REST API for organizations that want to integrate the analytical process into their own workflows or decision-support tools. API access is available on qualifying subscription plans. Contact us through the platform for details.",
      },
      {
        q: "What does getting started require?",
        a: "An access code, an active subscription plan, and agreement to the Terms of Use. No model fine-tuning, prompt engineering, or infrastructure setup is required. The system handles all analytical processing internally.",
      },
      {
        q: "What is covered by patent filings?",
        a: "Multiple components of Resonance are covered by pending patent applications, including U.S. Patent Application No. 19/675,458 (nonprovisional, filed May 2026), which claims priority to Provisional Application No. 63/804,085 (filed May 2025). The specific claims are a matter of public record upon publication.",
      },
    ],
  },
];

function FAQItemBlock({ item, idx }: { item: FAQItem; idx: number }) {
  const [open, setOpen] = useState(false);
  const answers = Array.isArray(item.a) ? item.a : [item.a];

  return (
    <div
      className="border-b last:border-b-0"
      style={{ borderColor: "rgba(255,255,255,0.05)" }}
      data-testid={`faq-item-${idx}`}
    >
      <button
        onClick={() => setOpen(v => !v)}
        className="w-full text-left py-3.5 flex items-start justify-between gap-3 group"
        data-testid={`faq-toggle-${idx}`}
        aria-expanded={open}
      >
        <span
          className="text-sm font-mono font-semibold leading-snug group-hover:opacity-100 transition-opacity"
          style={{ color: open ? "rgba(0,229,255,0.88)" : "rgba(229,233,240,0.82)" }}
        >
          {item.q}
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 mt-0.5 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
          style={{ color: "rgba(0,229,255,0.50)" }}
        />
      </button>
      {open && (
        <div className="pb-4 space-y-2.5">
          {answers.map((para, i) => (
            <p key={i} className="text-sm font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.60)" }}>
              {para}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

export default function FAQPage() {
  const [, setLocation] = useLocation();
  return (
    <div
      className="min-h-screen"
      style={{ background: "linear-gradient(180deg, #06080c 0%, #0a0e14 40%, #0d1117 100%)" }}
      data-testid="page-faq"
    >
      <div className="max-w-3xl mx-auto px-4 py-12">
        <button
          onClick={() => setLocation("/")}
          className="flex items-center gap-1.5 text-[11px] font-mono text-white/40 hover:text-white/65 transition-colors mb-8"
          data-testid="button-back-home-faq"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Home
        </button>

        <h1
          className="text-3xl font-mono font-bold mb-2"
          style={{ color: "rgba(0,229,255,0.9)" }}
          data-testid="text-faq-title"
        >
          Frequently Asked Questions
        </h1>
        <p className="text-sm font-mono leading-relaxed mb-10" style={{ color: "rgba(229,233,240,0.50)" }}>
          Resonance checks an answer before releasing it and tells you what survives the analysis.
        </p>

        <div className="space-y-10">
          {FAQ_SECTIONS.map((section) => (
            <section key={section.id} data-testid={`faq-section-${section.id}`}>
              <h2
                className="text-[13px] font-mono font-bold uppercase tracking-widest mb-4 pb-2"
                style={{ color: "rgba(0,229,255,0.65)", borderBottom: "1px solid rgba(0,229,255,0.10)" }}
                data-testid={`faq-section-title-${section.id}`}
              >
                {section.title}
              </h2>
              <div>
                {section.items.map((item, idx) => (
                  <FAQItemBlock key={idx} item={item} idx={idx} />
                ))}
              </div>
            </section>
          ))}
        </div>

        <div
          className="mt-12 rounded-xl p-5"
          style={{ background: "rgba(0,229,255,0.03)", border: "1px solid rgba(0,229,255,0.10)" }}
          data-testid="faq-cta"
        >
          <p className="text-sm font-mono font-semibold mb-1" style={{ color: "rgba(0,229,255,0.80)" }}>
            Have a question not answered here?
          </p>
          <p className="text-[12px] font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.50)" }}>
            Contact us through the platform or request API access for enterprise inquiries. For legal or compliance questions, consult qualified professional counsel.
          </p>
        </div>

        <LegalFooterLinks />
        <PatentNoticeFooter />
      </div>
    </div>
  );
}
