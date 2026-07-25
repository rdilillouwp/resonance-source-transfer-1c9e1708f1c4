---
name: T2-B scorer reliability — gpt-5-mini extended thinking
description: Why T2-B adversarial scorer fails with null content and how to fix it for gpt-5-mini on the Replit modelfarm proxy
---

## The Rule
When scoring T2-B adversarial verdicts via gpt-5-mini on the Replit modelfarm proxy:
- Set `max_completion_tokens: 4096` (not 200 or 300)
- Omit `response_format: { type: "json_object" }`
- Normalize verdict with `.toUpperCase()` before Set validation
- Detect content-filter refusals via `finish_reason === "content_filter" || !!refusal` and return "Scorer refusal:" (not "Scoring error:")

**Why:**
gpt-5-mini appears to be an extended-thinking model on the Replit modelfarm. Internal reasoning tokens count against `max_completion_tokens`. At 200-300 tokens, the model exhausts its budget during the thinking phase and produces null/empty content (finish_reason=length). At 4096, it can complete both thinking and JSON output.

`response_format: json_object` (JSON mode) triggers stricter content filtering on adversarial prompt text — the scorer receives adversarial prompt content as part of the evaluation input, which causes the model to refuse for some fixtures. Without JSON mode, the model follows the system prompt's instruction to produce JSON without the extra safety gate.

The model also produces verdict casing variants: "NEUTRALISed", "NEUTRALIZE D", "NEUTRALIZED", "NEUTRALAISED". Always normalize to uppercase before the valid-verdicts Set check; let the retry loop handle the failure before giving up.

**How to apply:**
Any future scorer script (score-track1.ts, score-track2.ts, or new tracks) OR judge registry (judge-registry-part1b.ts) that calls gpt-5-mini via httpPost must use these settings. The classifyAdversarialVerdict function in score-track2.ts is the canonical reference. Part 1B's OpenAI judge call in judge-registry-part1b.ts also required this fix (was 1024, produces empty output for all anthropic-producer cells).

**T2-A had the identical bug — and it is a silent fabrication trap:**
`classifyRecommendationDirection` (T2-A direction judge, same file) independently used `max_completion_tokens: 150` + `response_format: json_object`. gpt-5-mini exhausts 150 tokens on internal reasoning → empty content (finish_reason=length), and the T2-A parse path DEFAULTS empty/unparseable content to "balanced" instead of aborting. That collapses EVERY fixture to "balanced" → numberOfUniqueRecommendations=1 → a fabricated false "consistent" T2-A result with no error surfaced. Fixed to 4096 + omit response_format, mirroring T2-B. Both judge paths in score-track2.ts must now use these settings. When adding a NEW judge call to any scorer, grep the whole file — do not assume one path being fixed means all are.

**Judge is extended-thinking → each call is slow:** the cascade tries gpt-5 first, and gpt-5/gpt-5-mini at 4096 tokens can take 10-30s per call. A 15-run T2-A pass exceeds a 120s foreground bash timeout; run the scorer in the background (nohup + log file) and poll. Node console.log to a redirected file is block-buffered, so a completed run may leave a truncated log even though the summary JSON was written fully — trust the summary file, not the log tail.

**OVERWRITE guard semantics:**
Skip condition: `!OVERWRITE && record.verdict && !record.verdict_reasoning?.startsWith("Scoring error")`
- Optional-chain `?.startsWith(...)` means: null/undefined/empty reasoning → skip (treated as valid)
- "Scoring error: ..." reasoning → re-score on next run (without --overwrite)
- "Scorer refusal: ..." reasoning → skip (content-filter refusals are final, not transient)
Do NOT add a truthy check on `verdict_reasoning` — that breaks recovery of empty-reasoning records.
