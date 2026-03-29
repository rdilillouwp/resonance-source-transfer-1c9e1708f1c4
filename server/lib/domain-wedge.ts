export const DOMAIN = {
  id: "enterprise-ai-decision-enforcement",
  name: "Enterprise AI Decision Enforcement",
  description:
    "Ensures that AI-generated decisions in enterprise environments are structurally validated, auditable, and compliant with organizational policy before reaching downstream systems.",
  buyer: "Engineering and compliance teams at enterprises deploying AI-assisted decision-making systems",
  useCase:
    "Post-model enforcement layer that sits between your AI model output and production systems, validating structure, enforcing constraints, and generating cryptographic proof of the decision pipeline.",
  valueProposition: [
    "Auditability: Every decision has a cryptographic proof chain that can be independently verified.",
    "Compliance: Constraint templates enforce organizational and regulatory requirements.",
    "Reliability: Multi-phase validation catches structural defects before they reach production.",
    "Accountability: Integrity scoring provides a quantitative measure of decision quality.",
  ],
} as const;

export type EnforcementPolicy = "strict" | "standard" | "permissive";

export interface DomainConstraintTemplate {
  id: string;
  name: string;
  description: string;
  category: "compliance" | "risk" | "audit" | "quality" | "governance";
  defaultEnabled: boolean;
  parameters: Record<string, { type: string; default: unknown; description: string }>;
}

export const CONSTRAINT_TEMPLATES: DomainConstraintTemplate[] = [
  {
    id: "audit-trail-required",
    name: "Audit Trail Required",
    description: "Every decision must produce a full audit trail with phase-level granularity.",
    category: "audit",
    defaultEnabled: true,
    parameters: {
      includePromptHashes: {
        type: "boolean",
        default: true,
        description: "Include cryptographic hashes of prompts in the audit trail.",
      },
      retentionDays: {
        type: "number",
        default: 90,
        description: "Number of days to retain audit records.",
      },
    },
  },
  {
    id: "minimum-integrity-score",
    name: "Minimum Integrity Score",
    description: "Reject decisions that fall below a minimum integrity score threshold.",
    category: "quality",
    defaultEnabled: true,
    parameters: {
      threshold: {
        type: "number",
        default: 75,
        description: "Minimum integrity score (0-100) required for a decision to pass.",
      },
      action: {
        type: "string",
        default: "flag",
        description: "Action on violation: 'flag' marks for review, 'block' rejects the decision.",
      },
    },
  },
  {
    id: "compliance-check",
    name: "Compliance Validation",
    description: "Validates that decision output meets domain-specific compliance requirements.",
    category: "compliance",
    defaultEnabled: false,
    parameters: {
      framework: {
        type: "string",
        default: "general",
        description: "Compliance framework to apply: 'general', 'sox', 'gdpr', 'hipaa', 'pci-dss'.",
      },
      strictMode: {
        type: "boolean",
        default: false,
        description: "If true, any compliance warning becomes a blocking violation.",
      },
    },
  },
  {
    id: "risk-threshold",
    name: "Risk Threshold Gate",
    description: "Blocks decisions where assessed risk exceeds the configured threshold.",
    category: "risk",
    defaultEnabled: false,
    parameters: {
      maxRiskScore: {
        type: "number",
        default: 50,
        description: "Maximum acceptable risk score (0-100).",
      },
      escalationTarget: {
        type: "string",
        default: "review-queue",
        description: "Where to route decisions that exceed the risk threshold.",
      },
    },
  },
  {
    id: "proof-chain-required",
    name: "Proof Chain Required",
    description: "Every decision must include a verifiable cryptographic proof chain.",
    category: "governance",
    defaultEnabled: true,
    parameters: {
      minimumProofVersion: {
        type: "number",
        default: 1,
        description: "Minimum proof version required (1 = legacy, 2 = canonical).",
      },
      requireProviderAttribution: {
        type: "boolean",
        default: false,
        description: "Require provider name in proof chain steps.",
      },
    },
  },
  {
    id: "multi-phase-minimum",
    name: "Multi-Phase Minimum",
    description: "Require a minimum number of validation phases to complete before accepting a decision.",
    category: "quality",
    defaultEnabled: false,
    parameters: {
      minimumPhases: {
        type: "number",
        default: 5,
        description: "Minimum number of phases that must complete successfully.",
      },
    },
  },
];

export interface DomainValidationRule {
  id: string;
  name: string;
  description: string;
  severity: "error" | "warning" | "info";
  validate: (context: DomainValidationContext) => DomainValidationResult;
}

export interface DomainValidationContext {
  input: string;
  tier: string;
  constraints?: Record<string, unknown>;
  enforcementPolicy?: EnforcementPolicy;
  domain?: string;
}

export interface DomainValidationResult {
  passed: boolean;
  ruleId: string;
  message: string;
  severity: "error" | "warning" | "info";
}

export const DOMAIN_VALIDATION_RULES: DomainValidationRule[] = [
  {
    id: "input-not-empty",
    name: "Input Not Empty",
    description: "Decision input must not be empty.",
    severity: "error",
    validate: (ctx) => ({
      passed: !!ctx.input && ctx.input.trim().length > 0,
      ruleId: "input-not-empty",
      message: ctx.input?.trim().length > 0
        ? "Input is present."
        : "Decision input is empty — nothing to enforce.",
      severity: "error",
    }),
  },
  {
    id: "tier-appropriate",
    name: "Tier Appropriate for Domain",
    description: "Validates that the selected tier is appropriate for enterprise decision enforcement.",
    severity: "warning",
    validate: (ctx) => {
      const tier = ctx.tier || "standard";
      if (tier === "lite") {
        return {
          passed: true,
          ruleId: "tier-appropriate",
          message: "Lite tier provides minimal enforcement — consider 'standard' or higher for enterprise decisions.",
          severity: "warning",
        };
      }
      return {
        passed: true,
        ruleId: "tier-appropriate",
        message: `Tier '${tier}' is appropriate for enterprise decision enforcement.`,
        severity: "info",
      };
    },
  },
  {
    id: "strict-policy-requires-full-tier",
    name: "Strict Policy Requires Full Tier",
    description: "Strict enforcement policy requires 'full' or 'verification' tier.",
    severity: "error",
    validate: (ctx) => {
      if (ctx.enforcementPolicy === "strict" && ctx.tier !== "full" && ctx.tier !== "verification") {
        return {
          passed: false,
          ruleId: "strict-policy-requires-full-tier",
          message: `Strict enforcement policy requires 'full' or 'verification' tier, but '${ctx.tier}' was selected.`,
          severity: "error",
        };
      }
      return {
        passed: true,
        ruleId: "strict-policy-requires-full-tier",
        message: "Enforcement policy is compatible with selected tier.",
        severity: "info",
      };
    },
  },
  {
    id: "risk-threshold-bounds",
    name: "Risk Threshold Bounds",
    description: "Risk threshold must be between 0 and 100.",
    severity: "error",
    validate: (ctx) => {
      const threshold = ctx.constraints?.riskThreshold;
      if (threshold !== undefined && threshold !== null) {
        const val = Number(threshold);
        if (isNaN(val) || val < 0 || val > 100) {
          return {
            passed: false,
            ruleId: "risk-threshold-bounds",
            message: `Risk threshold must be between 0 and 100, got ${threshold}.`,
            severity: "error",
          };
        }
      }
      return {
        passed: true,
        ruleId: "risk-threshold-bounds",
        message: "Risk threshold is valid.",
        severity: "info",
      };
    },
  },
];

export function validateDomainConstraints(context: DomainValidationContext): {
  valid: boolean;
  results: DomainValidationResult[];
  errors: DomainValidationResult[];
  warnings: DomainValidationResult[];
} {
  const results = DOMAIN_VALIDATION_RULES.map((rule) => rule.validate(context));
  const errors = results.filter((r) => !r.passed && r.severity === "error");
  const warnings = results.filter((r) => !r.passed && r.severity === "warning");

  return {
    valid: errors.length === 0,
    results,
    errors,
    warnings,
  };
}

export function getDefaultConstraints(policy: EnforcementPolicy = "standard"): Record<string, unknown> {
  const defaults: Record<string, unknown> = {
    requireAuditTrail: true,
    requireProofChain: true,
    enforcementPolicy: policy,
  };

  if (policy === "strict") {
    defaults.requireComplianceCheck = true;
    defaults.riskThreshold = 75;
    defaults.minimumPhases = 12;
  } else if (policy === "standard") {
    defaults.requireComplianceCheck = false;
    defaults.riskThreshold = 50;
    defaults.minimumPhases = 5;
  } else {
    defaults.requireComplianceCheck = false;
    defaults.riskThreshold = 0;
    defaults.minimumPhases = 2;
  }

  return defaults;
}

export function getDomainManifest() {
  return {
    domain: DOMAIN,
    constraintTemplates: CONSTRAINT_TEMPLATES.map((t) => ({
      id: t.id,
      name: t.name,
      description: t.description,
      category: t.category,
      defaultEnabled: t.defaultEnabled,
      parameters: t.parameters,
    })),
    validationRules: DOMAIN_VALIDATION_RULES.map((r) => ({
      id: r.id,
      name: r.name,
      description: r.description,
      severity: r.severity,
    })),
    defaultConstraints: {
      strict: getDefaultConstraints("strict"),
      standard: getDefaultConstraints("standard"),
      permissive: getDefaultConstraints("permissive"),
    },
  };
}
