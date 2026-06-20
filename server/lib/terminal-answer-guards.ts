export function normalizePublicAnswerProbe(value: string | null | undefined): string {
  return (value ?? "")
    .replace(/[—–]/g, "-")
    .replace(/[""]/g, '"')
    .replace(/['']/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function isKnownWithholdEnvelope(value: string | null | undefined): boolean {
  return normalizePublicAnswerProbe(value).startsWith(
    "i can't release a reliable answer for this.",
  );
}

export function isQuestionBlindTask1282Fallback(
  value: string | null | undefined,
): boolean {
  const normalized = normalizePublicAnswerProbe(value);
  return (
    normalized.startsWith("## advisory - conditional analysis") &&
    normalized.includes(
      "low confidence - treat as a directional read, not a certified answer.",
    ) &&
    normalized.includes("proceed conditionally given the assumptions listed below") &&
    normalized.includes(
      "this is a conditional advisory produced when primary synthesis did not yield a certifiable answer.",
    )
  );
}

export function isKnownNonAnswerFinal(value: string | null | undefined): boolean {
  return isKnownWithholdEnvelope(value) || isQuestionBlindTask1282Fallback(value);
}
