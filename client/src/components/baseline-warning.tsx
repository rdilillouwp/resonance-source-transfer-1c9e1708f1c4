import { useId } from "react";
import { AlertTriangle, Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

// Task #1100 + Task #1193: Baseline unvalidated UX enforcement.
// Surfaces the EXACT spec text on every raw-baseline rendering surface so a
// first-time viewer immediately understands the left side is raw and
// unverified. Text is intentionally not paraphrased.
//
// Task #1193 binding contract — Baseline display contract:
//   Heading: "Raw Standard AI Output — Unvalidated Comparison"
//   Body:    "This is the raw baseline response shown only for comparison.
//             It has not passed the RESONANCE validation, truth-integrity,
//             or publication controls. Do not treat it as the approved
//             answer."
// Every public render of `standardOutput` must surface this warning. The
// suppression list is therefore narrowed to `unavailable` only — every
// other source type (raw / formatted / summary / fallback /
// recovered_partial) still represents a non-validated baseline body and
// must carry the warning.

const WARNING_HEADING = "Raw Standard AI Output — Unvalidated Comparison";
const WARNING_BODY =
  "This is the raw baseline response shown only for comparison. It has not passed the RESONANCE validation, truth-integrity, or publication controls. Do not treat it as the approved answer.";
const WARNING_TOOLTIP =
  "Baseline output is shown for comparison only. It bypasses RESONANCE validation, truth-integrity, and publication controls. The approved protocol answer is rendered separately.";

// Only suppress when there is no baseline body to render at all.
const SUPPRESSED_SOURCE_TYPES = new Set(["unavailable"]);

export function shouldShowBaselineWarning(sourceType?: string | null): boolean {
  if (!sourceType) return true;
  return !SUPPRESSED_SOURCE_TYPES.has(sourceType);
}

export interface BaselineUnvalidatedWarningProps {
  sourceType?: string | null;
  variant?: "panel" | "compact";
  className?: string;
}

export function BaselineUnvalidatedWarning({
  sourceType,
  variant = "panel",
  className,
}: BaselineUnvalidatedWarningProps) {
  const headingId = useId();
  const bodyId = useId();
  const tooltipId = useId();

  if (!shouldShowBaselineWarning(sourceType)) return null;

  const isCompact = variant === "compact";
  const containerClasses = [
    "rounded-md border flex flex-col gap-1.5",
    isCompact ? "px-2.5 py-2" : "px-3 py-2.5",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      role="note"
      aria-labelledby={headingId}
      aria-describedby={`${bodyId} ${tooltipId}`}
      className={containerClasses}
      style={{
        background: "rgba(245,158,11,0.06)",
        borderColor: "rgba(245,158,11,0.30)",
      }}
      data-testid="baseline-unvalidated-warning"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle
          className={isCompact ? "w-3 h-3 shrink-0 mt-0.5" : "w-3.5 h-3.5 shrink-0 mt-0.5"}
          style={{ color: "rgba(245,158,11,0.85)" }}
          aria-hidden="true"
        />
        <div className="flex-1 min-w-0 flex flex-col gap-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              id={headingId}
              className={`${isCompact ? "text-[11px]" : "text-[12px]"} font-semibold tracking-wide`}
              style={{ color: "rgba(245,158,11,0.95)" }}
              data-testid="baseline-warning-heading"
            >
              {WARNING_HEADING}
            </span>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label="More information about unvalidated model output"
                  className="inline-flex items-center justify-center rounded-full focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-400/70"
                  style={{ color: "rgba(245,158,11,0.75)" }}
                  data-testid="baseline-warning-info"
                >
                  <Info className="w-3 h-3" aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent
                id={tooltipId}
                role="tooltip"
                side="top"
                className="max-w-xs text-xs leading-relaxed"
                data-testid="baseline-warning-tooltip"
              >
                {WARNING_TOOLTIP}
              </TooltipContent>
            </Tooltip>
          </div>
          <p
            id={bodyId}
            className={`${isCompact ? "text-[10px]" : "text-[11px]"} leading-snug font-mono`}
            style={{ color: "rgba(245,158,11,0.78)" }}
            data-testid="baseline-warning-body"
          >
            {WARNING_BODY}
          </p>
        </div>
      </div>
    </div>
  );
}

export const BASELINE_WARNING_TEXT = {
  heading: WARNING_HEADING,
  body: WARNING_BODY,
  tooltip: WARNING_TOOLTIP,
};
