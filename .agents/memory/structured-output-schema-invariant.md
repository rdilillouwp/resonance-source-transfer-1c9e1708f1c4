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

Every schema node using `const` must also declare an explicit compatible `type`; a string discriminator therefore needs both `type: "string"` and `const`.

**Why:** OpenAI strict structured outputs reject unsupported or underspecified schema nodes before model execution. Replacing a nested `oneOf` with `anyOf` was insufficient because discriminator nodes that used only `const` still caused deterministic HTTP 400 failures.

**How to apply:** Recursively inspect every provider-facing schema, including array item objects and union branches. Regression tests should reject `oneOf` and any `const` without an explicit `type`, then run the complete schema through the shared provider-request validator.
