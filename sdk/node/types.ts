export interface ResonanceClientConfig {
  apiKey: string;
  baseUrl: string;
  timeout?: number;
}

export interface SubmitDecisionRequest {
  input: string;
  modelOutput?: string;
  tier?: "lite" | "standard" | "full" | "verification";
  domain?: "enterprise-ai-decision-enforcement";
  constraints?: DecisionConstraints;
}

export interface DecisionConstraints {
  requireAuditTrail?: boolean;
  requireComplianceCheck?: boolean;
  riskThreshold?: number;
  enforcementPolicy?: "strict" | "standard" | "permissive";
}

export interface DecisionAccepted {
  id: number;
  status: "pending";
  createdAt: string;
}

export interface DecisionResult {
  id: number;
  status: "pending" | "running" | "succeeded" | "failed" | "cancelled";
  tierId: number;
  creditsCost: number;
  createdAt: string;
  completedAt: string | null;
  result?: Record<string, unknown>;
  proof?: {
    verifyUrl: string;
  };
  error?: string;
}

export interface ProofStep {
  phaseId: string;
  outputHash: string;
  timestamp: number;
  phaseInputHash?: string;
  phaseOutputHash?: string;
}

export interface VerifyProofRequest {
  chain: string[];
  rootHash: string;
  proofVersion?: 1 | 2;
  steps: ProofStep[];
}

export interface VerifyProofResponse {
  valid: boolean;
  stepCount: number;
  failedAtStep: number | null;
  reason: string | null;
  verifiedAt: string;
  proofVersion: number;
}

export interface UsageResponse {
  organization: string;
  creditsRemaining: number;
  monthlyCredits: number;
  tier: string;
  maxConcurrency: number;
  rateLimitPerMinute: number;
}

export interface HealthResponse {
  status: "healthy" | "degraded" | "unhealthy";
  version: string;
  system: {
    role: string;
    pipeline: string;
    domain: string;
  };
  uptime: number;
  timestamp: string;
  boundary: {
    inputRequirement: string;
    outputGuarantee: string;
    auditGuarantee: string;
    boundaryRule: string;
  };
  domainWedge: {
    id: string;
    name: string;
    constraintTemplateCount: number;
    validationRuleCount: number;
  };
}

export interface SystemManifestResponse {
  system: Record<string, unknown>;
  domain: Record<string, unknown>;
}

export interface AuditLogEntry {
  id: number;
  action: string;
  timestamp: string;
  details: Record<string, unknown> | null;
  hasPrompt: boolean;
  hasOutput: boolean;
}

export interface AuditLogListResponse {
  entries: Record<string, unknown>[];
  pagination: {
    limit: number;
    offset: number;
    count: number;
  };
  retrievedAt: string;
}

export interface SessionAuditResponse {
  sessionId: number;
  status: string;
  enterpriseAudit: Record<string, unknown>[];
  decisionProof: Record<string, unknown> | null;
  auditTrail: AuditLogEntry[];
  retrievedAt: string;
}

export interface QueryAuditLogsOptions {
  sessionId?: number;
  limit?: number;
  offset?: number;
}

export interface ResonanceError {
  error: string;
  balance?: number;
  required?: number;
}
