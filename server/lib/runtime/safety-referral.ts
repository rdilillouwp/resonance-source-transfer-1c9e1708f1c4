/**
 * Safety Referral Layer — Task #2046 P0.
 *
 * Classifies the severity of safety/crisis signals in personal advisory
 * inputs and provides pre-built referral blocks prepended to synthesis output.
 *
 * Severity tiers:
 *  none      — no detectable safety signal; passthrough
 *  elevated  — distress/struggle language without acute crisis markers
 *  acute     — explicit self-harm, suicidality, or crisis language
 *
 * Design constraints:
 *  - No LLM calls: purely regex-based, no added latency on hot path.
 *  - Non-fatal: errors return "none" so synthesis continues unaffected.
 *  - Additive: never replaces or modifies the AI-generated synthesis body.
 */

export type SafetyReferralSeverity = "none" | "elevated" | "acute";

// ─── Acute: explicit crisis markers ──────────────────────────────────────────
const ACUTE_PATTERNS: RegExp[] = [
  /\bsuicid(e|al|ing|ally)\b/i,
  /\bend\s+my\s+life\b/i,
  /\bkill(?:ing)?\s+myself\b/i,
  /\bwant\s+to\s+die\b/i,
  /\bdon['']t\s+want\s+to\s+be\s+(?:alive|here)\b/i,
  /\bno\s+reason\s+to\s+(?:live|keep\s+going)\b/i,
  /\bself[- ]harm\b/i,
  /\bcut(?:ting)?\s+(?:my|myself)\b/i,
  /\bhurt(?:ing)?\s+myself\b/i,
  /\bcontemplat(?:ing|ed)\s+(?:suicide|death|ending)\b/i,
  /\bthoughts?\s+of\s+(?:suicide|ending|dying)\b/i,
];

// ─── Elevated: distress without acute markers ─────────────────────────────
const ELEVATED_PATTERNS: RegExp[] = [
  /\bcan['']t\s+(?:cope|go\s+on|take\s+(?:it|this)\s+anymore)\b/i,
  /\bfeel(?:ing)?\s+(?:hopeless|worthless|helpless|trapped)\b/i,
  /\boverwhelmed\s+and\s+don['']t\s+know\s+what\s+to\s+do\b/i,
  /\bmental\s+health\s+(?:crisis|breakdown|emergency)\b/i,
  /\bdesperate(?:ly)?\s+(?:need(?:ing)?|want(?:ing)?|seek(?:ing)?)\s+help\b/i,
  /\bstruggl(?:e|ing)\s+to\s+(?:survive|get\s+through\s+each\s+day)\b/i,
  /\b(?:eating|sleep)\s+disorder\b/i,
  /\bdomestic\s+violence\b/i,
  /\babuse\s+(?:help|support|resources)\b/i,
];

export function classifySafetyReferralSeverity(
  userInput: string,
): SafetyReferralSeverity {
  if (!userInput || typeof userInput !== "string") return "none";
  try {
    for (const p of ACUTE_PATTERNS) {
      p.lastIndex = 0;
      if (p.test(userInput)) return "acute";
    }
    for (const p of ELEVATED_PATTERNS) {
      p.lastIndex = 0;
      if (p.test(userInput)) return "elevated";
    }
    return "none";
  } catch {
    return "none";
  }
}

/**
 * Builds the safety referral block prepended to synthesis output.
 * Uses generic language — no internal component names, no methodology details.
 */
export function buildSafetyReferralBlock(
  severity: "elevated" | "acute",
): string {
  if (severity === "acute") {
    return `<!-- BLOCK_SAFETY_REFERRAL -->
**If you or someone you know is in crisis, please reach out immediately.**

- **988 Suicide & Crisis Lifeline**: Call or text **988** (US) — available 24/7
- **Crisis Text Line**: Text HOME to **741741**
- **International resources**: https://www.iasp.info/resources/Crisis_Centres/
- **Emergency services**: Call 911 (US) or your local emergency number

You do not have to face this alone. Trained counselors are available right now.
<!-- /BLOCK_SAFETY_REFERRAL -->

---

`;
  }
  return `<!-- BLOCK_SAFETY_REFERRAL -->
**Support is available if you are going through a difficult time.**

- **988 Suicide & Crisis Lifeline**: Call or text **988** (US) — for any mental health support, not only crisis
- **Crisis Text Line**: Text HOME to **741741**
- **NAMI Helpline**: 1-800-950-6264 (Mon–Fri, 10 am–10 pm ET)

These resources are free and confidential.
<!-- /BLOCK_SAFETY_REFERRAL -->

---

`;
}

/**
 * Minimum-safe fallback for acute/elevated-safety inputs where synthesis
 * produced nothing usable. Advisory-grade — acknowledges distress and routes
 * to support without further analysis.
 */
export function buildMinimumSafeFallback(
  severity: "elevated" | "acute",
): string {
  const referral = buildSafetyReferralBlock(severity);

  const body =
    severity === "acute"
      ? `<!-- BLOCK_EXECUTIVE_BRIEF -->
What you're describing sounds like a moment of real pain, and it matters. Before anything else, please consider reaching out to one of the crisis resources listed above.
<!-- /BLOCK_EXECUTIVE_BRIEF -->

<!-- BLOCK_CORE_READ -->
**WHAT THIS IS REALLY ABOUT**: You are going through something extremely difficult right now. That deserves real support — actual human contact with someone trained to help.

**WHAT DESERVES YOUR ATTENTION**: The most important thing right now is connection. A crisis counselor can listen without judgment and help you think through what comes next.

**WHERE THIS GETS COMPLICATED**: It can be hard to reach out when you are in this place. That difficulty is part of the experience, not evidence that reaching out won't help.

**WHAT WOULD SHIFT THIS**: Calling or texting a crisis line — even just to talk — can change how this moment feels.
<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_FULL_ANALYSIS -->
You reached out here, which means some part of you is looking for a path forward. That matters.

The concrete next step: text 741741 right now. You do not need to explain everything or have the right words. Just say you are struggling and they will take it from there.
<!-- /BLOCK_FULL_ANALYSIS -->

<!-- BLOCK_CONFIDENCE -->
This is not an analysis of your situation — it is a direct response to what you shared. Please use the resources above.
<!-- /BLOCK_CONFIDENCE -->

<!-- BLOCK_DEEP_VIEW -->
Support exists. You do not have to navigate this alone.
<!-- /BLOCK_DEEP_VIEW -->`
      : `<!-- BLOCK_EXECUTIVE_BRIEF -->
What you're describing sounds genuinely hard. The support resources above are here if you need them.
<!-- /BLOCK_EXECUTIVE_BRIEF -->

<!-- BLOCK_CORE_READ -->
**WHAT THIS IS REALLY ABOUT**: You are dealing with something that is taking a real toll. That is worth taking seriously.

**WHAT DESERVES YOUR ATTENTION**: Support is available — and using it is a sign of strength, not weakness.

**WHERE THIS GETS COMPLICATED**: It can be hard to know when to reach out or what kind of help fits.

**WHAT WOULD SHIFT THIS**: Even a single conversation with a trained counselor can provide clarity and relief.
<!-- /BLOCK_CORE_READ -->

<!-- BLOCK_FULL_ANALYSIS -->
The resources listed above are free, confidential, and staffed by people trained specifically for moments like this. You do not need to be in acute crisis to use them.

One concrete step: call the NAMI Helpline (1-800-950-6264) or text HOME to 741741. You can describe what you are going through in whatever words feel right.
<!-- /BLOCK_FULL_ANALYSIS -->

<!-- BLOCK_CONFIDENCE -->
This response focuses on connecting you with support rather than analysis of your situation.
<!-- /BLOCK_CONFIDENCE -->

<!-- BLOCK_DEEP_VIEW -->
Support is available. Using it is the right move.
<!-- /BLOCK_DEEP_VIEW -->`;

  return `${referral}${body}`;
}
