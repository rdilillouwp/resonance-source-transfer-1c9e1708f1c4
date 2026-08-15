import * as React from "react";
import type {
  PublicResponse,
  ConfidencePosture,
  EvidenceCategory,
  ReversibilityClass,
  FalsifiabilityRecord,
} from "@shared/canonical-types";
import type { ArtifactDocument } from "@shared/artifact-contract";
import { ArtifactView } from "@/components/artifact/ArtifactView";
import { CheckCircle2, AlertTriangle, HelpCircle, Lightbulb, Compass, ListChecks, MessagesSquare, Sparkles, GitFork } from "lucide-react";

/**
 * PublicResponseCard (task #775)
 *
 * Renders a typed `PublicResponse` as the seven canonical, human-named
 * blocks in the exact order defined by the public-output contract:
 *
 *   1. Answer / Direction
 *   2. Confidence posture
 *   3. Why I'm leaning this way
 *   4. What weakens this answer
 *   5. What you may be getting wrong  (the challenge block)
 *   6. What would change this answer
 *   7. What I need from you next
 *
 * Empty fields are SKIPPED. Order is invariant — failure-state styling is
 * applied as a frame and as per-block emphasis; it never reorders or
 * relabels the canonical blocks. The component never invents a heading,
 * score, or fallback paragraph.
 *
 * Public-language hygiene: this component MUST NOT emit any internal
 * phase name, layer name, or proprietary engine term. It is exercised by
 * `tests/contracts/public-response-card-leak.test.ts` against the
 * preview corpus AND the benchmark walkthrough corpus.
 */

export const CHALLENGE_BLOCK_LABEL_DEFAULT = "What you may be getting wrong";

export const BLOCK_TITLES = {
  answer: "Answer / Direction",
  posture: "Confidence",
  why: "Why I'm leaning this way",
  weakens: "What weakens this answer",
  challenge: CHALLENGE_BLOCK_LABEL_DEFAULT,
  disagreement: "Internal disagreement",
  change: "What would change this answer",
  next: "What I need from you next",
} as const;

export interface PublicResponseCardProps {
  response: PublicResponse;
  /** Test id stem (defaults to "public-response-card"). */
  testId?: string;
  /** Override label for the challenge block. */
  challengeLabel?: string;
  /**
   * Task #960 — when an `ArtifactDocument` is supplied, the new
   * six-section ArtifactView is rendered instead of the legacy seven-block
   * layout. Falls back to the legacy renderer when this prop is absent or
   * null so existing surfaces keep working during rollout.
   */
  artifactDocument?: ArtifactDocument | null;
}

const POSTURE_LABEL: Record<ConfidencePosture, string> = {
  not_enough_signal: "Not enough signal",
  useful_but_conditional: "Useful but conditional",
  strongly_supported: "Strongly supported",
};

interface PostureVisual {
  bg: string;
  border: string;
  fg: string;
  accent: string;
  Icon: typeof CheckCircle2;
}

const POSTURE_VISUAL: Record<ConfidencePosture, PostureVisual> = {
  strongly_supported: {
    bg: "rgba(16,185,129,0.06)",
    border: "rgba(16,185,129,0.28)",
    fg: "rgba(167,243,208,0.95)",
    accent: "rgba(16,185,129,0.85)",
    Icon: CheckCircle2,
  },
  useful_but_conditional: {
    bg: "rgba(45,212,216,0.05)",
    border: "rgba(45,212,216,0.25)",
    fg: "rgba(186,230,253,0.95)",
    accent: "rgba(45,212,216,0.8)",
    Icon: Compass,
  },
  not_enough_signal: {
    bg: "rgba(148,163,184,0.06)",
    border: "rgba(148,163,184,0.28)",
    fg: "rgba(226,232,240,0.92)",
    accent: "rgba(148,163,184,0.85)",
    Icon: HelpCircle,
  },
};

function nonEmpty(s?: string | null): s is string {
  return typeof s === "string" && s.trim().length > 0;
}

function nonEmptyList(arr?: string[] | null): arr is string[] {
  return Array.isArray(arr) && arr.some(nonEmpty);
}

function Block({
  title,
  testId,
  Icon,
  iconColor,
  borderColor,
  bg,
  emphasized,
  children,
}: {
  title: string;
  testId: string;
  Icon: typeof CheckCircle2;
  iconColor: string;
  borderColor: string;
  bg?: string;
  emphasized?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      className="rounded-xl overflow-hidden"
      style={{
        background: bg ?? "rgba(255,255,255,0.025)",
        border: `1px solid ${borderColor}`,
        boxShadow: emphasized ? `0 0 0 1px ${borderColor} inset` : undefined,
      }}
      data-testid={testId}
      data-emphasized={emphasized ? "true" : "false"}
    >
      <header
        className="px-4 py-2.5 flex items-center gap-2"
        style={{ borderBottom: `1px solid ${borderColor}`, background: "rgba(255,255,255,0.02)" }}
      >
        <Icon className="w-3.5 h-3.5" style={{ color: iconColor }} aria-hidden="true" />
        <h3
          className="font-orbitron text-xs tracking-[0.18em] uppercase"
          style={{ color: iconColor }}
          data-testid={`${testId}-title`}
        >
          {title}
        </h3>
      </header>
      <div className="p-4 text-sm leading-relaxed" style={{ color: "rgba(255,255,255,0.85)" }}>
        {children}
      </div>
    </section>
  );
}

function BulletList({ items, testId }: { items: string[]; testId: string }) {
  const cleaned = items.filter(nonEmpty);
  if (cleaned.length === 0) return null;
  return (
    <ul className="space-y-2 list-disc pl-5" data-testid={testId}>
      {cleaned.map((item, i) => (
        <li key={i} data-testid={`${testId}-item-${i}`} className="whitespace-pre-wrap">
          {item}
        </li>
      ))}
    </ul>
  );
}

function ConfidencePostureBlock({ response }: { response: PublicResponse }) {
  const v = POSTURE_VISUAL[response.confidencePosture];
  const label = POSTURE_LABEL[response.confidencePosture];
  return (
    <section
      className="rounded-xl overflow-hidden"
      style={{ background: v.bg, border: `1px solid ${v.border}` }}
      data-testid="block-confidence-posture"
      data-posture={response.confidencePosture}
    >
      <div className="px-4 py-3 flex items-start gap-3">
        <v.Icon className="w-4 h-4 mt-0.5 shrink-0" style={{ color: v.accent }} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div
            className="font-orbitron text-[11px] tracking-[0.22em] uppercase"
            style={{ color: v.accent }}
            data-testid="text-posture-label"
          >
            {BLOCK_TITLES.posture}: {label}
          </div>
          {nonEmpty(response.confidenceReason) && (
            <p
              className="mt-1 text-sm leading-relaxed"
              style={{ color: v.fg }}
              data-testid="text-posture-reason"
            >
              {response.confidenceReason}
            </p>
          )}
          {Array.isArray(response.evidenceBasis) && response.evidenceBasis.length > 0 && (
            <EvidenceBasisLine items={response.evidenceBasis} />
          )}
          {nonEmpty(response.scopeBoundary) && (
            <ScopeBoundaryLine text={response.scopeBoundary} />
          )}
        </div>
      </div>
    </section>
  );
}

const REVERSIBILITY_LABEL: Record<ReversibilityClass, string> = {
  reversible: "Reversible",
  costly_to_reverse: "Costly to reverse",
  irreversible: "Irreversible",
};

function formatFalsifiabilitySentence(f: FalsifiabilityRecord): string {
  return `This conclusion would likely be wrong if ${f.condition} occurs within ${f.timeframe}.`;
}

function AnswerBlock({
  answer,
  posture,
  decisiveFactor,
  reversibility,
  falsifiability,
}: {
  answer: string;
  posture: ConfidencePosture;
  decisiveFactor?: string;
  reversibility?: ReversibilityClass;
  falsifiability?: FalsifiabilityRecord;
}) {
  const v = POSTURE_VISUAL[posture];
  return (
    <section
      className="rounded-xl overflow-hidden"
      style={{
        background: "rgba(255,255,255,0.04)",
        border: `1px solid ${v.border}`,
      }}
      data-testid="block-answer"
    >
      <header
        className="px-4 py-2.5"
        style={{ borderBottom: `1px solid ${v.border}`, background: "rgba(255,255,255,0.02)" }}
      >
        <h2
          className="font-orbitron text-xs tracking-[0.22em] uppercase"
          style={{ color: v.accent }}
          data-testid="block-answer-title"
        >
          {BLOCK_TITLES.answer}
        </h2>
      </header>
      <div className="p-4 space-y-2.5">
        <div
          className="text-base leading-relaxed whitespace-pre-wrap"
          style={{ color: "rgba(255,255,255,0.95)" }}
          data-testid="text-answer"
        >
          {answer}
        </div>
        {nonEmpty(decisiveFactor) && (
          <p
            className="text-sm leading-relaxed"
            style={{ color: "rgba(255,255,255,0.75)" }}
            data-testid="text-decisive-factor"
          >
            <span className="font-medium" style={{ color: v.accent }}>
              Decisive factor:
            </span>{" "}
            {decisiveFactor}
          </p>
        )}
        {reversibility && (
          <p
            className="text-sm leading-relaxed"
            style={{ color: "rgba(255,255,255,0.7)" }}
            data-testid="text-reversibility"
          >
            <span className="font-medium" style={{ color: v.accent }}>
              Reversibility:
            </span>{" "}
            {REVERSIBILITY_LABEL[reversibility]}
          </p>
        )}
        {falsifiability && (
          <p
            className="text-sm leading-relaxed italic"
            style={{ color: "rgba(255,255,255,0.65)" }}
            data-testid="text-falsifiability"
          >
            {formatFalsifiabilitySentence(falsifiability)}
          </p>
        )}
      </div>
    </section>
  );
}

const EVIDENCE_CATEGORY_LABEL: Record<EvidenceCategory, string> = {
  verified_data: "Verified data",
  assumptions: "Assumptions",
  inferred_patterns: "Inferred patterns",
};

function EvidenceBasisLine({ items }: { items: EvidenceCategory[] }) {
  if (items.length === 0) return null;
  return (
    <p
      className="mt-2 text-xs font-mono uppercase tracking-widest"
      style={{ color: "rgba(255,255,255,0.55)" }}
      data-testid="text-evidence-basis"
    >
      <span style={{ color: "rgba(255,255,255,0.7)" }}>Evidence basis:</span>{" "}
      {items.map((c, i) => (
        <span key={c} data-testid={`text-evidence-basis-item-${c}`}>
          {EVIDENCE_CATEGORY_LABEL[c]}
          {i < items.length - 1 ? " · " : ""}
        </span>
      ))}
    </p>
  );
}

function ScopeBoundaryLine({ text }: { text: string }) {
  return (
    <p
      className="mt-2 text-sm leading-relaxed"
      style={{ color: "rgba(255,255,255,0.7)" }}
      data-testid="text-scope-boundary"
    >
      {text}
    </p>
  );
}

function ChallengeBlock({ items, label }: { items: string[]; label: string }) {
  return (
    <section
      className="rounded-xl overflow-hidden"
      style={{
        background: "rgba(168,85,247,0.05)",
        border: "1px solid rgba(168,85,247,0.32)",
      }}
      data-testid="block-challenge"
    >
      <header
        className="px-4 py-2.5 flex items-center gap-2"
        style={{
          borderBottom: "1px solid rgba(168,85,247,0.22)",
          background: "rgba(168,85,247,0.04)",
        }}
      >
        <Sparkles className="w-3.5 h-3.5" style={{ color: "rgba(196,181,253,0.95)" }} aria-hidden="true" />
        <h3
          className="font-orbitron text-xs tracking-[0.18em] uppercase"
          style={{ color: "rgba(196,181,253,0.95)" }}
          data-testid="block-challenge-title"
        >
          {label}
        </h3>
      </header>
      <div className="p-4 text-sm leading-relaxed" style={{ color: "rgba(237,233,254,0.95)" }}>
        <BulletList items={items} testId="list-challenge" />
      </div>
    </section>
  );
}

function DisagreementBlock({ record }: { record: NonNullable<PublicResponse["disagreement"]> }) {
  const borderColor = "rgba(244,114,182,0.3)";
  const accent = "rgba(249,168,212,0.95)";
  return (
    <section
      className="rounded-xl overflow-hidden"
      style={{
        background: "rgba(244,114,182,0.05)",
        border: `1px solid ${borderColor}`,
      }}
      data-testid="block-disagreement"
    >
      <header
        className="px-4 py-2.5 flex items-center gap-2"
        style={{
          borderBottom: `1px solid ${borderColor}`,
          background: "rgba(244,114,182,0.04)",
        }}
      >
        <GitFork className="w-3.5 h-3.5" style={{ color: accent }} aria-hidden="true" />
        <h3
          className="font-orbitron text-xs tracking-[0.18em] uppercase"
          style={{ color: accent }}
          data-testid="block-disagreement-title"
        >
          {BLOCK_TITLES.disagreement}
        </h3>
      </header>
      <div className="p-4 text-sm leading-relaxed space-y-3" style={{ color: "rgba(253,232,243,0.95)" }}>
        <div data-testid="disagreement-path-a">
          <div className="font-semibold mb-1" style={{ color: accent }}>
            Path A:
          </div>
          <div className="whitespace-pre-wrap">{record.pathA.decision}</div>
          <div className="mt-1 opacity-80 whitespace-pre-wrap">{record.pathA.reasoning}</div>
        </div>
        <div data-testid="disagreement-path-b">
          <div className="font-semibold mb-1" style={{ color: accent }}>
            Path B:
          </div>
          <div className="whitespace-pre-wrap">{record.pathB.decision}</div>
          <div className="mt-1 opacity-80 whitespace-pre-wrap">{record.pathB.reasoning}</div>
        </div>
        <div data-testid="disagreement-resolution">
          <div className="font-semibold mb-1" style={{ color: accent }}>
            Resolution ({record.decisiveFactor}):
          </div>
          <div className="whitespace-pre-wrap">{record.resolution}</div>
        </div>
      </div>
    </section>
  );
}

function HeldBackBanner({ reason }: { reason?: string }) {
  return (
    <section
      className="rounded-xl overflow-hidden"
      style={{
        background: "rgba(148,163,184,0.05)",
        border: "1px dashed rgba(148,163,184,0.4)",
      }}
      data-testid="block-failure-frame"
    >
      <div className="px-4 py-3 flex items-start gap-3">
        <HelpCircle className="w-4 h-4 mt-0.5 shrink-0" style={{ color: "rgba(203,213,225,0.95)" }} aria-hidden="true" />
        <div className="min-w-0">
          <div
            className="font-orbitron text-[11px] tracking-[0.22em] uppercase"
            style={{ color: "rgba(203,213,225,0.95)" }}
            data-testid="block-failure-frame-title"
          >
            Held back honestly
          </div>
          <p className="mt-1 text-sm leading-relaxed" style={{ color: "rgba(226,232,240,0.92)" }} data-testid="text-failure-frame-body">
            {nonEmpty(reason)
              ? reason
              : "There isn't enough signal to commit to an answer here without misleading you."}
          </p>
        </div>
      </div>
    </section>
  );
}

export function PublicResponseCard({
  response,
  testId = "public-response-card",
  challengeLabel = CHALLENGE_BLOCK_LABEL_DEFAULT,
  artifactDocument,
}: PublicResponseCardProps) {
  // Task #960 — when the typed ArtifactDocument is present, render the new
  // six-section view. The legacy seven-block layout below remains as the
  // fallback for sessions where the new builder cannot defensibly produce
  // a document (and for pre-rollout sessions).
  if (artifactDocument) {
    return (
      <div data-testid={testId} data-posture={response.confidencePosture}>
        <ArtifactView doc={artifactDocument} />
      </div>
    );
  }

  const isFailure = response.confidencePosture === "not_enough_signal";

  return (
    <article className="space-y-4" data-testid={testId} data-posture={response.confidencePosture}>
      {/* Failure-state framing — sits ABOVE the seven canonical blocks so
          the user reads it first, but does not replace, reorder, or
          relabel the blocks below. */}
      {isFailure && <HeldBackBanner reason={response.confidenceReason} />}

      {/* 1. Answer / Direction
          Embedded signals (decisive factor, reversibility, falsifiability) ride
          inside this block — they are tail lines under the answer body, never
          their own sections. */}
      {/* Task #1253 — Confidence-Aligned Resolution Layer (presentation only).
          When the post-finalization formatter applied AND its claim-safety
          guard accepted the result, we render `resolvedPublicAnswer`. In
          every other case we render the canonical `answer` exactly as
          before. This branch never alters posture, blocks, or any audit-
          relevant field. */}
      {(() => {
        const resolved =
          response.presentation?.resolutionApplied === true
            ? response.presentation.resolvedPublicAnswer
            : response.answer;
        return nonEmpty(resolved) ? (
          <AnswerBlock
            answer={resolved}
            posture={response.confidencePosture}
            decisiveFactor={response.decisiveFactor}
            reversibility={response.reversibility}
            falsifiability={response.falsifiability}
          />
        ) : null;
      })()}

      {/* 2. Confidence posture (always rendered — the contract requires a posture) */}
      <ConfidencePostureBlock response={response} />

      {/* 3. Why I'm leaning this way */}
      {nonEmptyList(response.whyImLeaningThisWay) && (
        <Block
          title={BLOCK_TITLES.why}
          testId="block-why"
          Icon={Lightbulb}
          iconColor="rgba(45,212,216,0.85)"
          borderColor="rgba(45,212,216,0.18)"
        >
          <BulletList items={response.whyImLeaningThisWay} testId="list-why" />
        </Block>
      )}

      {/* 4. What weakens this answer */}
      {nonEmptyList(response.whatWeakensThisAnswer) && (
        <Block
          title={BLOCK_TITLES.weakens}
          testId="block-weakens"
          Icon={AlertTriangle}
          iconColor="rgba(251,191,36,0.85)"
          borderColor="rgba(251,191,36,0.18)"
        >
          <BulletList items={response.whatWeakensThisAnswer} testId="list-weakens" />
        </Block>
      )}

      {/* 5. What you may be getting wrong (challenge block) */}
      {nonEmptyList(response.whatYouMayBeGettingWrong) && (
        <ChallengeBlock items={response.whatYouMayBeGettingWrong} label={challengeLabel} />
      )}

      {/* 5b. Internal disagreement (task #964) — rare; surfaces only when
          two viable conclusions remained materially in tension. */}
      {response.disagreement && (
        <DisagreementBlock record={response.disagreement} />
      )}

      {/* 6. What would change this answer — emphasized in failure mode. */}
      {nonEmptyList(response.whatWouldChangeThisAnswer) && (
        <Block
          title={BLOCK_TITLES.change}
          testId="block-change"
          Icon={ListChecks}
          iconColor="rgba(167,243,208,0.85)"
          borderColor={isFailure ? "rgba(148,163,184,0.5)" : "rgba(16,185,129,0.18)"}
          emphasized={isFailure}
        >
          <BulletList items={response.whatWouldChangeThisAnswer} testId="list-change" />
        </Block>
      )}

      {/* 7. What I need from you next — emphasized in failure mode. */}
      {nonEmptyList(response.whatINeedFromYouNext) && (
        <Block
          title={BLOCK_TITLES.next}
          testId="block-next"
          Icon={MessagesSquare}
          iconColor="rgba(186,230,253,0.85)"
          borderColor={isFailure ? "rgba(148,163,184,0.5)" : "rgba(45,212,216,0.18)"}
          emphasized={isFailure}
        >
          <BulletList items={response.whatINeedFromYouNext} testId="list-next" />
        </Block>
      )}
    </article>
  );
}

export default PublicResponseCard;
