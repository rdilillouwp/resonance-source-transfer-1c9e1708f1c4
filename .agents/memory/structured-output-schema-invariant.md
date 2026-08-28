---
name: OpenAI structured output schema invariant
description: Constraints that provider-facing strict JSON schemas must satisfy before they are sent to OpenAI.
---

# OpenAI Structured Output Schema Invariant

## The Rule
Every object in an OpenAI strict `json_schema` response format must have:
1. `additionalProperties: false`
2. A `required` array containing every declared property.

Use `anyOf`, not `oneOf`, when a provider-facing schema needs union branches. Keep the branches structurally disjoint so this substitution preserves the intended accepted values.

**Why:** OpenAI strict structured outputs reject unsupported schema keywords before model execution. A nested `oneOf` caused every affected phase request to fail deterministically with HTTP 400, while the runtime correctly refused retry and failover.

**How to apply:** Recursively inspect every provider-facing schema, including array item objects and union branches. Regression tests should reject `oneOf` anywhere in schemas sent through OpenAI strict mode and should verify disjoint `anyOf` branches.
