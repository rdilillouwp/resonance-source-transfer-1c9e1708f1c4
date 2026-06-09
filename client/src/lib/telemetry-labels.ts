export const PUBLIC_EVENT_LABELS: Record<string, string> = {
  retry_scheduled:       "Retrying a step that needs more work",
  module_started:        "Starting the next analysis step",
  module_completed:      "Completed an analysis step",
  phase_started:         "Analyzing this part of the question",
  phase_completed:       "Finished part of the analysis",
  synthesis_started:     "Building the final answer",
  synthesis_completed:   "Final answer prepared",
  finalization_started:  "Checking whether the answer can be released",
  finalization_completed:"Analysis complete",
  phase_retried:         "Retrying a step that needs more work",
  phase_skipped:         "Step skipped",
  phase_failed:          "Step incomplete",
  phase_hardlocked:      "Review required",
  run_started:           "Analysis started",
  run_completed:         "Analysis complete",
  run_failed:            "Analysis could not complete",
  retry_exhausted:       "Completed review of a step",
};

export function sanitizeEventLabel(eventType: string, isAdmin: boolean): string {
  if (isAdmin) return eventType;
  return PUBLIC_EVENT_LABELS[eventType] ?? "Analysis update";
}

export function sanitizePhaseName(phaseName: string | undefined, isAdmin: boolean): string | null {
  if (!phaseName) return null;
  if (isAdmin) return phaseName;
  return null;
}
