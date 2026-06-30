---
name: Anthropic model-string centralization trap
description: Why centralizing hardcoded Anthropic model literals to ANTHROPIC_DEFAULT_MODEL silently changes the live synthesis model
---

# Anthropic model-string centralization trap

The model-defaults SSOT (`ANTHROPIC_DEFAULT_MODEL`) and the actual Anthropic
call sites disagree on the Claude Sonnet version. The SSOT default is an
*older* Sonnet; the synthesis fallback, the perspective engine, and the
`callAnthropic` default parameter all hardcode a *newer* Sonnet.

**Rule:** Do NOT mechanically replace hardcoded Anthropic model literals with
`ANTHROPIC_DEFAULT_MODEL` as a "centralization" refactor. Because the SSOT
value is older than what those call sites actually use, the replacement
silently downgrades the live Anthropic model — notably the synthesis path.

**Why:** String centralization is only behavior-preserving when the SSOT value
equals the current effective value. Here they diverge, so "centralize" is a
behavior/quality change disguised as a refactor. (Gemini has NO such
divergence — SSOT and call sites both agree on the same flash model, so
centralizing the Gemini default IS safe.)

**How to apply:** Before centralizing Anthropic model strings, first reconcile
the SSOT value to the intended canonical model — a deliberate decision with
quality implications — THEN replace the literals. The version mismatch is the
real decision; the import is the trivial part.
