export interface PhaseRetryPolicy {
  maxAttempts: number;
  strategy: "rehydrate_then_repair" | "repair_only";
}

export interface PhaseDefinition {
  id: string;
  name: string;
  order: number;
  description: string;
  requiredInputs: string[];
  requiredOutputs: string[];
  requiredHeadings: string[];
  forbiddenPatterns: string[];
  repassTriggers: string[];
  retryLimit: number;
  retryStrategy: "rehydrate_then_repair" | "repair_only";
  moduleType: "cognition" | "classification";
  moduleOwner: "model";
  retryPolicy: PhaseRetryPolicy;
  hardlockTriggers: string[];
  validators: string[];
  nextPhaseIds: string[];
}

export interface ProtocolDefinition {
  id?: number;
  name: string;
  version: string;
  description?: string;
  definition: {
    phases: PhaseDefinition[];
  };
}

export interface PhaseExecutionContext {
  sessionId: number;
  phaseDefinition: PhaseDefinition;
  phaseIndex: number;
  provider: string;
  userInput: string;
  priorOutputs: Record<string, string>;
  userApiKey?: string;
  inputContentType?: "interpretive" | "factual";
  imageData?: string;
}

export interface PhaseExecutionResult {
  phaseId: string;
  phaseName: string;
  status: "passed" | "failed" | "hardlocked";
  output: string;
  prompt: string;
  promptHash: string;
  validatorResults: import("./validators").ValidationResult;
  retries: number;
  hardlockReason?: string;
  model: string;
  provider: string;
  promptTokens: number;
  completionTokens: number;
}

export interface HardlockEvent {
  sessionId: number;
  phaseId: string;
  reason: string;
  breachType: string;
  failureTrace: {
    file: string;
    function: string;
    phase: string;
    module: string;
  };
}
