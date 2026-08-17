export function normalizePublicAnswerProbe(input: string): string {
  return (input ?? "")
    .normalize("NFKC")
    .replace(/\r\n?/g, "\n")
    .replace(/—/g, "-")
    .replace(/[""]/g, '"')
    .replace(/['']/g, "'")
    .replace(/\u00A0/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim()
    .toLowerCase();
}

export function isKnownWithholdEnvelope(body: string): boolean {
  const normalized = normalizePublicAnswerProbe(body);
  return normalized.startsWith("i can't release a reliable answer for this.");
}

export function isQuestionBlindTask1282Fallback(body: string): boolean {
  const normalized = normalizePublicAnswerProbe(body);
  return normalized.startsWith("## advisory - personal reflection") === false
    && normalized.startsWith("## advisory - conditional analysis")
    && normalized.includes("low confidence - treat as a directional read")
    && normalized.includes("proceed conditionally given the assumptions listed below")
    && normalized.includes("this is a conditional advisory produced when primary synthesis did not yield a certifiable answer");
}

export function isKnownNonAnswerFinal(body: string): boolean {
  return isKnownWithholdEnvelope(body) || isQuestionBlindTask1282Fallback(body);
}
