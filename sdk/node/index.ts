import type {
  ResonanceClientConfig,
  SubmitDecisionRequest,
  DecisionAccepted,
  DecisionResult,
  VerifyProofRequest,
  VerifyProofResponse,
  UsageResponse,
  HealthResponse,
  SystemManifestResponse,
  AuditLogListResponse,
  SessionAuditResponse,
  QueryAuditLogsOptions,
  ResonanceError,
} from "./types";

export * from "./types";

export class ResonanceApiError extends Error {
  public readonly statusCode: number;
  public readonly body: ResonanceError;

  constructor(statusCode: number, body: ResonanceError) {
    super(body.error || `HTTP ${statusCode}`);
    this.name = "ResonanceApiError";
    this.statusCode = statusCode;
    this.body = body;
  }
}

export class ResonanceClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeout: number;

  constructor(config: ResonanceClientConfig) {
    if (!config.apiKey) {
      throw new Error("apiKey is required");
    }
    if (!config.baseUrl) {
      throw new Error("baseUrl is required (e.g., 'https://your-instance.example.com')");
    }
    this.apiKey = config.apiKey;
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
    this.timeout = config.timeout || 30000;
  }

  private async request<T>(
    method: "GET" | "POST",
    path: string,
    options?: {
      body?: unknown;
      headers?: Record<string, string>;
      authenticated?: boolean;
    },
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      ...(options?.headers || {}),
    };

    if (options?.authenticated !== false) {
      headers["Authorization"] = `Bearer ${this.apiKey}`;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), this.timeout);

    try {
      const response = await fetch(url, {
        method,
        headers,
        body: options?.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      const responseBody = await response.json();

      if (!response.ok) {
        throw new ResonanceApiError(response.status, responseBody as ResonanceError);
      }

      return responseBody as T;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async submitDecision(
    request: SubmitDecisionRequest,
    idempotencyKey: string,
  ): Promise<DecisionAccepted> {
    return this.request<DecisionAccepted>("POST", "/v1/parses", {
      body: request,
      headers: {
        "Idempotency-Key": idempotencyKey,
      },
    });
  }

  async getResult(id: number): Promise<DecisionResult> {
    return this.request<DecisionResult>("GET", `/v1/parses/${id}`);
  }

  async pollForResult(
    id: number,
    options?: {
      intervalMs?: number;
      maxWaitMs?: number;
    },
  ): Promise<DecisionResult> {
    const interval = options?.intervalMs || 2000;
    const maxWait = options?.maxWaitMs || 300000;
    const startTime = Date.now();

    while (Date.now() - startTime < maxWait) {
      const result = await this.getResult(id);
      if (result.status !== "pending" && result.status !== "running") {
        return result;
      }
      await new Promise((resolve) => setTimeout(resolve, interval));
    }

    throw new Error(`Polling timed out after ${maxWait}ms for run ${id}`);
  }

  async verifyProof(request: VerifyProofRequest): Promise<VerifyProofResponse> {
    return this.request<VerifyProofResponse>("POST", "/v1/verify", {
      body: request,
      authenticated: false,
    });
  }

  async getUsage(): Promise<UsageResponse> {
    return this.request<UsageResponse>("GET", "/v1/usage");
  }

  async checkHealth(): Promise<HealthResponse> {
    return this.request<HealthResponse>("GET", "/v1/health", {
      authenticated: false,
    });
  }

  async queryAuditLogs(
    options?: QueryAuditLogsOptions,
  ): Promise<AuditLogListResponse> {
    const params = new URLSearchParams();
    if (options?.sessionId !== undefined) params.set("sessionId", String(options.sessionId));
    if (options?.limit !== undefined) params.set("limit", String(options.limit));
    if (options?.offset !== undefined) params.set("offset", String(options.offset));
    const qs = params.toString();
    return this.request<AuditLogListResponse>("GET", `/v1/audit${qs ? `?${qs}` : ""}`);
  }

  async getSessionAudit(sessionId: number): Promise<SessionAuditResponse> {
    return this.request<SessionAuditResponse>("GET", `/v1/audit/${sessionId}`);
  }

  async getSystemManifest(): Promise<SystemManifestResponse> {
    return this.request<SystemManifestResponse>("GET", "/v1/system-manifest", {
      authenticated: false,
    });
  }
}
