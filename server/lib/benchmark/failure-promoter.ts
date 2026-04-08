import { createHash } from "crypto";
import { storage } from "../../storage";
import type { BenchmarkFamily, InsertFailurePromotionRecord, InsertBenchmarkCaseItem, InsertBenchmarkFamily, FailurePromotionRecord } from "../../../shared/schema";

export interface FailurePromotionInput {
  sourceRunId: number | null;
  failureCodes: string[];
  promptText: string;
  rawOutput: string;
  evaluatorNotes: string;
}

export interface FailurePromotionResult {
  record: FailurePromotionRecord;
  isDuplicate: boolean;
  mappedFamilyKey: string;
  createdNewFamily: boolean;
  createdCaseKey: string;
}

// Section H — normalizePrompt: lowercase, strip whitespace, remove punctuation, truncate to 500 chars
function normalizePrompt(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[^\w\s]/g, "")
    .trim()
    .slice(0, 500);
}

// Section H — structural signature computation
function computeStructuralSignature(failureCodes: string[], promptText: string): string {
  const sortedCodes = [...failureCodes].sort().join(",");
  const normalizedPrompt = normalizePrompt(promptText);
  return createHash("sha256").update(`${sortedCodes}|${normalizedPrompt}`).digest("hex");
}

export async function promoteFailure(input: FailurePromotionInput): Promise<FailurePromotionResult> {
  const { sourceRunId, failureCodes, promptText, rawOutput, evaluatorNotes } = input;

  // Promotion validation rules (Section H)
  if (!promptText || !failureCodes || failureCodes.length === 0 || !rawOutput) {
    const draftRecord: InsertFailurePromotionRecord = {
      sourceRunId: sourceRunId ?? null,
      sourceFailureCode: failureCodes?.[0] ?? "UNKNOWN",
      structuralSignature: "INVALID",
      mappedFamilyKey: "NONE",
      createdNewFamily: false,
      createdCaseKey: "REJECTED",
      promotionStatus: "rejected",
      rationale: "Promotion rejected: promptText, failureCodes, or rawOutput is empty.",
    };
    const record = await storage.createFailurePromotionRecord(draftRecord);
    return { record, isDuplicate: false, mappedFamilyKey: "NONE", createdNewFamily: false, createdCaseKey: "REJECTED" };
  }

  const structuralSignature = computeStructuralSignature(failureCodes, promptText);

  // Deduplication check (Section H)
  const existing = await storage.findFailurePromotionRecordBySignature(structuralSignature);
  if (existing) {
    // Reject if existing record is promoted and case is active
    if (existing.promotionStatus === "promoted") {
      const existingCase = await storage.findBenchmarkCaseByKey(existing.createdCaseKey);
      if (existingCase?.isActive) {
        return {
          record: existing,
          isDuplicate: true,
          mappedFamilyKey: existing.mappedFamilyKey,
          createdNewFamily: existing.createdNewFamily,
          createdCaseKey: existing.createdCaseKey,
        };
      }
    }
    return {
      record: existing,
      isDuplicate: true,
      mappedFamilyKey: existing.mappedFamilyKey,
      createdNewFamily: existing.createdNewFamily,
      createdCaseKey: existing.createdCaseKey,
    };
  }

  // Family mapping logic (Section H)
  const allFamilies = await storage.listBenchmarkFamilies();
  const activeFamilies = allFamilies.filter(f => f.isActive);

  let mappedFamily: BenchmarkFamily | null = null;
  let bestScore = 0;
  let createdNewFamily = false;

  for (const family of activeFamilies) {
    const scopeCodes: string[] = Array.isArray(family.failureCodesInScope) ? (family.failureCodesInScope as string[]) : [];
    const overlap = failureCodes.filter(fc => scopeCodes.includes(fc)).length;
    const matchScore = overlap / failureCodes.length;
    if (matchScore > bestScore) {
      bestScore = matchScore;
      mappedFamily = family;
    } else if (matchScore === bestScore && matchScore > 0 && mappedFamily) {
      // Tie-break: prefer family whose structuralSignature has more substring matches against promptText
      const promptNorm = normalizePrompt(promptText);
      const currentSig = String(family.structuralSignature).split("|");
      const bestSig = String(mappedFamily.structuralSignature).split("|");
      const currentMatches = currentSig.filter(part => promptNorm.includes(part)).length;
      const bestMatches = bestSig.filter(part => promptNorm.includes(part)).length;
      if (currentMatches > bestMatches) mappedFamily = family;
    }
  }

  // Create draft family if no match with score ≥ 0.5
  if (bestScore < 0.5 || !mappedFamily) {
    const draftFamilyKey = `BF-DRAFT-${Date.now()}`;
    const draftFamily: InsertBenchmarkFamily = {
      familyKey: draftFamilyKey,
      name: `Draft Family — ${failureCodes.join(", ")}`,
      description: `Auto-generated draft family from failure promotion. Failure codes: ${failureCodes.join(", ")}`,
      structuralSignature: normalizePrompt(promptText).slice(0, 100),
      failureCodesInScope: failureCodes,
      prohibitedBehaviors: [],
      requiredBehaviors: [],
      minimumCaseCount: 4,
      passCriteria: { criticalCheckIds: [], passThreshold: 0.9 },
      regressionThreshold: { maxNewFailures: 1, maxSeverity: 3 },
      adjacencyFamilyKeys: [],
      criticality: "experimental",
      isActive: false,
    };
    mappedFamily = await storage.createBenchmarkFamily(draftFamily);
    createdNewFamily = true;
  }

  const familyKey = mappedFamily.familyKey;
  const familyId = mappedFamily.id;

  // Case creation (Section H) — visibility=holdout, isActive=false
  const existingCases = await storage.listBenchmarkCaseItemsByFamily(familyId);
  const caseIndex = existingCases.length + 1;
  const caseKey = `${familyKey}-PROMO-${caseIndex.toString().padStart(3, "0")}`;

  const draftCase: InsertBenchmarkCaseItem = {
    caseKey,
    familyId,
    title: `Promoted Failure Case — ${failureCodes.join(", ")}`,
    promptText,
    expectedRequiredBehaviors: [],
    expectedProhibitedBehaviors: [],
    scoringRules: { criticalCheckIds: [], checkWeights: {} },
    severityWeight: 3,
    visibility: "holdout",    // Section H: draft case visibility is holdout
    originFailureRunId: sourceRunId ?? null,
    adjacentRiskFamilyKeys: [],
    metadata: { promotedAt: new Date().toISOString(), evaluatorNotes, failureCodes, rawOutput: rawOutput.slice(0, 500) },
    isActive: false,           // NOT automatically activated
  };
  await storage.createBenchmarkCaseItem(draftCase);

  // Create FailurePromotionRecord with promotionStatus = "pending"
  const promotionRecord: InsertFailurePromotionRecord = {
    sourceRunId: sourceRunId ?? null,
    sourceFailureCode: failureCodes[0],
    structuralSignature,
    mappedFamilyKey: familyKey,
    createdNewFamily,
    createdCaseKey: caseKey,
    promotionStatus: "pending",
    rationale: `Mapped to ${familyKey} with match score ${bestScore.toFixed(2)}. ${createdNewFamily ? "New draft family created." : "Existing family matched."}`,
  };
  const record = await storage.createFailurePromotionRecord(promotionRecord);

  return { record, isDuplicate: false, mappedFamilyKey: familyKey, createdNewFamily, createdCaseKey: caseKey };
}
