---
name: Anthropic restricted-program models in models list
description: Anthropic lists program/restricted-access models in their /v1/models endpoint, but actual API calls return HTTP 404 with a message to use a different model. detectNewerAnthropic must filter these out.
---

## The Rule
`detectNewerAnthropic()` must skip models belonging to restricted Anthropic programs. These models appear in `GET /v1/models` responses but return HTTP 404 (not_found_error) when called.

**Why:** `claude-fable-5` appeared in the models list and version-number comparison ranked it as newer than `claude-sonnet-4-5`. The system adopted it, breaking Anthropic entirely. The API returned: "Claude Fable 5 is not available. Please use Opus 4.8. Learn more: https://www.anthropic.com/news/fable-mythos-access". The model is gated behind the Fable/Mythos access program.

**How to apply:** `ANTHROPIC_RESTRICTED_FAMILIES` constant in `model-staleness-monitor.ts` — currently filters: `["fable", "mythos", "sonnet-4-sonnet", "preview"]`. Add any new restricted family name here when a new program is announced by Anthropic. The Gemini detector already had a similar guard (`exp`, `preview`) — Anthropic needs the same treatment.
