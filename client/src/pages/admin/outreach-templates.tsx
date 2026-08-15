import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Copy, CheckCircle2, Mail } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface OutreachTemplate {
  id: string;
  audience: string;
  subject: string;
  body: string;
  primaryObjection: string;
  badgeColor: string;
}

const TEMPLATES: OutreachTemplate[] = [
  {
    id: "acquisition-target",
    audience: "Acquisition Target",
    primaryObjection: "We already have AI tools",
    badgeColor: "rgba(139,92,246,0.15)",
    subject: "AI governance layer — structured audit trail for AI-assisted decisions",
    body: `Hi [Name],

Your team may already be using AI tools for [relevant use case]. RESONANCE is designed to complement that — not replace it.

RESONANCE is a structured reasoning governance layer that sits on top of AI models. It enforces an ordered analytical process before output is delivered, grades the supporting evidence, and issues a typed certification state (certified, advisory, or withheld) with a tamper-evident proof record attached to each run.

The practical difference: RESONANCE produces a verifiable record of how an AI-assisted conclusion was reached, with explicit evidence grading and an audit trail designed to hold up to external review. Standard AI tools typically produce single-pass outputs without this kind of structured audit documentation.

Three things worth a few minutes:
— The system issues WITHHELD states when evidence is insufficient, rather than producing low-confidence output.
— Every completed run produces a certificate with a reproducible proof chain.
— The core pipeline is subject to pending patent filings (U.S. Application No. 19/675,458).

I'd welcome a 20-minute demo focused on your existing workflow — no pitch deck, just the system running on representative content.

Would [specific date/time] work?

[Signature]

More detail: https://[domain]/faq`,
  },
  {
    id: "legal-tech-partner",
    audience: "Legal-Tech Partner",
    primaryObjection: "How does it integrate with our platform?",
    badgeColor: "rgba(45,212,216,0.12)",
    subject: "Structured AI output layer — integration option for legal-tech platforms",
    body: `Hi [Name],

I'm reaching out about a structured reasoning governance layer that may complement what your platform offers legal practitioners.

RESONANCE produces typed output states — CERTIFIED, ADVISORY, or WITHHELD — with evidence grading and a tamper-evident proof chain attached to each completed run. For legal-tech applications, this means AI-assisted analysis with an explicit audit record alongside it, rather than a plain text response.

The integration surface is a REST API. Your platform submits content; we return a structured response with the certification state and the proof certificate. The analytical processing is handled entirely within RESONANCE.

Potentially relevant for your team:
— Supports lawyer oversight practices without requiring prompt engineering on your side.
— Evidence-graded outputs help practitioners understand the confidence level behind AI-assisted conclusions.
— Patent-pending architecture (U.S. Application No. 19/675,458) across the core pipeline.

I'd welcome a 30-minute conversation with your product or partnership team to explore whether there's a fit.

[Signature]

FAQ: https://[domain]/faq`,
  },
  {
    id: "law-firm-pilot",
    audience: "Law Firm Pilot",
    primaryObjection: "We can't rely on AI for client work",
    badgeColor: "rgba(74,222,128,0.12)",
    subject: "AI-assisted analysis with an audit trail — pilot for [practice area]",
    body: `Hi [Name],

The professional responsibility concern with AI in legal practice is real: if you cannot explain how a conclusion was reached, relying on it for client matters requires careful judgment.

RESONANCE is designed with that constraint in mind. It produces structured AI-assisted analysis with an explicit evidence posture, a typed outcome state (certified, advisory, or withheld), and a verifiable proof record of the analytical process. The system communicates its confidence level explicitly — and withholds output when it cannot reach a defensible conclusion.

A pilot would involve running a representative set of [practice area] documents through the system and comparing the output against what your team currently produces or uses. We scope it together; you evaluate the results.

Implementation on your side is minimal — no infrastructure setup, no model configuration required.

Would it be useful to schedule a 30-minute walkthrough before deciding?

[Signature]

FAQ: https://[domain]/faq`,
  },
  {
    id: "investor",
    audience: "Investor",
    primaryObjection: "What's the defensible moat?",
    badgeColor: "rgba(245,158,11,0.12)",
    subject: "Structured AI governance — patent-pending architecture, enterprise focus",
    body: `Hi [Name],

There is a growing gap in the AI market: organizations in regulated industries and high-stakes enterprise contexts need AI-assisted analysis that comes with structured audit records, explicit evidence grading, and typed outcome states. General-purpose AI tools are not designed to produce this.

RESONANCE is a reasoning and execution architecture built to address that gap. It builds a working model of the problem, selects and executes the analytical steps the request actually requires, and evaluates its own output for factual, logical, and evidentiary defects before delivering it. Certification, evidence grading, and a cryptographic proof chain per run are the assurance layer attached to that work — they document and characterize what the system did, they don't replace the reasoning itself.

Why the architecture warrants attention:
— Patent-pending pipeline (U.S. Application No. 19/675,458, nonprovisional, May 2026) covering the structured reasoning, constraint enforcement, and proof chain construction.
— The constraint engine and evidence scoring calibration represent accumulated design and operational work, not just code.
— Target markets — legal, financial services, compliance, regulated enterprise — have procurement cycles that favor embedded audit infrastructure over general-purpose AI tools.

I'm happy to share a more detailed overview under NDA. Would a brief call this week work?

[Signature]

FAQ: https://[domain]/faq`,
  },
  {
    id: "journalist-media",
    audience: "Journalist / Media",
    primaryObjection: "How is this different from what everyone else is doing?",
    badgeColor: "rgba(239,68,68,0.12)",
    subject: "AI governance infrastructure — a category most coverage hasn't reached yet",
    body: `Hi [Name],

Most AI coverage focuses on model capability — what AI can produce. The regulatory and enterprise story is increasingly about what happens to AI output after it's generated: how it's reviewed, how conclusions are documented, and how organizations demonstrate appropriate oversight.

RESONANCE addresses that second question. It's a reasoning and execution architecture that models the actual problem, selects and runs the necessary analytical capabilities, and evaluates and repairs its own work before an AI-assisted conclusion is delivered. That work is then governed by typed output states — certified, advisory, or withheld — with tamper-evident proof records attached. When evidence is insufficient, it withholds output rather than issuing a low-confidence answer.

Angles that may be relevant to your coverage:
— EU AI Act and SEC AI guidance are creating accountability obligations for organizations using AI in consequential decisions.
— A governance layer between AI models and decisions is a category that hasn't received sustained coverage yet.
— The platform is subject to pending patent filings across its core pipeline.

I'd be glad to brief you on how the system works and where the regulatory environment is pushing enterprise buyers. No exclusive required.

[Signature]

FAQ: https://[domain]/faq`,
  },
  {
    id: "financial-compliance",
    audience: "Financial Services / Compliance",
    primaryObjection: "How does this fit our compliance framework?",
    badgeColor: "rgba(45,212,216,0.08)",
    subject: "Structured AI output for compliance-sensitive decision support",
    body: `Hi [Name],

Financial services and compliance teams using AI for analysis face a practical challenge: AI tools typically produce confident-sounding outputs without internal verification, evidence records, or a mechanism to withhold output when reasoning is insufficient.

RESONANCE is a structured reasoning governance layer designed to support compliance-sensitive AI use. It applies ordered analytical steps before output is delivered, grades evidence sufficiency, enforces a governing constraint relevant to the content type, and produces a typed certification state (CERTIFIED, ADVISORY, or WITHHELD) with a tamper-evident proof record.

Potentially relevant for financial services and compliance contexts:
— Designed to support the documentation and oversight practices emphasized in SEC AI guidance for advisory contexts.
— Produces structured records per run, not just text responses.
— Issues WITHHELD states when evidence is insufficient.
— REST API for integration into existing document review or decision workflows.

I'm happy to walk your compliance or technology team through a 30-minute demo focused on your specific workflow.

[Signature]

FAQ: https://[domain]/faq`,
  },
];

function TemplateCopyButton({ text }: { text: string }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast({ title: "Copied to clipboard", description: "Template copied." });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: "Copy failed", description: "Please select and copy manually.", variant: "destructive" });
    }
  };

  return (
    <Button
      size="sm"
      variant="outline"
      onClick={handleCopy}
      className="border text-muted-foreground hover:text-foreground/80 font-mono text-xs gap-1.5"
      data-testid="button-copy-template"
    >
      {copied ? (
        <><CheckCircle2 className="w-3 h-3 text-green-400" /> Copied</>
      ) : (
        <><Copy className="w-3 h-3" /> Copy</>
      )}
    </Button>
  );
}

function TemplateCard({ template }: { template: OutreachTemplate }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <Card
      className="overflow-hidden"
      style={{ border: "1px solid rgba(255,255,255,0.07)" }}
      data-testid={`card-template-${template.id}`}
    >
      <CardContent className="p-0">
        <button
          className="w-full text-left px-5 py-4 flex items-start gap-4 hover:bg-white/[0.02] transition-colors"
          onClick={() => setExpanded(e => !e)}
          data-testid={`button-expand-template-${template.id}`}
          aria-expanded={expanded}
        >
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
            style={{ background: template.badgeColor, border: "1px solid rgba(255,255,255,0.08)" }}
          >
            <Mail className="w-4 h-4 text-muted-foreground" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="text-sm font-mono font-bold text-white/85" data-testid={`text-template-audience-${template.id}`}>
                {template.audience}
              </span>
              <Badge
                className="text-[10px] font-mono border-0 px-2"
                style={{ background: "rgba(255,255,255,0.06)", color: "rgba(255,255,255,0.40)" }}
              >
                Objection: {template.primaryObjection}
              </Badge>
            </div>
            <p className="text-[12px] font-mono text-muted-foreground/60 truncate" data-testid={`text-template-subject-${template.id}`}>
              Subject: {template.subject}
            </p>
          </div>
        </button>

        {expanded && (
          <div
            className="border-t"
            style={{ borderColor: "rgba(255,255,255,0.06)" }}
          >
            <div className="px-5 pt-3 pb-2 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="text-[11px] font-mono text-muted-foreground/60 uppercase tracking-widest">Subject line</p>
                <p className="text-xs font-mono font-semibold text-foreground/70 mt-0.5">{template.subject}</p>
              </div>
              <TemplateCopyButton text={`Subject: ${template.subject}\n\n${template.body}`} />
            </div>
            <div className="px-5 pb-5">
              <p className="text-[11px] font-mono text-muted-foreground/60 uppercase tracking-widest mb-2">Body</p>
              <pre
                className="text-[12px] font-mono text-muted-foreground leading-relaxed whitespace-pre-wrap rounded-lg p-4"
                style={{ background: "rgba(0,0,0,0.25)", border: "1px solid rgba(255,255,255,0.05)" }}
                data-testid={`pre-template-body-${template.id}`}
              >
                {template.body}
              </pre>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function OutreachTemplatesPage() {
  return (
    <div className="p-6 max-w-4xl mx-auto" data-testid="page-outreach-templates">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div
            className="w-9 h-9 rounded-lg flex items-center justify-center"
            style={{ background: "rgba(45,212,216,0.08)", border: "1px solid rgba(45,212,216,0.15)" }}
          >
            <Mail className="w-4 h-4" style={{ color: "rgba(45,212,216,0.70)" }} />
          </div>
          <h1
            className="text-xl font-mono font-bold"
            style={{ color: "rgba(45,212,216,0.90)" }}
            data-testid="text-outreach-title"
          >
            Outreach Templates
          </h1>
        </div>
        <p className="text-xs font-mono text-muted-foreground/60 leading-relaxed max-w-xl">
          Six updated templates — shorter, objection-aware, and claim-governed. Each links to the public FAQ. Replace bracketed placeholders before sending.
        </p>
        <div
          className="mt-3 rounded-lg px-3 py-2 text-[11px] font-mono leading-relaxed"
          style={{ background: "rgba(245,158,11,0.06)", border: "1px solid rgba(245,158,11,0.12)", color: "rgba(245,158,11,0.70)" }}
          data-testid="banner-outreach-admin-only"
        >
          Admin-only. These templates are not visible to public users. Review for accuracy before each use — replace [domain] with the actual deployment URL and [bracketed] fields with specific details.
        </div>
      </div>

      <div className="space-y-3" data-testid="list-outreach-templates">
        {TEMPLATES.map(template => (
          <TemplateCard key={template.id} template={template} />
        ))}
      </div>

      <div
        className="mt-8 rounded-xl p-5"
        style={{ background: "rgba(45,212,216,0.02)", border: "1px solid rgba(45,212,216,0.08)" }}
        data-testid="outreach-usage-notes"
      >
        <p className="text-xs font-mono font-semibold mb-2" style={{ color: "rgba(45,212,216,0.65)" }}>
          Claim governance — usage notes
        </p>
        <ul className="text-[11px] font-mono text-muted-foreground/60 leading-relaxed space-y-1.5 list-disc list-inside">
          <li>Do not add capability claims not supported by current system behavior.</li>
          <li>Do not promise guaranteed accuracy, hallucination elimination, or legal compliance certification.</li>
          <li>Avoid absolute comparative claims ("only system that…", "no other tool can…"). Use qualified comparisons ("typically", "designed to", "intended to").</li>
          <li>Regulatory references use support language only — "designed to support", "aligned with", "intended to assist".</li>
          <li>Patent language is accurate as of May 2026 filing. Update if application status changes.</li>
          <li>FAQ link should point to the live /faq route on the deployment domain.</li>
        </ul>
      </div>
    </div>
  );
}
