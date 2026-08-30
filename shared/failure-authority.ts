export type FailureAuthorityClass = "route" | "infra";

export interface FailureAuthorityPrimary {
  class: FailureAuthorityClass;
  marker: string;
  errorClassName: string;
  errorMessage: string;
  contractIssues: Array<{
    category?: string;
    code?: string;
    path?: string;
    message?: string;
  }>;
}

export interface FailureAuthoritySecondaryCause {
  stage: "heartbeat" | "lease" | "persistence" | "audit" | "diagnostic" | "terminal_closure";
  errorClassName: string;
  errorMessage: string;
}

export interface FailureAuthorityEnvelope {
  version: "failure-authority-v1";
  terminal: {
    publicationState: "withheld" | "failed";
    terminalClass: "failed" | "knowledge_gap" | "hardlocked" | "hardlocked_reviewable";
    publicationReasonCode: string;
  };
  primary: FailureAuthorityPrimary;
  secondaryCauses: FailureAuthoritySecondaryCause[];
}

export interface OwnerAdminFailureDiagnostic {
  version: "failure-diagnostic-v1";
  terminal: FailureAuthorityEnvelope["terminal"];
  primary: {
    class: FailureAuthorityClass;
    marker: string;
    errorClassName: string;
    issueCount: number;
    issueCodes: string[];
  };
  secondaryCauses: Array<{
    stage: FailureAuthoritySecondaryCause["stage"];
    errorClassName: string;
  }>;
}

const MAX_PRIMARY_MESSAGE = 1_000;
const MAX_SECONDARY_MESSAGE = 500;
const MAX_CONTRACT_ISSUES = 12;
const MAX_SECONDARY_CAUSES = 8;

function bounded(value: unknown, max: number): string {
  return (typeof value === "string" ? value : String(value ?? "")).slice(0, max);
}

export function classifyFailureAuthoritySecondaryStage(
  error: unknown,
  fallback: FailureAuthoritySecondaryCause["stage"],
): FailureAuthoritySecondaryCause["stage"] {
  const name = error instanceof Error ? `${error.name} ${error.constructor.name}` : "";
  if (/heartbeat/i.test(name)) return "heartbeat";
  if (/lease|claim|fence/i.test(name)) return "lease";
  if (/audit/i.test(name)) return "audit";
  if (/diagnostic|metadata|adaptive/i.test(name)) return "diagnostic";
  return fallback;
}

export function createFailureAuthorityEnvelope(input: {
  terminal: FailureAuthorityEnvelope["terminal"];
  primary: Omit<FailureAuthorityPrimary, "contractIssues"> & {
    contractIssues?: unknown[];
  };
}): FailureAuthorityEnvelope {
  const contractIssues = (input.primary.contractIssues ?? [])
    .slice(0, MAX_CONTRACT_ISSUES)
    .map((issue) => {
      const value = issue && typeof issue === "object"
        ? issue as Record<string, unknown>
        : {};
      return {
        category: bounded(value.category, 80),
        code: bounded(value.code, 120),
        path: bounded(value.path, 240),
        message: bounded(value.message, 500),
      };
    });
  return {
    version: "failure-authority-v1",
    terminal: { ...input.terminal },
    primary: {
      class: input.primary.class,
      marker: bounded(input.primary.marker, 240),
      errorClassName: bounded(input.primary.errorClassName, 160),
      errorMessage: bounded(input.primary.errorMessage, MAX_PRIMARY_MESSAGE),
      contractIssues,
    },
    secondaryCauses: [],
  };
}

export function appendFailureAuthoritySecondaryCause(
  envelope: FailureAuthorityEnvelope,
  cause: {
    stage: FailureAuthoritySecondaryCause["stage"];
    errorClassName: string;
    errorMessage: string;
  },
): FailureAuthorityEnvelope {
  if (envelope.secondaryCauses.length >= MAX_SECONDARY_CAUSES) return envelope;
  return {
    ...envelope,
    secondaryCauses: [
      ...envelope.secondaryCauses,
      {
        stage: cause.stage,
        errorClassName: bounded(cause.errorClassName, 160),
        errorMessage: bounded(cause.errorMessage, MAX_SECONDARY_MESSAGE),
      },
    ],
  };
}

export function failureAuthorityIdentityTuple(
  envelope: FailureAuthorityEnvelope | null | undefined,
): unknown[] | null {
  if (!envelope) return null;
  return [
    envelope.version,
    envelope.terminal.publicationState,
    envelope.terminal.terminalClass,
    envelope.terminal.publicationReasonCode,
    envelope.primary.class,
    envelope.primary.marker,
    envelope.primary.errorClassName,
    envelope.primary.errorMessage,
    envelope.primary.contractIssues.map((issue) => [
      issue.category ?? "",
      issue.code ?? "",
      issue.path ?? "",
    ]),
  ];
}

export function projectFailureAuthorityForOwnerAdmin(
  value: unknown,
): OwnerAdminFailureDiagnostic | null {
  if (!value || typeof value !== "object") return null;
  const envelope = value as Partial<FailureAuthorityEnvelope>;
  if (
    envelope.version !== "failure-authority-v1" ||
    !envelope.terminal ||
    !envelope.primary ||
    (envelope.primary.class !== "route" && envelope.primary.class !== "infra")
  ) {
    return null;
  }
  const issues = Array.isArray(envelope.primary.contractIssues)
    ? envelope.primary.contractIssues.slice(0, MAX_CONTRACT_ISSUES)
    : [];
  return {
    version: "failure-diagnostic-v1",
    terminal: {
      publicationState: envelope.terminal.publicationState,
      terminalClass: envelope.terminal.terminalClass,
      publicationReasonCode: bounded(envelope.terminal.publicationReasonCode, 160),
    },
    primary: {
      class: envelope.primary.class,
      marker: bounded(envelope.primary.marker, 240),
      errorClassName: bounded(envelope.primary.errorClassName, 160),
      issueCount: issues.length,
      issueCodes: issues
        .map((issue) => bounded(issue?.code, 120))
        .filter((code) => code.length > 0),
    },
    secondaryCauses: (Array.isArray(envelope.secondaryCauses) ? envelope.secondaryCauses : [])
      .slice(0, MAX_SECONDARY_CAUSES)
      .map((cause) => ({
        stage: cause.stage,
        errorClassName: bounded(cause.errorClassName, 160),
      })),
  };
}