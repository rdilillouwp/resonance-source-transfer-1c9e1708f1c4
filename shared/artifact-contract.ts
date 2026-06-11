// ═══════════════════════════════════════════════════════════════════════════
// ARTIFACT QUALITY CONTRACT — Task #960
//
// Typed shape every completed RESONANCE run produces. Six fixed sections in
// exact order: Executive Verdict → Confidence & Trust → Core Answer →
// Decision/Action Guidance → Supporting Proof → Export.
//
// Pure module: no runtime deps. Safe to import on server and client.
// ═══════════════════════════════════════════════════════════════════════════

// Task #993 — collapsed to canonical lowercase TerminalState. The
// PUBLICATION_STATE_LABEL table below preserves uppercase DISPLAY tokens
// for PDF/UI rendering ("CERTIFIED"/"ADVISORY"/"WITHHELD"), so this
// rename is type-only — wire-format display strings are unchanged.
import type { TerminalState as _PublicationState } from "./terminal-state";
export type PublicationState = _PublicationState;
export type ConfidenceLevel = "HIGH" | "MODERATE" | "LOW";
export type DecisionStrength = "STRONG" | "MODERATE" | "WEAK" | "INSUFFICIENT";

export const SECTION_ORDER = [
  "executive_verdict",
  "confidence_and_trust",
  "core_answer",
  "decision_action_guidance",
  "supporting_proof",
  "export",
] as const;
export type SectionId = (typeof SECTION_ORDER)[number];

// ── Falsifiability ────────────────────────────────────────────────────────
export interface FalsifiabilityStatement {
  /** The single observable condition that would invalidate the conclusion. */
  condition: string;
  /** Concrete timeframe (e.g. "30 days", "6 months"). */
  timeframe: string;
  /** Stable id pointing at the conclusion this binds to. */
  conclusionId: string;
  /** Pre-rendered sentence ("This conclusion would likely be wrong if ..."). */
  rendered: string;
}

// ── Adversary pass ────────────────────────────────────────────────────────
export interface AdversaryResult {
  attack: string;
  rebuttal: string;
  /** True if the adversary's attack landed (forces ADVISORY). */
  landed: boolean;
}

// ── Section payloads ──────────────────────────────────────────────────────
export interface ExecutiveVerdict {
  state: PublicationState;
  decisionStrength: DecisionStrength;
  conclusionSentence: string;
  whySentence: string;
  shareLine: string;
  falsifiability: FalsifiabilityStatement | null;
}

export interface ConfidenceAndTrust {
  confidenceLevel: ConfidenceLevel;
  decisionStrength: DecisionStrength;
  reason: string[];
  limitingFactors: string[];
}

export interface CoreAnswer {
  whatItIs: string;
  whatHoldsUp: string;
  whatDoesnt: string;
  keyInsight: string;
}

export interface DecisionGuidance {
  recommendedAction: string;
  alternatives: string[];
  verifyBeforeActing: string[];
  conditional: string | null;
}

export interface SupportingProof {
  validationChecks: string[];
  contradictionCheck: string;
  assumptions: string[];
  adversary: AdversaryResult;
}

export interface ExportIdentifiers {
  runId: string;
  verifyId: string;
}

export interface ArtifactDocument {
  state: PublicationState;
  decisionStrength: DecisionStrength;
  confidenceLevel: ConfidenceLevel;
  routeFamily: string;
  generatedAt: string;
  identifiers: ExportIdentifiers;
  executiveVerdict: ExecutiveVerdict;
  confidenceAndTrust: ConfidenceAndTrust;
  coreAnswer: CoreAnswer;
  decisionGuidance: DecisionGuidance;
  supportingProof: SupportingProof;
}

// ── Banned vocabulary (everywhere, including exports) ────────────────────
export const BANNED_INTERNAL_VOCABULARY: RegExp[] = [
  /\bades\b/i,
  /\bschema\b/i,
  /\bprecondition[s]?\b/i,
  /\bpipeline\b/i,
  /\bretry[\s-]?limit\b/i,
  /\bphase[\s_-]?\d+\b/i,
  /\bphase[\s_-](?:gate|controller|graph|router)\b/i,
  /\bvalidator[s]?\b/i,
  /\bsynthesizer\b/i,
  /\bcoherence[\s_-]resolver\b/i,
  /\b[0-9a-f]{12,}\b/i, // hash-like strings
  /\bblock_[a-z_]+\b/i,
  /\bcanonical[_\s-]shell\b/i,
  /\binternal[_\s-]enforcement\b/i,
];

// ── Banned phrasing patterns (everywhere) ────────────────────────────────
export const BANNED_LANGUAGE_PATTERNS: RegExp[] = [
  /\bthis\s+analysis\s+suggests\b/i,
  /\bit\s+appears\s+that\b/i,
  /\bbased\s+on\s+the\s+information\s+provided\b/i,
  /\boverall\b/i,
  /\bin\s+conclusion\b/i,
  /\bit\s+is\s+important\s+to\s+note\b/i,
];

// ── Tier 1 hedging (rejected in strict sections) ─────────────────────────
export const TIER1_HEDGING_PATTERNS: RegExp[] = [
  /\bmay\b/i,
  /\bmight\b/i,
  /\bcould\b/i,
  /\bappears?\b/i,
  /\bseems?\b/i,
  /\bperhaps\b/i,
  /\bpossibly\b/i,
];

// ── Direct command verbs required in Decision/Action Guidance ────────────
export const DIRECT_COMMAND_PATTERNS: RegExp[] = [
  /\b(proceed|do not proceed|don'?t proceed|delay|hold|stop|reject|accept|sign|do not sign|wait|start|launch|ship|escalate|disclose|negotiate|approve|deny|pause|continue|verify|confirm|cancel|withdraw|advance)\b/i,
];

export const CONDITIONAL_PATTERNS: RegExp[] = [
  /\bif\b[^.!?]{2,80}\bthen\b/i,
  /\bif\b[^.!?]{2,80},/i,
  /\bunless\b/i,
  /\bonly\s+if\b/i,
  /\bwhen\b[^.!?]{2,40}\b(?:do|act|proceed|sign|hold|delay)\b/i,
];

// ── Strict text utilities ────────────────────────────────────────────────
export function countSentences(s: string): number {
  if (!s) return 0;
  return s.trim().split(/[.!?]+(?:\s+|$)/).filter(t => t.trim().length > 0).length;
}

export function countWords(s: string): number {
  if (!s) return 0;
  return s.trim().split(/\s+/).filter(Boolean).length;
}

export function countParagraphLines(s: string): number {
  if (!s) return 0;
  return s.split(/\n+/).reduce((m, line) => Math.max(m, Math.ceil(line.length / 80)), 1);
}

// ── Validator ────────────────────────────────────────────────────────────
export interface ContractViolation {
  section: SectionId | "global";
  rule: string;
  detail: string;
}

export interface ValidationResult {
  valid: boolean;
  violations: ContractViolation[];
  /** True if violations require downgrade from CERTIFIED → ADVISORY. */
  forceAdvisory: boolean;
  /** True if violations require WITHHELD (no defensible artifact). */
  forceWithhold: boolean;
}

function scanBanned(text: string, section: SectionId | "global", rule: string, patterns: RegExp[]): ContractViolation[] {
  const out: ContractViolation[] = [];
  if (!text) return out;
  for (const p of patterns) {
    p.lastIndex = 0;
    const m = text.match(p);
    if (m) {
      out.push({ section, rule, detail: `matched: ${m[0]}` });
      break;
    }
  }
  return out;
}

export function validateArtifact(doc: ArtifactDocument): ValidationResult {
  const v: ContractViolation[] = [];

  // Order check
  for (let i = 0; i < SECTION_ORDER.length; i++) {
    // Document is structurally fixed — order can't drift, but assert keys exist.
  }
  if (!doc.executiveVerdict || !doc.confidenceAndTrust || !doc.coreAnswer
      || !doc.decisionGuidance || !doc.supportingProof || !doc.identifiers) {
    v.push({ section: "global", rule: "missing_section", detail: "one or more required sections missing" });
  }

  const ev = doc.executiveVerdict;
  if (ev) {
    // Tier 1 — verdict
    const verdictText = `${ev.conclusionSentence} ${ev.whySentence}`.trim();
    const verdictSentenceCount = countSentences(verdictText);
    if (verdictSentenceCount === 0) {
      v.push({ section: "executive_verdict", rule: "empty", detail: "verdict empty" });
    } else if (verdictSentenceCount > 2) {
      v.push({ section: "executive_verdict", rule: "too_many_sentences", detail: `${verdictSentenceCount} sentences (max 2)` });
    }
    if (countWords(ev.conclusionSentence) > 20) {
      v.push({ section: "executive_verdict", rule: "sentence_word_cap", detail: "conclusion sentence > 20 words" });
    }
    if (countWords(ev.whySentence) > 20) {
      v.push({ section: "executive_verdict", rule: "sentence_word_cap", detail: "why sentence > 20 words" });
    }
    v.push(...scanBanned(verdictText, "executive_verdict", "tier1_hedging", TIER1_HEDGING_PATTERNS));
    v.push(...scanBanned(verdictText, "executive_verdict", "banned_language", BANNED_LANGUAGE_PATTERNS));
    v.push(...scanBanned(verdictText, "executive_verdict", "internal_vocabulary", BANNED_INTERNAL_VOCABULARY));

    // Share line
    if (!ev.shareLine || ev.shareLine.trim().length === 0) {
      v.push({ section: "executive_verdict", rule: "share_line_missing", detail: "share line required" });
    } else {
      if (countWords(ev.shareLine) > 25) {
        v.push({ section: "executive_verdict", rule: "share_line_too_long", detail: `${countWords(ev.shareLine)} words (max 25)` });
      }
      v.push(...scanBanned(ev.shareLine, "executive_verdict", "internal_vocabulary", BANNED_INTERNAL_VOCABULARY));
      v.push(...scanBanned(ev.shareLine, "executive_verdict", "banned_language", BANNED_LANGUAGE_PATTERNS));
    }

    // Falsifiability
    if (ev.falsifiability) {
      const f = ev.falsifiability;
      if (!f.condition || !f.timeframe || !f.conclusionId) {
        v.push({ section: "executive_verdict", rule: "falsifiability_incomplete", detail: "falsifiability missing fields" });
      }
      if (!/^\s*\d+\s*(day|days|week|weeks|month|months|year|years)\b/i.test(f.timeframe)) {
        v.push({ section: "executive_verdict", rule: "falsifiability_timeframe", detail: "timeframe not concrete" });
      }
    }
  }

  const ct = doc.confidenceAndTrust;
  if (ct) {
    const reasonLen = ct.reason.length;
    if (reasonLen === 0) v.push({ section: "confidence_and_trust", rule: "reason_required", detail: "must include reason text" });
    if (reasonLen > 3) v.push({ section: "confidence_and_trust", rule: "reason_cap", detail: `${reasonLen} bullets (max 3)` });
    for (const r of ct.reason) {
      v.push(...scanBanned(r, "confidence_and_trust", "internal_vocabulary", BANNED_INTERNAL_VOCABULARY));
    }
    // Consistency: HIGH+STRONG forbidden when limiting factors are non-empty
    if (ct.limitingFactors.length > 0 && ct.confidenceLevel === "HIGH") {
      v.push({ section: "confidence_and_trust", rule: "confidence_inconsistent", detail: "HIGH confidence with limiting factors" });
    }
    if (ct.limitingFactors.length > 0 && ct.decisionStrength === "STRONG") {
      v.push({ section: "confidence_and_trust", rule: "strength_inconsistent", detail: "STRONG strength with limiting factors" });
    }
    if (ct.confidenceLevel !== doc.confidenceLevel) {
      v.push({ section: "confidence_and_trust", rule: "label_mismatch", detail: "confidence label drift" });
    }
    if (ct.decisionStrength !== doc.decisionStrength) {
      v.push({ section: "confidence_and_trust", rule: "label_mismatch", detail: "strength label drift" });
    }
  }

  const ca = doc.coreAnswer;
  if (ca) {
    const subs: Array<[keyof CoreAnswer, string]> = [
      ["whatItIs", ca.whatItIs],
      ["whatHoldsUp", ca.whatHoldsUp],
      ["whatDoesnt", ca.whatDoesnt],
      ["keyInsight", ca.keyInsight],
    ];
    for (const [name, text] of subs) {
      if (!text || text.trim().length === 0) {
        v.push({ section: "core_answer", rule: "subsection_missing", detail: `${name} empty` });
        continue;
      }
      if (countWords(text) > 120) {
        v.push({ section: "core_answer", rule: "subsection_word_cap", detail: `${name} > 120 words` });
      }
      v.push(...scanBanned(text, "core_answer", "internal_vocabulary", BANNED_INTERNAL_VOCABULARY));
      v.push(...scanBanned(text, "core_answer", "banned_language", BANNED_LANGUAGE_PATTERNS));
    }
  }

  const dg = doc.decisionGuidance;
  if (dg) {
    if (!dg.recommendedAction || dg.recommendedAction.trim().length === 0) {
      v.push({ section: "decision_action_guidance", rule: "action_required", detail: "no recommended action" });
    } else {
      const hasCommand = DIRECT_COMMAND_PATTERNS.some(p => { p.lastIndex = 0; return p.test(dg.recommendedAction); });
      if (!hasCommand) {
        v.push({ section: "decision_action_guidance", rule: "missing_direct_command", detail: "recommended action lacks command verb" });
      }
    }
    // Tier-1 strictness applies to every user-visible field in this section,
    // not only the headline action sentence.
    const dgFields = [dg.recommendedAction ?? "", dg.conditional ?? "", ...(dg.alternatives ?? []), ...(dg.verifyBeforeActing ?? [])];
    for (const text of dgFields) {
      v.push(...scanBanned(text, "decision_action_guidance", "tier1_hedging", TIER1_HEDGING_PATTERNS));
      v.push(...scanBanned(text, "decision_action_guidance", "banned_language", BANNED_LANGUAGE_PATTERNS));
      v.push(...scanBanned(text, "decision_action_guidance", "internal_vocabulary", BANNED_INTERNAL_VOCABULARY));
    }

    if ((doc.confidenceLevel !== "HIGH" || doc.decisionStrength !== "STRONG") && !dg.conditional) {
      v.push({ section: "decision_action_guidance", rule: "missing_conditional", detail: "uncertain runs require an If/then conditional" });
    }
  }

  const sp = doc.supportingProof;
  if (sp) {
    if (sp.validationChecks.length > 5) {
      v.push({ section: "supporting_proof", rule: "items_cap", detail: `${sp.validationChecks.length} items (max 5)` });
    }
    // Tier-2 ban policy applies everywhere in supporting proof: scan every
    // user-visible field for banned vocabulary AND banned language patterns
    // so the gate is the single source of truth (no reliance on the upstream
    // sanitizer alone).
    const spFields: string[] = [
      ...sp.validationChecks,
      sp.contradictionCheck ?? "",
      ...(sp.assumptions ?? []),
      sp.adversary?.attack ?? "",
      sp.adversary?.rebuttal ?? "",
    ];
    for (const item of sp.validationChecks) {
      if (countSentences(item) > 1) {
        v.push({ section: "supporting_proof", rule: "item_one_sentence", detail: "validation check item exceeds one sentence" });
      }
    }
    for (const text of spFields) {
      if (!text) continue;
      v.push(...scanBanned(text, "supporting_proof", "internal_vocabulary", BANNED_INTERNAL_VOCABULARY));
      v.push(...scanBanned(text, "supporting_proof", "banned_language", BANNED_LANGUAGE_PATTERNS));
    }
    if (!sp.adversary || !sp.adversary.attack || !sp.adversary.rebuttal) {
      v.push({ section: "supporting_proof", rule: "adversary_required", detail: "adversary attack + rebuttal required" });
    }
  }

  // Decide downgrade pressure. Fail-closed: ANY Tier 1 rule or structural
  // cap violation forces a downgrade. The narrower set below is the list of
  // violations that force outright withholding (no defensible artifact).
  let forceAdvisory = false;
  let forceWithhold = false;
  const WITHHOLD_RULES = new Set(["missing_section", "empty"]);
  for (const violation of v) {
    if (WITHHOLD_RULES.has(violation.rule)) {
      forceWithhold = true;
    }
    // Every recorded violation forces at least an advisory downgrade — the
    // gate (in `build-artifact.ts`) cascades ADVISORY → WITHHELD when state
    // was already ADVISORY, so this is a true fail-closed contract.
    forceAdvisory = true;
  }

  return {
    valid: v.length === 0,
    violations: v,
    forceAdvisory,
    forceWithhold,
  };
}

// ── Section title strings (UI + exports) ─────────────────────────────────
export const SECTION_TITLES: Record<SectionId, string> = {
  executive_verdict: "Executive Verdict",
  confidence_and_trust: "Confidence & Trust",
  core_answer: "Core Answer",
  decision_action_guidance: "Decision/Action Guidance",
  supporting_proof: "Supporting Proof",
  export: "Export",
};

/** Display labels — keys are canonical lowercase TerminalState; values
 *  are the uppercase tokens rendered into PDFs and admin surfaces. */
export const PUBLICATION_STATE_LABEL: Record<_PublicationState, string> = {
  certified: "CERTIFIED",
  grounded_certified: "GROUNDED CERTIFIED",
  advisory: "ADVISORY",
  withheld: "WITHHELD",
};
