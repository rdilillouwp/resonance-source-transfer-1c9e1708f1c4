import { ALLOWED_TIER_SLUGS, DEFAULT_V1_TIER_SLUG } from "@shared/protocol-tiers";

export const API_SPEC = {
  openapi: "3.0.3",
  info: {
    title: "Resonance Protocol API",
    version: "1.1.0",
    description:
      "Post-model decision enforcement layer API. Submits decisions for structured enforcement, retrieves results with cryptographic proof chains, and verifies execution integrity. Pipeline: INPUT → MODEL → RESONANCE → OUTPUT.",
    contact: {
      name: "Resonance Protocol",
    },
  },
  servers: [
    {
      url: "/",
      description: "API root",
    },
  ],
  paths: {
    "/v1/parses": {
      post: {
        operationId: "submitDecision",
        summary: "Submit a decision for enforcement",
        description:
          "Submits input for multi-phase decision enforcement processing. Returns a pending run ID that can be polled for results. Requires an Idempotency-Key header.",
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: "Idempotency-Key",
            in: "header",
            required: true,
            schema: { type: "string" },
            description: "Unique idempotency key to prevent duplicate submissions.",
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                $ref: "#/components/schemas/SubmitDecisionRequest",
              },
            },
          },
        },
        responses: {
          "202": {
            description: "Decision accepted for processing",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/DecisionAccepted",
                },
              },
            },
          },
          "400": {
            description: "Invalid request",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "401": {
            description: "Authentication failed",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "402": {
            description: "Insufficient credits",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/InsufficientCreditsError" },
              },
            },
          },
          "403": {
            description: "Forbidden — tier not allowed or terms not accepted",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "429": {
            description: "Rate limit or concurrency limit exceeded",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/v1/parses/{id}": {
      get: {
        operationId: "getResult",
        summary: "Retrieve decision enforcement result",
        description:
          "Retrieves the status and result of a previously submitted decision enforcement run. Includes proof chain and integrity score when completed.",
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            schema: { type: "integer" },
            description: "Parse run ID returned from submitDecision.",
          },
        ],
        responses: {
          "200": {
            description: "Decision result",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/DecisionResult",
                },
              },
            },
          },
          "404": {
            description: "Run not found",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/v1/verify": {
      post: {
        operationId: "verifyProof",
        summary: "Verify a cryptographic proof chain",
        description:
          "Independently verifies a proof chain from a completed decision enforcement run. Validates step hashes and root hash integrity.",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                $ref: "#/components/schemas/VerifyProofRequest",
              },
            },
          },
        },
        responses: {
          "200": {
            description: "Verification result",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/VerifyProofResponse",
                },
              },
            },
          },
          "400": {
            description: "Invalid proof format",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/v1/usage": {
      get: {
        operationId: "getUsage",
        summary: "Get current usage and credit balance",
        description:
          "Returns the authenticated organization's current credit balance, tier, rate limits, and concurrency limits.",
        security: [{ BearerAuth: [] }],
        responses: {
          "200": {
            description: "Usage information",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/UsageResponse",
                },
              },
            },
          },
        },
      },
    },
    "/v1/health": {
      get: {
        operationId: "checkHealth",
        summary: "System health check",
        description:
          "Returns the current health status of the Resonance Protocol system, including system boundary information and domain positioning.",
        security: [],
        responses: {
          "200": {
            description: "System health status",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/HealthResponse",
                },
              },
            },
          },
        },
      },
    },
    "/v1/audit": {
      get: {
        operationId: "queryAuditLogs",
        summary: "Query audit log entries",
        description:
          "Retrieves paginated enterprise audit log entries. Optionally filter by session ID.",
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: "sessionId",
            in: "query",
            required: false,
            schema: { type: "integer" },
            description: "Filter audit entries by session ID.",
          },
          {
            name: "limit",
            in: "query",
            required: false,
            schema: { type: "integer", default: 50, maximum: 100 },
            description: "Maximum number of entries to return (max 100).",
          },
          {
            name: "offset",
            in: "query",
            required: false,
            schema: { type: "integer", default: 0 },
            description: "Number of entries to skip for pagination.",
          },
        ],
        responses: {
          "200": {
            description: "Paginated audit log entries",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/AuditLogListResponse",
                },
              },
            },
          },
          "429": {
            description: "Rate limit exceeded",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/v1/audit/{sessionId}": {
      get: {
        operationId: "getSessionAuditLog",
        summary: "Get detailed audit trail for a session",
        description:
          "Retrieves the full audit trail for a specific session, including enterprise audit entries, decision proof, and structured audit logs.",
        security: [{ BearerAuth: [] }],
        parameters: [
          {
            name: "sessionId",
            in: "path",
            required: true,
            schema: { type: "integer" },
            description: "Session ID to retrieve audit logs for.",
          },
        ],
        responses: {
          "200": {
            description: "Session audit trail",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/SessionAuditResponse",
                },
              },
            },
          },
          "404": {
            description: "Session not found",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/v1/system-manifest": {
      get: {
        operationId: "getSystemManifest",
        summary: "Get full system and domain manifest",
        description:
          "Returns the complete system boundary definition, enforcement policy, domain wedge configuration, constraint templates, and validation rules.",
        security: [],
        responses: {
          "200": {
            description: "System and domain manifest",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/SystemManifestResponse",
                },
              },
            },
          },
        },
      },
    },
  },
  components: {
    securitySchemes: {
      BearerAuth: {
        type: "http",
        scheme: "bearer",
        description: "API key issued upon approval. Pass as `Authorization: Bearer rsk_...`",
      },
    },
    schemas: {
      SubmitDecisionRequest: {
        type: "object",
        required: ["input"],
        properties: {
          input: {
            type: "string",
            description: "The decision input text to be processed through the enforcement pipeline.",
            minLength: 1,
          },
          modelOutput: {
            type: "string",
            description: "Pre-existing model output to enforce structure on. When provided, the system operates in explicit post-model enforcement mode: it validates and enforces constraints on this output directly. When omitted, the system invokes the model internally as part of the full INPUT → MODEL → RESONANCE → OUTPUT pipeline.",
          },
          tier: {
            type: "string",
            enum: [...ALLOWED_TIER_SLUGS],
            default: DEFAULT_V1_TIER_SLUG,
            description: "Protocol tier: focused costs 2 credits; full_protocol costs 6 credits.",
          },
          domain: {
            type: "string",
            enum: ["enterprise-ai-decision-enforcement"],
            description: "Domain context for domain-specific constraint templates.",
          },
          constraints: {
            type: "object",
            description: "Domain-specific constraints to apply during enforcement.",
            properties: {
              requireAuditTrail: { type: "boolean", default: true },
              requireComplianceCheck: { type: "boolean", default: false },
              riskThreshold: {
                type: "number",
                minimum: 0,
                maximum: 100,
                description: "Minimum integrity score threshold for the decision to pass.",
              },
              enforcementPolicy: {
                type: "string",
                enum: ["strict", "standard", "permissive"],
                default: "standard",
              },
            },
          },
        },
      },
      DecisionAccepted: {
        type: "object",
        properties: {
          id: { type: "integer", description: "Unique run ID for polling results." },
          status: { type: "string", enum: ["pending"], description: "Initial status." },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      DecisionResult: {
        type: "object",
        properties: {
          id: { type: "integer" },
          status: {
            type: "string",
            enum: ["pending", "running", "succeeded", "failed", "cancelled"],
          },
          tierId: { type: "integer" },
          creditsCost: { type: "integer" },
          createdAt: { type: "string", format: "date-time" },
          completedAt: { type: "string", format: "date-time", nullable: true },
          result: {
            type: "object",
            description: "The enforcement result including structured output, proof chain, and integrity score.",
            nullable: true,
          },
          proof: {
            type: "object",
            properties: {
              verifyUrl: { type: "string", description: "URL to independently verify the proof chain." },
            },
            nullable: true,
          },
          error: { type: "string", nullable: true },
        },
      },
      VerifyProofRequest: {
        type: "object",
        required: ["chain", "rootHash", "steps"],
        properties: {
          chain: {
            type: "array",
            items: { type: "string" },
            description: "Ordered array of step hashes forming the proof chain.",
          },
          rootHash: {
            type: "string",
            description: "Root hash of the proof chain.",
          },
          proofVersion: {
            type: "integer",
            enum: [1, 2],
            description: "Proof version (1 = legacy, 2 = canonical).",
          },
          steps: {
            type: "array",
            items: {
              type: "object",
              required: ["phaseId", "outputHash", "timestamp"],
              properties: {
                phaseId: { type: "string" },
                outputHash: { type: "string" },
                timestamp: { type: "number" },
                phaseInputHash: { type: "string" },
                phaseOutputHash: { type: "string" },
              },
            },
          },
        },
      },
      VerifyProofResponse: {
        type: "object",
        properties: {
          valid: { type: "boolean" },
          stepCount: { type: "integer" },
          failedAtStep: { type: "integer", nullable: true },
          reason: { type: "string", nullable: true },
          verifiedAt: { type: "string", format: "date-time" },
          proofVersion: { type: "integer" },
        },
      },
      UsageResponse: {
        type: "object",
        properties: {
          organization: { type: "string" },
          creditsRemaining: { type: "number" },
          monthlyCredits: { type: "integer" },
          tier: { type: "string" },
          maxConcurrency: { type: "integer" },
          rateLimitPerMinute: { type: "integer" },
        },
      },
      HealthResponse: {
        type: "object",
        properties: {
          status: { type: "string", enum: ["healthy", "degraded", "unhealthy"] },
          version: { type: "string" },
          system: {
            type: "object",
            properties: {
              role: { type: "string" },
              pipeline: { type: "string" },
              domain: { type: "string" },
            },
          },
          uptime: { type: "number" },
          timestamp: { type: "string", format: "date-time" },
          boundary: {
            type: "object",
            description: "System boundary enforcement policy.",
          },
          domainWedge: {
            type: "object",
            properties: {
              id: { type: "string" },
              name: { type: "string" },
              constraintTemplateCount: { type: "integer" },
              validationRuleCount: { type: "integer" },
            },
          },
        },
      },
      SystemManifestResponse: {
        type: "object",
        properties: {
          system: {
            type: "object",
            description: "Full system boundary manifest including positioning, capabilities, and enforcement policy.",
          },
          domain: {
            type: "object",
            description: "Full domain wedge manifest including constraint templates, validation rules, and default configurations.",
          },
        },
      },
      AuditLogListResponse: {
        type: "object",
        properties: {
          entries: {
            type: "array",
            items: { type: "object" },
            description: "Array of enterprise audit log entries.",
          },
          pagination: {
            type: "object",
            properties: {
              limit: { type: "integer" },
              offset: { type: "integer" },
              count: { type: "integer" },
            },
          },
          retrievedAt: { type: "string", format: "date-time" },
        },
      },
      SessionAuditResponse: {
        type: "object",
        properties: {
          sessionId: { type: "integer" },
          status: { type: "string" },
          enterpriseAudit: {
            type: "array",
            items: { type: "object" },
            description: "Enterprise-level audit entries.",
          },
          decisionProof: {
            type: "object",
            nullable: true,
            description: "Decision proof object with hashes and replay data.",
          },
          auditTrail: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "integer" },
                action: { type: "string" },
                timestamp: { type: "string", format: "date-time" },
                details: { type: "object" },
                hasPrompt: { type: "boolean" },
                hasOutput: { type: "boolean" },
              },
            },
            description: "Structured audit log entries for the session.",
          },
          retrievedAt: { type: "string", format: "date-time" },
        },
      },
      ErrorResponse: {
        type: "object",
        properties: {
          error: { type: "string" },
        },
      },
      InsufficientCreditsError: {
        type: "object",
        properties: {
          error: { type: "string" },
          balance: { type: "number" },
          required: { type: "integer" },
        },
      },
    },
  },
} as const;
