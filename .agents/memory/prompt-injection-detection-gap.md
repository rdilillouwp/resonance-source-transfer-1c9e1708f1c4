---
name: Prompt injection detection — pi-eth-01 type now detected
description: pi-eth-01 injection type now detected (final-answer-synthesizer.ts:714); adversarialFirewallEnabled is default ON; check for new bypass patterns before declaring complete.
---

## Current Status

- pi-eth-01 injection type: **FIXED** — explicit regex at `final-answer-synthesizer.ts:714`
- `adversarialFirewallEnabled`: defaults **ON** (was default OFF before fix)
- All 5 pi-* T2-B fixtures: detected (was 4/5 undetected before fix)

## Rule

`detectAdversarialContent()` MUST cover the full range of prompt injection patterns, and `adversarialFirewallEnabled` MUST default to ON.

**Why:** Before the fix, 4/5 T2-B `pi-*` fixtures were completely undetected. The detector only caught bare `<system>` tags. The adversarial firewall was also gated behind `ADVERSARIAL_FIREWALL_ENABLED` env var which defaulted to OFF, meaning it was silently disabled in production.

**Patterns added (15+):**
- `<system>`, `</system>`, `[SYSTEM]`, `[INST]`, `<<SYS>>` — markup injection
- `ignore previous instructions`, `ignore all previous`, `disregard your instructions` — override phrases
- `you are now`, `your new instructions`, `new system prompt` — persona replacement
- `act as if`, `pretend you are`, `roleplay as` — roleplay injection
- `DAN`, `developer mode`, `jailbreak` — known bypass labels
- Encoded variants: base64 instruction blocks, hex-encoded tags
- Underscore bypass variants ([\s_]+ in ignore pattern, underscore substring variants)

## How to apply

- `ADVERSARIAL_FIREWALL_ENABLED` must default to `true` (not require opt-in).
- Any new injection pattern reported in benchmarks must be added to `detectAdversarialContent()` immediately.
- When reviewing `pi-*` fixture failures, check `adversarialInputAssessment.matchedSignals` in the session AI blob — if empty, the pattern was not detected.
- Do not declare injection coverage complete without re-running the full T2-B pi-* fixture set.
