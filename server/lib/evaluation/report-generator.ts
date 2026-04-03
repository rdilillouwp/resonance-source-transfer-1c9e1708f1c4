import type { EvaluationProgress, FinalScores, PersonaProgress } from "./runner";

function scoreBar(score: number): string {
  const filled = Math.round(score / 10);
  return "█".repeat(filled) + "░".repeat(10 - filled) + ` ${score}/100`;
}

function formatDuration(startedAt: number | undefined, completedAt: number | undefined): string {
  if (!startedAt || !completedAt) return "N/A";
  const ms = completedAt - startedAt;
  if (ms < 60000) return `${Math.round(ms / 1000)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
}

export interface EvaluationReport {
  json: object;
  markdown: string;
}

export function generateReport(progress: EvaluationProgress): EvaluationReport {
  const runDate = new Date().toISOString();
  const completedPersonas = progress.personas.filter(p => p.judgeNarrative && !p.error);
  const failedPersonas = progress.personas.filter(p => p.error);
  const isPartialRun = failedPersonas.length > 0 || completedPersonas.length < progress.totalPersonas;

  const jsonReport = {
    meta: {
      generatedAt: runDate,
      totalPersonas: progress.totalPersonas,
      completedPersonas: completedPersonas.length,
      failedPersonas: failedPersonas.length,
      evaluationStatus: progress.status,
      isPartialRun,
      partialRunNote: isPartialRun
        ? `This report is based on ${completedPersonas.length} of ${progress.totalPersonas} personas. ${failedPersonas.length} persona(s) failed. Scores may not be representative of full system performance.`
        : null,
    },
    finalScores: progress.finalScores || null,
    verdictNarrative: progress.synthesisNarrative || null,
    personaResults: progress.personas.map(p => ({
      id: p.personaId,
      name: p.personaName,
      role: p.role,
      question: p.question,
      status: p.error ? "error" : p.phase,
      durationMs: p.startedAt && p.completedAt ? p.completedAt - p.startedAt : null,
      protocolOutputLength: p.protocolOutput?.length || 0,
      judgeNarrative: p.judgeNarrative || null,
      error: p.error || null,
    })),
  };

  const lines: string[] = [];

  lines.push("# Resonance System Evaluation — Multi-Persona Live Test");
  lines.push("");
  lines.push(`**Generated:** ${new Date(runDate).toLocaleString()}`);
  lines.push(`**Personas Tested:** ${completedPersonas.length}/${progress.totalPersonas} completed`);
  if (failedPersonas.length > 0) {
    lines.push(`**Failed:** ${failedPersonas.length} personas encountered errors`);
  }
  if (isPartialRun) {
    lines.push("");
    lines.push(`> **Partial Run Notice:** This evaluation was completed with ${completedPersonas.length} of ${progress.totalPersonas} personas.`);
    lines.push(`> ${failedPersonas.length} persona(s) failed. Scores and verdict may not be fully representative.`);
  }
  lines.push("");
  lines.push("---");
  lines.push("");

  if (progress.finalScores) {
    const scoreLabel = isPartialRun ? "## Final Scores (Partial Run)" : "## Final Scores";
    lines.push(scoreLabel);
    lines.push("");
    lines.push(`**Clarity**             ${scoreBar(progress.finalScores.clarity)}`);
    lines.push(`**Output Quality**      ${scoreBar(progress.finalScores.outputQuality)}`);
    lines.push(`**Real-World Useful**   ${scoreBar(progress.finalScores.realWorldUsefulness)}`);
    lines.push(`**Trust**               ${scoreBar(progress.finalScores.trust)}`);
    lines.push(`**Pricing Acceptance**  ${scoreBar(progress.finalScores.pricingAcceptance)}`);
    lines.push(`**Consistency**         ${scoreBar(progress.finalScores.consistency)}`);
    lines.push("");

    const avgScore = Math.round(
      Object.values(progress.finalScores).reduce((a, b) => a + b, 0) /
      Object.values(progress.finalScores).length
    );
    lines.push(`**Overall Average:** ${avgScore}/100`);
    lines.push("");
    lines.push("---");
    lines.push("");
  }

  if (progress.synthesisNarrative) {
    lines.push("## System Verdict");
    lines.push("");
    lines.push(progress.synthesisNarrative);
    lines.push("");
    lines.push("---");
    lines.push("");
  }

  lines.push("## Experience Logs");
  lines.push("");
  lines.push("*The following are authentic in-character reactions from each test persona.*");
  lines.push("");

  for (const p of progress.personas) {
    const statusBadge = p.error ? "❌ ERROR" : p.phase === "complete" ? "✓" : "⚠ INCOMPLETE";
    lines.push(`### ${p.personaName} ${statusBadge}`);
    lines.push("");
    lines.push(`**Role:** ${p.role === "admin_buyer" ? "Admin / Buyer Evaluation" : "User Evaluation"}`);
    lines.push(`**Duration:** ${formatDuration(p.startedAt, p.completedAt)}`);
    lines.push("");
    lines.push("**Their question:**");
    lines.push(`> ${p.question}`);
    lines.push("");

    if (p.error) {
      lines.push(`**Error:** ${p.error}`);
    } else if (p.judgeNarrative) {
      lines.push("**Reaction:**");
      lines.push("");
      lines.push(p.judgeNarrative);
    } else {
      lines.push("*No reaction generated.*");
    }

    lines.push("");
    lines.push("---");
    lines.push("");
  }

  if (failedPersonas.length > 0) {
    lines.push("## Errors");
    lines.push("");
    for (const p of failedPersonas) {
      lines.push(`- **${p.personaName}**: ${p.error}`);
    }
    lines.push("");
  }

  return {
    json: jsonReport,
    markdown: lines.join("\n"),
  };
}
