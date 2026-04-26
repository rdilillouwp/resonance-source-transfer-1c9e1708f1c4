import type { ReactNode } from "react";
import { classifyTone, type ToneInput, type ToneMode } from "@/lib/publication-state";

/**
 * ToneAdapter (Task #1082)
 *
 * Presentation-only wrapper that applies one of three tone CSS classes
 * around the answer body:
 *
 *   - tone-analytic   (default; visually identical to the existing layout)
 *   - tone-reflective (softer opener, looser typography, less heavy bullet
 *                      hierarchy — for relational / personal prompts)
 *   - tone-supportive (calm, single-column, no aggressive headings —
 *                      for safety / crisis prompts)
 *
 * The body markdown itself is never rewritten by this component. Only the
 * surrounding chrome and CSS class change. The classes themselves are
 * defined in client/src/index.css and lean on the existing color tokens.
 */
interface ToneAdapterProps extends ToneInput {
  children: ReactNode;
  /** Override the auto-classifier (mainly for tests / Storybook). */
  forceTone?: ToneMode;
  testId?: string;
}

export function ToneAdapter({
  children,
  routeProfile,
  forceTone,
  testId = "tone-adapter",
}: ToneAdapterProps) {
  const tone = forceTone ?? classifyTone({ routeProfile });
  return (
    <div
      className={`tone-${tone}`}
      data-tone={tone}
      data-tone-mode={tone}
      data-testid={testId}
    >
      {children}
    </div>
  );
}
