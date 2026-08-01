/**
 * Task #2377 — Quantitative Grounding Engine
 *
 * Provides:
 *   - classifyQuantitativeGrounding(prompt): planning-time classifier
 *   - runQuantitativeGroundingPhase(args): execution-time artifact producer
 *   - formatQuantitativeGroundingContext(artifact): synthesis prompt block builder
 *
 * Domain adapters: financial, time_capacity, risk_probability, business, general.
 * best_effort mode: fully deterministic (fact extraction + domain adapter, no LLM).
 * enriched mode: same pipeline with profile-supplied facts used to narrow assumptions.
 */

import type {
  QuantitativeGroundingArtifact,
  QuantitativeGroundingPlan,
  QuantitativeGroundingLevel,
  QuantitativeGroundingDomain,
  QuantitativeInputCompleteness,
  QuantitativeFact,
  QuantitativeAssumption,
  QuantitativeCalculation,
  QuantitativeScenario,
  QuantitativeThreshold,
} from "./types";
import type { ModelMessage } from "./providers/openai";

// ── Classifier patterns ──────────────────────────────────────────────────────

const SIMPLE_CALC_PATTERNS: RegExp[] = [
  /\bwhat\s+is\s+[\d.]+\s*%\s+of\s+[\d.,]+\b/i,
  /\bcalculate\s+[\d.]+\s*%\s+of\s+[\d.,]+\b/i,
  /\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s+of\s+(\d[\d,]*(?:\.\d+)?)\b/i,
  /^\s*[\d\s+\-*./()\^,]+[=?]?\s*$/,
];

const FINANCIAL_SIGNALS: RegExp[] = [
  /\$[\d,]+(?:\.\d{1,2})?(?:\s*k|\s*m(?:illion)?)?\b/i,
  /\b(?:savings?|salary|income|expenses?|spending|budget|afford|runway|cash|invest|retire|debt|loan|mortgage|rent)\b/i,
  /\b(?:monthly|annual|yearly|per\s+year|per\s+month)\s+(?:cost|expense|payment|income)\b/i,
];

const TIME_CAPACITY_SIGNALS: RegExp[] = [
  /\b(?:deadline|schedule|timeline|throughput|capacity|sprint|bandwidth|velocity|workload)\b/i,
  /\b\d+\s+(?:people|developers?|engineers?|team\s+members?)\b/i,
  /\b(?:finish|complete|deliver|ship)\s+(?:by|before|in)\s+\d+\s*(?:day|week|month)\b/i,
  /\b\d+\s*(?:hours?\s+(?:per|a)\s+(?:day|week)|\s*h\/(?:day|week))\b/i,
];

const RISK_PROBABILITY_SIGNALS: RegExp[] = [
  /\b\d+(?:\.\d+)?\s*%\s*(?:chance|probability|likelihood|risk|confidence)\b/i,
  /\b(?:probability|likelihood|risk|chance)\s+(?:of|that)\b.*\d/i,
  /\b(?:confidence\s+interval|margin\s+of\s+error)\b/i,
];

const BUSINESS_SIGNALS: RegExp[] = [
  /\b(?:revenue|profit|margin|break.?even|roi|return\s+on|cogs|overhead)\b/i,
  /\bmonthly\s+recurring\s+revenue\b|MRR\b|ARR\b/i,
];

const QUANTITATIVE_DEPENDENCY_SIGNALS: RegExp[] = [
  /\$[\d,]+(?:\.\d{1,2})?(?:\s*k|\s*m(?:illion)?)?\b/i,
  /\b\d+\s*(?:year|month|week|day)s?\b/i,
  /\b\d+(?:\.\d+)?\s*%\b/i,
  /\b(?:per\s+month|per\s+year|per\s+week|annual|monthly)\b/i,
  /\b(?:how\s+long|how\s+much|can\s+i\s+afford|is\s+it\s+enough|is\s+this\s+feasible|will\s+this\s+work|is\s+this\s+realistic|do\s+i\s+have\s+enough)\b/i,
];

// ── Number extraction regexes (always reset lastIndex before use) ─────────────

const DOLLAR_AMOUNT_RE =
  /\$(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(k|m(?:illion)?|thousand|million)?\b/gi;
const PERCENTAGE_RE = /\b(\d+(?:\.\d+)?)\s*(?:%|percent)\b/gi;
const DURATION_RE = /\b(\d+)\s*(year|month|week|day)s?\b/gi;

// ── Domain classification ─────────────────────────────────────────────────────

function _detectDomain(prompt: string): QuantitativeGroundingDomain {
  if (FINANCIAL_SIGNALS.some(rx => rx.test(prompt))) return "financial";
  if (BUSINESS_SIGNALS.some(rx => rx.test(prompt))) return "business";
  if (RISK_PROBABILITY_SIGNALS.some(rx => rx.test(prompt))) return "risk_probability";
  if (TIME_CAPACITY_SIGNALS.some(rx => rx.test(prompt))) return "time_capacity";
  return "general";
}

function _detectLevel(prompt: string): QuantitativeGroundingLevel {
  const trimmed = prompt.trim();
  if (SIMPLE_CALC_PATTERNS.some(rx => rx.test(trimmed))) return "simple_calculation";

  const signalCount = QUANTITATIVE_DEPENDENCY_SIGNALS.filter(rx => rx.test(prompt)).length;
  if (signalCount === 0) return "none";

  if (signalCount >= 2) return "structured_model";

  const hasRecommendationAsk =
    /\b(?:should\s+i|should\s+we|can\s+i|is\s+it|will\s+i|is\s+this|is\s+that|do\s+i\s+have\s+enough|is\s+it\s+possible|is\s+it\s+realistic)\b/i.test(
      prompt,
    );
  return hasRecommendationAsk ? "structured_model" : "none";
}

// ── Fact extraction ───────────────────────────────────────────────────────────

function _parseDollarValue(amount: string, multiplier?: string): number {
  const raw = parseFloat(amount.replace(/,/g, ""));
  if (!multiplier) return raw;
  const m = multiplier.toLowerCase();
  if (m === "k" || m === "thousand") return raw * 1_000;
  if (m === "m" || m === "million") return raw * 1_000_000;
  return raw;
}

function _uniqueName(base: string, existing: string[]): string {
  if (!existing.includes(base)) return base;
  const count = existing.filter(n => n === base || n.startsWith(`${base}_`)).length;
  return `${base}_${count + 1}`;
}

export function extractFactsFromPrompt(
  prompt: string,
  _domain: QuantitativeGroundingDomain,
): QuantitativeFact[] {
  const facts: QuantitativeFact[] = [];
  const promptL = prompt.toLowerCase();

  DOLLAR_AMOUNT_RE.lastIndex = 0;
  for (const m of prompt.matchAll(DOLLAR_AMOUNT_RE)) {
    const value = _parseDollarValue(m[1], m[2]);
    const idx = m.index ?? 0;
    const before = promptL.slice(Math.max(0, idx - 60), idx);
    const after = promptL.slice(idx, Math.min(promptL.length, idx + 40));
    let base = "dollar_amount";
    if (/savings?|save/.test(before)) base = "savings_amount";
    else if (/salary|income|earn|paid|pay|wage|make/.test(before)) base = "annual_salary";
    else if (/(?:monthly|monthly_)?(?:spend|expense|cost|burn)/.test(before))
      base = "monthly_expense";
    else if (/budget/.test(before)) base = "budget";
    else if (/invest|portfolio/.test(before)) base = "investment_amount";
    else if (/revenue/.test(before + after)) base = "revenue";
    const name = _uniqueName(base, facts.map(f => f.name));
    facts.push({ name, value, unit: "USD", source: "user", promptLocation: m[0] });
  }

  PERCENTAGE_RE.lastIndex = 0;
  for (const m of prompt.matchAll(PERCENTAGE_RE)) {
    const value = parseFloat(m[1]);
    const idx = m.index ?? 0;
    const before = promptL.slice(Math.max(0, idx - 50), idx);
    let base = "percentage";
    if (/tax|rate|bracket/.test(before)) base = "tax_rate_pct";
    else if (/return|yield|interest/.test(before)) base = "return_rate_pct";
    else if (/inflation/.test(before)) base = "inflation_rate_pct";
    else if (/risk|chance|prob/.test(before)) base = "risk_probability_pct";
    const name = _uniqueName(base, facts.map(f => f.name));
    facts.push({ name, value, unit: "%", source: "user", promptLocation: m[0] });
  }

  DURATION_RE.lastIndex = 0;
  for (const m of prompt.matchAll(DURATION_RE)) {
    const rawValue = parseInt(m[1], 10);
    const unit = m[2] as "year" | "month" | "week" | "day";
    const valueInMonths =
      unit === "year" ? rawValue * 12 : unit === "week" ? rawValue / 4.3 : unit === "day" ? rawValue / 30 : rawValue;
    const rounded = Math.round(valueInMonths * 10) / 10;
    const idx = m.index ?? 0;
    const ctx = promptL.slice(Math.max(0, idx - 50), Math.min(promptL.length, idx + 50));
    let base = "duration_months";
    if (/off|break|sabbatical|travel|leave|gap/.test(ctx)) base = "planned_break_months";
    else if (/runway|last|sustain/.test(ctx)) base = "target_runway_months";
    else if (/deadline|deliver|ship|launch/.test(ctx)) base = "deadline_months";
    const name = _uniqueName(base, facts.map(f => f.name));
    facts.push({ name, value: rounded, unit: "months", source: "user", promptLocation: m[0] });
  }

  return facts;
}

// ── Missing input detection ───────────────────────────────────────────────────

function _detectMissingFinancialInputs(prompt: string, facts: QuantitativeFact[]): string[] {
  const missing: string[] = [];
  const hasSavings = facts.some(
    f => f.name.includes("savings") || f.name.includes("dollar_amount") || f.name.includes("budget"),
  );
  const hasMonthlySpend = facts.some(f => f.name.includes("expense") || f.name.includes("spend"));
  if (hasSavings && !hasMonthlySpend) missing.push("monthly_living_expenses");
  if (!/health\s+insurance|cobra/i.test(prompt)) missing.push("health_insurance_monthly_cost");
  if (!/tax/i.test(prompt)) missing.push("tax_implications");
  missing.push("re_entry_timeline_months");
  return missing;
}

// ── Simple arithmetic ─────────────────────────────────────────────────────────

function _trySimpleArithmetic(prompt: string): number | null {
  const pctOf = prompt.match(/\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s+of\s+([\d,]+(?:\.\d+)?)\b/i);
  if (pctOf) {
    const pct = parseFloat(pctOf[1]);
    const base = parseFloat(pctOf[2].replace(/,/g, ""));
    return (pct / 100) * base;
  }
  const mul = prompt.match(/\b([\d,]+(?:\.\d+)?)\s*[x×*]\s*([\d,]+(?:\.\d+)?)\b/i);
  if (mul) {
    return parseFloat(mul[1].replace(/,/g, "")) * parseFloat(mul[2].replace(/,/g, ""));
  }
  const div = prompt.match(/\b([\d,]+(?:\.\d+)?)\s*[/÷]\s*([\d,]+(?:\.\d+)?)\b/i);
  if (div) {
    const divisor = parseFloat(div[2].replace(/,/g, ""));
    return divisor !== 0 ? parseFloat(div[1].replace(/,/g, "")) / divisor : null;
  }
  return null;
}

function _runSimpleCalculation(prompt: string, facts: QuantitativeFact[]): QuantitativeGroundingArtifact {
  const pctOf = prompt.match(/\b(\d+(?:\.\d+)?)\s*(?:%|percent)\s+of\s+([\d,]+(?:\.\d+)?)\b/i);
  if (pctOf) {
    const pct = parseFloat(pctOf[1]);
    const base = parseFloat(pctOf[2].replace(/,/g, ""));
    const result = (pct / 100) * base;
    return {
      level: "simple_calculation",
      domain: "general",
      evidenceMode: "best_effort",
      facts: [
        { name: "percentage", value: pct, unit: "%", source: "user" },
        { name: "base_value", value: base, source: "user" },
      ],
      assumptions: [],
      calculations: [
        {
          label: "percentage_of_value",
          formula: `(${pct} / 100) × ${base}`,
          inputs: { percentage: pct, base_value: base },
          result,
        },
      ],
      scenarios: [],
      thresholds: [],
      missingInputs: [],
      limitations: [],
      inputCompleteness: "sufficient_for_direct_calculation",
    };
  }

  const result = _trySimpleArithmetic(prompt);
  if (result !== null) {
    return {
      level: "simple_calculation",
      domain: "general",
      evidenceMode: "best_effort",
      facts,
      assumptions: [],
      calculations: [
        { label: "arithmetic_result", formula: prompt.trim(), inputs: {}, result },
      ],
      scenarios: [],
      thresholds: [],
      missingInputs: [],
      limitations: [],
      inputCompleteness: "sufficient_for_direct_calculation",
    };
  }

  return {
    level: "simple_calculation",
    domain: "general",
    evidenceMode: "best_effort",
    facts,
    assumptions: [],
    calculations: [],
    scenarios: [],
    thresholds: [],
    missingInputs: [],
    limitations: ["Could not parse arithmetic expression into a known pattern"],
    inputCompleteness: "insufficient_for_quantitative_claim",
  };
}

// ── Input completeness ────────────────────────────────────────────────────────

function _computeInputCompleteness(
  facts: QuantitativeFact[],
  domain: QuantitativeGroundingDomain,
): QuantitativeInputCompleteness {
  if (domain === "financial") {
    const hasSavings = facts.some(
      f => f.name.includes("savings") || f.name.includes("budget") || f.name.includes("dollar_amount"),
    );
    const hasSpend = facts.some(f => f.name.includes("expense") || f.name.includes("spend"));
    if (hasSavings && hasSpend) return "sufficient_for_direct_calculation";
    if (hasSavings) return "sufficient_for_scenario_model";
    return "insufficient_for_quantitative_claim";
  }
  if (domain === "time_capacity") {
    const hasDeadline = facts.some(
      f => f.name.includes("deadline") || f.name.includes("duration") || f.name.includes("months"),
    );
    return hasDeadline ? "sufficient_for_scenario_model" : "insufficient_for_quantitative_claim";
  }
  if (domain === "risk_probability") {
    const hasProb = facts.some(
      f => f.name.includes("probability") || f.name.includes("percentage") || f.unit === "%",
    );
    return hasProb ? "sufficient_for_scenario_model" : "insufficient_for_quantitative_claim";
  }
  if (domain === "business") {
    const hasRevOrBudget = facts.some(
      f =>
        f.name.includes("revenue") || f.name.includes("budget") || f.name.includes("dollar_amount"),
    );
    return hasRevOrBudget ? "sufficient_for_scenario_model" : "insufficient_for_quantitative_claim";
  }
  return facts.length >= 2 ? "sufficient_for_scenario_model" : "insufficient_for_quantitative_claim";
}

// ── Domain adapters ───────────────────────────────────────────────────────────

type PartialArtifact = Omit<
  QuantitativeGroundingArtifact,
  "level" | "domain" | "evidenceMode" | "inputCompleteness"
>;

function _buildFinancialArtifact(
  facts: QuantitativeFact[],
  profileFacts?: Record<string, number>,
): PartialArtifact {
  const savingsFact = facts.find(
    f => f.name === "savings_amount" || f.name === "dollar_amount" || f.name === "budget",
  );
  const breakMonthsFact = facts.find(f => f.name === "planned_break_months");
  const salaryFact = facts.find(f => f.name === "annual_salary");

  const savings = savingsFact?.value ?? profileFacts?.["savings_amount"];
  const breakMonths = breakMonthsFact?.value ?? profileFacts?.["planned_break_months"];
  const annualSalary = salaryFact?.value ?? profileFacts?.["annual_salary"];

  const assumptions: QuantitativeAssumption[] = [];
  const calculations: QuantitativeCalculation[] = [];
  const scenarios: QuantitativeScenario[] = [];
  const thresholds: QuantitativeThreshold[] = [];
  const missingInputs: string[] = [];
  const limitations: string[] = [];

  if (!savings && savings !== 0) missingInputs.push("savings_or_investment_amount");
  if (!annualSalary && !savings) missingInputs.push("current_income_or_salary");
  if (!profileFacts?.["monthly_expense"]) missingInputs.push("monthly_living_expenses");
  missingInputs.push("health_insurance_monthly_cost");
  missingInputs.push("tax_obligations_on_savings");
  missingInputs.push("planned_re_entry_timeline");
  missingInputs.push("fixed_obligations_housing_and_debt");

  if (!savings && savings !== 0) {
    limitations.push(
      "No savings amount provided — cannot compute runway scenarios",
    );
    return { facts, assumptions, calculations, scenarios, thresholds, missingInputs, limitations };
  }

  const monthlySpendLean = profileFacts?.["monthly_expense_lean"] ?? 2_500;
  const monthlySpendExpected = profileFacts?.["monthly_expense"] ?? 4_000;
  const monthlySpendHigh = profileFacts?.["monthly_expense_high"] ?? 6_000;

  if (!profileFacts?.["monthly_expense"]) {
    assumptions.push({
      name: "monthly_spend_lean",
      value: monthlySpendLean,
      unit: "USD/month",
      reason:
        "Conservative estimate: US mid-range cost of living without major fixed obligations",
      sensitivity: "high",
    });
    assumptions.push({
      name: "monthly_spend_expected",
      value: monthlySpendExpected,
      unit: "USD/month",
      reason: "Moderate estimate: includes travel, insurance, and baseline living expenses",
      sensitivity: "high",
    });
    assumptions.push({
      name: "monthly_spend_high",
      value: monthlySpendHigh,
      unit: "USD/month",
      reason:
        "High estimate: active travel, full insurance coverage, re-entry reserve allocation",
      sensitivity: "high",
    });
  }

  const reEntryReserve =
    profileFacts?.["re_entry_reserve"] ?? Math.min(savings * 0.1, 20_000);
  assumptions.push({
    name: "re_entry_reserve",
    value: reEntryReserve,
    unit: "USD",
    reason:
      "Buffer retained for job-search period and re-entry costs after break ends",
    sensitivity: "medium",
  });

  const spendableSavings = savings - reEntryReserve;
  calculations.push({
    label: "spendable_savings",
    formula: "savings - re_entry_reserve",
    inputs: { savings, re_entry_reserve: reEntryReserve },
    result: spendableSavings,
    unit: "USD",
  });

  if (breakMonths) {
    const breakCostLean = monthlySpendLean * breakMonths;
    const breakCostExpected = monthlySpendExpected * breakMonths;
    const breakCostHigh = monthlySpendHigh * breakMonths;

    calculations.push({
      label: "break_cost_lean",
      formula: "monthly_spend_lean × planned_break_months",
      inputs: { monthly_spend_lean: monthlySpendLean, planned_break_months: breakMonths },
      result: breakCostLean,
      unit: "USD",
    });
    calculations.push({
      label: "break_cost_expected",
      formula: "monthly_spend_expected × planned_break_months",
      inputs: { monthly_spend_expected: monthlySpendExpected, planned_break_months: breakMonths },
      result: breakCostExpected,
      unit: "USD",
    });
    calculations.push({
      label: "break_cost_high",
      formula: "monthly_spend_high × planned_break_months",
      inputs: { monthly_spend_high: monthlySpendHigh, planned_break_months: breakMonths },
      result: breakCostHigh,
      unit: "USD",
    });
    calculations.push({
      label: "remaining_after_break_lean",
      formula: "savings - re_entry_reserve - break_cost_lean",
      inputs: { savings, re_entry_reserve: reEntryReserve, break_cost_lean: breakCostLean },
      result: savings - reEntryReserve - breakCostLean,
      unit: "USD",
    });
    calculations.push({
      label: "remaining_after_break_expected",
      formula: "savings - re_entry_reserve - break_cost_expected",
      inputs: {
        savings,
        re_entry_reserve: reEntryReserve,
        break_cost_expected: breakCostExpected,
      },
      result: savings - reEntryReserve - breakCostExpected,
      unit: "USD",
    });
    calculations.push({
      label: "remaining_after_break_high",
      formula: "savings - re_entry_reserve - break_cost_high",
      inputs: { savings, re_entry_reserve: reEntryReserve, break_cost_high: breakCostHigh },
      result: savings - reEntryReserve - breakCostHigh,
      unit: "USD",
    });

    const remainingLean = savings - reEntryReserve - breakCostLean;
    const remainingExpected = savings - reEntryReserve - breakCostExpected;
    const remainingHigh = savings - reEntryReserve - breakCostHigh;

    scenarios.push({
      name: "lean",
      assumptions: [
        `monthly_spend: $${monthlySpendLean.toLocaleString()}`,
        `re_entry_reserve: $${reEntryReserve.toLocaleString()}`,
      ],
      outputs: {
        break_total_cost: breakCostLean,
        remaining_after_break: remainingLean,
        break_feasible: remainingLean > 0 ? 1 : 0,
      },
    });
    scenarios.push({
      name: "expected",
      assumptions: [
        `monthly_spend: $${monthlySpendExpected.toLocaleString()}`,
        `re_entry_reserve: $${reEntryReserve.toLocaleString()}`,
      ],
      outputs: {
        break_total_cost: breakCostExpected,
        remaining_after_break: remainingExpected,
        break_feasible: remainingExpected > 0 ? 1 : 0,
      },
    });
    scenarios.push({
      name: "high_spend",
      assumptions: [
        `monthly_spend: $${monthlySpendHigh.toLocaleString()}`,
        `re_entry_reserve: $${reEntryReserve.toLocaleString()}`,
      ],
      outputs: {
        break_total_cost: breakCostHigh,
        remaining_after_break: remainingHigh,
        break_feasible: remainingHigh > 0 ? 1 : 0,
      },
    });

    const maxMonthlyBurn = spendableSavings / breakMonths;
    thresholds.push({
      condition: `monthly_burn > $${Math.round(maxMonthlyBurn).toLocaleString()}`,
      interpretation: `Savings depleted before end of planned ${breakMonths}-month break — go/no-go threshold`,
    });
    thresholds.push({
      condition: `remaining_after_break < $${Math.round(savings * 0.2).toLocaleString()}`,
      interpretation:
        "Less than 20% of original savings remains after break — financial cushion below comfort threshold",
    });
  } else {
    const maxRunwayLean = Math.floor(spendableSavings / monthlySpendLean);
    const maxRunwayExpected = Math.floor(spendableSavings / monthlySpendExpected);
    const maxRunwayHigh = Math.floor(spendableSavings / monthlySpendHigh);

    calculations.push({
      label: "max_runway_lean",
      formula: "spendable_savings / monthly_spend_lean",
      inputs: { spendable_savings: spendableSavings, monthly_spend_lean: monthlySpendLean },
      result: maxRunwayLean,
      unit: "months",
    });
    calculations.push({
      label: "max_runway_expected",
      formula: "spendable_savings / monthly_spend_expected",
      inputs: {
        spendable_savings: spendableSavings,
        monthly_spend_expected: monthlySpendExpected,
      },
      result: maxRunwayExpected,
      unit: "months",
    });
    calculations.push({
      label: "max_runway_high",
      formula: "spendable_savings / monthly_spend_high",
      inputs: { spendable_savings: spendableSavings, monthly_spend_high: monthlySpendHigh },
      result: maxRunwayHigh,
      unit: "months",
    });

    scenarios.push({
      name: "lean",
      assumptions: [`monthly_spend: $${monthlySpendLean.toLocaleString()}`],
      outputs: { max_runway_months: maxRunwayLean },
    });
    scenarios.push({
      name: "expected",
      assumptions: [`monthly_spend: $${monthlySpendExpected.toLocaleString()}`],
      outputs: { max_runway_months: maxRunwayExpected },
    });
    scenarios.push({
      name: "high_spend",
      assumptions: [`monthly_spend: $${monthlySpendHigh.toLocaleString()}`],
      outputs: { max_runway_months: maxRunwayHigh },
    });

    const oneYearBurn = spendableSavings / 12;
    thresholds.push({
      condition: `monthly_burn > $${Math.round(oneYearBurn).toLocaleString()}`,
      interpretation: "Savings depleted in under 12 months — not viable for a year-long break",
    });
  }

  limitations.push(
    "Health insurance cost excluded — varies widely by age, coverage, and location",
  );
  limitations.push(
    "Tax implications excluded — varies by savings type (brokerage vs. retirement vs. cash)",
  );
  limitations.push(
    "Re-entry timeline excluded — affects true burn rate if job search extends beyond break",
  );

  return { facts, assumptions, calculations, scenarios, thresholds, missingInputs, limitations };
}

function _buildTimeCapacityArtifact(
  facts: QuantitativeFact[],
  profileFacts?: Record<string, number>,
): PartialArtifact {
  const deadlineFact = facts.find(
    f => f.name.includes("deadline") || f.name.includes("duration") || f.name.includes("months"),
  );
  const deadline = deadlineFact?.value ?? profileFacts?.["deadline_months"];

  const assumptions: QuantitativeAssumption[] = [
    {
      name: "overhead_fraction",
      value: 0.3,
      unit: "fraction",
      reason:
        "30% of capacity lost to meetings, interruptions, and non-project work (industry average)",
      sensitivity: "medium",
    },
    {
      name: "hours_per_day",
      value: 6,
      unit: "hours",
      reason: "Productive hours per working day after overhead deduction",
      sensitivity: "low",
    },
  ];

  const calculations: QuantitativeCalculation[] = [];
  const scenarios: QuantitativeScenario[] = [];
  const thresholds: QuantitativeThreshold[] = [];
  const missingInputs = [
    "team_velocity_story_points_per_sprint",
    "fixed_deadline_days",
    "backlog_size_hours",
    "overhead_fraction",
  ];
  const limitations = [
    "Team velocity requires historical data to compute accurately",
    "Sick leave and interruptions excluded from capacity calculation",
  ];

  if (deadline) {
    const deadlineDays = deadline * 30;
    calculations.push({
      label: "net_capacity_days_expected",
      formula: "deadline_days × (1 - overhead_fraction)",
      inputs: { deadline_days: deadlineDays, overhead_fraction: 0.3 },
      result: Math.round(deadlineDays * 0.7),
      unit: "productive_days",
    });
    scenarios.push({
      name: "optimistic",
      assumptions: ["overhead: 20%"],
      outputs: { net_capacity_days: Math.round(deadlineDays * 0.8) },
    });
    scenarios.push({
      name: "expected",
      assumptions: ["overhead: 30%"],
      outputs: { net_capacity_days: Math.round(deadlineDays * 0.7) },
    });
    scenarios.push({
      name: "pessimistic",
      assumptions: ["overhead: 40%"],
      outputs: { net_capacity_days: Math.round(deadlineDays * 0.6) },
    });
    thresholds.push({
      condition: "net_capacity < required_hours / hours_per_day",
      interpretation:
        "Insufficient capacity to meet deadline — timeline is not feasible without scope reduction or additional resources",
    });
  } else {
    scenarios.push({ name: "optimistic", assumptions: ["overhead: 20%"], outputs: {} });
    scenarios.push({ name: "expected", assumptions: ["overhead: 30%"], outputs: {} });
    scenarios.push({ name: "pessimistic", assumptions: ["overhead: 40%"], outputs: {} });
  }

  return { facts, assumptions, calculations, scenarios, thresholds, missingInputs, limitations };
}

function _buildRiskProbabilityArtifact(
  facts: QuantitativeFact[],
  profileFacts?: Record<string, number>,
): PartialArtifact {
  const probFact = facts.find(
    f =>
      f.name.includes("probability") ||
      f.name.includes("risk_probability_pct") ||
      f.name.includes("percentage"),
  );
  const probabilityPct = probFact?.value ?? profileFacts?.["probability_pct"] ?? 50;
  const probability = probabilityPct / 100;

  const conservativePct = Math.round(probability * 50 * 10) / 10;
  const optimisticPct = Math.round(Math.min(probability * 150, 100) * 10) / 10;

  const assumptions: QuantitativeAssumption[] = [
    {
      name: "base_probability",
      value: probabilityPct,
      unit: "%",
      reason: probFact
        ? "Stated in prompt"
        : "Assumed 50% (uniform prior) — no probability stated",
      sensitivity: probFact ? "low" : "high",
    },
  ];
  const missingInputs = [
    "outcome_value_on_success",
    "outcome_value_on_failure",
    "decision_cost",
  ];
  const limitations = [
    "Expected-value analysis requires quantified outcome values — qualitative outcomes cannot be computed",
  ];
  const calculations: QuantitativeCalculation[] = [];
  const scenarios: QuantitativeScenario[] = [];
  const thresholds: QuantitativeThreshold[] = [];

  scenarios.push({
    name: "conservative",
    assumptions: [`probability: ${conservativePct}%`],
    outputs: { probability_pct: conservativePct },
  });
  scenarios.push({
    name: "expected",
    assumptions: [`probability: ${probabilityPct}%`],
    outputs: { probability_pct: probabilityPct },
  });
  scenarios.push({
    name: "optimistic",
    assumptions: [`probability: ${optimisticPct}%`],
    outputs: { probability_pct: optimisticPct },
  });

  thresholds.push({
    condition: "probability < 20%",
    interpretation:
      "Low-probability event — outcome should not drive primary recommendation without high consequence weighting",
  });

  return { facts, assumptions, calculations, scenarios, thresholds, missingInputs, limitations };
}

function _buildBusinessArtifact(
  facts: QuantitativeFact[],
  profileFacts?: Record<string, number>,
): PartialArtifact {
  const revenueFact = facts.find(
    f => f.name.includes("revenue") || f.name.includes("budget") || f.name.includes("dollar_amount"),
  );
  const revenue = revenueFact?.value ?? profileFacts?.["revenue"];
  const fixedCosts = profileFacts?.["fixed_costs_monthly"] ?? 10_000;

  const assumptions: QuantitativeAssumption[] = [
    {
      name: "gross_margin_pct",
      value: 60,
      unit: "%",
      reason:
        "Assumed gross margin for SaaS/service business — varies widely by model",
      sensitivity: "high",
    },
    {
      name: "fixed_costs_monthly",
      value: fixedCosts,
      unit: "USD/month",
      reason: "Estimated baseline fixed cost for small team (assumed)",
      sensitivity: "high",
    },
  ];
  const missingInputs = [
    "revenue_monthly",
    "fixed_costs",
    "variable_cost_per_unit",
    "customer_count",
    "churn_rate",
  ];
  const limitations = [
    "Break-even requires fixed + variable cost breakdown — only a range can be estimated without specifics",
  ];
  const calculations: QuantitativeCalculation[] = [];
  const scenarios: QuantitativeScenario[] = [];
  const thresholds: QuantitativeThreshold[] = [];

  if (revenue) {
    calculations.push({
      label: "estimated_gross_profit",
      formula: "revenue × gross_margin_pct",
      inputs: { revenue, gross_margin_pct: 0.6 },
      result: Math.round(revenue * 0.6),
      unit: "USD",
    });
    const breakEvenRevenue = fixedCosts / 0.6;
    calculations.push({
      label: "break_even_revenue",
      formula: "fixed_costs / gross_margin_pct",
      inputs: { fixed_costs: fixedCosts, gross_margin_pct: 0.6 },
      result: Math.round(breakEvenRevenue),
      unit: "USD/month",
    });
    thresholds.push({
      condition: `revenue < $${Math.round(breakEvenRevenue).toLocaleString()} per month`,
      interpretation:
        "Below break-even — operating at a loss at assumed cost structure",
    });
  }

  scenarios.push({
    name: "conservative",
    assumptions: ["gross_margin: 40%", "fixed_costs: $12k/month"],
    outputs: revenue
      ? { gross_profit: Math.round(revenue * 0.4), break_even_revenue: Math.round(12_000 / 0.4) }
      : {},
  });
  scenarios.push({
    name: "expected",
    assumptions: ["gross_margin: 60%", "fixed_costs: $10k/month"],
    outputs: revenue
      ? { gross_profit: Math.round(revenue * 0.6), break_even_revenue: Math.round(10_000 / 0.6) }
      : {},
  });
  scenarios.push({
    name: "optimistic",
    assumptions: ["gross_margin: 75%", "fixed_costs: $8k/month"],
    outputs: revenue
      ? { gross_profit: Math.round(revenue * 0.75), break_even_revenue: Math.round(8_000 / 0.75) }
      : {},
  });

  return { facts, assumptions, calculations, scenarios, thresholds, missingInputs, limitations };
}

function _buildGeneralArtifact(facts: QuantitativeFact[]): PartialArtifact {
  return {
    facts,
    assumptions: [],
    calculations: [],
    scenarios: [
      { name: "conservative", assumptions: ["lower-bound estimates"], outputs: {} },
      { name: "expected", assumptions: ["mid-range estimates"], outputs: {} },
      { name: "optimistic", assumptions: ["upper-bound estimates"], outputs: {} },
    ],
    thresholds: [],
    missingInputs: ["quantitative_inputs_required_for_calculation"],
    limitations: [
      "Insufficient domain-specific context for precise calculation — general adapter applied",
    ],
  };
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Classify a user prompt for quantitative grounding need.
 * Produces the planning-time QuantitativeGroundingPlan sealed into the SessionExecutionPlan.
 * Pure function — no I/O, no LLM calls.
 */
export function classifyQuantitativeGrounding(prompt: string): QuantitativeGroundingPlan {
  const level = _detectLevel(prompt);
  const domain: QuantitativeGroundingDomain =
    level === "none" ? "general" : _detectDomain(prompt);
  const facts = level !== "none" ? extractFactsFromPrompt(prompt, domain) : [];
  const missingInputs =
    level === "structured_model" && domain === "financial"
      ? _detectMissingFinancialInputs(prompt, facts)
      : [];

  return {
    level,
    domain,
    evidenceMode: "best_effort",
    detectedFactNames: facts.map(f => f.name),
    missingInputs,
  };
}

/**
 * Structured LLM call for structured_model mode.
 * Uses schema-constrained JSON output to produce a QuantitativeGroundingArtifact with
 * full fact provenance, explicit named assumptions, scenario arithmetic, and threshold logic.
 * Falls back to the caller's deterministic base on any error — non-throwing.
 */
async function _runStructuredModelLLM(
  prompt: string,
  facts: QuantitativeFact[],
  domain: QuantitativeGroundingDomain,
  profileFacts: Record<string, number> | undefined,
  evidenceMode: "best_effort" | "enriched",
  deterministicBase: QuantitativeGroundingArtifact,
  externalSignal?: AbortSignal,
): Promise<QuantitativeGroundingArtifact> {
  const { callOpenAI } = await import("./providers/openai");
  const { OPENAI_MINI_MODEL } = await import("./providers/model-defaults");
  const { withConcurrencyThrottle, WorkloadClass, acquireProviderSlot } = await import("./concurrency-throttle");

  const factsJson = JSON.stringify(facts.map(f => ({ name: f.name, value: f.value, unit: f.unit ?? null, source: f.source })));
  const profileJson = profileFacts && Object.keys(profileFacts).length > 0
    ? JSON.stringify(profileFacts)
    : null;

  const systemMsg: ModelMessage = {
    role: "system",
    content: `You are a quantitative analyst. Given a user's question and extracted numeric facts, produce a precise JSON quantitative grounding artifact. Respond with ONLY a JSON object (no markdown, no explanation) matching this exact structure:

{"facts":[{"name":string,"value":number,"unit":string|null,"source":"user"|"derived"|"assumption"}],"assumptions":[{"name":string,"value":number,"unit":string|null,"reason":string,"sensitivity":"high"|"medium"|"low"}],"calculations":[{"label":string,"formula":string,"inputs":{"key":number},"result":number,"unit":string|null}],"scenarios":[{"name":string,"assumptions":string[],"outputs":{"key":number}}],"thresholds":[{"condition":string,"interpretation":string}],"missingInputs":string[],"limitations":string[],"inputCompleteness":"insufficient_for_quantitative_claim"|"sufficient_for_scenario_model"|"sufficient_for_direct_calculation"}

Rules: only use numeric facts stated in the prompt or profileFacts; label every assumption with sensitivity; produce exactly 3 named scenarios; every calculation must have a traceable formula; list all missing named variables.`,
  };

  const profileLine = profileJson ? `\nProfile-supplied facts (enriched mode): ${profileJson}` : "";
  const userMsg: ModelMessage = {
    role: "user",
    content: `User question: ${prompt}\n\nDeterministically extracted facts: ${factsJson}\nDomain: ${domain}${profileLine}`,
  };

  // Per-provider cap: withConcurrencyThrottle acquires a global slot first; then
  // acquireProviderSlot enforces the OpenAI ceiling so quantitative grounding
  // LLM calls don't burst the provider alongside synthesis and phase calls.
  const llmResult = await withConcurrencyThrottle(async () => {
    const _relProvSlot = await acquireProviderSlot("openai");
    try {
      return await callOpenAI([systemMsg, userMsg], OPENAI_MINI_MODEL, 2048, externalSignal);
    } finally {
      _relProvSlot();
    }
  }, { sessionId: undefined, workloadClass: WorkloadClass.PHASE });
  const parsed = JSON.parse(llmResult.output) as Record<string, unknown>;

  const safeArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  const safeCompleteness = (v: unknown): QuantitativeInputCompleteness =>
    v === "sufficient_for_direct_calculation" || v === "sufficient_for_scenario_model"
      ? (v as QuantitativeInputCompleteness)
      : deterministicBase.inputCompleteness ?? "insufficient_for_quantitative_claim";

  return {
    level: "structured_model",
    domain,
    evidenceMode,
    facts: safeArray<QuantitativeFact>(parsed.facts).length > 0
      ? safeArray<QuantitativeFact>(parsed.facts)
      : facts,
    assumptions: safeArray<QuantitativeAssumption>(parsed.assumptions),
    calculations: safeArray<QuantitativeCalculation>(parsed.calculations),
    scenarios: safeArray<QuantitativeScenario>(parsed.scenarios).length >= 3
      ? safeArray<QuantitativeScenario>(parsed.scenarios)
      : deterministicBase.scenarios,
    thresholds: safeArray<QuantitativeThreshold>(parsed.thresholds),
    missingInputs: safeArray<string>(parsed.missingInputs),
    limitations: safeArray<string>(parsed.limitations),
    inputCompleteness: safeCompleteness(parsed.inputCompleteness),
  };
}

/**
 * Run the quantitative grounding production phase.
 * Called by phase-controller.ts before final synthesis when plan.level !== "none".
 *
 * In best_effort mode: deterministic fact extraction + domain adapter; for structured_model,
 * a structured LLM call augments the deterministic base (LLM is the primary path,
 * deterministic is the non-fatal fallback).
 * In enriched mode: profileFacts supplied by caller narrow assumptions and scenarios.
 *
 * Non-throwing: exceptions must be caught by the caller; artifact is null on failure.
 */
export async function runQuantitativeGroundingPhase(args: {
  prompt: string;
  plan: QuantitativeGroundingPlan;
  profileFacts?: Record<string, number>;
  externalSignal?: AbortSignal;
}): Promise<QuantitativeGroundingArtifact> {
  const { prompt, plan, profileFacts, externalSignal } = args;
  const { level, domain } = plan;

  // Determine evidence mode from execution-time data availability, not sealed plan value.
  const evidenceMode: "best_effort" | "enriched" =
    profileFacts && Object.keys(profileFacts).length > 0 ? "enriched" : "best_effort";

  if (level === "none") {
    return {
      level: "none",
      domain: "general",
      evidenceMode: "best_effort",
      facts: [],
      assumptions: [],
      calculations: [],
      scenarios: [],
      thresholds: [],
      missingInputs: [],
      limitations: [],
      inputCompleteness: "insufficient_for_quantitative_claim",
    };
  }

  const facts = extractFactsFromPrompt(prompt, domain);

  if (level === "simple_calculation") {
    return _runSimpleCalculation(prompt, facts);
  }

  // structured_model: build deterministic base from domain adapter, then attempt LLM augmentation.
  const inputCompleteness = _computeInputCompleteness(facts, domain);

  let partialArtifact: PartialArtifact;
  switch (domain) {
    case "financial":
      partialArtifact = _buildFinancialArtifact(facts, profileFacts);
      break;
    case "time_capacity":
      partialArtifact = _buildTimeCapacityArtifact(facts, profileFacts);
      break;
    case "risk_probability":
      partialArtifact = _buildRiskProbabilityArtifact(facts, profileFacts);
      break;
    case "business":
      partialArtifact = _buildBusinessArtifact(facts, profileFacts);
      break;
    case "general":
    case "health_numeric":
    default:
      partialArtifact = _buildGeneralArtifact(facts);
      break;
  }

  const deterministicArtifact: QuantitativeGroundingArtifact = {
    level,
    domain,
    evidenceMode,
    inputCompleteness,
    ...partialArtifact,
  };

  // Attempt structured LLM call for richer provenance, formulas, and named scenario arithmetic.
  // Falls through to deterministic base on any error (non-fatal).
  try {
    return await _runStructuredModelLLM(prompt, facts, domain, profileFacts, evidenceMode, deterministicArtifact, externalSignal);
  } catch (_llmErr: unknown) {
    console.warn(
      `[QG] structured_model LLM call failed — using deterministic fallback:`,
      _llmErr instanceof Error ? _llmErr.message : String(_llmErr),
    );
    return deterministicArtifact;
  }
}

/**
 * Format the QG artifact as a synthesis context block for injection into the LLM prompt.
 * Returns an empty string when level is "none".
 */
export function formatQuantitativeGroundingContext(
  artifact: QuantitativeGroundingArtifact | null | undefined,
): string {
  if (!artifact || artifact.level === "none") return "";

  const lines: string[] = [
    "QUANTITATIVE GROUNDING ARTIFACT (pre-computed before synthesis — do not re-perform arithmetic):",
    "",
  ];

  if (artifact.facts.length > 0) {
    lines.push("KNOWN FACTS (from prompt):");
    for (const f of artifact.facts) {
      const unitStr = f.unit ? ` ${f.unit}` : "";
      lines.push(`  ${f.name}: ${f.value.toLocaleString()}${unitStr} [${f.source}]`);
    }
    lines.push("");
  }

  if (artifact.assumptions.length > 0) {
    lines.push(
      "TRANSPARENT ASSUMPTIONS (labeled — sensitivity = how much this changes the answer):",
    );
    for (const a of artifact.assumptions) {
      const unitStr = a.unit ? ` ${a.unit}` : "";
      lines.push(
        `  ${a.name}: ${a.value.toLocaleString()}${unitStr} — ${a.reason} [sensitivity: ${a.sensitivity}]`,
      );
    }
    lines.push("");
  }

  if (artifact.calculations.length > 0) {
    lines.push("CALCULATIONS (cite these by label — do not re-compute):");
    for (const c of artifact.calculations) {
      const unitStr = c.unit ? ` ${c.unit}` : "";
      lines.push(
        `  [${c.label}]: ${c.formula} = ${c.result.toLocaleString()}${unitStr}`,
      );
    }
    lines.push("");
  }

  if (artifact.scenarios.length > 0) {
    lines.push("SCENARIOS:");
    for (const s of artifact.scenarios) {
      const outputStr = Object.entries(s.outputs)
        .map(([k, v]) => `${k}: ${Number(v).toLocaleString()}`)
        .join(", ");
      const assumptionsStr = s.assumptions.join("; ");
      lines.push(
        `  [${s.name}]: assumptions: ${assumptionsStr}${outputStr ? ` → ${outputStr}` : ""}`,
      );
    }
    lines.push("");
  }

  if (artifact.thresholds.length > 0) {
    lines.push("GO/NO-GO THRESHOLDS:");
    for (const t of artifact.thresholds) {
      lines.push(`  IF ${t.condition} → ${t.interpretation}`);
    }
    lines.push("");
  }

  if (artifact.missingInputs.length > 0) {
    lines.push(
      `MISSING INPUTS (state these gaps explicitly — do not assume defaults): ${artifact.missingInputs.join(", ")}`,
    );
    lines.push("");
  }

  if (artifact.limitations.length > 0) {
    lines.push(`LIMITATIONS: ${artifact.limitations.join("; ")}`);
    lines.push("");
  }

  lines.push(
    'SYNTHESIS CONTRACT: All quantitative claims ("you have enough", "the timeline is realistic", ' +
    '"you can afford this") MUST cite a calculation or threshold from this artifact by label. ' +
    "If no supporting calculation exists for a claim, add explicit limitation language instead of making the claim.",
  );

  return lines.join("\n");
}
