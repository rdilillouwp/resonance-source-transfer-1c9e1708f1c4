import { storage } from "../../storage";
import type { AuditLog } from "@shared/schema";
import type { RuntimeLayerBlock, RuntimeLayerType, VisibilityLevel, RuntimeLayerSummary } from "@shared/canonical-types";

const REPASS_KEYWORDS = [
  "retry", "repass", "correction", "remediation", "re-run",
  "repair mode", "corrective", "fix the following", "validation failed",
  "re-execute", "attempt again",
];

const DEPLOYMENT_KEYWORDS = [
  "deploy", "deployment", "production", "staging", "rollout",
  "release", "ship", "publish", "go live", "launch",
  "recommendation:", "guidance:", "next steps:",
];

const EMERGENT_KEYWORDS = [
  "emergent", "unexpected", "novel", "unrequested",
  "self-generated", "spontaneous", "unplanned", "discovered",
  "new pattern", "anomaly", "drift",
];

const AUDIT_KEYWORDS = [
  "validation", "validator", "hardlock", "breach", "violation",
  "security", "enforcement", "blocked", "isolation",
  "contamination", "integrity check",
];

function detectMixedContent(text: string): { repass: string[]; deployment: string[]; emergent: string[]; audit: string[] } {
  const lines = text.split("\n");
  const repass: string[] = [];
  const deployment: string[] = [];
  const emergent: string[] = [];
  const audit: string[] = [];

  let currentGroup: string[] = [];
  let currentType: "repass" | "deployment" | "emergent" | "audit" | null = null;

  const flushGroup = () => {
    if (currentType && currentGroup.length > 0) {
      const content = currentGroup.join("\n").trim();
      if (content) {
        if (currentType === "repass") repass.push(content);
        else if (currentType === "deployment") deployment.push(content);
        else if (currentType === "emergent") emergent.push(content);
        else if (currentType === "audit") audit.push(content);
      }
    }
    currentGroup = [];
    currentType = null;
  };

  for (const line of lines) {
    const lower = line.toLowerCase();
    const matchesRepass = REPASS_KEYWORDS.some(k => lower.includes(k));
    const matchesDeployment = DEPLOYMENT_KEYWORDS.some(k => lower.includes(k));
    const matchesEmergent = EMERGENT_KEYWORDS.some(k => lower.includes(k));
    const matchesAudit = AUDIT_KEYWORDS.some(k => lower.includes(k));

    if (matchesRepass && currentType !== "repass") {
      flushGroup();
      currentType = "repass";
    } else if (matchesDeployment && !matchesRepass && currentType !== "deployment") {
      flushGroup();
      currentType = "deployment";
    } else if (matchesEmergent && !matchesRepass && !matchesDeployment && currentType !== "emergent") {
      flushGroup();
      currentType = "emergent";
    } else if (matchesAudit && !matchesRepass && !matchesDeployment && !matchesEmergent && currentType !== "audit") {
      flushGroup();
      currentType = "audit";
    }

    if (currentType) {
      currentGroup.push(line);
    }
  }
  flushGroup();

  return { repass, deployment, emergent, audit };
}

function makeBlockId(sessionId: number, type: RuntimeLayerType, index: number): string {
  return `rlb-${sessionId}-${type}-${index}`;
}

function classifyPhaseOutput(
  log: AuditLog,
  sessionId: number,
  blockIndex: { value: number }
): RuntimeLayerBlock[] {
  const blocks: RuntimeLayerBlock[] = [];
  const details = log.details;
  const phaseId = details?.phaseId ?? "unknown";
  const phaseName = details?.phaseName ?? phaseId;
  const output = log.output ?? "";
  const timestamp = log.createdAt?.toISOString?.() ?? new Date().toISOString();

  const mainBlock: RuntimeLayerBlock = {
    id: makeBlockId(sessionId, "phase_output", blockIndex.value++),
    layer_type: "phase_output",
    layer_title: `Phase Output  -  ${phaseName}`,
    source_phase: phaseId,
    source_scope: "phase_execution",
    generation_reason: "phase_passed",
    visibility_level: "user_safe",
    content: output,
    locked: true,
    timestamp,
  };
  blocks.push(mainBlock);

  if (output) {
    const mixed = detectMixedContent(output);

    for (const repassContent of mixed.repass) {
      blocks.push({
        id: makeBlockId(sessionId, "repass_directive", blockIndex.value++),
        layer_type: "repass_directive",
        layer_title: `Repass Directive (extracted from ${phaseName})`,
        source_phase: phaseId,
        source_scope: "mixed_content_split",
        generation_reason: "remediation_instructions_detected_in_phase_output",
        visibility_level: "admin_only",
        content: repassContent,
        locked: false,
        timestamp,
      });
    }

    for (const deployContent of mixed.deployment) {
      blocks.push({
        id: makeBlockId(sessionId, "deployment_guidance", blockIndex.value++),
        layer_type: "deployment_guidance",
        layer_title: `Deployment Guidance (extracted from ${phaseName})`,
        source_phase: phaseId,
        source_scope: "mixed_content_split",
        generation_reason: "deployment_recommendation_detected_in_phase_output",
        visibility_level: "admin_only",
        content: deployContent,
        locked: false,
        timestamp,
      });
    }

    for (const emergentContent of mixed.emergent) {
      blocks.push({
        id: makeBlockId(sessionId, "emergent_note", blockIndex.value++),
        layer_type: "emergent_note",
        layer_title: `Emergent Note (extracted from ${phaseName})`,
        source_phase: phaseId,
        source_scope: "mixed_content_split",
        generation_reason: "unrequested_insight_detected_in_phase_output",
        visibility_level: "founder_only",
        content: emergentContent,
        locked: false,
        timestamp,
      });
    }

    for (const auditContent of mixed.audit) {
      blocks.push({
        id: makeBlockId(sessionId, "audit_log", blockIndex.value++),
        layer_type: "audit_log",
        layer_title: `Audit Commentary (extracted from ${phaseName})`,
        source_phase: phaseId,
        source_scope: "mixed_content_split",
        generation_reason: "audit_commentary_detected_in_phase_output",
        visibility_level: "admin_only",
        content: auditContent,
        locked: false,
        timestamp,
      });
    }
  }

  return blocks;
}

function classifyAuditEvent(
  log: AuditLog,
  sessionId: number,
  blockIndex: { value: number }
): RuntimeLayerBlock {
  const details = log.details;
  const phaseId = details?.phaseId ?? null;
  const timestamp = log.createdAt?.toISOString?.() ?? new Date().toISOString();

  let title = `Audit: ${log.action}`;
  let visibility: VisibilityLevel = "admin_only";

  if (log.action === "hardlock_triggered") {
    title = `HARDLOCK  -  ${(details?.reason as string) ?? "condition triggered"}`;
    visibility = "founder_only";
  } else if (log.action === "security_violation") {
    title = `SECURITY VIOLATION  -  ${(details?.violationType as string) ?? "unknown"}`;
    visibility = "founder_only";
  } else if (log.action === "phase_failed") {
    title = `Phase Failed  -  ${(details?.phaseName as string) ?? phaseId ?? "unknown"}`;
  } else if (log.action === "validation_run") {
    title = `Validation Run  -  ${phaseId ?? "global"}`;
  }

  const content = [
    `Action: ${log.action}`,
    phaseId ? `Phase: ${phaseId}` : null,
    details?.reason ? `Reason: ${details.reason}` : null,
    details?.breachType ? `Breach Type: ${details.breachType}` : null,
    details?.severity ? `Severity: ${details.severity}` : null,
    log.output ? `\nOutput:\n${log.output}` : null,
  ].filter(Boolean).join("\n");

  return {
    id: makeBlockId(sessionId, "audit_log", blockIndex.value++),
    layer_type: "audit_log",
    layer_title: title,
    source_phase: phaseId,
    source_scope: "audit_system",
    generation_reason: log.action,
    visibility_level: visibility,
    content,
    locked: false,
    timestamp,
  };
}

function classifyRetryEvent(
  log: AuditLog,
  sessionId: number,
  blockIndex: { value: number }
): RuntimeLayerBlock {
  const details = log.details;
  const phaseId = details?.phaseId ?? null;
  const timestamp = log.createdAt?.toISOString?.() ?? new Date().toISOString();
  const corrections = (details?.corrections as string[]) ?? [];

  const content = [
    `Phase: ${phaseId ?? "unknown"}`,
    `Attempt: ${details?.attemptNumber ?? "?"}`,
    corrections.length > 0 ? `Corrections:\n${corrections.map((c: string) => `  - ${c}`).join("\n")}` : null,
  ].filter(Boolean).join("\n");

  return {
    id: makeBlockId(sessionId, "repass_directive", blockIndex.value++),
    layer_type: "repass_directive",
    layer_title: `Retry Directive  -  ${phaseId ?? "unknown"} (attempt ${details?.attemptNumber ?? "?"})`,
    source_phase: phaseId,
    source_scope: "retry_manager",
    generation_reason: "retry_triggered",
    visibility_level: "admin_only",
    content,
    locked: false,
    timestamp,
  };
}

function classifyEmergenceEvent(
  log: AuditLog,
  sessionId: number,
  blockIndex: { value: number }
): RuntimeLayerBlock {
  const details = log.details;
  const timestamp = log.createdAt?.toISOString?.() ?? new Date().toISOString();

  const content = [
    `EF ID: ${details?.efId ?? "unknown"}`,
    `Detection Class: ${details?.detectionClass ?? "unknown"}`,
    `Recurrence Count: ${details?.recurrenceCount ?? 1}`,
    details?.ecs !== undefined ? `Emergence Confidence Score: ${details.ecs}` : null,
    details?.seedMatch ? `Seed Match: ${details.seedMatch}` : null,
  ].filter(Boolean).join("\n");

  return {
    id: makeBlockId(sessionId, "emergent_note", blockIndex.value++),
    layer_type: "emergent_note",
    layer_title: `Emergent Function Detected  -  ${details?.efId ?? "unknown"}`,
    source_phase: null,
    source_scope: "emergence_detector",
    generation_reason: "emergent_function_detected",
    visibility_level: "founder_only",
    content,
    locked: false,
    timestamp,
  };
}

function classifyCompletionSignal(
  log: AuditLog,
  sessionId: number,
  blockIndex: { value: number }
): RuntimeLayerBlock | null {
  const details = log.details;
  if (!details) return null;
  const timestamp = log.createdAt?.toISOString?.() ?? new Date().toISOString();

  const status = details.status ?? "UNKNOWN";
  const phaseName = (details.phaseName as string) ?? (details.phaseId as string) ?? "unknown";
  const detailPhaseId = (details.phaseId as string) ?? null;

  if (status === "BLOCKED") {
    return {
      id: makeBlockId(sessionId, "deployment_guidance", blockIndex.value++),
      layer_type: "deployment_guidance",
      layer_title: `Phase Blocked  -  ${phaseName}`,
      source_phase: detailPhaseId,
      source_scope: "phase_controller",
      generation_reason: "dependency_violation",
      visibility_level: "admin_only",
      content: `Phase ${phaseName} blocked: ${(details.blockReason as string) ?? "prerequisite not satisfied"}`,
      locked: false,
      timestamp,
    };
  }

  if (status === "FAILED") {
    return {
      id: makeBlockId(sessionId, "deployment_guidance", blockIndex.value++),
      layer_type: "deployment_guidance",
      layer_title: `Phase Failed  -  ${phaseName}`,
      source_phase: detailPhaseId,
      source_scope: "phase_controller",
      generation_reason: "phase_execution_failed",
      visibility_level: "admin_only",
      content: `Phase ${phaseName} failed: ${details?.failureReason ?? "execution error"}.\nPipeline: ${details?.pipeline ?? "unknown"}. Duration: ${details?.finished && details?.started ? ((Number(details.finished) - Number(details.started)) / 1000).toFixed(1) + "s" : "unknown"}.`,
      locked: false,
      timestamp,
    };
  }

  return null;
}

function classifyBundleEvent(
  log: AuditLog,
  sessionId: number,
  blockIndex: { value: number }
): RuntimeLayerBlock {
  const details = log.details;
  const timestamp = log.createdAt?.toISOString?.() ?? new Date().toISOString();

  return {
    id: makeBlockId(sessionId, "deployment_guidance", blockIndex.value++),
    layer_type: "deployment_guidance",
    layer_title: log.action === "bundle_assembly_failed" ? "Bundle Assembly Failed" : "Output Bundle Assembled",
    source_phase: null,
    source_scope: "output_bundle_assembler",
    generation_reason: log.action,
    visibility_level: "admin_only",
    content: details?.error ? `Error: ${details.error}` : "Output bundle assembled successfully.",
    locked: false,
    timestamp,
  };
}

const AUDIT_ACTIONS = new Set([
  "hardlock_triggered",
  "phase_failed",
  "security_violation",
  "validation_run",
  "phase_started",
  "session_input",
  "user_input",
]);

const SKIP_ACTIONS = new Set([
  "telemetry_event",
  "runtime_spine",
]);

export async function classifySessionLayers(
  sessionId: number,
  visibilityFilter?: VisibilityLevel
): Promise<RuntimeLayerSummary> {
  const logs = await storage.getAuditLogs(sessionId);
  const sorted = [...logs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const blocks: RuntimeLayerBlock[] = [];
  const blockIndex = { value: 0 };

  for (const log of sorted) {
    if (SKIP_ACTIONS.has(log.action)) continue;

    if (log.action === "phase_passed") {
      const phaseBlocks = classifyPhaseOutput(log, sessionId, blockIndex);
      blocks.push(...phaseBlocks);
    } else if (log.action === "retry_triggered") {
      blocks.push(classifyRetryEvent(log, sessionId, blockIndex));
    } else if (log.action === "emergent_function_detected") {
      blocks.push(classifyEmergenceEvent(log, sessionId, blockIndex));
    } else if (log.action === "phase_completion_signal") {
      const block = classifyCompletionSignal(log, sessionId, blockIndex);
      if (block) blocks.push(block);
    } else if (log.action === "bundle_assembly_failed" || log.action === "bundle_assembled") {
      blocks.push(classifyBundleEvent(log, sessionId, blockIndex));
    } else if (AUDIT_ACTIONS.has(log.action)) {
      blocks.push(classifyAuditEvent(log, sessionId, blockIndex));
    }
  }


  const VISIBILITY_RANK: Record<VisibilityLevel, number> = {
    user_safe: 0,
    admin_only: 1,
    founder_only: 2,
    internal_runtime: 3,
  };

  let filteredBlocks = blocks;
  if (visibilityFilter) {
    const maxRank = VISIBILITY_RANK[visibilityFilter];
    filteredBlocks = blocks.filter(b => VISIBILITY_RANK[b.visibility_level] <= maxRank);
  }

  const counts: Record<RuntimeLayerType, number> = {
    phase_output: 0,
    audit_log: 0,
    repass_directive: 0,
    deployment_guidance: 0,
    emergent_note: 0,
  };
  for (const block of filteredBlocks) {
    counts[block.layer_type]++;
  }

  return {
    sessionId,
    generatedAt: new Date().toISOString(),
    counts,
    blocks: filteredBlocks,
  };
}
