import * as React from "react";
import {
  type ArtifactDocument,
  SECTION_TITLES,
} from "@shared/artifact-contract";

/**
 * ArtifactView (Task #960)
 *
 * Renders a typed `ArtifactDocument` as the six fixed sections in canonical
 * order: Executive Verdict → Confidence & Trust → Core Answer →
 * Decision/Action Guidance → Supporting Proof → Export.
 *
 * The Executive Verdict block always sits at the top and includes the share
 * line and (when present) the falsifiability statement. The Supporting
 * Proof section is collapsible; the rest are always rendered.
 */

const STATE_COLOR: Record<ArtifactDocument["state"], string> = {
  certified: "rgba(16,185,129,0.85)",
  grounded_certified: "rgba(34,197,94,0.85)",
  advisory: "rgba(251,191,36,0.85)",
  withheld: "rgba(239,68,68,0.85)",
};

function StateChip({ doc }: { doc: ArtifactDocument }) {
  const color = STATE_COLOR[doc.state];
  return (
    <div
      className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-orbitron tracking-[0.16em] uppercase"
      style={{ background: "rgba(255,255,255,0.04)", border: `1px solid ${color}`, color }}
      data-testid="chip-state"
    >
      <span data-testid="chip-state-label">{doc.state}</span>
      <span style={{ color: "rgba(255,255,255,0.6)" }}>·</span>
      <span data-testid="chip-decision-strength">{doc.decisionStrength}</span>
    </div>
  );
}

function SectionHeader({ id, num, title }: { id: string; num: number; title: string }) {
  return (
    <header className="px-4 py-2.5 flex items-center gap-2 border-b border-white/10">
      <span className="font-orbitron text-[10px] tracking-[0.22em] text-white/50">{`0${num}`}</span>
      <h2 className="font-orbitron text-xs tracking-[0.18em] uppercase text-white/85" data-testid={`heading-${id}`}>
        {title}
      </h2>
    </header>
  );
}

function Section({
  id, num, title, children,
}: { id: string; num: number; title: string; children: React.ReactNode }) {
  return (
    <section
      className="rounded-xl overflow-hidden border border-white/10 bg-white/[0.025]"
      data-testid={`section-${id}`}
    >
      <SectionHeader id={id} num={num} title={title} />
      <div className="p-4 text-sm leading-relaxed text-white/85 space-y-3">{children}</div>
    </section>
  );
}

export function ArtifactView({ doc }: { doc: ArtifactDocument }) {
  const [proofOpen, setProofOpen] = React.useState(true);

  return (
    <article className="space-y-4" data-testid="artifact-view" data-state={doc.state}>
      {/* 1. Executive Verdict */}
      <Section id="executive-verdict" num={1} title={SECTION_TITLES.executive_verdict}>
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <StateChip doc={doc} />
          <span className="text-[11px] text-white/50 font-orbitron tracking-widest uppercase">
            Run {doc.identifiers.runId} · Verify {doc.identifiers.verifyId}
          </span>
        </div>
        <p className="text-base text-white/95" data-testid="text-conclusion">
          {doc.executiveVerdict.conclusionSentence}
        </p>
        <p className="text-sm text-white/80" data-testid="text-why">
          {doc.executiveVerdict.whySentence}
        </p>
        <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
          <div className="text-[10px] font-orbitron tracking-[0.2em] uppercase text-white/50 mb-1">Share</div>
          <p className="text-sm text-white/95" data-testid="text-share-line">{doc.executiveVerdict.shareLine}</p>
        </div>
        {doc.executiveVerdict.falsifiability && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/[0.04] px-3 py-2" data-testid="block-falsifiability">
            <div className="text-[10px] font-orbitron tracking-[0.2em] uppercase text-amber-400/80 mb-1">Falsifiability</div>
            <p className="text-sm text-white/90">{doc.executiveVerdict.falsifiability.rendered}</p>
          </div>
        )}
      </Section>

      {/* 2. Confidence & Trust */}
      <Section id="confidence-and-trust" num={2} title={SECTION_TITLES.confidence_and_trust}>
        <div className="flex flex-wrap items-center gap-3 text-xs font-orbitron uppercase tracking-widest text-white/70">
          <span data-testid="text-confidence-level">Confidence: {doc.confidenceAndTrust.confidenceLevel}</span>
          <span className="text-white/30">·</span>
          <span data-testid="text-decision-strength">Strength: {doc.confidenceAndTrust.decisionStrength}</span>
        </div>
        <ul className="list-disc pl-5 space-y-1" data-testid="list-confidence-reason">
          {doc.confidenceAndTrust.reason.map((r, i) => <li key={i} data-testid={`reason-${i}`}>{r}</li>)}
        </ul>
        {doc.confidenceAndTrust.limitingFactors.length > 0 && (
          <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
            <div className="text-[10px] font-orbitron tracking-[0.2em] uppercase text-white/50 mb-1">Limiting factors</div>
            <ul className="list-disc pl-5 space-y-1 text-sm">
              {doc.confidenceAndTrust.limitingFactors.map((l, i) => <li key={i} data-testid={`limiting-${i}`}>{l}</li>)}
            </ul>
          </div>
        )}
      </Section>

      {/* 3. Core Answer */}
      <Section id="core-answer" num={3} title={SECTION_TITLES.core_answer}>
        {[
          ["What it is", doc.coreAnswer.whatItIs, "what-it-is"],
          ["What holds up", doc.coreAnswer.whatHoldsUp, "what-holds-up"],
          ["What doesn't", doc.coreAnswer.whatDoesnt, "what-doesnt"],
          ["Key insight", doc.coreAnswer.keyInsight, "key-insight"],
        ].map(([label, body, tid]) => (
          <div key={tid as string}>
            <div className="text-[10px] font-orbitron tracking-[0.2em] uppercase text-white/50 mb-1">{label}</div>
            <p className="whitespace-pre-wrap" data-testid={`text-${tid}`}>{body}</p>
          </div>
        ))}
      </Section>

      {/* 4. Decision/Action Guidance */}
      <Section id="decision-action-guidance" num={4} title={SECTION_TITLES.decision_action_guidance}>
        <p className="text-base text-white/95" data-testid="text-recommended-action">
          {doc.decisionGuidance.recommendedAction}
        </p>
        {doc.decisionGuidance.conditional && (
          <p className="text-sm text-white/80" data-testid="text-conditional">
            {doc.decisionGuidance.conditional}
          </p>
        )}
        {doc.decisionGuidance.alternatives.length > 0 && (
          <div>
            <div className="text-[10px] font-orbitron tracking-[0.2em] uppercase text-white/50 mb-1">Alternatives</div>
            <ul className="list-disc pl-5 space-y-1 text-sm">
              {doc.decisionGuidance.alternatives.map((a, i) => <li key={i} data-testid={`alternative-${i}`}>{a}</li>)}
            </ul>
          </div>
        )}
        {doc.decisionGuidance.verifyBeforeActing.length > 0 && (
          <div>
            <div className="text-[10px] font-orbitron tracking-[0.2em] uppercase text-white/50 mb-1">Verify before acting</div>
            <ul className="list-disc pl-5 space-y-1 text-sm">
              {doc.decisionGuidance.verifyBeforeActing.map((v, i) => <li key={i} data-testid={`verify-${i}`}>{v}</li>)}
            </ul>
          </div>
        )}
      </Section>

      {/* 5. Supporting Proof — collapsible */}
      <section
        className="rounded-xl overflow-hidden border border-white/10 bg-white/[0.025]"
        data-testid="section-supporting-proof"
      >
        <header className="px-4 py-2.5 flex items-center justify-between border-b border-white/10">
          <div className="flex items-center gap-2">
            <span className="font-orbitron text-[10px] tracking-[0.22em] text-white/50">05</span>
            <h2 className="font-orbitron text-xs tracking-[0.18em] uppercase text-white/85" data-testid="heading-supporting-proof">
              {SECTION_TITLES.supporting_proof}
            </h2>
          </div>
          <button
            type="button"
            className="text-[10px] font-orbitron tracking-[0.2em] uppercase text-white/60 hover-elevate active-elevate-2 rounded px-2 py-1"
            onClick={() => setProofOpen(o => !o)}
            data-testid="button-toggle-proof"
          >
            {proofOpen ? "Hide" : "Show"}
          </button>
        </header>
        {proofOpen && (
          <div className="p-4 text-sm leading-relaxed text-white/85 space-y-3">
            <div>
              <div className="text-[10px] font-orbitron tracking-[0.2em] uppercase text-white/50 mb-1">Validation checks</div>
              <ul className="list-disc pl-5 space-y-1">
                {doc.supportingProof.validationChecks.map((c, i) => <li key={i} data-testid={`check-${i}`}>{c}</li>)}
              </ul>
            </div>
            <p data-testid="text-contradiction-check">{doc.supportingProof.contradictionCheck}</p>
            {doc.supportingProof.assumptions.length > 0 && (
              <div>
                <div className="text-[10px] font-orbitron tracking-[0.2em] uppercase text-white/50 mb-1">Assumptions</div>
                <ul className="list-disc pl-5 space-y-1">
                  {doc.supportingProof.assumptions.map((a, i) => <li key={i} data-testid={`assumption-${i}`}>{a}</li>)}
                </ul>
              </div>
            )}
            <div className="rounded-lg border border-purple-400/25 bg-purple-400/[0.04] px-3 py-2" data-testid="block-adversary">
              <div className="text-[10px] font-orbitron tracking-[0.2em] uppercase text-purple-300/80 mb-1">Strongest counter-argument</div>
              <p className="text-sm" data-testid="text-adversary-attack">{doc.supportingProof.adversary.attack}</p>
              <div className="text-[10px] font-orbitron tracking-[0.2em] uppercase text-purple-300/80 mt-2 mb-1">Why it doesn't win</div>
              <p className="text-sm" data-testid="text-adversary-rebuttal">{doc.supportingProof.adversary.rebuttal}</p>
            </div>
          </div>
        )}
      </section>

      {/* 6. Export */}
      <Section id="export" num={6} title={SECTION_TITLES.export}>
        <p className="text-xs text-white/60">
          A clean text and PDF export of this artifact mirrors the on-screen sections in the same order. Run ID and Verify ID are the only identifiers included.
        </p>
        <div className="flex flex-wrap gap-2 mt-2">
          <a
            href={`/api/sessions/${doc.identifiers.runId}/artifact.txt`}
            download={`resonance-run-${doc.identifiers.runId}.txt`}
            className="inline-flex items-center gap-1 rounded-md border border-white/20 px-3 py-1.5 text-xs font-orbitron tracking-[0.15em] uppercase text-white/90 hover:bg-white/10"
            data-testid="link-export-text"
          >
            Download .txt
          </a>
          <a
            href={`/api/sessions/${doc.identifiers.runId}/artifact.pdf`}
            download={`resonance-run-${doc.identifiers.runId}.pdf`}
            className="inline-flex items-center gap-1 rounded-md border border-white/20 px-3 py-1.5 text-xs font-orbitron tracking-[0.15em] uppercase text-white/90 hover:bg-white/10"
            data-testid="link-export-pdf"
          >
            Download .pdf
          </a>
          <button
            type="button"
            onClick={() => {
              if (typeof navigator !== "undefined" && navigator.clipboard) {
                navigator.clipboard.writeText(doc.executiveVerdict.shareLine).catch(() => {});
              }
            }}
            className="inline-flex items-center gap-1 rounded-md border border-white/20 px-3 py-1.5 text-xs font-orbitron tracking-[0.15em] uppercase text-white/90 hover:bg-white/10"
            data-testid="button-copy-share"
          >
            Copy share line
          </button>
        </div>
        <div className="flex flex-wrap gap-2 mt-3 text-[10px] font-orbitron tracking-[0.2em] uppercase text-white/60">
          <span data-testid="text-run-id">Run {doc.identifiers.runId}</span>
          <span>·</span>
          <span data-testid="text-verify-id">Verify {doc.identifiers.verifyId}</span>
        </div>
      </Section>
    </article>
  );
}

export default ArtifactView;
