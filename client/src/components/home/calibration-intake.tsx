import { useState, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { Loader2, ArrowRight, Check } from "lucide-react";

const TONE_OPTIONS = [
  {
    key: "A",
    label: "CLEAN / DIRECT",
    text: "People struggle with change because it introduces uncertainty. Most people rely on predictability, so even negative situations can feel safer than unfamiliar ones.",
  },
  {
    key: "B",
    label: "LOGICAL / STRUCTURED",
    text: "Change forces the brain to re-evaluate patterns it has already optimized. Resistance is often a result of cognitive efficiency\u2014maintaining existing systems is easier than rebuilding them.",
  },
  {
    key: "C",
    label: "REFLECTIVE / PERSONAL",
    text: "Change is difficult because it asks us to let go of something we\u2019ve already built around, even if it\u2019s no longer working. It\u2019s not just change\u2014it\u2019s loss.",
  },
  {
    key: "D",
    label: "PATTERN / INSIGHT",
    text: "People don\u2019t resist change itself\u2014they resist the identity shift that comes with it. What looks like hesitation is often the preservation of a familiar self.",
  },
  {
    key: "E",
    label: "RAW / UNFILTERED",
    text: "People struggle with change because it forces them to admit something isn\u2019t working\u2014and most will avoid that realization as long as possible.",
  },
];

const CONTEXT_OPTIONS = [
  "Work / professional",
  "Personal thinking / decisions",
  "Learning / skill building",
  "Creative / ideas",
  "Something specific",
];

const WORK_TYPE_OPTIONS = [
  "Analysis / strategy",
  "Helping people (clients, patients, etc.)",
  "Technical / building",
  "Communication / writing",
  "Leadership / decisions",
  "Other",
];

interface QuestionDef {
  id: string;
  text: string;
  options?: string[];
  freeText?: boolean;
  category: "primary" | "secondary" | "cross" | "anchor";
}

const QUESTION_BANK: Record<string, QuestionDef[]> = {
  "Work / professional": [
    {
      id: "work_q1",
      text: "Where do you feel the most friction in your work right now?",
      options: ["Getting clear answers", "Managing complexity", "Understanding people deeply", "Making the right call under pressure"],
      category: "primary",
    },
    {
      id: "work_q2",
      text: "When working with someone, what matters more?",
      options: ["Clear direction", "Accuracy", "Emotional understanding", "Seeing what's underneath"],
      category: "primary",
    },
  ],
  "Personal thinking / decisions": [
    {
      id: "personal_q1",
      text: "When you're thinking something through for yourself, what helps most?",
      options: ["A clear answer", "A structured breakdown", "A new perspective", "Something that reveals what I'm missing"],
      category: "primary",
    },
    {
      id: "personal_q2",
      text: "What usually causes you to second-guess yourself?",
      options: ["Lack of clarity", "Too many variables", "Emotional uncertainty", "Something not feeling right"],
      category: "primary",
    },
  ],
  "Learning / skill building": [
    {
      id: "learning_q1",
      text: "When you're learning something new, what frustrates you most?",
      options: ["Lack of structure", "Too much theory, not enough practice", "Not knowing what I don't know", "Feeling like I'm not progressing"],
      category: "primary",
    },
    {
      id: "learning_q2",
      text: "What kind of feedback helps you improve fastest?",
      options: ["Direct correction", "Step-by-step guidance", "Seeing examples", "Understanding the why behind mistakes"],
      category: "primary",
    },
  ],
  "Creative / ideas": [
    {
      id: "creative_q1",
      text: "When you're generating ideas, what do you need most?",
      options: ["Constraints to work within", "Freedom to explore", "Someone to bounce off", "A way to filter what's worth pursuing"],
      category: "primary",
    },
    {
      id: "creative_q2",
      text: "What usually kills a creative idea for you?",
      options: ["Overthinking it", "Lack of validation", "Not knowing where to start", "Losing momentum"],
      category: "primary",
    },
  ],
  "Something specific": [
    {
      id: "specific_q1",
      text: "What's the core challenge you're trying to solve?",
      options: ["Clarity on a decision", "Building something specific", "Understanding a situation", "Finding a new approach"],
      category: "primary",
    },
    {
      id: "specific_q2",
      text: "What's been the biggest obstacle so far?",
      options: ["Not enough information", "Too many options", "Emotional complexity", "Not knowing where to start"],
      category: "primary",
    },
  ],
};

const SECONDARY_QUESTIONS: Record<string, QuestionDef[]> = {
  "Work / professional": [
    {
      id: "work_sec_q1",
      text: "What would change if your work responses were sharper?",
      options: ["Better decisions", "Less wasted time", "More confident communication", "Deeper understanding of situations"],
      category: "secondary",
    },
    {
      id: "work_sec_q2",
      text: "When you face a tough work decision, what do you reach for first?",
      options: ["Data and evidence", "A trusted opinion", "My own instincts", "A framework or process"],
      category: "secondary",
    },
  ],
  "Personal thinking / decisions": [
    {
      id: "personal_sec_q1",
      text: "When a personal decision feels heavy, what usually helps?",
      options: ["Talking it out", "Sitting with it", "Writing it down", "Reframing it"],
      category: "secondary",
    },
    {
      id: "personal_sec_q2",
      text: "What do you tend to avoid when making a personal decision?",
      options: ["Confronting the real issue", "Asking for input", "Committing too early", "Letting emotions lead"],
      category: "secondary",
    },
  ],
  "Learning / skill building": [
    {
      id: "learning_sec_q1",
      text: "What signals tell you that you've truly understood something?",
      options: ["I can explain it simply", "I can apply it without thinking", "I see connections to other things", "It changes how I see the problem"],
      category: "secondary",
    },
    {
      id: "learning_sec_q2",
      text: "When do you feel most confident in what you've learned?",
      options: ["After repeated practice", "When I can teach it", "When it clicks intuitively", "When I apply it successfully"],
      category: "secondary",
    },
  ],
  "Creative / ideas": [
    {
      id: "creative_sec_q1",
      text: "What happens to most of your creative ideas?",
      options: ["They stay half-formed", "They get diluted by feedback", "They lose urgency over time", "They evolve into something different"],
      category: "secondary",
    },
    {
      id: "creative_sec_q2",
      text: "When you're stuck creatively, what tends to unlock things?",
      options: ["Stepping away", "Talking to someone", "Exploring adjacent ideas", "Starting over with constraints"],
      category: "secondary",
    },
  ],
  "Something specific": [
    {
      id: "specific_sec_q1",
      text: "What makes this situation harder than it looks from the outside?",
      options: ["Hidden dependencies", "Conflicting priorities", "Emotional stakes", "Unclear success criteria"],
      category: "secondary",
    },
    {
      id: "specific_sec_q2",
      text: "What kind of help would move things forward most?",
      options: ["A clear next step", "A deeper analysis", "A different perspective", "Validation of my direction"],
      category: "secondary",
    },
  ],
};

const CROSS_CONTEXT_QUESTION: QuestionDef = {
  id: "cross_q1",
  text: "How does your decision-making shift between personal choices and helping others?",
  options: [
    "I use the same process — logic first, regardless of context",
    "I'm more intuitive for myself but structured when helping others",
    "I lead with empathy for others but detach when it's my own decision",
    "I overthink my own decisions but feel clear-headed helping others",
    "They feel like completely different modes — I barely recognize the overlap",
  ],
  category: "cross",
};

const GLOBAL_ANCHOR: QuestionDef = {
  id: "global_anchor",
  text: "What would make this genuinely useful for you\u2014not just interesting?",
  freeText: true,
  category: "anchor",
};

const QUESTION_SCORING: Record<string, { symbolic: number; emotional: number }[]> = {
  work_q1: [
    { symbolic: 10, emotional: 5 },
    { symbolic: 25, emotional: 10 },
    { symbolic: 10, emotional: 30 },
    { symbolic: 20, emotional: 20 },
  ],
  work_q2: [
    { symbolic: 5, emotional: 5 },
    { symbolic: 20, emotional: 5 },
    { symbolic: 5, emotional: 30 },
    { symbolic: 35, emotional: 15 },
  ],
  personal_q1: [
    { symbolic: 5, emotional: 5 },
    { symbolic: 20, emotional: 5 },
    { symbolic: 25, emotional: 15 },
    { symbolic: 35, emotional: 20 },
  ],
  personal_q2: [
    { symbolic: 10, emotional: 5 },
    { symbolic: 20, emotional: 10 },
    { symbolic: 5, emotional: 30 },
    { symbolic: 15, emotional: 35 },
  ],
  learning_q1: [
    { symbolic: 10, emotional: 5 },
    { symbolic: 5, emotional: 10 },
    { symbolic: 30, emotional: 15 },
    { symbolic: 15, emotional: 25 },
  ],
  learning_q2: [
    { symbolic: 5, emotional: 5 },
    { symbolic: 15, emotional: 10 },
    { symbolic: 20, emotional: 15 },
    { symbolic: 30, emotional: 25 },
  ],
  creative_q1: [
    { symbolic: 15, emotional: 5 },
    { symbolic: 10, emotional: 15 },
    { symbolic: 5, emotional: 20 },
    { symbolic: 25, emotional: 10 },
  ],
  creative_q2: [
    { symbolic: 20, emotional: 10 },
    { symbolic: 5, emotional: 25 },
    { symbolic: 10, emotional: 15 },
    { symbolic: 15, emotional: 20 },
  ],
  specific_q1: [
    { symbolic: 10, emotional: 5 },
    { symbolic: 15, emotional: 10 },
    { symbolic: 25, emotional: 15 },
    { symbolic: 30, emotional: 20 },
  ],
  specific_q2: [
    { symbolic: 10, emotional: 5 },
    { symbolic: 15, emotional: 10 },
    { symbolic: 5, emotional: 30 },
    { symbolic: 20, emotional: 15 },
  ],
  work_sec_q1: [
    { symbolic: 10, emotional: 5 },
    { symbolic: 5, emotional: 5 },
    { symbolic: 10, emotional: 15 },
    { symbolic: 30, emotional: 20 },
  ],
  work_sec_q2: [
    { symbolic: 15, emotional: 5 },
    { symbolic: 5, emotional: 20 },
    { symbolic: 10, emotional: 25 },
    { symbolic: 25, emotional: 10 },
  ],
  personal_sec_q1: [
    { symbolic: 5, emotional: 20 },
    { symbolic: 15, emotional: 25 },
    { symbolic: 20, emotional: 10 },
    { symbolic: 30, emotional: 15 },
  ],
  personal_sec_q2: [
    { symbolic: 25, emotional: 15 },
    { symbolic: 10, emotional: 20 },
    { symbolic: 15, emotional: 5 },
    { symbolic: 5, emotional: 30 },
  ],
  learning_sec_q1: [
    { symbolic: 10, emotional: 5 },
    { symbolic: 5, emotional: 10 },
    { symbolic: 30, emotional: 15 },
    { symbolic: 35, emotional: 25 },
  ],
  learning_sec_q2: [
    { symbolic: 5, emotional: 10 },
    { symbolic: 15, emotional: 15 },
    { symbolic: 25, emotional: 20 },
    { symbolic: 20, emotional: 5 },
  ],
  creative_sec_q1: [
    { symbolic: 15, emotional: 20 },
    { symbolic: 10, emotional: 25 },
    { symbolic: 5, emotional: 15 },
    { symbolic: 30, emotional: 10 },
  ],
  creative_sec_q2: [
    { symbolic: 15, emotional: 20 },
    { symbolic: 5, emotional: 25 },
    { symbolic: 25, emotional: 10 },
    { symbolic: 20, emotional: 5 },
  ],
  specific_sec_q1: [
    { symbolic: 25, emotional: 5 },
    { symbolic: 15, emotional: 15 },
    { symbolic: 5, emotional: 30 },
    { symbolic: 20, emotional: 10 },
  ],
  specific_sec_q2: [
    { symbolic: 5, emotional: 5 },
    { symbolic: 25, emotional: 15 },
    { symbolic: 20, emotional: 20 },
    { symbolic: 10, emotional: 25 },
  ],
};

function scoreAnswer(questionId: string, answerIndex: number): { symbolic: number; emotional: number } {
  const questionScores = QUESTION_SCORING[questionId];
  if (questionScores && answerIndex >= 0 && answerIndex < questionScores.length) {
    return questionScores[answerIndex];
  }
  return { symbolic: 10, emotional: 10 };
}

function computeDecisionStyle(answers: Record<string, number>): string {
  const categoryVotes: Record<string, number> = {
    EXECUTION: 0, SYSTEM: 0, HUMAN: 0, ABSTRACT: 0
  };
  const answerCategoryMap: Record<number, string> = {
    0: "EXECUTION",
    1: "SYSTEM",
    2: "HUMAN",
    3: "ABSTRACT",
  };
  for (const [key, value] of Object.entries(answers)) {
    if (key.startsWith("_") || key === "global_anchor" || key === "cross_q1") continue;
    if (typeof value === "number" && value >= 0 && value <= 3) {
      const cat = answerCategoryMap[value];
      if (cat) categoryVotes[cat]++;
    }
  }
  let bestStyle = "SYSTEM";
  let maxVotes = 0;
  for (const [style, votes] of Object.entries(categoryVotes)) {
    if (votes > maxVotes) {
      maxVotes = votes;
      bestStyle = style;
    }
  }
  return bestStyle;
}

function getIdentityTier(decisionStyle: string): string {
  const map: Record<string, string> = {
    EXECUTION: "T7",
    SYSTEM: "T7/T3",
    HUMAN: "T2",
    ABSTRACT: "T3",
    HIGH_INTENSITY: "T5",
  };
  return map[decisionStyle] || "T7";
}

function getCrossContextGap(answerIndex: number): string {
  const gapMap: Record<number, string> = {
    0: "ALIGNED",
    1: "MODERATE",
    2: "MODERATE",
    3: "HIGH_SPLIT",
    4: "HIGH_SPLIT",
  };
  return gapMap[answerIndex] ?? "MODERATE";
}

export interface CalibrationResult {
  tonePrimary: string;
  toneToleranceScore: number;
  symbolicLiteracyScore: number;
  emotionalDepthScore: number;
  decisionStyle: string;
  identityTier: string;
  contextPrimary: string;
  contextSecondary: string[];
  workType: string | null;
  crossContextGap: string;
  userGoalText: string;
  rawAnswers: Record<string, any>;
}

interface CalibrationIntakeProps {
  onComplete: (result: CalibrationResult) => void;
  onSkip?: () => void;
  inline?: boolean;
}

export function CalibrationIntake({ onComplete, onSkip, inline }: CalibrationIntakeProps) {
  const [step, setStep] = useState(1);
  const [selectedTone, setSelectedTone] = useState<string | null>(null);
  const [selectedContexts, setSelectedContexts] = useState<string[]>([]);
  const [primaryContext, setPrimaryContext] = useState<string | null>(null);
  const [workType, setWorkType] = useState<string | null>(null);
  const [workTypeOtherText, setWorkTypeOtherText] = useState("");
  const [specificText, setSpecificText] = useState("");
  const [questionAnswers, setQuestionAnswers] = useState<Record<string, number | string>>({});
  const [questions, setQuestions] = useState<QuestionDef[]>([]);
  const [currentQuestion, setCurrentQuestion] = useState(0);

  const handleToneSelect = useCallback((key: string) => {
    setSelectedTone(key);
  }, []);

  const handleStep1Next = useCallback(() => {
    if (!selectedTone) return;
    setStep(2);
  }, [selectedTone]);

  const handleContextToggle = useCallback((ctx: string) => {
    setSelectedContexts(prev =>
      prev.includes(ctx) ? prev.filter(c => c !== ctx) : [...prev, ctx]
    );
  }, []);

  const handleStep2Next = useCallback(() => {
    const effectivePrimary = selectedContexts.length === 1 ? selectedContexts[0] : primaryContext;
    if (selectedContexts.length < 1 || !effectivePrimary) return;
    if (selectedContexts.includes("Work / professional") && !workType) return;
    if (workType === "Other" && !workTypeOtherText.trim()) return;

    if (selectedContexts.length === 1) {
      setPrimaryContext(effectivePrimary);
    }

    const secondaryContexts = selectedContexts.filter(c => c !== effectivePrimary);
    const primaryQs = QUESTION_BANK[effectivePrimary] || [];
    let secondaryQs: QuestionDef[] = [];
    for (const ctx of secondaryContexts) {
      const qs = SECONDARY_QUESTIONS[ctx];
      if (qs && qs.length > 0) {
        secondaryQs.push(...qs);
        if (secondaryQs.length >= 2) break;
      }
    }
    secondaryQs = secondaryQs.slice(0, 2);

    const allQuestions: QuestionDef[] = [
      ...primaryQs.slice(0, 2),
      ...secondaryQs,
      CROSS_CONTEXT_QUESTION,
      GLOBAL_ANCHOR,
    ];

    setQuestions(allQuestions);
    setCurrentQuestion(0);
    setStep(3);
  }, [selectedContexts, primaryContext, workType, workTypeOtherText]);

  const handleAnswerQuestion = useCallback((questionId: string, answerValue: number | string) => {
    setQuestionAnswers(prev => ({ ...prev, [questionId]: answerValue }));
  }, []);

  const handleNextQuestion = useCallback(() => {
    if (currentQuestion < questions.length - 1) {
      setCurrentQuestion(prev => prev + 1);
    }
  }, [currentQuestion, questions.length]);

  const handleSubmit = useCallback(() => {
    if (!selectedTone || !primaryContext) return;

    const toneScores: Record<string, number> = { A: 20, B: 40, C: 60, D: 80, E: 95 };
    const toneToleranceScore = toneScores[selectedTone] || 20;

    let symbolicLiteracyScore = 0;
    let emotionalDepthScore = 0;

    for (const [qId, answer] of Object.entries(questionAnswers)) {
      if (qId === "global_anchor" || qId === "cross_q1") continue;
      if (typeof answer === "number") {
        const scores = scoreAnswer(qId, answer);
        symbolicLiteracyScore += scores.symbolic;
        emotionalDepthScore += scores.emotional;
      }
    }

    const numericAnswers: Record<string, number> = {};
    for (const [k, v] of Object.entries(questionAnswers)) {
      if (typeof v === "number") numericAnswers[k] = v;
    }

    let decisionStyle = computeDecisionStyle(numericAnswers);
    if (selectedTone === "E" && decisionStyle !== "ABSTRACT") {
      decisionStyle = "HIGH_INTENSITY";
    }
    const identityTier = getIdentityTier(decisionStyle);

    const crossAnswer = questionAnswers["cross_q1"];
    const crossContextGap = getCrossContextGap(typeof crossAnswer === "number" ? crossAnswer : -1);

    const userGoalText = (questionAnswers["global_anchor"] as string) || "";

    const secondaryContexts = selectedContexts.filter(c => c !== primaryContext);

    const fullRawAnswers: Record<string, any> = { ...questionAnswers };
    if (specificText.trim()) {
      fullRawAnswers._specificContext = specificText.trim();
    }
    fullRawAnswers._selectedTone = selectedTone;
    fullRawAnswers._selectedContexts = selectedContexts;
    fullRawAnswers._primaryContext = primaryContext;
    fullRawAnswers._workType = workType;
    if (workType === "Other" && workTypeOtherText.trim()) {
      fullRawAnswers._workTypeOther = workTypeOtherText.trim();
    }

    const effectiveWorkType = workType === "Other" && workTypeOtherText.trim()
      ? `Other: ${workTypeOtherText.trim()}`
      : workType;

    const result: CalibrationResult = {
      tonePrimary: selectedTone,
      toneToleranceScore,
      symbolicLiteracyScore,
      emotionalDepthScore,
      decisionStyle,
      identityTier,
      contextPrimary: primaryContext,
      contextSecondary: secondaryContexts,
      workType: effectiveWorkType,
      crossContextGap,
      userGoalText,
      rawAnswers: fullRawAnswers,
    };

    onComplete(result);
  }, [selectedTone, primaryContext, selectedContexts, workType, workTypeOtherText, questionAnswers, specificText, onComplete]);

  const needsWorkType = selectedContexts.includes("Work / professional");
  const showPrimarySelect = selectedContexts.length >= 2;

  const innerContent = (
    <div className={inline ? "px-5 py-5" : "px-5 py-6 sm:px-8 sm:py-8"}>
          <div className="text-center mb-6">
            <div className="font-orbitron text-[11px] tracking-[0.25em] uppercase leading-none mb-1.5" style={{ color: "rgba(0,229,255,0.85)" }}>
              urbanwolfprotocol.com
            </div>
            <div className="text-[12px] font-mono mt-2" style={{ color: "rgba(229,233,240,0.55)" }}>
              Take 60 seconds to personalize your experience — totally optional.
            </div>
          </div>

          <div className="flex items-center justify-center gap-2 mb-6">
            {[1, 2, 3].map(s => (
              <div key={s} className="flex items-center gap-2">
                <div
                  className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-mono transition-all"
                  style={{
                    background: step >= s ? "rgba(0,229,255,0.20)" : "rgba(255,255,255,0.05)",
                    border: `1.5px solid ${step >= s ? "rgba(0,229,255,0.60)" : "rgba(255,255,255,0.15)"}`,
                    color: step >= s ? "#00e5ff" : "rgba(229,233,240,0.40)",
                  }}
                  data-testid={`step-indicator-${s}`}
                >
                  {step > s ? <Check className="w-3.5 h-3.5" /> : s}
                </div>
                {s < 3 && (
                  <div
                    className="w-8 h-[2px] rounded"
                    style={{ background: step > s ? "rgba(0,229,255,0.40)" : "rgba(255,255,255,0.10)" }}
                  />
                )}
              </div>
            ))}
          </div>

          {step === 1 && (
            <div className="space-y-4" data-testid="step-tone-selection">
              <div className="text-sm font-mono text-center mb-4" style={{ color: "rgba(229,233,240,0.85)" }}>
                Before we start, choose how you want responses to feel.
              </div>
              <div className="text-xs font-mono text-center mb-3" style={{ color: "rgba(0,229,255,0.70)" }}>
                "Why do people struggle with change?"
              </div>
              <div className="space-y-2.5">
                {TONE_OPTIONS.map(opt => (
                  <button
                    key={opt.key}
                    onClick={() => handleToneSelect(opt.key)}
                    className="w-full text-left rounded-lg px-4 py-3 transition-all"
                    style={{
                      background: selectedTone === opt.key ? "rgba(0,229,255,0.12)" : "rgba(255,255,255,0.03)",
                      border: `1px solid ${selectedTone === opt.key ? "rgba(0,229,255,0.50)" : "rgba(255,255,255,0.08)"}`,
                      boxShadow: selectedTone === opt.key ? "0 0 20px rgba(0,229,255,0.08)" : "none",
                    }}
                    data-testid={`tone-option-${opt.key}`}
                  >
                    <div className="text-[10px] font-mono uppercase tracking-[0.15em] mb-1" style={{ color: selectedTone === opt.key ? "#00e5ff" : "rgba(229,233,240,0.50)" }}>
                      Style {opt.key} — {opt.label}
                    </div>
                    <div className="text-[12px] font-mono leading-relaxed" style={{ color: selectedTone === opt.key ? "rgba(229,233,240,0.90)" : "rgba(229,233,240,0.60)" }}>
                      {opt.text}
                    </div>
                  </button>
                ))}
              </div>
              <Button
                onClick={handleStep1Next}
                disabled={!selectedTone}
                className="w-full font-orbitron text-[12px] tracking-widest mt-4"
                style={{ background: selectedTone ? "#00e5ff" : "rgba(0,229,255,0.3)", color: "#0b0f14" }}
                data-testid="button-step1-next"
              >
                Continue <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
              {onSkip && (
                <Button
                  onClick={onSkip}
                  className="w-full font-orbitron text-[12px] tracking-widest mt-2"
                  style={{ background: "transparent", border: "1px solid rgba(229,233,240,0.25)", color: "rgba(229,233,240,0.70)" }}
                  data-testid="button-skip-intake"
                >
                  Skip for Now
                </Button>
              )}
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4" data-testid="step-context-mapping">
              <div className="text-sm font-mono text-center mb-4" style={{ color: "rgba(229,233,240,0.85)" }}>
                Where do you see this being useful? (Select all that apply)
              </div>
              <div className="space-y-2">
                {CONTEXT_OPTIONS.map(ctx => (
                  <button
                    key={ctx}
                    onClick={() => handleContextToggle(ctx)}
                    className="w-full text-left rounded-lg px-4 py-3 transition-all"
                    style={{
                      background: selectedContexts.includes(ctx) ? "rgba(0,229,255,0.12)" : "rgba(255,255,255,0.03)",
                      border: `1px solid ${selectedContexts.includes(ctx) ? "rgba(0,229,255,0.50)" : "rgba(255,255,255,0.08)"}`,
                    }}
                    data-testid={`context-option-${ctx.replace(/[^a-zA-Z0-9]/g, "-")}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-mono" style={{ color: selectedContexts.includes(ctx) ? "#00e5ff" : "rgba(229,233,240,0.70)" }}>
                        {ctx}
                      </span>
                      {selectedContexts.includes(ctx) && <Check className="w-4 h-4" style={{ color: "#00e5ff" }} />}
                    </div>
                  </button>
                ))}
              </div>

              {selectedContexts.includes("Something specific") && (
                <div className="space-y-1.5">
                  <label className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.55)" }}>What specifically?</label>
                  <input
                    type="text"
                    value={specificText}
                    onChange={e => setSpecificText(e.target.value)}
                    placeholder="Describe briefly..."
                    className="w-full rounded-lg px-4 py-2.5 font-mono text-xs focus:outline-none"
                    style={{ background: "rgba(11,15,20,0.8)", border: "1px solid rgba(0,229,255,0.18)", color: "rgba(229,233,240,0.92)", fontSize: "16px" }}
                    data-testid="input-specific-context"
                  />
                </div>
              )}

              {showPrimarySelect && (
                <>
                  <div className="text-sm font-mono text-center mt-4 mb-2" style={{ color: "rgba(229,233,240,0.85)" }}>
                    Which one matters most right now?
                  </div>
                  <div className="space-y-2">
                    {selectedContexts.map(ctx => (
                      <button
                        key={`primary-${ctx}`}
                        onClick={() => setPrimaryContext(ctx)}
                        className="w-full text-left rounded-lg px-4 py-2.5 transition-all"
                        style={{
                          background: primaryContext === ctx ? "rgba(0,229,255,0.15)" : "rgba(255,255,255,0.02)",
                          border: `1px solid ${primaryContext === ctx ? "rgba(0,229,255,0.60)" : "rgba(255,255,255,0.06)"}`,
                        }}
                        data-testid={`primary-option-${ctx.replace(/[^a-zA-Z0-9]/g, "-")}`}
                      >
                        <span className="text-[12px] font-mono" style={{ color: primaryContext === ctx ? "#00e5ff" : "rgba(229,233,240,0.60)" }}>
                          {ctx}
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {needsWorkType && (
                <>
                  <div className="text-sm font-mono text-center mt-4 mb-2" style={{ color: "rgba(229,233,240,0.85)" }}>
                    Which best describes your work?
                  </div>
                  <div className="space-y-2">
                    {WORK_TYPE_OPTIONS.map(wt => (
                      <button
                        key={wt}
                        onClick={() => setWorkType(wt)}
                        className="w-full text-left rounded-lg px-4 py-2.5 transition-all"
                        style={{
                          background: workType === wt ? "rgba(0,229,255,0.12)" : "rgba(255,255,255,0.02)",
                          border: `1px solid ${workType === wt ? "rgba(0,229,255,0.50)" : "rgba(255,255,255,0.06)"}`,
                        }}
                        data-testid={`worktype-option-${wt.replace(/[^a-zA-Z0-9]/g, "-")}`}
                      >
                        <span className="text-[12px] font-mono" style={{ color: workType === wt ? "#00e5ff" : "rgba(229,233,240,0.60)" }}>
                          {wt}
                        </span>
                      </button>
                    ))}
                  </div>
                  {workType === "Other" && (
                    <div className="mt-2">
                      <input
                        type="text"
                        value={workTypeOtherText}
                        onChange={e => setWorkTypeOtherText(e.target.value)}
                        placeholder="Describe your work briefly..."
                        className="w-full rounded-lg px-4 py-2.5 font-mono text-xs focus:outline-none"
                        style={{ background: "rgba(11,15,20,0.8)", border: "1px solid rgba(0,229,255,0.18)", color: "rgba(229,233,240,0.92)", fontSize: "16px" }}
                        data-testid="input-worktype-other"
                      />
                    </div>
                  )}
                </>
              )}

              <Button
                onClick={handleStep2Next}
                disabled={selectedContexts.length < 1 || (selectedContexts.length >= 2 && !primaryContext) || (needsWorkType && !workType) || (workType === "Other" && !workTypeOtherText.trim())}
                className="w-full font-orbitron text-[12px] tracking-widest mt-4"
                style={{ background: (selectedContexts.length >= 1 && (selectedContexts.length === 1 || primaryContext) && (!needsWorkType || workType) && !(workType === "Other" && !workTypeOtherText.trim())) ? "#00e5ff" : "rgba(0,229,255,0.3)", color: "#0b0f14" }}
                data-testid="button-step2-next"
              >
                Continue <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
              {onSkip && (
                <Button
                  onClick={onSkip}
                  className="w-full font-orbitron text-[12px] tracking-widest mt-2"
                  style={{ background: "transparent", border: "1px solid rgba(229,233,240,0.25)", color: "rgba(229,233,240,0.70)" }}
                  data-testid="button-skip-intake"
                >
                  Skip for Now
                </Button>
              )}
            </div>
          )}

          {step === 3 && questions.length > 0 && (
            <div className="space-y-4" data-testid="step-adaptive-questions">
              <div className="text-[10px] font-mono text-center mb-2" style={{ color: "rgba(229,233,240,0.45)" }}>
                Question {currentQuestion + 1} of {questions.length}
              </div>
              <div className="w-full rounded-full h-1 mb-4" style={{ background: "rgba(255,255,255,0.08)" }}>
                <div
                  className="h-1 rounded-full transition-all"
                  style={{ width: `${((currentQuestion + 1) / questions.length) * 100}%`, background: "#00e5ff" }}
                />
              </div>

              {(() => {
                const q = questions[currentQuestion];
                if (!q) return null;
                const answered = questionAnswers[q.id] !== undefined;
                const isLast = currentQuestion === questions.length - 1;

                return (
                  <div key={q.id}>
                    <div className="text-sm font-mono text-center mb-4" style={{ color: "rgba(229,233,240,0.85)" }}>
                      {q.text}
                    </div>
                    {q.freeText ? (
                      <textarea
                        value={(questionAnswers[q.id] as string) || ""}
                        onChange={e => handleAnswerQuestion(q.id, e.target.value)}
                        placeholder="Type your answer..."
                        rows={4}
                        className="w-full rounded-lg px-4 py-3 font-mono text-xs focus:outline-none resize-none"
                        style={{ background: "rgba(11,15,20,0.8)", border: "1px solid rgba(0,229,255,0.18)", color: "rgba(229,233,240,0.92)", fontSize: "16px" }}
                        data-testid="input-freetext-answer"
                      />
                    ) : (
                      <div className="space-y-2">
                        {q.options?.map((opt, idx) => (
                          <button
                            key={idx}
                            onClick={() => handleAnswerQuestion(q.id, idx)}
                            className="w-full text-left rounded-lg px-4 py-3 transition-all"
                            style={{
                              background: questionAnswers[q.id] === idx ? "rgba(0,229,255,0.12)" : "rgba(255,255,255,0.03)",
                              border: `1px solid ${questionAnswers[q.id] === idx ? "rgba(0,229,255,0.50)" : "rgba(255,255,255,0.08)"}`,
                            }}
                            data-testid={`question-option-${q.id}-${idx}`}
                          >
                            <span className="text-[12px] font-mono" style={{ color: questionAnswers[q.id] === idx ? "#00e5ff" : "rgba(229,233,240,0.65)" }}>
                              {opt}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {isLast ? (
                      <Button
                        onClick={handleSubmit}
                        disabled={q.freeText ? !((questionAnswers[q.id] as string)?.trim()) : !answered}
                        className="w-full font-orbitron text-[12px] tracking-widest mt-4"
                        style={{ background: (q.freeText ? (questionAnswers[q.id] as string)?.trim() : answered) ? "#00e5ff" : "rgba(0,229,255,0.3)", color: "#0b0f14" }}
                        data-testid="button-submit-intake"
                      >
                        Continue
                      </Button>
                    ) : (
                      <Button
                        onClick={handleNextQuestion}
                        disabled={!answered}
                        className="w-full font-orbitron text-[12px] tracking-widest mt-4"
                        style={{ background: answered ? "#00e5ff" : "rgba(0,229,255,0.3)", color: "#0b0f14" }}
                        data-testid="button-next-question"
                      >
                        Next <ArrowRight className="w-4 h-4 ml-2" />
                      </Button>
                    )}
                    {onSkip && (
                      <Button
                        onClick={onSkip}
                        className="w-full font-orbitron text-[12px] tracking-widest mt-2"
<<<<<<< HEAD
                        style={{ background: "transparent", border: "1px solid rgba(0,229,255,0.30)", color: "rgba(229,233,240,0.70)" }}
                        data-testid="button-skip-intake"
                      >
                        Skip for now
=======
                        style={{ background: "transparent", border: "1px solid rgba(229,233,240,0.25)", color: "rgba(229,233,240,0.70)" }}
                        data-testid="button-skip-intake"
                      >
                        Skip for Now
>>>>>>> 3243d592 (Task #487: Optional onboarding questionnaire — collapsible, balanced choices, profile access)
                      </Button>
                    )}
                  </div>
                );
              })()}
            </div>
          )}
    </div>
  );

  if (inline) {
    return (
      <div data-testid="modal-calibration-intake">
        {innerContent}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4"
      style={{ background: "rgba(4,8,14,0.97)" }}
      data-testid="modal-calibration-intake"
    >
      <div
        className="relative w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl animate-fade-up"
        style={{
          background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
          border: "1px solid rgba(0,229,255,0.26)",
          boxShadow: "0 0 60px rgba(0,229,255,0.10), 0 0 0 1px rgba(0,229,255,0.06), inset 0 1px 0 rgba(0,229,255,0.08), inset 0 -1px 0 rgba(0,0,0,0.40)",
        }}
      >
        {innerContent}
      </div>
    </div>
  );
}

interface PersonalizedLandingData {
  greeting: string;
  description: string;
  prompts: { title: string; prompt: string }[];
}

interface PersonalizedLandingProps {
  data: PersonalizedLandingData;
  onSelectPrompt: (prompt: string) => void;
  onExplore: () => void;
}

export function PersonalizedLanding({ data, onSelectPrompt, onExplore }: PersonalizedLandingProps) {
  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4"
      style={{ background: "rgba(4,8,14,0.97)" }}
      data-testid="modal-personalized-landing"
    >
      <div
        className="relative w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl animate-fade-up"
        style={{
          background: "linear-gradient(160deg, #141b24 0%, #0e1520 60%, #0a1018 100%)",
          border: "1px solid rgba(0,229,255,0.26)",
          boxShadow: "0 0 60px rgba(0,229,255,0.10), 0 0 0 1px rgba(0,229,255,0.06), inset 0 1px 0 rgba(0,229,255,0.08), inset 0 -1px 0 rgba(0,0,0,0.40)",
        }}
      >
        <div className="px-5 py-6 sm:px-8 sm:py-8">
          <div className="text-center mb-6">
            <div className="font-orbitron text-[11px] tracking-[0.25em] uppercase leading-none mb-1.5" style={{ color: "rgba(0,229,255,0.85)" }}>
              urbanwolfprotocol.com
            </div>
            <div className="font-orbitron text-base sm:text-lg tracking-[0.12em] leading-tight mt-3 mb-2" style={{ color: "rgba(229,233,240,0.90)" }}>
              TAILORED FOR YOU
            </div>
          </div>

          <div className="rounded-lg px-4 py-4 mb-4" style={{ background: "rgba(0,229,255,0.04)", border: "1px solid rgba(0,229,255,0.15)" }}>
            <div className="text-sm font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.85)" }} data-testid="text-landing-greeting">
              {data.greeting}
            </div>
          </div>

          <div className="rounded-lg px-4 py-3 mb-5" style={{ background: "rgba(0,229,255,0.03)", border: "1px solid rgba(0,229,255,0.10)" }}>
            <div className="text-[12px] font-mono leading-relaxed whitespace-pre-line" style={{ color: "rgba(229,233,240,0.70)" }} data-testid="text-landing-description">
              {data.description}
            </div>
          </div>

          <div className="text-[10px] font-mono uppercase tracking-[0.18em] mb-3" style={{ color: "rgba(0,229,255,0.80)" }}>
            Try one of these to start
          </div>
          <div className="space-y-2 mb-5">
            {data.prompts.map((p, idx) => (
              <button
                key={idx}
                onClick={() => onSelectPrompt(p.prompt)}
                className="w-full text-left rounded-lg px-4 py-3 transition-all hover:border-cyan-500/40"
                style={{
                  background: "rgba(0,229,255,0.04)",
                  border: "1px solid rgba(0,229,255,0.12)",
                }}
                data-testid={`prompt-card-${idx}`}
              >
                <div className="text-[11px] font-mono uppercase tracking-wider mb-1" style={{ color: "rgba(0,229,255,0.65)" }}>
                  {p.title}
                </div>
                <div className="text-[12px] font-mono leading-relaxed" style={{ color: "rgba(229,233,240,0.75)" }}>
                  {p.prompt}
                </div>
              </button>
            ))}
          </div>

          <Button
            onClick={onExplore}
            className="w-full font-orbitron text-[12px] tracking-widest"
            style={{ background: "rgba(0,229,255,0.12)", border: "1px solid rgba(0,229,255,0.30)", color: "#00e5ff" }}
            data-testid="button-explore-own"
          >
            Explore on your own
          </Button>

          <div className="mt-4 text-center">
            <div className="text-[11px] font-mono" style={{ color: "rgba(229,233,240,0.40)" }}>
              Urban Wolf Protocol: Resonance v1.1
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
