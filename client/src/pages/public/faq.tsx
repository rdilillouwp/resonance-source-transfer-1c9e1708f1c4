import { useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, ChevronDown, ArrowRight } from "lucide-react";
import { PatentNoticeFooter } from "@/components/patent-notice";
import { LegalFooterLinks } from "@/components/legal-footer";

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
    title: "What RESONANCE Actually Is",
    items: [
      {
        q: "What is RESONANCE?",
        a: "RESONANCE is a structured reasoning governance system that operates on top of standard AI language models. It does not generate text on its own — it enforces a multi-step analytical process over any AI-generated content before that content is delivered, certified, or withheld. Think of it as a quality-control and accountability layer that sits between an AI model and a final output.",
      },
      {
        q: "Is this a chatbot or a chatbot wrapper?",
        a: "No. RESONANCE is not a chatbot and is not designed to have conversations. It is a post-model enforcement system: a structured layer that takes a prompt or document, routes it through an ordered series of analytical checks, applies governance rules, and produces a structured output with an attached certification state. The difference is architectural, not cosmetic.",
      },
      {
        q: "What problem does it solve?",
        a: [
          "Standard AI tools produce single-pass outputs with no internal verification, no evidence grading, and no way to audit how a conclusion was reached. For low-stakes uses, this is acceptable.",
          "For high-stakes decisions — legal analysis, financial reasoning, compliance review, medical interpretation, or any context where a wrong answer has real consequences — single-pass AI output is operationally risky. There is no internal check, no record of reasoning, and no mechanism to withhold output when evidence is insufficient.",
          "RESONANCE is designed to address that gap. It forces structured reasoning, grades its own evidence, enforces governing constraints, and issues typed output states (certified, advisory, or withheld) rather than producing unchecked text.",
        ],
      },
      {
        q: "Who is it built for?",
        a: "RESONANCE is designed for organizations and professionals who use AI output in contexts where accuracy, accountability, and traceability matter: legal practitioners, compliance teams, financial analysts, research organizations, and enterprises building trust-critical workflows. It is not built for casual or conversational AI use cases.",
      },
      {
        q: "What is RESONANCE not?",
        a: "RESONANCE is not a search engine, a legal advice platform, a financial advisory service, a fact-checker, or a replacement for qualified professional judgment. It is a structured reasoning and output governance tool. Its outputs support informed decision-making — they do not replace it.",
      },
    ],
  },
  {
    id: "reasoning-pipeline",
    title: "Structured Reasoning Pipeline",
    items: [
      {
        q: "How does RESONANCE force structured reasoning?",
        a: "Before producing any output, RESONANCE routes the input through an ordered sequence of analytical steps. Each step must complete and pass an internal check before the next step begins. No step can be skipped or reordered. The system does not allow a final answer to be assembled until all required analytical steps have been executed and validated in sequence.",
      },
      {
        q: "Why is single-pass AI output insufficient for high-stakes use?",
        a: [
          "Single-pass AI models take a prompt and produce an answer in one step, with no internal verification loop. The model has no mechanism to check whether its own reasoning is consistent, whether its evidence is sufficient, or whether its conclusion contradicts something it said earlier.",
          "RESONANCE enforces a process where each phase of reasoning is checked before it is used to build the next phase. This means errors, contradictions, or unsupported claims are more likely to be caught before output is issued — rather than after.",
        ],
      },
      {
        q: "What does 'multi-phase' mean in plain terms?",
        a: "It means the analysis does not happen in a single step. The system works through a defined sequence of analytical tasks — reading the input, examining its structure, applying relevant constraints, scoring the evidence, checking for internal consistency, and then synthesizing a final output. Each task is discrete, ordered, and subject to validation before the next one begins.",
      },
      {
        q: "Does the system ever skip steps?",
        a: "The system is designed to skip analytical steps only when they are not relevant to the content type being analyzed — for example, a step designed for regulatory content would not be applied to a creative brief. Required enforcement steps are never skipped. Optional enhancement steps may be bypassed based on content classification, but this is governed by the system's routing logic, not by user instruction.",
      },
    ],
  },
  {
    id: "constraint-engine",
    title: "Constraint Engine",
    items: [
      {
        q: "What is a constraint engine in the context of RESONANCE?",
        a: "A constraint engine is the component responsible for selecting and enforcing the single most relevant governing rule for a given analysis. Rather than applying all possible rules at once — which can produce contradictory or diluted outputs — the system identifies which constraint should dominate for the specific content and context presented, and enforces it throughout the rest of the analysis.",
      },
      {
        q: "How does the system select the dominant constraint?",
        a: "The selection process is deterministic, not arbitrary. The system evaluates the content against a set of competing constraint candidates and applies a structured selection process to identify which constraint is most consequential given the input type, context, and risk profile. The selected constraint then governs the behavior of subsequent analytical steps.",
      },
      {
        q: "Why does this matter for high-stakes conclusions?",
        a: "In high-stakes analysis, what you cannot say is often as important as what you can say. A constraint engine prevents the system from issuing a confident-sounding conclusion in areas where the governing rules require caution, restriction, or withholding. Without constraint enforcement, AI systems often produce plausible-sounding answers even when the correct answer is \"insufficient evidence\" or \"outside the safe scope of this analysis.\"",
      },
      {
        q: "Can a user override the constraint engine?",
        a: "No. The constraint selection logic is not exposed to end users and cannot be overridden through prompt manipulation or instruction. This is by design — the constraint layer is intended to be tamper-resistant so that outputs remain governed even when users attempt to push the system toward a preferred conclusion.",
      },
    ],
  },
  {
    id: "evidence-scoring",
    title: "Evidence Scoring",
    items: [
      {
        q: "What is evidence scoring?",
        a: "Evidence scoring is the process by which RESONANCE grades the strength and sufficiency of the reasoning supporting its own conclusions before producing output. Rather than presenting a conclusion as though it were equally confident regardless of the supporting evidence, the system evaluates whether the available reasoning actually supports the conclusion it is about to issue.",
      },
      {
        q: "How does the system decide if evidence is sufficient?",
        a: "The system applies an internal grading process across multiple dimensions of the reasoning produced during analysis. If the aggregate evidence does not meet the threshold required for a certified output, the system issues an advisory output (lower confidence) or withholds output entirely, depending on the severity of the gap. The exact threshold logic is internal to the system and not exposed publicly.",
      },
      {
        q: "What happens when evidence is insufficient?",
        a: "When the system determines that the available evidence does not sufficiently support a conclusion, it does not fabricate confidence it does not have. Depending on the severity of the insufficiency, the system will either: (a) issue an ADVISORY output flagging the limitations, or (b) issue a WITHHELD state — refusing to produce an output and explaining that the analysis could not reach a defensible conclusion. Both responses are governed outcomes, not failures.",
      },
      {
        q: "Does this prevent hallucination?",
        a: "RESONANCE is designed to reduce the likelihood of unsupported conclusions reaching the final output by applying internal evidence checks before certification. However, no system — including RESONANCE — can guarantee the elimination of all inaccurate AI-generated content. The evidence scoring layer is a meaningful structural safeguard, not an absolute guarantee of accuracy.",
      },
    ],
  },
  {
    id: "certificates",
    title: "Decision Certificates",
    items: [
      {
        q: "What is a decision certificate?",
        a: "A decision certificate is a structured record produced at the conclusion of each analysis run. It captures the outcome state, a summary of the reasoning that produced it, the governing constraint that was applied, and a cryptographic identifier that can be used to verify that the output has not been altered. Certificates are machine-readable and designed to be retained as audit evidence.",
      },
      {
        q: "What do CERTIFIED, ADVISORY, and WITHHELD mean?",
        a: [
          "CERTIFIED: The system completed all required analytical steps, the evidence met the internal sufficiency threshold, no critical contradictions were detected, and the output is being issued with the highest supported confidence level. This does not mean the output is guaranteed to be correct — it means the system's internal checks passed.",
          "ADVISORY: The system completed its analysis but detected limitations — insufficient evidence, unresolved tensions, or factors that reduce confidence below the certification threshold. The output is issued with explicit caveats. Users are advised to apply additional judgment before acting on an advisory output.",
          "WITHHELD: The system determined that it could not produce a defensible output given the input, the evidence, or the applicable constraints. No output is issued. The withhold state itself is recorded on the certificate.",
        ],
      },
      {
        q: "Why is WITHHELD a feature and not a failure?",
        a: "Withholding output when evidence is insufficient is the correct behavior, not a malfunction. A system that produces a confident-sounding answer even when it cannot support one is more dangerous than a system that declines to answer. WITHHELD states are how RESONANCE communicates that the input did not meet the threshold for a governed output — and that producing one anyway would misrepresent the state of the evidence.",
      },
      {
        q: "Can certificates be used as audit evidence?",
        a: "Certificates are designed to be retained and referenced as structured records of AI-assisted analysis. They include the run identifier, outcome state, and a cryptographic reference that supports verification. Whether a certificate constitutes legally admissible evidence in a specific proceeding depends on the jurisdiction, the context of use, and applicable rules of evidence — RESONANCE does not make legal admissibility claims.",
      },
    ],
  },
  {
    id: "proof-chain",
    title: "Cryptographic Proof Chain",
    items: [
      {
        q: "What is the cryptographic proof chain?",
        a: "The proof chain is a tamper-evidence mechanism. Each step in the analysis generates a record, and those records are chained together using cryptographic hashing — a standard technique where each record's fingerprint is computed from its own content plus the fingerprint of the record that preceded it. If any record is altered after the fact, the chain breaks and the alteration is detectable.",
      },
      {
        q: "What does 'reproduce execution' mean?",
        a: "Reproduce Execution is a feature that allows a buyer, auditor, or reviewer to re-run the same analysis against the same input and verify that the output produced is consistent with the recorded certificate. It is designed to support the claim that RESONANCE outputs are not one-time, non-reproducible artifacts — they can be checked.",
      },
      {
        q: "How does a buyer verify that an output wasn't altered?",
        a: "Each completed run generates a run identifier and a hash-based certificate. A verifier can use the run identifier to retrieve the recorded certificate and compare the cryptographic fingerprint against the output they received. If the fingerprint matches, the output has not been modified since it was issued.",
      },
      {
        q: "Is the hashing mechanism publicly auditable?",
        a: "The conceptual mechanism — chained cryptographic hashing with run identifiers — is publicly described. The specific implementation details, including the exact construction of individual phase records and the structure of the hash inputs, are not publicly disclosed. This is intentional: the implementation is subject to pending patent protection, and full disclosure would undermine both the intellectual property posture and the system's security integrity.",
      },
    ],
  },
  {
    id: "hardlock",
    title: "Hardlock and Withholding System",
    items: [
      {
        q: "What is a hardlock?",
        a: "A hardlock is the system's response when an AI model produces output that fails to meet the minimum required quality or safety standards for a given analysis step. When this happens, the system does not pass the failed output forward and try to work around it — it stops the run, records the failure, and applies a hardlock state to the session.",
      },
      {
        q: "Why would the system hardlock instead of continuing?",
        a: "Continuing an analysis on top of a failed step would compound the error. If a foundational analytical step produces output that cannot be validated, every subsequent step that depends on it would be built on an unreliable foundation. RESONANCE is designed to treat this as a terminal condition for that run rather than silently passing bad data forward.",
      },
      {
        q: "What does a hardlocked session display to the user?",
        a: "Hardlocked sessions display a clear explanation of why the run did not complete, described in plain terms without exposing internal system details. The user sees the outcome state, a sanitized explanation of what category of failure occurred, and information about whether their credits will be restored.",
      },
      {
        q: "Are credits refunded when a hardlock occurs?",
        a: "Credit restoration for hardlocked sessions depends on the nature of the failure. In cases where the hardlock is attributable to a model-side failure that was not caused by the input, credits are typically restored. Specific credit restoration policies are described in the platform's terms of use and may vary based on session configuration.",
      },
    ],
  },
  {
    id: "non-disclosure",
    title: "Non-Disclosure Architecture",
    items: [
      {
        q: "How does RESONANCE prevent reverse engineering of its own architecture?",
        a: "The system is designed so that its outputs never contain the internal vocabulary, structural labels, or process identifiers that would allow an observer to reconstruct how the analysis was performed. Public-facing output uses generic labeling rather than internal nomenclature, and the system actively filters its own outputs to remove any content that would expose internal mechanisms.",
      },
      {
        q: "Why is this important?",
        a: [
          "The system's analytical architecture is the subject of pending patent applications. Exposing implementation details through outputs would constitute a public disclosure that could affect the patent posture and would provide a roadmap for circumvention.",
          "Additionally, the security and integrity of the constraint enforcement system depends on external parties not having a precise map of how constraints are selected and applied. Systems that explain their own enforcement logic in detail are more susceptible to prompt-based manipulation designed to route around that logic.",
        ],
      },
      {
        q: "Does this mean the system is a black box?",
        a: "The system is transparent about its outputs, its outcome states, and its evidence posture. What it does not expose are the internal step names, constraint identifiers, scoring formulas, and enforcement topology that make up its implementation. A well-designed lock does not need to explain its pin configuration to prove it works — the certificate of the outcome is what matters for external verification.",
      },
    ],
  },
  {
    id: "accuracy-tracking",
    title: "Falsifiability and Accuracy Tracking",
    items: [
      {
        q: "Does RESONANCE track whether its outputs were correct?",
        a: "Yes. The platform includes a feedback mechanism that allows users to report whether an analysis outcome proved to be accurate or inaccurate over time. These reports are aggregated into an accuracy ledger that is visible to administrators and used to assess system performance across different content types and analysis categories.",
      },
      {
        q: "What is the accuracy ledger?",
        a: "The accuracy ledger is an internal record that associates completed sessions with post-hoc correctness assessments submitted by users. It is designed to make the system's performance falsifiable — meaning claims about the system's usefulness can be tested against real outcomes, not just theoretical design properties.",
      },
      {
        q: "Why does falsifiability matter?",
        a: "A system that cannot be evaluated against real-world outcomes is not accountable. RESONANCE is designed with the principle that claims about AI output quality should be testable. The accuracy ledger is the mechanism that enables this: if the system is producing certified outputs that later prove to be wrong at a high rate, that should be detectable and addressable.",
      },
      {
        q: "Does the feedback mechanism affect future analysis runs?",
        a: "Aggregate performance signals are used by administrators to monitor system health and identify patterns that may warrant review. Individual feedback submissions do not directly alter runtime behavior in real time. Improvements based on feedback patterns are implemented through deliberate system updates, not through automatic model retraining.",
      },
    ],
  },
  {
    id: "legal-regulatory",
    title: "Legal and Regulatory Fit",
    items: [
      {
        q: "Is RESONANCE designed to support EU AI Act compliance?",
        a: "RESONANCE is designed to support the documentation, traceability, and human oversight requirements that characterize high-risk AI use under frameworks like the EU AI Act. It is built to help organizations produce auditable records of AI-assisted decisions and to maintain meaningful human control over AI output. Whether a specific deployment satisfies EU AI Act requirements in a given jurisdiction and use case is a legal determination that requires qualified legal advice — RESONANCE does not constitute regulatory certification.",
      },
      {
        q: "How does RESONANCE relate to professional responsibility for lawyers using AI?",
        a: "Lawyers using AI tools for client work carry professional responsibility for the outputs they rely on. RESONANCE is designed to assist lawyers in maintaining appropriate oversight of AI-assisted analysis by providing structured, auditable outputs with explicit evidence limitations — rather than single-pass conclusions that can be difficult to evaluate. It is intended to support, not replace, the professional judgment that legal practice requires.",
      },
      {
        q: "Is it relevant to SEC guidance on AI for financial advisers?",
        a: "RESONANCE is designed to help financial professionals maintain records of AI-assisted analysis, apply structured reasoning before acting on AI output, and produce documentation that can be retained for regulatory review. It is aligned with the principles of transparency, supervision, and accountability emphasized in SEC guidance on AI use in advisory contexts. It does not constitute SEC approval, registration, or endorsement of any kind.",
      },
      {
        q: "Can RESONANCE output be used in legal proceedings?",
        a: "Structured records produced by RESONANCE — including certificates, run logs, and proof chain artifacts — may be relevant in legal proceedings as documentation of an AI-assisted analytical process. Whether any specific record is admissible, sufficient, or determinative in a given proceeding is a legal question dependent on jurisdiction, procedural rules, and the facts of the case. RESONANCE does not guarantee admissibility and does not provide legal advice.",
      },
      {
        q: "Does RESONANCE reduce liability exposure?",
        a: "RESONANCE is designed to improve the quality and traceability of AI-assisted analysis, which may be relevant to how liability is assessed in contexts where the quality of that analysis is at issue. It is not a liability waiver, a legal shield, or a guarantee of any particular legal outcome. Organizations should consult qualified legal counsel regarding their specific liability posture.",
      },
    ],
  },
  {
    id: "integration-api",
    title: "Integration and API",
    items: [
      {
        q: "Does RESONANCE have an API?",
        a: "Yes. RESONANCE offers a REST API for organizations that want to integrate its analytical pipeline into their own workflows, document management systems, or decision-support tools. API access is available to organizations on qualifying subscription plans. Contact us through the platform to inquire about API access and integration requirements.",
      },
      {
        q: "What does an integration look like in practice?",
        a: "A typical integration involves submitting content to the RESONANCE API, receiving a structured response that includes the output text and the certification state, and storing or routing the certificate alongside the output in the organization's own systems. The API is designed to be lightweight on the integration side — the complexity of the analytical process is handled entirely within RESONANCE.",
      },
      {
        q: "What does a pilot engagement involve?",
        a: "A pilot typically involves selecting a representative set of content types or use cases from the organization's existing workflow, running them through RESONANCE, and comparing the structured output against what the organization currently produces with standard AI tools or manual review. Pilots are designed to demonstrate the practical value of governed output in the organization's specific context — not to prove theoretical capability.",
      },
      {
        q: "What does getting started require?",
        a: "Getting started requires an access code, an active subscription plan, and agreement to the platform's terms of use. Organizations interested in enterprise access or API integration should contact us directly. Implementation overhead on the user side is minimal — the system handles all analytical processing internally. No model fine-tuning, prompt engineering, or infrastructure setup is required from the buyer.",
      },
    ],
  },
  {
    id: "trust-differentiation",
    title: "Trust and Differentiation",
    items: [
      {
        q: "How is RESONANCE different from standard AI tools?",
        a: [
          "Standard AI tools produce single-pass output: one prompt, one answer, no internal verification. They are optimized for general fluency and breadth of knowledge, but they have no built-in mechanism for structured reasoning governance, evidence grading, constraint enforcement, or output certification.",
          "RESONANCE sits on top of standard AI models and enforces a layer of structured process that those models do not apply themselves. The result is output that carries an explicit evidence posture, a typed certification state, and a tamper-evident record of the analytical process — none of which standard AI tools produce.",
        ],
      },
      {
        q: "What aspects of RESONANCE are covered by patent filings?",
        a: "Multiple architectural and methodological components of RESONANCE are covered by pending patent applications, including U.S. Patent Application No. 19/675,458 (nonprovisional, filed May 2026), which claims priority to Provisional Application No. 63/804,085 (filed May 2025). The patent filings cover aspects of the structured reasoning pipeline, constraint selection and enforcement mechanism, cryptographic proof chain construction, and output certification system. The specific claims in those filings are a matter of public record upon publication.",
      },
      {
        q: "Why is the architecture operationally difficult to replicate?",
        a: "The challenge of replication is not primarily one of code — it is one of design and calibration. The system's value comes from how the phases are ordered, how constraints are selected among competing candidates, how evidence is graded across multiple dimensions, and how those elements are made to interact coherently across different content types. Building a superficially similar pipeline is straightforward. Building one that behaves correctly across the full range of high-stakes content types that RESONANCE is designed to handle is substantially harder.",
      },
      {
        q: "What does 'patent pending' mean for buyers?",
        a: "\"Patent pending\" means that patent applications have been filed and are currently under review by the patent office. For buyers, it means the platform's core architectural methods have been formally documented and submitted for examination under patent law. Whether and to what extent patent protection is ultimately granted is determined by the patent office through its review process. The pending status signals that the design has been formally committed to a public record as of the filing date.",
      },
      {
        q: "Does RESONANCE work across different AI providers?",
        a: "Yes. RESONANCE is designed to work with multiple underlying AI model providers. The enforcement and governance layer operates independently of which model is used for generation, meaning buyers are not locked into a single AI vendor and can compare outputs across providers within the RESONANCE framework.",
      },
    ],
  },
];

function AccordionItem({ item, isOpen, onToggle, testId }: {
  item: FAQItem;
  isOpen: boolean;
  onToggle: () => void;
  testId: string;
}) {
  return (
    <div
      className="border-b last:border-b-0"
      style={{ borderColor: "rgba(0,229,255,0.07)" }}
    >
      <button
        onClick={onToggle}
        className="w-full text-left py-4 px-0 flex items-start gap-3 group transition-colors"
        data-testid={testId}
        aria-expanded={isOpen}
      >
        <ChevronDown
          className="w-4 h-4 mt-0.5 shrink-0 transition-transform duration-200"
          style={{
            color: isOpen ? "rgba(0,229,255,0.70)" : "rgba(0,229,255,0.35)",
            transform: isOpen ? "rotate(180deg)" : "rotate(0deg)",
          }}
        />
        <span
          className="text-sm font-mono font-semibold leading-snug group-hover:text-white/90 transition-colors"
          style={{ color: isOpen ? "rgba(229,233,240,0.92)" : "rgba(229,233,240,0.72)" }}
        >
          {item.q}
        </span>
      </button>
      {isOpen && (
        <div className="pb-4 pl-7 space-y-3">
          {Array.isArray(item.a) ? (
            item.a.map((para, i) => (
              <p key={i} className="text-sm font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.58)" }}>
                {para}
              </p>
            ))
          ) : (
            <p className="text-sm font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.58)" }}>
              {item.a}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function FAQSectionBlock({ section, openItems, onToggle }: {
  section: FAQSection;
  openItems: Set<string>;
  onToggle: (key: string) => void;
}) {
  return (
    <section
      className="rounded-xl overflow-hidden"
      style={{ background: "rgba(255,255,255,0.015)", border: "1px solid rgba(0,229,255,0.08)" }}
      aria-labelledby={`section-heading-${section.id}`}
      data-testid={`faq-section-${section.id}`}
    >
      <div
        className="px-5 py-4"
        style={{ background: "rgba(0,229,255,0.03)", borderBottom: "1px solid rgba(0,229,255,0.08)" }}
      >
        <h2
          id={`section-heading-${section.id}`}
          className="text-base font-mono font-bold tracking-wide"
          style={{ color: "rgba(0,229,255,0.85)" }}
          data-testid={`faq-section-title-${section.id}`}
        >
          {section.title}
        </h2>
      </div>
      <div className="px-5">
        {section.items.map((item, idx) => {
          const key = `${section.id}-${idx}`;
          return (
            <AccordionItem
              key={key}
              item={item}
              isOpen={openItems.has(key)}
              onToggle={() => onToggle(key)}
              testId={`faq-item-${key}`}
            />
          );
        })}
      </div>
    </section>
  );
}

export default function FAQPage() {
  const [, setLocation] = useLocation();
  const [openItems, setOpenItems] = useState<Set<string>>(new Set());

  const handleToggle = (key: string) => {
    setOpenItems(prev => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  };

  const totalQuestions = FAQ_SECTIONS.reduce((sum, s) => sum + s.items.length, 0);

  return (
    <div
      className="min-h-screen"
      style={{ background: "linear-gradient(180deg, #06080c 0%, #0a0e14 40%, #0d1117 100%)" }}
      data-testid="page-faq"
    >
      <div className="max-w-3xl mx-auto px-4 py-12">
        <nav className="flex items-center gap-1.5 text-[11px] font-mono mb-8" aria-label="Breadcrumb" data-testid="faq-breadcrumb">
          <button
            onClick={() => setLocation("/")}
            className="text-white/40 hover:text-white/65 transition-colors flex items-center gap-1"
            data-testid="button-back-home-faq"
          >
            <ArrowLeft className="w-3 h-3" />
            Home
          </button>
          <span className="text-white/20">/</span>
          <span style={{ color: "rgba(0,229,255,0.65)" }}>FAQ</span>
        </nav>

        <div className="mb-10">
          <h1
            className="text-3xl font-mono font-bold mb-2"
            style={{ color: "rgba(0,229,255,0.9)" }}
            data-testid="text-faq-title"
          >
            Frequently Asked Questions
          </h1>
          <p className="text-sm font-mono text-white/40 mb-4">
            {FAQ_SECTIONS.length} sections · {totalQuestions} questions
          </p>
          <p className="text-sm font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.55)" }}>
            RESONANCE is a post-model enforcement and verification layer — a structured reasoning governance system designed for high-stakes AI-assisted analysis. This FAQ explains what it is, how it works, and where it fits.
          </p>
        </div>

        <nav className="mb-8 flex flex-wrap gap-2" aria-label="FAQ sections" data-testid="faq-section-nav">
          {FAQ_SECTIONS.map(section => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="text-[10px] font-mono px-2.5 py-1 rounded-md transition-colors hover:text-white/80"
              style={{
                background: "rgba(0,229,255,0.05)",
                border: "1px solid rgba(0,229,255,0.10)",
                color: "rgba(0,229,255,0.55)",
              }}
              data-testid={`faq-nav-${section.id}`}
            >
              {section.title}
            </a>
          ))}
        </nav>

        <div className="space-y-5" id="faq-content">
          {FAQ_SECTIONS.map(section => (
            <div key={section.id} id={section.id}>
              <FAQSectionBlock
                section={section}
                openItems={openItems}
                onToggle={handleToggle}
              />
              <div className="flex justify-end mt-2 mb-1">
                <button
                  onClick={() => setLocation("/")}
                  data-testid={`faq-analyze-cta-${section.id}`}
                  className="inline-flex items-center gap-1.5 text-[11px] font-mono transition-colors"
                  style={{ color: "rgba(0,229,255,0.50)" }}
                  onMouseEnter={e => (e.currentTarget.style.color = "rgba(0,229,255,0.85)")}
                  onMouseLeave={e => (e.currentTarget.style.color = "rgba(0,229,255,0.50)")}
                >
                  Analyze with RESONANCE
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>
            </div>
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
