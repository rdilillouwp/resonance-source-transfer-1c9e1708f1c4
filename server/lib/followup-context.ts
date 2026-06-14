import { storage } from "../storage";
import { callModel } from "./runtime/providers";
import { sanitizeProtocolOutput } from "../lib/output-sanitizer";
import { OPENAI_MINI_MODEL } from "./runtime/providers/model-defaults";

export async function buildFollowUpContext(sessionId: number): Promise<string | null> {
  const session = await storage.getSession(sessionId);
  if (!session || session.status !== "completed") return null;

  const logs = await storage.getAuditLogs(sessionId, 200);

  const inputLog = logs.find(l => l.action === "session_input");
  const originalInput = inputLog?.prompt ?? "";

  const passedLogs = logs
    .filter(l => l.action === "phase_passed" && l.output)
    .sort((a, b) => (a.id - b.id));

  const lastPassedLog = passedLogs[passedLogs.length - 1];
  if (!lastPassedLog?.output) return null;

  const sanitized = sanitizeProtocolOutput(lastPassedLog.output);
  if (!sanitized) return null;

  const truncatedOutput = sanitized.length > 3000 ? sanitized.slice(0, 3000) + "..." : sanitized;

  try {
    const result = await callModel({
      provider: "openai",
      model: OPENAI_MINI_MODEL,
      messages: [
        {
          role: "system",
          content: `You are a summarizer. Given a previous analysis output, produce a concise context summary (under 300 words) that captures:
1. What was analyzed (the original topic/input)
2. Key findings and conclusions
3. Any notable patterns, risks, or insights discovered

Write in third person past tense. Be factual and specific. Do not add commentary.`,
        },
        {
          role: "user",
          content: `Original input: "${originalInput}"\n\nAnalysis output:\n${truncatedOutput}`,
        },
      ],
      maxTokens: 500,
    });
    return result.output?.trim() || null;
  } catch (err) {
    console.error("[followup-context] Failed to generate context summary:", err);
    const fallback = `Previous analysis of: "${originalInput.slice(0, 200)}". Key findings: ${truncatedOutput.slice(0, 500)}`;
    return fallback;
  }
}
