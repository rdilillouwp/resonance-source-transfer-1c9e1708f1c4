import { callModel } from "./providers";
import { storage } from "../../storage";
import { OPENAI_MINI_MODEL } from "./providers/model-defaults";

export type EvidenceAlignmentVerdict = "pass" | "repairable" | "invalid_alignment";

export interface EvidenceAlignmentResult {
  verdict: EvidenceAlignmentVerdict;
  missingEvidence: string[];
  weakFields: string[];
  repairAttempted: boolean;
  repairSucceeded: boolean;
  repairedFields: Record<string, string>;
  reason: string;
}

const EVIDENCE_ALIGNMENT_PROMPT = `You are a decision-to-evidence alignment validator. Given a decision output and the phase outputs that produced it, evaluate whether each field has adequate evidence backing.

Check these fields:
1. DECISION: Is the recommended decision clearly supported by the analysis?
2. WHY: Is the reasoning grounded in specific evidence from the analysis, not generic advice?
3. RISK: Are the identified risks backed by concrete data points or analysis findings?
4. ACTION: Are the recommended actions logically derived from the decision and risk analysis?

Verdict rules:
- "pass": All fields have adequate evidence backing
- "repairable": Some fields have weak or indirect evidence that could be strengthened
- "invalid_alignment": One or more fields have NO evidence backing from the analysis

Return ONLY valid JSON:
{
  "verdict": "pass"|"repairable"|"invalid_alignment",
  "missing_evidence": ["field1", "field2"],
  "weak_fields": ["field with weak evidence backing"],
  "explanation": "brief summary of alignment gaps"
}`;

const REPAIR_PROMPT = `You are a decision evidence repair engine. The decision output below has fields that lack adequate evidence backing from the phase analysis outputs.

Your job: Find evidence in the phase outputs that supports the weak/missing fields and produce a corrected version of ONLY the affected fields with explicit evidence citations from the phase outputs.

Return ONLY valid JSON:
{
  "repair_successful": true/false,
  "repaired_fields": {"DECISION": "corrected decision text with evidence", "WHY": "corrected reasoning with evidence citations", ...},
  "explanation": "what evidence was found and connected"
}`;

const REVALIDATION_PROMPT = `You are a post-repair evidence alignment validator. The decision output has been repaired with evidence citations. Verify whether the repaired fields now have adequate evidence backing from the phase outputs.

Return ONLY valid JSON:
{
  "verdict": "pass"|"repairable"|"invalid_alignment",
  "explanation": "brief summary"
}`;

export async function runEvidenceAlignmentGate(
  sessionId: number,
  publicOutput: string,
  phaseOutputsSummary: string,
  userInput: string,
): Promise<EvidenceAlignmentResult> {
  if (!publicOutput || publicOutput.trim().length < 50) {
    return {
      verdict: "invalid_alignment",
      missingEvidence: ["output"],
      weakFields: [],
      repairAttempted: false,
      repairSucceeded: false,
      repairedFields: {},
      reason: "Public output is empty or too short for alignment check",
    };
  }

  const truncatedOutput = publicOutput.slice(0, 8000);
  const truncatedPhases = phaseOutputsSummary.slice(0, 6000);
  const truncatedInput = userInput.slice(0, 1000);

  let firstResult: { verdict: EvidenceAlignmentVerdict; missingEvidence: string[]; weakFields: string[]; reason: string };

  try {
    const result = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        { role: "system", content: EVIDENCE_ALIGNMENT_PROMPT },
        {
          role: "user",
          content: `USER INPUT:\n${truncatedInput}\n\nPHASE OUTPUTS (summary):\n${truncatedPhases}\n\nDECISION OUTPUT:\n${truncatedOutput}`,
        },
      ],
      maxTokens: 500,
      skipInspection: true,
    });

    const parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());

    const rawVerdict = parsed.verdict;
    let verdict: EvidenceAlignmentVerdict;
    if (rawVerdict === "pass" || rawVerdict === "repairable" || rawVerdict === "invalid_alignment") {
      verdict = rawVerdict;
    } else if (parsed.missing_evidence?.length > 0) {
      verdict = "invalid_alignment";
    } else if (parsed.weak_fields?.length > 0) {
      verdict = "repairable";
    } else {
      verdict = "pass";
    }

    const missingEvidence: string[] = Array.isArray(parsed.missing_evidence) ? parsed.missing_evidence : [];
    const weakFields: string[] = Array.isArray(parsed.weak_fields) ? parsed.weak_fields : [];

    firstResult = { verdict, missingEvidence, weakFields, reason: parsed.explanation || "" };
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    console.error(`[EVIDENCE-ALIGNMENT] Session ${sessionId}: Gate evaluation failed — marking as invalid_alignment (fail-closed) — ${errMsg.slice(0, 200)}`);
    firstResult = {
      verdict: "invalid_alignment",
      missingEvidence: [],
      weakFields: [],
      reason: `Evaluation failed (fail-closed): ${errMsg.slice(0, 100)}`,
    };
  }

  if (firstResult.verdict === "pass") {
    console.log(`[EVIDENCE-ALIGNMENT] Session ${sessionId}: All decision fields have evidence backing — PASS`);
    return {
      verdict: "pass",
      missingEvidence: [],
      weakFields: firstResult.weakFields,
      repairAttempted: false,
      repairSucceeded: false,
      repairedFields: {},
      reason: firstResult.reason,
    };
  }

  console.warn(`[EVIDENCE-ALIGNMENT] Session ${sessionId}: verdict=${firstResult.verdict}, missing=[${firstResult.missingEvidence.join(",")}] — attempting repair`);

  try {
    const repairResult = await attemptEvidenceRepair(sessionId, publicOutput, phaseOutputsSummary, firstResult.missingEvidence, firstResult.weakFields, userInput);

    if (repairResult.succeeded && Object.keys(repairResult.repairedFields).length > 0) {
      const revalidationVerdict = await revalidateAfterRepair(sessionId, publicOutput, repairResult.repairedFields, phaseOutputsSummary);

      if (revalidationVerdict === "pass") {
        console.log(`[EVIDENCE-ALIGNMENT] Session ${sessionId}: Repair succeeded and revalidated — upgrading to pass`);

        await storage.updateSessionAdaptiveIntelligence(sessionId, {
          evidenceAlignmentResult: {
            verdict: "pass",
            missingEvidence: firstResult.missingEvidence,
            weakFields: firstResult.weakFields,
            repairAttempted: true,
            repairSucceeded: true,
            repairedFields: repairResult.repairedFields,
          },
        });

        return {
          verdict: "pass",
          missingEvidence: firstResult.missingEvidence,
          weakFields: firstResult.weakFields,
          repairAttempted: true,
          repairSucceeded: true,
          repairedFields: repairResult.repairedFields,
          reason: `Repaired and revalidated: ${repairResult.explanation}`,
        };
      } else {
        console.warn(`[EVIDENCE-ALIGNMENT] Session ${sessionId}: Repair produced fields but revalidation verdict=${revalidationVerdict} — degrading`);
      }
    }

    console.warn(`[EVIDENCE-ALIGNMENT] Session ${sessionId}: Repair failed — final verdict: ${firstResult.verdict}`);

    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      evidenceAlignmentResult: {
        verdict: firstResult.verdict,
        missingEvidence: firstResult.missingEvidence,
        weakFields: firstResult.weakFields,
        repairAttempted: true,
        repairSucceeded: false,
      },
    });

    return {
      verdict: firstResult.verdict,
      missingEvidence: firstResult.missingEvidence,
      weakFields: firstResult.weakFields,
      repairAttempted: true,
      repairSucceeded: false,
      repairedFields: {},
      reason: firstResult.reason,
    };
  } catch (repairErr: unknown) {
    const repairErrMsg = repairErr instanceof Error ? repairErr.message : String(repairErr);
    console.warn(`[EVIDENCE-ALIGNMENT] Session ${sessionId}: Repair attempt threw — ${repairErrMsg.slice(0, 100)}`);

    await storage.updateSessionAdaptiveIntelligence(sessionId, {
      evidenceAlignmentResult: {
        verdict: firstResult.verdict,
        missingEvidence: firstResult.missingEvidence,
        weakFields: firstResult.weakFields,
        repairAttempted: true,
        repairSucceeded: false,
      },
    });

    return {
      verdict: firstResult.verdict,
      missingEvidence: firstResult.missingEvidence,
      weakFields: firstResult.weakFields,
      repairAttempted: true,
      repairSucceeded: false,
      repairedFields: {},
      reason: `${firstResult.reason} (repair failed: ${repairErrMsg.slice(0, 100)})`,
    };
  }
}

async function attemptEvidenceRepair(
  sessionId: number,
  publicOutput: string,
  phaseOutputsSummary: string,
  missingFields: string[],
  weakFields: string[],
  userInput: string,
): Promise<{ succeeded: boolean; repairedFields: Record<string, string>; explanation: string }> {
  const result = await callModel({
    provider: "openai",
    model: OPENAI_MINI_MODEL,
    messages: [
      { role: "system", content: REPAIR_PROMPT },
      {
        role: "user",
        content: `FIELDS MISSING EVIDENCE: ${missingFields.join(", ")}\nFIELDS WITH WEAK EVIDENCE: ${weakFields.join(", ")}\n\nUSER INPUT:\n${userInput.slice(0, 500)}\n\nPHASE OUTPUTS:\n${phaseOutputsSummary.slice(0, 5000)}\n\nDECISION OUTPUT:\n${publicOutput.slice(0, 5000)}`,
      },
    ],
    maxTokens: 800,
    skipInspection: true,
  });

  const parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
  const repairedFields: Record<string, string> = {};
  if (parsed.repaired_fields && typeof parsed.repaired_fields === "object") {
    for (const [key, val] of Object.entries(parsed.repaired_fields)) {
      if (typeof val === "string" && val.trim().length > 10) {
        repairedFields[key] = val;
      }
    }
  }

  return {
    succeeded: parsed.repair_successful === true && Object.keys(repairedFields).length > 0,
    repairedFields,
    explanation: parsed.explanation || "",
  };
}

async function revalidateAfterRepair(
  sessionId: number,
  originalOutput: string,
  repairedFields: Record<string, string>,
  phaseOutputsSummary: string,
): Promise<EvidenceAlignmentVerdict> {
  try {
    const repairedSummary = Object.entries(repairedFields)
      .map(([field, text]) => `${field}: ${text}`)
      .join("\n\n");

    const result = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        { role: "system", content: REVALIDATION_PROMPT },
        {
          role: "user",
          content: `ORIGINAL OUTPUT:\n${originalOutput.slice(0, 4000)}\n\nREPAIRED FIELDS:\n${repairedSummary.slice(0, 3000)}\n\nPHASE OUTPUTS:\n${phaseOutputsSummary.slice(0, 4000)}`,
        },
      ],
      maxTokens: 300,
      skipInspection: true,
    });

    const parsed = JSON.parse(result.output.replace(/```json\n?|```/g, "").trim());
    if (parsed.verdict === "pass" || parsed.verdict === "repairable" || parsed.verdict === "invalid_alignment") {
      return parsed.verdict;
    }
    return "repairable";
  } catch (err: unknown) {
    console.warn('[EVIDENCE-ALIGNMENT-GATE] operation failed (non-fatal):', err instanceof Error ? err.message : String(err));
    return "repairable";
  }
}
