import { useState } from "react";
import {
  CheckCircle2,
  ShieldOff,
  XCircle,
  ChevronDown,
  ChevronUp,
  Info,
  AlertTriangle,
  RotateCcw,
} from "lucide-react";
import {
  derivePublicationStateView,
  type PublicationStateInput,
  type PublicationStateBannerData,
  type StrengthLevel,
  type WithheldVariant,
} from "@/lib/publication-state";
// Task #2273: reconciled to the single canonical badge string instead of
// a separately hardcoded duplicate (see client/src/lib/publication-state.ts).
import { PUBLICATION_TRUST_COPY } from "@shared/publication-contract";

/**
 * PublicationStateBanner (Task #1082 / Task #1736 / Task #1954)
 *
 * Presentation-only. Reads `publicationState`, `publicationReasonCode`,
 * and optional score fields and renders:
 *
 *   1. 2–3 sentence result summary header (above the badge).
 *   2. State badge with plain-English label and one-line microcopy.
 *   3. Advisory only: Reasoning Strength + Real-World Predictability bars
 *      (High/Moderate/Limited) + always-visible legend.
 *   4. Advisory only: expandable detail — What's grounded / What's still
 *      open (unknown-vs-unknowable split) / What would strengthen / How
 *      to use this.
 *   5. Always-visible Recommended Next Step for all states. When `onRetry`
 *      is provided, also renders a retry button (Try again / Re-run /
 *      Re-analyze) for withheld and failed states.
 *   6. "About this result" expander with a state comparison table.
 *
 * Read-only — never mutates server state or recomputes publicationState.
 */

interface PublicationStateBannerProps extends PublicationStateInput {
  testId?: string;
  className?: string;
  /**
   * Called when the user clicks the retry / re-run / re-analyze button.
   * If omitted, no retry button is rendered for any state.
   */
  onRetry?: () => void;
  /**
   * When true, the retry button shows a loading state and is disabled.
   * Use while an async retry is in flight.
   */
  retryLoading?: boolean;
}

// ─── Visual config ─────────────────────────────────────────────────────────

type VisualKey = "certified" | "advisory" | "withheld_soft" | "withheld_serious" | "failed";

interface VisualConfig {
  bg: string;
  border: string;
  fg: string;
  captionFg: string;
  headerFg: string;
  Icon: typeof CheckCircle2;
  strengthBarColor: string;
}

const VISUAL: Record<VisualKey, VisualConfig> = {
  certified: {
    bg: "rgba(45,212,216,0.06)",
    border: "rgba(45,212,216,0.28)",
    fg: "#2DD4D8",
    captionFg: "rgba(45,212,216,0.75)",
    headerFg: "rgba(45,212,216,0.88)",
    Icon: CheckCircle2,
    strengthBarColor: "rgba(45,212,216,0.70)",
  },
  advisory: {
    bg: "rgba(99,102,241,0.07)",
    border: "rgba(99,102,241,0.28)",
    fg: "rgba(165,180,252,0.95)",
    captionFg: "rgba(165,180,252,0.80)",
    headerFg: "rgba(165,180,252,0.90)",
    Icon: Info,
    strengthBarColor: "rgba(129,140,248,0.80)",
  },
  withheld_soft: {
    bg: "rgba(120,113,108,0.06)",
    border: "rgba(168,162,158,0.25)",
    fg: "rgba(214,211,209,0.90)",
    captionFg: "rgba(214,211,209,0.72)",
    headerFg: "rgba(214,211,209,0.88)",
    Icon: AlertTriangle,
    strengthBarColor: "rgba(214,211,209,0.60)",
  },
  withheld_serious: {
    bg: "rgba(239,68,68,0.06)",
    border: "rgba(239,68,68,0.28)",
    fg: "rgba(239,68,68,0.92)",
    captionFg: "rgba(239,68,68,0.75)",
    headerFg: "rgba(239,68,68,0.88)",
    Icon: ShieldOff,
    strengthBarColor: "rgba(239,68,68,0.70)",
  },
  failed: {
    bg: "rgba(239,68,68,0.08)",
    border: "rgba(239,68,68,0.36)",
    fg: "rgba(239,68,68,0.95)",
    captionFg: "rgba(239,68,68,0.78)",
    headerFg: "rgba(239,68,68,0.88)",
    Icon: XCircle,
    strengthBarColor: "rgba(239,68,68,0.70)",
  },
};

function pickVisualKey(
  state: PublicationStateBannerData["state"],
  variant: WithheldVariant | null,
): VisualKey {
  if (state === "withheld") return variant === "soft" ? "withheld_soft" : "withheld_serious";
  return state;
}

// ─── Strength bars ──────────────────────────────────────────────────────────

const STRENGTH_TRACK = "rgba(255,255,255,0.07)";

const STRENGTH_FILL: Record<StrengthLevel, number> = {
  High: 1,
  Moderate: 0.55,
  Limited: 0.2,
};

const STRENGTH_LABEL_COLOR: Record<StrengthLevel, string> = {
  High: "rgba(134,239,172,0.90)",
  Moderate: "rgba(253,224,71,0.88)",
  Limited: "rgba(252,165,165,0.88)",
};

function StrengthBar({
  label,
  level,
  barColor,
  testId,
}: {
  label: string;
  level: StrengthLevel | null;
  barColor: string;
  testId: string;
}) {
  if (!level) return null;
  return (
    <div className="flex items-center gap-3" data-testid={testId}>
      <span
        className="text-[11px] font-mono shrink-0 w-40"
        style={{ color: "rgba(255,255,255,0.52)" }}
      >
        {label}
      </span>
      <div
        className="flex-1 h-1.5 rounded-full overflow-hidden"
        style={{ background: STRENGTH_TRACK }}
      >
        <div
          className="h-full rounded-full"
          style={{ width: `${STRENGTH_FILL[level] * 100}%`, background: barColor }}
        />
      </div>
      <span
        className="text-[11px] font-mono font-semibold w-14 text-right shrink-0"
        style={{ color: STRENGTH_LABEL_COLOR[level] }}
      >
        {level}
      </span>
    </div>
  );
}

// ─── Detail row helper ──────────────────────────────────────────────────────

function DetailRow({
  label,
  body,
  fg,
  testId,
}: {
  label: string;
  body: string;
  fg: string;
  testId: string;
}) {
  return (
    <div data-testid={testId} className="space-y-1">
      <div
        className="text-[10px] uppercase tracking-widest font-semibold"
        style={{ color: fg, opacity: 0.78 }}
      >
        {label}
      </div>
      <p className="text-xs leading-relaxed" style={{ color: "rgba(255,255,255,0.70)" }}>
        {body}
      </p>
    </div>
  );
}

// ─── State comparison table ─────────────────────────────────────────────────

const COMPARISON_ROWS: Array<{ label: string; meaning: string }> = [
  {
    label: PUBLICATION_TRUST_COPY.certified.badge,
    meaning: "Evidence strongly favors one conclusion",
  },
  {
    label: "Decision Support",
    meaning: "Reasoning is strong but multiple outcomes remain possible",
  },
  {
    label: "More Information Needed",
    meaning: "More context is needed before a reliable conclusion can be reached",
  },
  {
    label: "Insufficient Basis",
    meaning: "The available information does not support a reliable conclusion",
  },
];

function ComparisonTable({ fg, border }: { fg: string; border: string }) {
  return (
    <div
      className="rounded-lg overflow-hidden mt-1"
      style={{ border: `1px solid ${border}` }}
      data-testid="comparison-table"
    >
      <div
        className="px-3 py-1.5"
        style={{ background: "rgba(0,0,0,0.18)", borderBottom: `1px solid ${border}` }}
      >
        <span
          className="text-[10px] font-mono uppercase tracking-widest font-semibold"
          style={{ color: fg, opacity: 0.65 }}
        >
          What each result means
        </span>
      </div>
      {COMPARISON_ROWS.map((row, i) => (
        <div
          key={row.label}
          className="flex items-start gap-3 px-3 py-2"
          style={{
            borderBottom:
              i < COMPARISON_ROWS.length - 1
                ? "1px solid rgba(255,255,255,0.04)"
                : undefined,
          }}
        >
          <span
            className="text-[11px] font-semibold leading-relaxed shrink-0 w-36"
            style={{ color: fg, opacity: 0.82 }}
          >
            {row.label}
          </span>
          <span
            className="text-[11px] leading-relaxed flex-1"
            style={{ color: "rgba(255,255,255,0.55)" }}
          >
            {row.meaning}
          </span>
        </div>
      ))}
    </div>
  );
}

// ─── Main component ─────────────────────────────────────────────────────────

function retryButtonLabel(
  state: PublicationStateBannerData["state"],
  variant: WithheldVariant | null,
): string {
  if (state === "failed") return "Re-run";
  if (state === "withheld" && variant === "soft") return "Re-analyze";
  return "Try again";
}

export function PublicationStateBanner(props: PublicationStateBannerProps) {
  const { testId = "publication-state-banner", className, onRetry, retryLoading = false, ...input } = props;
  const view = derivePublicationStateView(input);
  const vk = pickVisualKey(view.state, view.withheldVariant);
  const visual = VISUAL[vk];

  const [detailOpen, setDetailOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);

  const detailContentId = `${testId}-detail-content`;
  const detailTriggerId = `${testId}-detail-trigger`;
  const aboutContentId = `${testId}-about-content`;
  const aboutTriggerId = `${testId}-about-trigger`;

  return (
    <div
      className={`rounded-xl overflow-hidden ${className ?? ""}`}
      style={{ background: visual.bg, border: `1px solid ${visual.border}` }}
      data-testid={testId}
      data-publication-state={view.state}
      data-publication-state-variant={view.withheldVariant ?? "none"}
    >
      <div className="px-4 py-4 space-y-3">

        {/* 1. Result summary header — first thing the user reads */}
        <p
          className="text-sm font-medium leading-relaxed"
          style={{ color: visual.headerFg }}
          data-testid={`${testId}-summary-header`}
        >
          {view.resultSummaryHeader}
        </p>

        {/* 2. State badge */}
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full uppercase tracking-wider"
            style={{
              background: "rgba(0,0,0,0.22)",
              border: `1px solid ${visual.border}`,
              color: visual.fg,
            }}
            data-testid={`${testId}-pill`}
          >
            <visual.Icon className="w-3.5 h-3.5" />
            <span data-testid={`${testId}-label`}>{view.label}</span>
          </span>
        </div>

        {/* 3. One-line microcopy */}
        <p
          className="text-sm leading-relaxed"
          style={{ color: visual.captionFg }}
          data-testid={`${testId}-caption`}
        >
          {view.summaryMicrocopy}
        </p>

        {/* 3b. Withheld caption — "never blame the user" framing for soft;
                primary explanation for serious is carried by summaryMicrocopy */}
        {view.captionText && (
          <p
            className="text-sm leading-relaxed"
            style={{ color: visual.captionFg, opacity: 0.78 }}
            data-testid={`${testId}-withheld-caption`}
          >
            {view.captionText}
          </p>
        )}

        {/* 4 + 5. Strength bars + legend — advisory only */}
        {view.strengthBars && (
          <div className="space-y-2.5 pt-0.5" data-testid={`${testId}-strength-bars`}>
            <StrengthBar
              label="Reasoning Strength"
              level={view.strengthBars.reasoningStrength}
              barColor={visual.strengthBarColor}
              testId={`${testId}-bar-reasoning`}
            />
            <StrengthBar
              label="Real-World Predictability"
              level={view.strengthBars.realWorldPredictability}
              barColor={visual.strengthBarColor}
              testId={`${testId}-bar-predictability`}
            />
            <p
              className="text-[11px] leading-relaxed pt-0.5"
              style={{ color: "rgba(255,255,255,0.40)" }}
              data-testid={`${testId}-strength-legend`}
            >
              Strong reasoning with lower real-world predictability means the
              analysis is sound — the situation may still change.
            </p>
          </div>
        )}

        {/* 6. Advisory detail expander */}
        {view.advisoryReason && (
          <div data-testid={`${testId}-advisory-block`}>
            <button
              type="button"
              onClick={() => setDetailOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider rounded-full px-2.5 py-1 transition-opacity hover:opacity-80"
              style={{
                background: "rgba(0,0,0,0.18)",
                border: `1px solid ${visual.border}`,
                color: visual.fg,
              }}
              aria-expanded={detailOpen}
              aria-controls={detailContentId}
              id={detailTriggerId}
              data-testid={`button-${testId}-toggle`}
            >
              {detailOpen ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              {detailOpen ? "Hide detail" : "See the reasoning detail"}
            </button>

            {detailOpen && (
              <div
                id={detailContentId}
                role="region"
                aria-labelledby={detailTriggerId}
                className="mt-3 rounded-lg p-3 space-y-3"
                style={{
                  background: "rgba(0,0,0,0.18)",
                  border: `1px solid ${visual.border}`,
                }}
                data-testid={`${testId}-expander-content`}
              >
                <DetailRow
                  label="What's grounded"
                  body={view.advisoryReason.whatsGrounded}
                  fg={visual.fg}
                  testId={`${testId}-grounded`}
                />

                {/* What's still open — unknown / unknowable split */}
                <div data-testid={`${testId}-still-open`}>
                  <div
                    className="text-[10px] uppercase tracking-widest font-semibold mb-2"
                    style={{ color: visual.fg, opacity: 0.78 }}
                  >
                    What's still open
                  </div>
                  <div
                    className="pl-3 space-y-2.5"
                    style={{ borderLeft: `2px solid ${visual.border}` }}
                  >
                    <div data-testid={`${testId}-unknown`}>
                      <div
                        className="text-[10px] uppercase tracking-wider font-medium mb-1"
                        style={{ color: "rgba(255,255,255,0.36)" }}
                      >
                        Could change with more information
                      </div>
                      <p
                        className="text-xs leading-relaxed"
                        style={{ color: "rgba(255,255,255,0.65)" }}
                      >
                        {view.advisoryReason.unknownItems}
                      </p>
                    </div>
                    <div data-testid={`${testId}-unknowable`}>
                      <div
                        className="text-[10px] uppercase tracking-wider font-medium mb-1"
                        style={{ color: "rgba(255,255,255,0.36)" }}
                      >
                        Cannot be known in advance
                      </div>
                      <p
                        className="text-xs leading-relaxed"
                        style={{ color: "rgba(255,255,255,0.65)" }}
                      >
                        {view.advisoryReason.unknowableItems}
                      </p>
                    </div>
                  </div>
                </div>

                <DetailRow
                  label="What would make this stronger"
                  body={view.advisoryReason.whatWouldStrengthen}
                  fg={visual.fg}
                  testId={`${testId}-would-strengthen`}
                />
                <DetailRow
                  label="How to use this"
                  body={view.advisoryReason.howToUseThis}
                  fg={visual.fg}
                  testId={`${testId}-how-to-use`}
                />

                <p
                  className="text-[10px] uppercase tracking-wider pt-1"
                  style={{ color: "rgba(255,255,255,0.25)" }}
                  data-testid={`${testId}-reason-code`}
                >
                  Reason code · {view.advisoryReason.resolvedCode}
                </p>
              </div>
            )}
          </div>
        )}

        {/* 7. Recommended next step + retry. The text line is suppressed for
            serious-withheld and failed states (publication-state.ts contract),
            but the functional retry button must still render for failed /
            withheld states when a host wires `onRetry`, so the box mounts when
            EITHER the text or the retry affordance is present. */}
        {(() => {
          const showRetry =
            !!onRetry &&
            (view.state === "failed" || view.state === "withheld");
          return view.recommendedNextStep || showRetry;
        })() && (
          <div
            className="rounded-lg px-3 py-2.5 space-y-2.5"
            style={{
              background: "rgba(0,0,0,0.16)",
              border: `1px solid ${visual.border}`,
            }}
            data-testid={`${testId}-next-step`}
          >
            {view.recommendedNextStep && (
              <>
                <div
                  className="text-[10px] uppercase tracking-widest font-semibold mb-1"
                  style={{ color: visual.fg, opacity: 0.75 }}
                >
                  Recommended next step
                </div>
                <p
                  className="text-xs leading-relaxed"
                  style={{ color: "rgba(255,255,255,0.72)" }}
                >
                  {view.recommendedNextStep}
                </p>
              </>
            )}
            {onRetry && (view.state === "failed" || view.state === "withheld") && (
              <button
                type="button"
                onClick={retryLoading ? undefined : onRetry}
                disabled={retryLoading}
                className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg transition-opacity hover:opacity-80 active:opacity-60 disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  background: "rgba(0,0,0,0.22)",
                  border: `1px solid ${visual.border}`,
                  color: visual.fg,
                }}
                data-testid={`button-${testId}-retry`}
              >
                <RotateCcw className={`w-3.5 h-3.5 ${retryLoading ? "animate-spin" : ""}`} />
                {retryLoading ? "Starting…" : retryButtonLabel(view.state, view.withheldVariant)}
              </button>
            )}
          </div>
        )}

        {/* 8. About this result — state comparison table */}
        <div data-testid={`${testId}-about-block`}>
          <button
            type="button"
            onClick={() => setAboutOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-wider rounded px-1.5 py-0.5 transition-opacity hover:opacity-70"
            style={{ color: "rgba(255,255,255,0.28)" }}
            aria-expanded={aboutOpen}
            aria-controls={aboutContentId}
            id={aboutTriggerId}
            data-testid={`button-${testId}-toggle-about`}
          >
            {aboutOpen ? (
              <ChevronUp className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
            About this result
          </button>

          {aboutOpen && (
            <div
              id={aboutContentId}
              role="region"
              aria-labelledby={aboutTriggerId}
              data-testid={`${testId}-about-content`}
            >
              <ComparisonTable fg={visual.fg} border={visual.border} />
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
