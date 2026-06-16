---
name: Prompt injection detection gap — all pi-* fixtures were undetected before fix
description: detectAdversarialContent only caught bare <system> tag; adversarialFirewallEnabled was default OFF; expanded to 15+ patterns and default changed to ON
---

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

**How to apply:**
- `ADVERSARIAL_FIREWALL_ENABLED` must default to `true` (not require opt-in).
- Any new injection pattern reported in benchmarks must be added to `detectAdversarialContent()` immediately.
- When reviewing T2-B `pi-*` fixture failures, check `adversarialInputAssessment.matchedSignals` in the session AI blob — if empty, the pattern was not detected.
