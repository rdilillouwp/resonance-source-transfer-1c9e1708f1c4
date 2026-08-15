---
name: OpenAI structured output schema invariant — additionalProperties + required
description: OpenAI json_schema mode requires additionalProperties:false AND required[] on every nested object including items. Missing either causes schema rejection and silent Anthropic cascade.
---

# OpenAI Structured Output Schema Invariant

## The Rule
Every `items` object (and every nested object) in an OpenAI `json_schema` response_format schema MUST have:
1. `additionalProperties: false`
2. `required: [<list of all property keys>]`

Missing either causes the call to fail schema validation and cascade to the next provider in the waterfall.

## Why
OpenAI structured output mode enforces strict schema compliance. A schema with `additionalProperties: true` or a missing `required` array is rejected silently at the API level — the call returns an error or empty output, causing the model-cascade waterfall to demote the model.

## How to Apply
- When adding a new `json_schema` structured output call to any OpenAI role, verify the schema has `additionalProperties: false` AND `required: [...]` at every level.
- Search `deterministic-cognition.ts` for the canonical pattern if unsure.
- After adding a schema, confirm the role resolves within OpenAI (not Anthropic) in a live session log line: `MODEL-CASCADE role=<name> selected=openai/...`.

## Fixed In
`server/lib/runtime/deterministic-cognition.ts` — commit `48cd6ecc2` — three schemas fixed:
- `HYPOTHESES_SCHEMA` (role: `deterministic_hypotheses`)
- `SCORES_SCHEMA` (role: `deterministic_hypothesis_scoring`)  
- `ADVERSARIAL_SCHEMA` (role: `deterministic_adversarial`)

## Diagnostic Signal
If these roles cascade to Anthropic in logs, the first thing to check is the schema `additionalProperties` and `required` fields.
