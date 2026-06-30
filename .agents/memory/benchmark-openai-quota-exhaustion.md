---
name: OpenAI quota-exhaustion 429 contaminates benchmarks
description: Why "exceeded your current quota" 429s are non-transient and how they silently corrupt benchmark collection
---

OpenAI 429 with body "You exceeded your current quota, please check your plan and billing details" is NOT a transient rate-limit — it is account quota/billing exhaustion and persists until the user fixes billing.

**Why this is dangerous in benchmark runs:** the runtime failover policy classifies ALL 429s as transient ("Skipping Anthropic — transient error, will retry on OpenAI"), so it never fails over and never aborts. Sessions keep running but their LLM-dependent stages (synthesis steps, semantic-verify, field-gen, constraint-selection, stage4-validator) silently fail and fall through to degraded/withheld outputs (knowledge_gap, degraded_validity, short bodies). These look like genuine RESONANCE inconsistency/withholds but are provider-induced artifacts.

**How to apply:** During any benchmark collection, grep the workflow log for `exceeded your current quota` / repeated `429`. If present and sustained (many occurrences across sessions/subsystems within minutes), HARD-STOP per the plan rule "OpenAI 429 → stop immediately." Do NOT score outputs produced during the window — they are contaminated, not genuine behavior. Do NOT wipe/retry without the user (only the user can restore quota). Distinguish from genuine content-gate withholds by timing (did the 429 window overlap the session synthesis/finalization?) and by direct-cause lines like "[FIELD-GEN] failed: 429" / "[SYNTHESIS] Step N FAILED: 429".

Note: this is distinct from Replit's FREE_CLOUD_BUDGET_EXCEEDED (object storage / AI integration). The notify_cloud_budget_exceeded tool applies only to that exact string, not to OpenAI's "exceeded your current quota".
