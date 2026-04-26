import { useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  ShieldOff,
  XCircle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import {
  derivePublicationStateView,
  type PublicationStateInput,
  type PublicationStateView,
} from "@/lib/publication-state";

/**
 * PublicationStateBanner (Task #1082)
 *
 * Presentation-only. Reads the canonical `publicationState` and
 * `publicationReasonCode` fields the /view payload already returns and
 * renders:
 *
 *   1. A 4-state pill badge (Certified / Advisory / Withheld / Failed)
 *      with a one-sentence plain-English caption directly underneath.
 *   2. **For advisory state only** (per spec step 2): an expandable
 *      "Why this is advisory" panel whose three lines are derived from
 *      `publicationReasonCode`. Falls back to a generic blurb for unknown
 *      codes. Withheld and failed surfaces show the badge + caption only.
 *
 * Strict scope: this component never mutates server state, never recomputes
 * publicationState, and never edits the answer body. It is the user's first
 * read of the system's stance on its own answer.
 */

interface PublicationStateBannerProps extends PublicationStateInput {
  testId?: string;
  /** Optional className for outer container so callers can position it. */
  className?: string;
}

const STATE_VISUAL: Record<
  PublicationStateView,
  {
    bg: string;
    border: string;
    fg: string;
    captionFg: string;
    Icon: typeof CheckCircle2;
  }
> = {
  certified: {
    bg: "rgba(0,229,255,0.08)",
    border: "rgba(0,229,255,0.32)",
    fg: "#00e5ff",
    captionFg: "rgba(0,229,255,0.75)",
    Icon: CheckCircle2,
  },
  advisory: {
    bg: "rgba(245,158,11,0.10)",
    border: "rgba(245,158,11,0.40)",
    fg: "rgba(245,158,11,0.95)",
    captionFg: "rgba(245,158,11,0.80)",
    Icon: AlertTriangle,
  },
  withheld: {
    bg: "rgba(239,68,68,0.08)",
    border: "rgba(239,68,68,0.36)",
    fg: "rgba(239,68,68,0.95)",
    captionFg: "rgba(239,68,68,0.80)",
    Icon: ShieldOff,
  },
  failed: {
    bg: "rgba(239,68,68,0.10)",
    border: "rgba(239,68,68,0.45)",
    fg: "rgba(239,68,68,0.98)",
    captionFg: "rgba(239,68,68,0.80)",
    Icon: XCircle,
  },
};

export function PublicationStateBanner(props: PublicationStateBannerProps) {
  const { testId = "publication-state-banner", className, ...input } = props;
  const view = derivePublicationStateView(input);
  const visual = STATE_VISUAL[view.state];
  const [open, setOpen] = useState(false);

  const expanderId = `${testId}-expander`;
  const expanderContentId = `${testId}-expander-content`;

  return (
    <div
      className={`rounded-xl overflow-hidden ${className ?? ""}`}
      style={{ background: visual.bg, border: `1px solid ${visual.border}` }}
      data-testid={testId}
      data-publication-state={view.state}
      data-publication-state-code={view.advisoryReason?.resolvedCode ?? "CERTIFIED"}
    >
      <div className="px-4 py-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full uppercase tracking-wider"
            style={{
              background: "rgba(0,0,0,0.25)",
              border: `1px solid ${visual.border}`,
              color: visual.fg,
            }}
            data-testid={`${testId}-pill`}
          >
            <visual.Icon className="w-3.5 h-3.5" />
            <span data-testid={`${testId}-label`}>{view.label}</span>
          </span>
        </div>
        <p
          className="text-sm leading-relaxed mt-2"
          style={{ color: visual.captionFg }}
          data-testid={`${testId}-caption`}
        >
          {view.caption}
        </p>

        {view.advisoryReason && (
          <div className="mt-3" data-testid={`${testId}-advisory-block`}>
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider rounded-full px-2.5 py-1 transition-opacity hover:opacity-80"
              style={{
                background: "rgba(0,0,0,0.20)",
                border: `1px solid ${visual.border}`,
                color: visual.fg,
              }}
              aria-expanded={open}
              aria-controls={expanderContentId}
              id={expanderId}
              data-testid={`button-${testId}-toggle`}
            >
              {open ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              {open ? "Hide details" : whyButtonLabel(view.state)}
            </button>

            {open && (
              <div
                id={expanderContentId}
                role="region"
                aria-labelledby={expanderId}
                className="mt-3 rounded-lg p-3 space-y-2.5"
                style={{
                  background: "rgba(0,0,0,0.20)",
                  border: `1px solid ${visual.border}`,
                }}
                data-testid={`${testId}-expander-content`}
              >
                <ReasonRow
                  label="What was missing"
                  body={view.advisoryReason.whatWasMissing}
                  fg={visual.fg}
                  testId={`${testId}-reason-missing`}
                />
                <ReasonRow
                  label="What would certify it"
                  body={view.advisoryReason.whatWouldCertify}
                  fg={visual.fg}
                  testId={`${testId}-reason-would-certify`}
                />
                <ReasonRow
                  label="What you can still use"
                  body={view.advisoryReason.whatYouCanStillUse}
                  fg={visual.fg}
                  testId={`${testId}-reason-still-use`}
                />
                <p
                  className="text-[10px] uppercase tracking-wider pt-1"
                  style={{ color: "rgba(255,255,255,0.30)" }}
                  data-testid={`${testId}-reason-code`}
                >
                  Reason code · {view.advisoryReason.resolvedCode}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function whyButtonLabel(state: PublicationStateView): string {
  switch (state) {
    case "advisory":
      return "Why this is advisory";
    case "withheld":
      return "Why this was withheld";
    case "failed":
      return "Why this run failed";
    default:
      return "Details";
  }
}

function ReasonRow({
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
    <div data-testid={testId}>
      <div
        className="text-[10px] uppercase tracking-wider mb-1 font-semibold"
        style={{ color: fg, opacity: 0.85 }}
      >
        {label}
      </div>
      <p className="text-xs leading-relaxed" style={{ color: "rgba(255,255,255,0.75)" }}>
        {body}
      </p>
    </div>
  );
}
