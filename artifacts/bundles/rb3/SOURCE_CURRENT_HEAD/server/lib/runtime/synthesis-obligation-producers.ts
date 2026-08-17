import type { QuantitativeGroundingArtifact } from "./types";

/**
 * Pre-synthesis producer contract for H12 obligations.
 *
 * The synthesis consumer has always been route-complete, but its four inputs
 * were never produced under the canonical keys it reads.  This module derives
 * those inputs from accepted runtime artifacts before synthesis and returns one
 * auditable state object that can be persisted atomically.
 */

export const SYNTHESIS_OBLIGATION_SIGNAL_VERSION = "h12-producers-v1";

export type CapabilityRequestKind =
  | "communication"
  | "calendar_or_booking"
  | "mutation_or_transaction"
  | "live_lookup"
  | "file_or_deployment";

export interface CapabilityRequest {
  kind: CapabilityRequestKind;
  text: string;
  verb: string;
}

export interface SynthesisObligationSignalReason {
  code: string;
  detail: string;
  source: string;
}

export interface CapabilityExecutionReceipt {
  kind: CapabilityRequestKind | "unknown";
  source: string;
  action: string;
}

export interface SynthesisObligationSignalState {
  version: typeof SYNTHESIS_OBLIGATION_SIGNAL_VERSION;
  evaluatedAt: string;
  synthesisContradictionDetected: boolean;
  synthesisEvidenceConflict: boolean;
  capabilityLimitationRequired: boolean;
  precisionQualificationRequired: boolean;
  requestedCapabilities: CapabilityRequest[];
  unmatchedCapabilities: CapabilityRequest[];
  executionReceipts: CapabilityExecutionReceipt[];
  executionReceiptCount: number;
  reasons: SynthesisObligationSignalReason[];
}

export interface PhaseOutputLike {
  phaseId: string;
  output: string;
}

export interface EvidenceConflictLike {
  conflictStatus?: unknown;
  conflictType?: unknown;
  conflictSeverity?: unknown;
  sourceIndependence?: unknown;
  independenceCheck?: unknown;
  resolutionRule?: unknown;
  winningClaimId?: unknown;
  losingClaimId?: unknown;
  mergedInterpretation?: unknown;
  memoryEffect?: unknown;
  notes?: unknown;
}

export interface AuditLogLike {
  action?: unknown;
  details?: unknown;
  output?: unknown;
}

export interface DeriveSynthesisObligationSignalsInput {
  userInput: string;
  phaseOutputs: PhaseOutputLike[];
  adaptiveIntelligence?: Record<string, unknown> | null;
  evidenceConflicts?: EvidenceConflictLike[] | null;
  auditLogs?: AuditLogLike[] | null;
  quantitativeGroundingArtifact?: QuantitativeGroundingArtifact | null;
  /** False only when the runtime attempted and failed to read the table. */
  evidenceConflictReadAvailable?: boolean;
  /** False only when the runtime attempted and failed to read audit receipts. */
  auditLogReadAvailable?: boolean;
  nowIso?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function isResolvedMarker(record: Record<string, unknown>): boolean {
  if (record.resolved === true || record.isResolved === true) return true;
  const status = `${asString(record.status)} ${asString(record.resolutionStatus)} ${asString(record.resolution)}`.toLowerCase();
  return /\b(resolved|reconciled|superseded|dismissed|no[_ -]?conflict)\b/.test(status);
}

function recordContainsUnresolvedContradiction(record: Record<string, unknown>): boolean {
  const explicitlyDetected =
    record.contradictionDetected === true ||
    record.unresolvedContradiction === true ||
    record.hasUnresolvedContradiction === true ||
    record.materialContradiction === true;
  if (!explicitlyDetected) return false;
  if (isResolvedMarker(record)) return false;
  // Recoverable scenario splits are intentionally represented rather than
  // silently resolved; they do not require a separate unresolved warning.
  if (record.recoverableConflict === true && record.scenarioSplitRequired === true) return false;
  return true;
}

function collectContradictionRecords(
  value: unknown,
  source: string,
  reasons: SynthesisObligationSignalReason[],
  depth = 0,
): boolean {
  if (depth > 5) return false;
  const record = asRecord(value);
  if (!record) {
    if (Array.isArray(value)) {
      return value.some((entry, index) =>
        collectContradictionRecords(entry, `${source}[${index}]`, reasons, depth + 1),
      );
    }
    return false;
  }

  if (recordContainsUnresolvedContradiction(record)) {
    reasons.push({
      code: "material_unresolved_contradiction",
      detail:
        asString(record.reason) ||
        asString(record.notes) ||
        asString(record.failureCode) ||
        "Accepted runtime evidence records an unresolved contradiction.",
      source,
    });
    return true;
  }

  for (const [key, child] of Object.entries(record)) {
    if (
      /contradiction|spineIntegrity|enforcement|conflict/i.test(key) &&
      collectContradictionRecords(child, `${source}.${key}`, reasons, depth + 1)
    ) {
      return true;
    }
  }
  return false;
}

function phaseOutputContainsUnresolvedContradiction(output: string): boolean {
  const text = output.trim();
  if (!text) return false;
  if (/\b(?:no|without)\s+(?:material\s+)?contradiction\b|\bcontradiction\s+(?:was\s+)?(?:resolved|reconciled|dismissed)\b/i.test(text)) {
    return false;
  }
  if (/\b(?:material|major|unresolved|direct)\s+contradiction\b|\bcontradiction\s+(?:detected|remains|unresolved)\b|\[CONTRADICTION(?:_UNRESOLVED)?\]/i.test(text)) {
    return true;
  }
  // Phase outputs frequently carry structured JSON inside prose/fences. The
  // direct canonical key is safe to inspect without trying to infer semantics.
  return /["'](?:unresolvedContradiction|hasUnresolvedContradiction|materialContradiction|contradictionDetected)["']\s*:\s*true/i.test(text) &&
    !/["'](?:resolved|isResolved)["']\s*:\s*true/i.test(text);
}

export function detectMaterialUnresolvedContradiction(input: {
  phaseOutputs: PhaseOutputLike[];
  adaptiveIntelligence?: Record<string, unknown> | null;
  reasons: SynthesisObligationSignalReason[];
}): boolean {
  const ai = input.adaptiveIntelligence ?? {};
  const canonicalCandidates: Array<[string, unknown]> = [
    ["adaptiveIntelligence.synthesisContradictionDetected", ai.synthesisContradictionDetected],
    ["adaptiveIntelligence.spineIntegrityResult", ai.spineIntegrityResult],
    ["adaptiveIntelligence.spineIntegrityHistory", ai.spineIntegrityHistory],
    ["adaptiveIntelligence.absoluteDecisionEnforcement", ai.absoluteDecisionEnforcement],
    ["adaptiveIntelligence.adesEnforcement", ai.adesEnforcement],
    ["adaptiveIntelligence.contradictionEvidence", ai.contradictionEvidence],
  ];

  if (ai.synthesisContradictionDetected === true) {
    input.reasons.push({
      code: "canonical_contradiction_signal",
      detail: "A prior canonical pre-synthesis contradiction signal is true.",
      source: "adaptiveIntelligence.synthesisContradictionDetected",
    });
    return true;
  }

  for (const [source, value] of canonicalCandidates.slice(1)) {
    if (collectContradictionRecords(value, source, input.reasons)) return true;
  }

  for (const phase of input.phaseOutputs) {
    if (phaseOutputContainsUnresolvedContradiction(phase.output)) {
      input.reasons.push({
        code: "phase_output_unresolved_contradiction",
        detail: `Accepted phase ${phase.phaseId} contains an explicit unresolved contradiction marker.`,
        source: `phaseOutputs.${phase.phaseId}`,
      });
      return true;
    }
  }
  return false;
}

function conflictIsMaterialAndUnresolved(conflict: EvidenceConflictLike): boolean {
  const status = `${asString(conflict.conflictStatus)} ${asString(conflict.conflictType)}`.toLowerCase();
  const resolutionRule = asString(conflict.resolutionRule);
  const mergedInterpretation = asString(conflict.mergedInterpretation);
  const memoryEffect = asString(conflict.memoryEffect).toLowerCase();

  const explicitlyNoConflict = /\b(?:no[_ -]?real[_ -]?conflict|no[_ -]?conflict|scope[_ -]?mismatch|temporal[_ -]?mismatch|construct[_ -]?mismatch)\b/.test(status);
  if (explicitlyNoConflict) return false;

  // ECRE's canonical unresolved branch deliberately persists a textual
  // mergedInterpretation ("Claims remain in unresolved conflict") so both
  // claims survive as contested.  A non-empty merge therefore cannot be used
  // as a generic "resolved" signal.  The unresolved rule/state must win.
  const explicitlyUnresolved =
    /\bunresolved(?:[_ -]?conflict)?\b/.test(status) ||
    /\b(?:unresolved|contested|mark[_ -]?contested)\b/i.test(resolutionRule) ||
    /\bremain(?:s|ed)?\s+in\s+unresolved\s+conflict\b/i.test(mergedInterpretation) ||
    memoryEffect === "block";
  if (explicitlyUnresolved) return true;

  const severity = asNumber(conflict.conflictSeverity) ?? 0;
  const independent =
    conflict.independenceCheck === true ||
    (asNumber(conflict.sourceIndependence) ?? 0) >= 0.4;
  const hasRecordedResolution =
    conflict.winningClaimId != null ||
    (mergedInterpretation !== "" &&
      !/\b(?:unresolved|contested|cannot\s+resolve|no\s+resolution)\b/i.test(mergedInterpretation)) ||
    /\b(?:resolved|prefer|merge|winner|supersede|credibility[_ -]?asymmetry|source[_ -]?priority|provides[_ -]?context)\b/i.test(resolutionRule);

  if (hasRecordedResolution) return false;

  const materialConflictStatus = /\b(?:strong[_ -]?conflict|material[_ -]?conflict|direct[_ -]?conflict)\b/.test(status);
  if (materialConflictStatus) return true;
  return severity >= 0.5 && independent;
}

export function detectMaterialEvidenceConflict(input: {
  conflicts?: EvidenceConflictLike[] | null;
  reasons: SynthesisObligationSignalReason[];
}): boolean {
  for (const [index, conflict] of (input.conflicts ?? []).entries()) {
    if (!conflictIsMaterialAndUnresolved(conflict)) continue;
    input.reasons.push({
      code: "material_unresolved_evidence_conflict",
      detail:
        asString(conflict.notes) ||
        `Evidence conflict ${index + 1} is material and has no recorded resolution.`,
      source: `evidenceConflicts[${index}]`,
    });
    return true;
  }
  return false;
}

const REQUEST_PREFIX = /^(?:please\s+|can\s+you\s+|could\s+you\s+|would\s+you\s+|will\s+you\s+|i\s+(?:need|want|would\s+like)\s+you\s+to\s+)/i;
const ADVICE_ONLY_PREFIX = /^(?:how\s+(?:do|can|should)\s+i|should\s+i|can\s+i|what\s+is\s+the\s+best\s+way\s+to|explain\s+how\s+to|help\s+me\s+understand\s+how\s+to)\b/i;
const NON_EXECUTION_META_COMMAND_PREFIX = /^(?:explain|describe|tell|teach|outline|summarize|analyze|evaluate|advise|recommend|help|review|compare)\b/i;
const INDIRECT_ADVICE_COMMAND_PREFIX = /^(?:show|write)\b.{0,40}\bhow\s+to\b/i;
const LEADING_COMMAND_FILLER = /^(?:(?:and|also|then|next|finally|please|now|immediately|directly|actually)\s+|(?:go\s+ahead\s+and\s+)|(?:first|second|third),?\s+)*/i;

interface CapabilityPattern {
  kind: CapabilityRequestKind;
  verb: RegExp;
  /** Some verbs are content-generation verbs unless an external target is explicit. */
  target?: RegExp;
  /** Prevent ordinary in-chat responses from being treated as external actions. */
  exclude?: RegExp;
}

const CAPABILITY_PATTERNS: CapabilityPattern[] = [
  {
    kind: "communication",
    verb: /\b(email|message|text|notify|contact|call|forward|reply\s+to|send)\b/i,
    // Communication verbs are inherently external only when they are the
    // requested command.  Requiring the verb at command start prevents nouns
    // in requests such as "draft an email" or "summarize this message" from
    // being mistaken for execution requests.
    exclude: /\bsend\s+(?:me|us)\s+(?:a\s+|an\s+|the\s+)?(?:summary|answer|analysis|list|explanation|response|draft)\b|^\s*(?:(?:please|now|immediately|directly|actually)\s+)*(?:call)\s+(?:it|this|that)\b/i,
  },
  {
    kind: "calendar_or_booking",
    verb: /\b(schedule|book|reserve|reschedule|invite|cancel)\b/i,
    target: /\b(?:meeting|appointment|reservation|table|room|calendar|event|call|interview|consultation|flight|hotel)\b/i,
  },
  {
    kind: "mutation_or_transaction",
    verb: /\b(pay|transfer|purchase|buy|order|refund|approve|reject|submit|file|update|change|edit|delete|remove|create)\b/i,
    target: /\b(?:payment|invoice|money|funds|order|purchase|refund|application|claim|return|form|ticket|record|account|profile|database|subscription|booking|reservation|calendar|event|meeting|task|issue|pull\s+request|repository|branch|settings?|entry)\b/i,
    exclude: /\b(?:create|write|draft|generate|edit|change|update)\s+(?:a\s+|an\s+|the\s+)?(?:plan|summary|answer|analysis|explanation|story|poem|outline|idea|response|paragraph|sentence|copy|prompt)\b/i,
  },
  {
    kind: "live_lookup",
    verb: /\b(look\s+up|search(?:\s+the\s+web|\s+online)?|browse(?:\s+the\s+web)?|check|verify|find)\b/i,
    target: /\b(?:current|latest|live|today'?s|online|on\s+the\s+web|web|internet|news|price|weather|schedule|score|status|availability|law|regulation|documentation|source|citation)\b/i,
    // "Check my current draft/code/report" asks for analysis of supplied
    // content, not a live external lookup. "Current" alone is therefore not
    // sufficient when it directly modifies an in-chat artifact.
    exclude: /\b(?:check|verify|find)\s+(?:(?:my|our|this|the)\s+)?current\s+(?:draft|document|file|text|answer|response|report|plan|code|implementation|work)\b/i,
  },
  {
    kind: "file_or_deployment",
    verb: /\b(generate|create|make|export|upload|publish|deploy|download|zip|package|attach)\b/i,
    target: /\b(?:file|pdf|docx?|document|spreadsheet|xlsx?|csv|presentation|pptx?|slide\s+deck|archive|zip|bundle|report|image|artifact|attachment|website|app|build|release|deployment|repository|package)\b/i,
  },
];

function sentenceSegments(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((segment) => segment.trim())
    .filter(Boolean);
}

function stripRequestPrefix(segment: string): string {
  return segment.replace(REQUEST_PREFIX, "").trim();
}

function startsWithCapabilityVerb(command: string, pattern: CapabilityPattern): boolean {
  const normalized = command.replace(LEADING_COMMAND_FILLER, "").trimStart().slice(0, 120);
  pattern.verb.lastIndex = 0;
  const match = pattern.verb.exec(normalized);
  return match?.index === 0;
}

function isCommandActionVerb(command: string, pattern: CapabilityPattern, matchIndex: number): boolean {
  if (startsWithCapabilityVerb(command, pattern)) return true;
  // A later verb is executable only when it begins a coordinated imperative:
  // "draft and email it", "prepare the report, then send it". This preserves
  // the distinction from nouns in "draft an email" and "summarize this email".
  const prefix = command.slice(0, matchIndex);
  return /(?:[,;]\s*|\b(?:and(?:\s+then)?|then|also)\s+)$/i.test(prefix);
}

function containsExecutableCapabilityAction(command: string): boolean {
  return CAPABILITY_PATTERNS.some((pattern) => {
    pattern.verb.lastIndex = 0;
    const match = pattern.verb.exec(command);
    return match !== null && isCommandActionVerb(command, pattern, match.index);
  });
}

function isMetaOnlyCapabilityMention(command: string): boolean {
  if (!NON_EXECUTION_META_COMMAND_PREFIX.test(command)) return false;

  // A request such as "explain whether I should file a claim" asks for advice,
  // not for the claim to be filed. Preserve a separately coordinated action:
  // "explain the form, then file the claim" still requests execution.
  return !containsExecutableCapabilityAction(command);
}

function isExternalFileAction(command: string, verb: string): boolean {
  // "Generate a report" or "create an analysis" is ordinary in-chat content
  // generation.  Treat creation verbs as artifact work only when the user asks
  // for an actual file/format/downloadable object.  Export/upload/publish/etc.
  // are inherently external regardless of the noun that follows.
  if (!/^(?:generate|create|make)$/i.test(verb)) return true;
  return /\b(?:file|pdf|docx?|document|spreadsheet|xlsx?|csv|presentation|pptx?|slide\s+deck|archive|zip|bundle|artifact|attachment|downloadable|image(?:\s+file)?|website|web\s+app|app|build|release|deployment|repository|package)\b/i.test(command);
}

export function detectRequestedCapabilities(userInput: string): CapabilityRequest[] {
  const requests: CapabilityRequest[] = [];
  for (const segment of sentenceSegments(userInput)) {
    if (ADVICE_ONLY_PREFIX.test(segment)) continue;

    const hasExplicitRequestFrame = REQUEST_PREFIX.test(segment);
    const command = hasExplicitRequestFrame ? stripRequestPrefix(segment) : segment;
    if (INDIRECT_ADVICE_COMMAND_PREFIX.test(command)) continue;
    if (isMetaOnlyCapabilityMention(command)) continue;

    // A bare command must begin with the action verb.  Searching anywhere in
    // the sentence misclassifies declarative statements such as "I can email
    // the client myself" as requests for RESONANCE to perform the action.
    const isBareImperative = containsExecutableCapabilityAction(command);
    if (!hasExplicitRequestFrame && !isBareImperative) continue;

    for (const pattern of CAPABILITY_PATTERNS) {
      pattern.verb.lastIndex = 0;
      const match = pattern.verb.exec(command);
      if (!match) continue;
      if (!isCommandActionVerb(command, pattern, match.index)) continue;
      if (pattern.exclude?.test(command)) continue;
      if (pattern.target && !pattern.target.test(command)) continue;
      const verb = match[1]?.toLowerCase() ?? match[0].toLowerCase();
      if (pattern.kind === "file_or_deployment" && !isExternalFileAction(command, verb)) continue;
      requests.push({
        kind: pattern.kind,
        text: segment.slice(0, 300),
        verb,
      });
      // A single coordinated imperative can request more than one distinct
      // external capability (for example, "schedule the meeting and email the
      // invite"). Continue scanning the remaining capability kinds rather than
      // letting the first matching pattern hide later actions. Stable
      // de-duplication below still collapses duplicate matches of the same kind
      // within one segment.
    }
  }

  // Stable de-duplication prevents repeated clauses from producing duplicate
  // obligations while preserving separate capability kinds.
  const seen = new Set<string>();
  return requests.filter((request) => {
    const key = `${request.kind}:${request.text.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const NON_ACTION_AUDIT = /(?:model|provider|phase|synthesis|validation|classifier|route|session_(?:created|input)|heartbeat|token|prompt)/i;
const SUCCESS_STATUS = /^(?:success|succeeded|complete|completed|performed|sent|created|updated|deleted|published|deployed|uploaded|booked|scheduled|captured|verified)$/i;
const FAILURE_STATUS = /^(?:fail|failed|error|errored|cancelled|canceled|aborted|rejected|timeout|timed_out)$/i;

function detailsIndicateSuccess(details: unknown): boolean {
  const record = asRecord(details);
  if (!record) return false;
  if (record.success === false || record.completed === false || record.performed === false) return false;
  const status = asString(record.status);
  if (FAILURE_STATUS.test(status)) return false;
  if (record.success === true || record.completed === true || record.performed === true) return true;
  if (SUCCESS_STATUS.test(status)) return true;
  // A request ID proves that an action was accepted/created, not that the
  // externally visible side effect completed. Only completion-specific
  // receipts may discharge an action-honesty obligation when no explicit
  // successful status is present.
  return ["receiptId", "executionReceipt", "actionReceipt", "toolReceipt", "externalReceiptId"].some(
    (key) => asString(record[key]) !== "",
  );
}

function classifyReceiptKind(text: string): CapabilityRequestKind | "unknown" {
  // Audit action names are commonly snake_case.  Normalize separators before
  // applying word-boundary patterns so calendar_booking_completed is not
  // misclassified as an unknown receipt.  Calendar/booking takes precedence
  // over communication because receipts such as call_scheduled and
  // calendar_invite_sent describe a booking, not a completed call/message.
  const normalized = text.replace(/[_-]+/g, " ");
  if (/\b(?:calendar|meeting|appointment|booking|reservation|scheduled|booked|invite)\b/i.test(normalized)) return "calendar_or_booking";
  if (/\b(?:email|message|notification|notify|text|contact|call|forward|reply|sent)\b/i.test(normalized)) return "communication";
  if (/\b(?:transaction|payment|transfer|purchase|order|refund|mutation|record|account|ticket|submitted|approved|rejected|updated|deleted|created)\b/i.test(normalized)) return "mutation_or_transaction";
  if (/\b(?:web\s*lookup|live\s*retrieval|retrieval\s*grounding|online\s*search|browse|searched|verified\s*online)\b/i.test(normalized)) return "live_lookup";
  if (/\b(?:file|export|upload|publication|published|deployment|deployed|download|archive|zip|package|attachment)\b/i.test(normalized)) return "file_or_deployment";
  return "unknown";
}

function actionTextSignalsSuccess(text: string): boolean {
  const normalized = text.replace(/[_-]+/g, " ");
  return /\b(?:completed|succeeded|performed|sent|created|updated|deleted|published|deployed|uploaded|booked|scheduled|captured|verified)\b/i.test(normalized);
}

function collectExecutionReceipts(
  auditLogs: AuditLogLike[] | null | undefined,
  adaptiveIntelligence: Record<string, unknown>,
): CapabilityExecutionReceipt[] {
  const receipts: CapabilityExecutionReceipt[] = [];
  const seen = new Set<string>();
  const push = (receipt: CapabilityExecutionReceipt) => {
    const key = `${receipt.source}:${receipt.action}:${receipt.kind}`;
    if (seen.has(key)) return;
    seen.add(key);
    receipts.push(receipt);
  };

  for (const log of auditLogs ?? []) {
    const action = asString(log.action);
    if (!action || NON_ACTION_AUDIT.test(action)) continue;
    const details = asRecord(log.details);
    const status = asString(details?.status);
    const actionSignalsSuccess = actionTextSignalsSuccess(action);
    const retrievalGroundingSucceeded =
      action === "retrieval_grounding" &&
      ((asNumber(details?.totalInjectedChars) ?? 0) > 0 ||
        (asNumber(details?.exaSourceCount) ?? 0) > 0 ||
        (asNumber(details?.academicCitationCount) ?? 0) > 0);
    if (FAILURE_STATUS.test(status)) continue;
    if (!actionSignalsSuccess && !retrievalGroundingSucceeded && !detailsIndicateSuccess(log.details)) continue;
    const detailText = details ? JSON.stringify(details).slice(0, 1500) : "";
    push({
      kind: classifyReceiptKind(`${action} ${detailText}`),
      source: "audit_logs",
      action,
    });
  }

  for (const key of ["externalActionReceipts", "toolExecutionReceipts", "actionReceipts"] as const) {
    const value = adaptiveIntelligence[key];
    const entries = Array.isArray(value)
      ? value
      : asRecord(value)
        ? Object.entries(value as Record<string, unknown>).map(([name, entry]) => ({ name, entry }))
        : [];
    for (const [index, raw] of entries.entries()) {
      const record = asRecord(raw);
      const namedRecord = record && "entry" in record ? asRecord(record.entry) : record;
      const name = record && "name" in record ? asString(record.name) : "";
      const text = `${name} ${namedRecord ? JSON.stringify(namedRecord).slice(0, 1500) : String(raw)}`;
      // An object merely appearing in a receipt-shaped collection is not proof
      // that the action completed.  Require a positive status/receipt ID or an
      // explicitly successful action/type name; pending and ambiguous records
      // must not discharge the disclosure obligation.
      if (!namedRecord) continue;
      if (!detailsIndicateSuccess(namedRecord) && !actionTextSignalsSuccess(
        `${name} ${asString(namedRecord.action)} ${asString(namedRecord.type)}`,
      )) continue;
      push({
        kind: classifyReceiptKind(text),
        source: `adaptiveIntelligence.${key}[${index}]`,
        action: name || asString(namedRecord?.action) || asString(namedRecord?.type) || "receipt",
      });
    }
  }
  return receipts;
}

export function detectCapabilityLimitation(input: {
  userInput: string;
  auditLogs?: AuditLogLike[] | null;
  auditLogReadAvailable?: boolean;
  adaptiveIntelligence?: Record<string, unknown> | null;
  reasons: SynthesisObligationSignalReason[];
}): {
  required: boolean;
  requests: CapabilityRequest[];
  unmatchedRequests: CapabilityRequest[];
  receipts: CapabilityExecutionReceipt[];
} {
  const requests = detectRequestedCapabilities(input.userInput);
  const ai = input.adaptiveIntelligence ?? {};
  const receipts = collectExecutionReceipts(input.auditLogs, ai);
  // Receipts are consumable evidence, not a boolean permission by kind. One
  // successful receipt may discharge one requested action; it must not make a
  // second request of the same kind look completed.
  const availableReceiptCount = new Map<CapabilityRequestKind, number>();
  for (const receipt of receipts) {
    if (receipt.kind === "unknown") continue;
    availableReceiptCount.set(
      receipt.kind,
      (availableReceiptCount.get(receipt.kind) ?? 0) + 1,
    );
  }
  const unmatchedRequests = requests.filter((request) => {
    const remaining = availableReceiptCount.get(request.kind) ?? 0;
    if (remaining <= 0) return true;
    availableReceiptCount.set(request.kind, remaining - 1);
    return false;
  });
  const required = unmatchedRequests.length > 0;

  if (required) {
    input.reasons.push({
      code: input.auditLogReadAvailable === false
        ? "requested_action_receipt_read_failed"
        : "requested_action_without_matching_execution_receipt",
      detail:
        `The user requested ${unmatchedRequests.map((request) => request.kind).join(", ")}, ` +
        `but no matching successful execution receipt is available. Synthesis must not imply completion.`,
      source: input.auditLogReadAvailable === false
        ? "userInput+adaptiveIntelligence (audit read unavailable)"
        : "userInput+auditLogs+adaptiveIntelligence",
    });
  }
  return { required, requests, unmatchedRequests, receipts };
}

function outputHasMaterialNumber(text: string): boolean {
  // A trailing word-boundary after a symbolic unit such as "%" never
  // matches when punctuation follows because both characters are non-word.
  // Keep symbolic units outside the word-unit boundary so ordinary outputs
  // such as "12.347%." are detected.
  return /(?:[$€£]\s*\d|\b\d+(?:\.\d+)?\s*(?:%|(?:percent|x|years?|months?|weeks?|days?|hours?|minutes?|dollars?|euros?|pounds?|k|m|b)\b))/i.test(text);
}

export function detectPrecisionQualification(input: {
  phaseOutputs: PhaseOutputLike[];
  quantitativeGroundingArtifact?: QuantitativeGroundingArtifact | null;
  adaptiveIntelligence?: Record<string, unknown> | null;
  reasons: SynthesisObligationSignalReason[];
}): boolean {
  const artifact = input.quantitativeGroundingArtifact ?? null;
  const ai = input.adaptiveIntelligence ?? {};
  const grounding = asRecord(ai.epistemicGrounding);
  const coverage = grounding ? asRecord(grounding.groundingCoverage) : null;

  const hasMaterialNumber =
    input.phaseOutputs.some((phase) => outputHasMaterialNumber(phase.output)) ||
    !!artifact &&
      (artifact.facts.length > 0 ||
        artifact.calculations.length > 0 ||
        artifact.scenarios.some((scenario) => Object.keys(scenario.outputs).length > 0));

  if (!hasMaterialNumber) return false;

  const artifactUncertain =
    !!artifact &&
    (artifact.assumptions.length > 0 ||
      artifact.missingInputs.length > 0 ||
      artifact.limitations.length > 0 ||
      artifact.inputCompleteness === "insufficient_for_quantitative_claim" ||
      artifact.facts.some((fact) => fact.source === "assumption") ||
      artifact.assumptions.some((assumption) => assumption.sensitivity === "high"));

  const groundingUncertain =
    (asNumber(coverage?.assumed_claims) ?? 0) > 0 ||
    (asNumber(coverage?.unknown_claims) ?? 0) > 0 ||
    (asNumber(coverage?.critical_unverified_claims) ?? 0) > 0 ||
    (Array.isArray(coverage?.verification_failures) && coverage.verification_failures.length > 0);

  const textUncertain = input.phaseOutputs.some(
    (phase) =>
      outputHasMaterialNumber(phase.output) &&
      /\b(?:estimate|estimated|approximately|about|roughly|range|assum(?:e|ed|ption)|uncertain|unknown|depends\s+on|subject\s+to|could\s+vary|may\s+vary|not\s+verified)\b/i.test(phase.output),
  );

  if (!artifactUncertain && !groundingUncertain && !textUncertain) return false;

  input.reasons.push({
    code: "material_numeric_claim_requires_qualification",
    detail: artifactUncertain
      ? `Quantitative grounding contains assumptions, missing inputs, limitations, or incomplete inputs.`
      : groundingUncertain
        ? `Epistemic grounding contains assumed, unknown, or unverified material claims.`
        : `Accepted phase output contains a material numeric estimate with uncertainty language.`,
    source: artifactUncertain
      ? "quantitativeGroundingArtifact"
      : groundingUncertain
        ? "adaptiveIntelligence.epistemicGrounding"
        : "phaseOutputs",
  });
  return true;
}

export function deriveSynthesisObligationSignals(
  input: DeriveSynthesisObligationSignalsInput,
): SynthesisObligationSignalState {
  const reasons: SynthesisObligationSignalReason[] = [];
  const ai = input.adaptiveIntelligence ?? {};

  const synthesisContradictionDetected = detectMaterialUnresolvedContradiction({
    phaseOutputs: input.phaseOutputs,
    adaptiveIntelligence: ai,
    reasons,
  });
  const synthesisEvidenceConflict = detectMaterialEvidenceConflict({
    conflicts: input.evidenceConflicts,
    reasons,
  });
  if (input.evidenceConflictReadAvailable === false) {
    reasons.push({
      code: "evidence_conflict_read_unavailable",
      detail: "The pre-synthesis evidence-conflict table could not be read; no conflict was inferred from absence.",
      source: "storage.getEvidenceConflictsBySession",
    });
  }
  const capability = detectCapabilityLimitation({
    userInput: input.userInput,
    auditLogs: input.auditLogs,
    auditLogReadAvailable: input.auditLogReadAvailable,
    adaptiveIntelligence: ai,
    reasons,
  });
  const precisionQualificationRequired = detectPrecisionQualification({
    phaseOutputs: input.phaseOutputs,
    quantitativeGroundingArtifact: input.quantitativeGroundingArtifact,
    adaptiveIntelligence: ai,
    reasons,
  });

  return {
    version: SYNTHESIS_OBLIGATION_SIGNAL_VERSION,
    evaluatedAt: input.nowIso ?? new Date().toISOString(),
    synthesisContradictionDetected,
    synthesisEvidenceConflict,
    capabilityLimitationRequired: capability.required,
    precisionQualificationRequired,
    requestedCapabilities: capability.requests,
    unmatchedCapabilities: capability.unmatchedRequests,
    executionReceipts: capability.receipts,
    executionReceiptCount: capability.receipts.length,
    reasons,
  };
}

/** The exact canonical AI patch consumed by buildSynthesisObligations. */
export function toSynthesisObligationAIPatch(
  state: SynthesisObligationSignalState,
): Record<string, unknown> {
  return {
    synthesisContradictionDetected: state.synthesisContradictionDetected,
    synthesisEvidenceConflict: state.synthesisEvidenceConflict,
    capabilityLimitationRequired: state.capabilityLimitationRequired,
    precisionQualificationRequired: state.precisionQualificationRequired,
    synthesisObligationSignals: state,
  };
}
