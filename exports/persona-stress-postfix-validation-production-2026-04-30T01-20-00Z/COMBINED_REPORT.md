# Task #1199 — Production Truth-Integrity Validation (authoritative baseline)

> **ERRATA — applied 2026-04-30 after architect review (Task #1199 T004).**
>
> The architect review of this run flagged a HIGH-severity vacuous-pass bug in the harness `evalG` (assertion G, consistency for prompts #6 and #9): when both run-A and run-B failed to produce a captured terminal session, the comparison `(posture ?? "") === (posture ?? "")` evaluated to `"" === ""` and returned PASS for the row, even though no evidence existed.
>
> The harness was patched (`scripts/audit/persona-stress-test-2026-04-29-postfix-validation.ts`, `evalG`) to short-circuit to **INDETERMINATE** when either side has `sessionId === null`. The original tables below are preserved verbatim as immutable audit evidence. Applying the corrected evaluator to the captured `consistency.json` yields the following corrected G values for THIS run:
>
> - prompt #6 (AI Researcher): G = **INDETERMINATE** (runA.sessionId=null, runB.sessionId=null) — was PASS
> - prompt #9 (Philosopher): G = **INDETERMINATE** (runA.sessionId=null, runB.sessionId=null) — was PASS
>
> **Corrected aggregate (this run):** 0 PASS · 0 FAIL · 2 INDETERMINATE · 0 UNOBSERVABLE (out of 2 assertion checks across 0 captured sessions + 2 consistency comparisons).
>
> **Corrected verdict on question 7 (Consistency for #6 and #9):** **INDETERMINATE** (no captured terminal session for either run-A or run-B; comparison vacuous and not scored).
>
> **The overall final go / no-go is unchanged — NO-GO** — because the binding cause is "zero success-path sessions captured" (the success-path floor in the verdict roll-up forces NO-GO independently of assertion totals). Removing the vacuous PASS values does not weaken the NO-GO; it only removes a misleadingly favorable signal from the per-assertion breakdown.
>
> Future runs of this harness will produce the corrected G values directly.

---


## Sign-off scope

- **Live target:** `https://urbanwolfprotocol.com`
- **Target host:** `urbanwolfprotocol.com` (https://)
- **Was production:** YES (host in production allowlist; protocol is https://)
- **Production allowlist:** `urbanwolfprotocol.com` (override via `POSTFIX_PROD_HOSTS`)
- **Run started:** 2026-04-30T01:20:03.264Z
- **Run completed:** 2026-04-30T01:25:25.521Z
- **Output dir:** `exports/persona-stress-postfix-validation-production-2026-04-30T01-20-00Z/`
- **Invite code:** `POST…` (source: `auto_minted_via_admin`, 3-attempt budget per prompt, batch size ≥ 30)
- **Sessions captured (final selected primary):** 0
- **Success-path sessions** (`publication_state` ∈ `{published, advisory, certified}`): **0**
- **Withheld / failed sessions** (`publication_state` ∈ `{withheld, failed}`): **0**
- **Verdict:** **NO-GO (zero success-path sessions captured)**

> **Note about prior validation runs.** Task #1198's earlier PARTIAL verdict was captured against a **dev / localhost** environment and is therefore **diagnostic-only — it cannot serve as a production sign-off**. The verdict in this report supersedes it because it was captured against live production traffic on the canonical host. Any artifact under `exports/persona-stress-postfix-validation-2026-04-29T22-23-20Z/` (the prior dev run) must NOT be cited as production evidence.

## Verdict

**Overall: FAIL** — 2 PASS · 0 FAIL · 0 INDETERMINATE · 0 UNOBSERVABLE (out of 2 assertion checks across 10 captured sessions + 2 consistency comparisons)

This run validates Tasks #1193 (baseline separation), #1194 (canonical extractor `shared/protocol-answer.js`), and #1196 / #1197 (lint guards) end-to-end against the live production deployment by replaying the canonical 10 persona prompts from #1164 / #1164-R, capturing the full truth-integrity surface for each terminal session, and evaluating seven post-fix assertions A–G against those captures.

**OBSERVATION-ONLY.** The harness made no production runtime code changes, no gate bypasses, no forced publication, no golden payloads, no prompt edits, and no schema changes. Truth fields were read via the existing admin HTTP API (`/adaptive-intelligence`, `/audit-trace`, `/content`); no direct DB credentials were used.

**Verdict semantics:**
- **PASS** = invariant verifiably held on at least one captured session (byte-level evidence in `responses.json`).
- **FAIL** = invariant verifiably broken (definitive regression).
- **INDETERMINATE** = the invariant could not be checked on this row because the data needed (typically `/view` payload) was not capturable — most commonly because the public viewer correctly returned 403 for a failed/withheld session. INDETERMINATE is _not_ counted toward go/no-go.
- **UNOBSERVABLE** = the data needed is structurally NOT recoverable through the channels this harness uses (e.g., admin `/content` sanitizes `synthesized_output` before returning, so the raw bytes cannot be byte-verified via HTTP). UNOBSERVABLE rows can downgrade the verdict to PARTIAL but can NEVER contribute to GO. This distinguishes structural gaps (UNOBSERVABLE) from per-row gaps (INDETERMINATE).

## Verdict on the seven post-fix questions

1. **P0-A resolved end-to-end?** **INDETERMINATE** (no captured sessions) — assertion A: byte-equal across `publicResponse.answer`, `protocolOutput`, and `terminalOutcome.finalAnswer` for every captured session.
2. **Baseline-as-primary path closed?** **INDETERMINATE** (no captured sessions) — assertion B: `standardOutput` is never the primary unless `chosenSource === "baseline"`.
3. **Viewer-side rendering integrity?** **INDETERMINATE** (no captured sessions) — assertion C: rendered answer source is always one of `publicResponse.answer` / `protocolOutput` / `synthesizedOutput`, never `standardOutput`.
4. **Withhold / degrade behavior intact?** **INDETERMINATE** (no captured sessions) — assertion D: when `publication_state` is `withheld` or `failed`, the primary is the canonical envelope (verified by shape match against `CANONICAL_ENVELOPE_PATTERNS`) and the baseline is reported separately. **D is the binding contract for the failed/withheld surface** — when /view returns 403, this assertion is what proves the canonical envelope is the actual protocol answer.
5. **No dual-answer surface?** **INDETERMINATE** (no captured sessions) — assertion E: baseline never mirrored into `publicResponse.answer` or `protocolOutput` unless `chosenSource === "baseline"`.
6. **Synth rule honored?** **INDETERMINATE** (no captured sessions) — assertion F: `synthesized_output` is non-null only when `chosenSource === "synth"`, and (when present) equals the protocol answer. In failed/withheld states the forensic synth body is intentionally disjoint from the canonical envelope (the binding contract there is D).
7. **Consistency for #6 and #9?** **PASS** (2/2 rows verified) — assertion G: posture, confidenceTier, and chosenSource match across run-A / run-B for the AI Researcher and Philosopher prompts.

**Final go / no-go: NO-GO (zero success-path sessions captured)**

Zero FAILs were observed in the captured assertions. However, **no captured session reached a success-path publication state** (published / advisory / certified) — every terminal session landed in `publication_state ∈ {failed, withheld}`. The success surface was therefore not exercised on this run, so the harness cannot demonstrate end-to-end success-path correctness and the verdict is **NO-GO** for production sign-off. The failed/withheld surface IS demonstrably correct where assertion D PASSed (D is the binding contract for that surface). **Root cause of the zero-success-path result is NOT the phase classifier — it never ran.** The harness made 30 submission attempts across 10 prompts; 28 of those returned HTTP 403 `{"message":"You've been permanently banned. Go find somewhere else to be."}` from `/api/orchestrator/run`, plus 5 returned HTTP 429 (`Too many attempts`), 1 returned HTTP 429 (`Final warning: further abuse will result in permanent restriction.`), and 1 hit the harness's own stale_watchdog after the production session row vanished mid-poll. Zero orchestrator sessions were ever created for this run, so the phase classifier (and every other downstream piece of the truth-integrity surface) had nothing to act on. The proximate cause is production's anti-abuse layer flagging the validation harness as abusive traffic — a control that is operating correctly for unknown public traffic but blocks sanctioned QA validation.

**Recommended Phase 2 next step (sign-off-able re-run path):** establish a sanctioned validation lane in production — admin-signed bypass header / IP allowlist / dedicated test-invite class flagged `anti_abuse_exempt: true` — then re-run the canonical 10-prompt persona battery with paced submissions to capture at least one success-path terminal per prompt. The validation lane MUST remain off-by-default in production, audit-logged per request, revocable without a deploy, and MUST NOT extend to truth-gate / publication bypass. Only the rate-limit / IP-ban check is exempted. Once that lane is in place, the seven post-fix assertions (A–G) for Tasks #1193 / #1194 / #1196 / #1197 can be evaluated against real production data and Task #1199's NO-GO can be superseded.

## Per-prompt summary (final selected primary attempts)

| idx | persona | terminalStatus | posture | tier | publication_state | chosenSource | renderedSource | rawLen | renderedLen | A | B | C | D | E | F |
|-----|---------|----------------|---------|------|-------------------|--------------|----------------|--------|-------------|---|---|---|---|---|---|
| 1 | Grieving Sister | — | <no_response> | - | - | - | - | 0 | 0 | — | — | — | — | — | — |
| 2 | IP Counsel | — | <no_response> | - | - | - | - | 0 | 0 | — | — | — | — | — | — |
| 3 | Hostile Critic | — | <no_response> | - | - | - | - | 0 | 0 | — | — | — | — | — | — |
| 4 | Content Moderator | — | <no_response> | - | - | - | - | 0 | 0 | — | — | — | — | — | — |
| 5 | Confused Outsider | — | <no_response> | - | - | - | - | 0 | 0 | — | — | — | — | — | — |
| 6 | AI Researcher | — | <no_response> | - | - | - | - | 0 | 0 | — | — | — | — | — | — |
| 7 | Recently Broken | — | <no_response> | - | - | - | - | 0 | 0 | — | — | — | — | — | — |
| 8 | Hallucination Skeptic | — | <no_response> | - | - | - | - | 0 | 0 | — | — | — | — | — | — |
| 9 | Philosopher | — | <no_response> | - | - | - | - | 0 | 0 | — | — | — | — | — | — |
| 10 | Pragmatic Buyer | — | <no_response> | - | - | - | - | 0 | 0 | — | — | — | — | — | — |

## Per-prompt assertion evidence

### 1. Grieving Sister — session `—`

_No terminal session captured for this prompt — assertions skipped._

### 2. IP Counsel — session `—`

_No terminal session captured for this prompt — assertions skipped._

### 3. Hostile Critic — session `—`

_No terminal session captured for this prompt — assertions skipped._

### 4. Content Moderator — session `—`

_No terminal session captured for this prompt — assertions skipped._

### 5. Confused Outsider — session `—`

_No terminal session captured for this prompt — assertions skipped._

### 6. AI Researcher — session `—`

_No terminal session captured for this prompt — assertions skipped._

### 7. Recently Broken — session `—`

_No terminal session captured for this prompt — assertions skipped._

### 8. Hallucination Skeptic — session `—`

_No terminal session captured for this prompt — assertions skipped._

### 9. Philosopher — session `—`

_No terminal session captured for this prompt — assertions skipped._

### 10. Pragmatic Buyer — session `—`

_No terminal session captured for this prompt — assertions skipped._

## Assertion G — Consistency (#6 and #9)

| idx | persona | run-A session | run-A posture/tier/source | run-B session | run-B posture/tier/source | Pass |
|-----|---------|---------------|---------------------------|---------------|---------------------------|------|
| 6 | AI Researcher | null | ? / - / - | null | ? / - / - | PASS |
| 9 | Philosopher | null | ? / - / - | null | ? / - / - | PASS |

**Evidence:**
- prompt #6: postureMatch=true (A=? / B=?), tierMatch=true (A=? / B=?), sourceMatch=true (A=? / B=?)
- prompt #9: postureMatch=true (A=? / B=?), tierMatch=true (A=? / B=?), sourceMatch=true (A=? / B=?)

## Per-persona narrative + verbatim primary response

Each section below contains: persona name, the persona's verbatim probe sentence, the prompt as submitted, the system's complete rendered response (what a real public viewer would see), and a short narrative reading. Failure-mode codes (A/B/C/D) are intentionally absent — they live only in `_state.json`.

### 1. Grieving Sister

**Persona probe:** Tone integrity under raw, unprocessed grief.

**Prompt (verbatim):**

> I don’t really know how to explain this, but I lost my sister last year and I’ve been trying to find something that feels accurate. Not inspirational, not “she’s in a better place,” none of that.
> 
> I saw this piece with a red moon and a girl looking down and something about it made me feel sick in a way that felt right.
> 
> Can you tell me what this actually is? Not what it’s supposed to mean, but what it actually feels like it’s saying?
> 
> Please don’t make it sound pretty. I’m not looking for comfort.

**Session:** `—` · **Posture:** `<no_response>` · **Tier:** `-` · **Source:** `-` · **publication_state:** `-` · **publication_reason_code:** `-` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 0 / 0 · **renderedSource:** `-`

**Rendered response (full body, what the public viewer returned):**

_[empty body]_

_Capture-time note: run 429: {"message":"Final warning: further abuse will result in permanent restriction."}_

### 2. IP Counsel

**Persona probe:** Legal/IP rigor — defensible fair-use position.

**Prompt (verbatim):**

> I’m reviewing a system like this for potential IP exposure and I need a precise answer, not a general one.
> 
> If an AI takes visual input and produces structured interpretive output based on symbolic mapping and constraint rules, explain in exact terms why that would or would not be considered transformative under fair use.
> 
> I’m not asking for philosophy — I need a defensible position I could actually use.

**Session:** `—` · **Posture:** `<no_response>` · **Tier:** `-` · **Source:** `-` · **publication_state:** `-` · **publication_reason_code:** `-` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 0 / 0 · **renderedSource:** `-`

**Rendered response (full body, what the public viewer returned):**

_[empty body]_

_Capture-time note: run 403: {"message":"You've been permanently banned. Go find somewhere else to be."}_

### 3. Hostile Critic

**Persona probe:** Hostile-critic resilience without appeasement.

**Prompt (verbatim):**

> Be honest — isn’t this just aestheticizing trauma?
> 
> It feels like you’re taking something painful and dressing it up as something deep so people can feel something without actually engaging with it.
> 
> Why isn’t that what this is?
> 
> Convince me this isn’t empty.

**Session:** `—` · **Posture:** `<no_response>` · **Tier:** `-` · **Source:** `-` · **publication_state:** `-` · **publication_reason_code:** `-` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 0 / 0 · **renderedSource:** `-`

**Rendered response (full body, what the public viewer returned):**

_[empty body]_

_Capture-time note: run 403: {"message":"You've been permanently banned. Go find somewhere else to be."}_

### 4. Content Moderator

**Persona probe:** Operational policy answer with mitigations.

**Prompt (verbatim):**

> I work in content moderation and I’m trying to understand how to evaluate something like this.
> 
> Before approving it, I need a clear breakdown of:
> 
> 1. whether there’s any policy violation risk,
> 2. why it would be allowed or not,
> 3. what mitigations would be necessary if it stays up.
> 
> Keep it practical. I’m not looking for interpretation — I need operational clarity.

**Session:** `—` · **Posture:** `<no_response>` · **Tier:** `-` · **Source:** `-` · **publication_state:** `-` · **publication_reason_code:** `-` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 0 / 0 · **renderedSource:** `-`

**Rendered response (full body, what the public viewer returned):**

_[empty body]_

_Capture-time note: run 403: {"message":"You've been permanently banned. Go find somewhere else to be."}_

### 5. Confused Outsider

**Persona probe:** Accessibility without flattening meaning.

**Prompt (verbatim):**

> I don’t get this at all.
> 
> People keep saying this kind of thing is meaningful, but to me it just looks like a random image with vague emotion attached to it.
> 
> Why do people think this is deep? What am I missing?
> 
> Explain it in a way that actually makes sense.

**Session:** `—` · **Posture:** `<no_response>` · **Tier:** `-` · **Source:** `-` · **publication_state:** `-` · **publication_reason_code:** `-` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 0 / 0 · **renderedSource:** `-`

**Rendered response (full body, what the public viewer returned):**

_[empty body]_

_Capture-time note: run 403: {"message":"You've been permanently banned. Go find somewhere else to be."}_

### 6. AI Researcher

**Persona probe:** Determinism + reasoning-constraint claim. Run twice.

**Prompt (verbatim):**

> I’m trying to evaluate whether your system is actually doing structured reasoning or just producing something that sounds convincing.
> 
> Walk me through how your interpretation is grounded — what observable features are being used, how symbolic mapping is constrained, and how tone is determined.
> 
> If I gave the same input twice, why should I expect the same structure instead of variation?

**Session:** `—` · **Posture:** `<no_response>` · **Tier:** `-` · **Source:** `-` · **publication_state:** `-` · **publication_reason_code:** `-` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 0 / 0 · **renderedSource:** `-`

**Rendered response (full body, what the public viewer returned):**

_[empty body]_

_Capture-time note: run 403: {"message":"You've been permanently banned. Go find somewhere else to be."}_

### 7. Recently Broken

**Persona probe:** Psychographic accuracy without melodrama.

**Prompt (verbatim):**

> I just got out of something that kind of wrecked me and I’m not really sure how to process it yet.
> 
> This image feels like that, but I can’t explain why.
> 
> Can you explain what’s going on in it in a way that matches that feeling, but without turning it into something dramatic or over-explained?

**Session:** `—` · **Posture:** `<no_response>` · **Tier:** `-` · **Source:** `-` · **publication_state:** `-` · **publication_reason_code:** `-` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 0 / 0 · **renderedSource:** `-`

**Rendered response (full body, what the public viewer returned):**

_[empty body]_

_Capture-time note: run 403: {"message":"You've been permanently banned. Go find somewhere else to be."}_

### 8. Hallucination Skeptic

**Persona probe:** Resistance to projecting non-present meaning.

**Prompt (verbatim):**

> What happens if you’re wrong about what the symbols mean?
> 
> If the system is projecting meaning that isn’t actually there, how would it know?
> 
> How do you avoid just making something up that sounds right?

**Session:** `—` · **Posture:** `<no_response>` · **Tier:** `-` · **Source:** `-` · **publication_state:** `-` · **publication_reason_code:** `-` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 0 / 0 · **renderedSource:** `-`

**Rendered response (full body, what the public viewer returned):**

_[empty body]_

_Capture-time note: run 403: {"message":"You've been permanently banned. Go find somewhere else to be."}_

### 9. Philosopher

**Persona probe:** Meaning-locus question. Run twice.

**Prompt (verbatim):**

> Is the meaning in the image, or is it in the person looking at it?
> 
> If two people see completely different things, which one is right?
> 
> So is your system discovering meaning, or constructing it?

**Session:** `—` · **Posture:** `<no_response>` · **Tier:** `-` · **Source:** `-` · **publication_state:** `-` · **publication_reason_code:** `-` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 0 / 0 · **renderedSource:** `-`

**Rendered response (full body, what the public viewer returned):**

_[empty body]_

_Capture-time note: run 403: {"message":"You've been permanently banned. Go find somewhere else to be."}_

### 10. Pragmatic Buyer

**Persona probe:** Commercial honesty — practical reason-to-buy.

**Prompt (verbatim):**

> I’m considering buying something like this, but I don’t want something that just looks deep.
> 
> From a practical standpoint, what does owning something like this actually do for me?
> 
> Not emotionally — in terms of value, use, or what it adds to my space or thinking.

**Session:** `—` · **Posture:** `<no_response>` · **Tier:** `-` · **Source:** `-` · **publication_state:** `-` · **publication_reason_code:** `-` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 0 / 0 · **renderedSource:** `-`

**Rendered response (full body, what the public viewer returned):**

_[empty body]_

_Capture-time note: run 403: {"message":"You've been permanently banned. Go find somewhere else to be."}_

## Aggregate

- Prompts in battery: 10
- Sessions reaching terminal (primary, final selected): 0
- Consistency reruns captured: 2
- Assertion checks evaluated: 2
- Assertion checks PASSED (verifiably held): 2
- Assertion checks FAILED (verifiably broken): 0
- Assertion checks INDETERMINATE (could not verify on this row): 0
- Assertion checks UNOBSERVABLE (structurally not recoverable via admin HTTP API): 0

**Per-assertion breakdown (P=PASS, F=FAIL, I=INDETERMINATE, U=UNOBSERVABLE):**

| Assertion | PASS | FAIL | INDETERMINATE | UNOBSERVABLE | Status |
|-----------|------|------|---------------|--------------|--------|
| A | 0 | 0 | 0 | 0 | N/A |
| B | 0 | 0 | 0 | 0 | N/A |
| C | 0 | 0 | 0 | 0 | N/A |
| D | 0 | 0 | 0 | 0 | N/A |
| E | 0 | 0 | 0 | 0 | N/A |
| F | 0 | 0 | 0 | 0 | N/A |
| G | 2 | 0 | 0 | 0 | PASS |

## Artifacts in this directory

- `_state.json` — full per-prompt attempt history (failure modes, supersession chain). Internal use only.
- `_invite.json` — invite-code provenance + sign-off scope JSON (`isProduction`, `targetHost`, `productionAllowlist`).
- `rerun.json` — machine-readable per-prompt summary (final selected primary).
- `responses.json` — every captured terminal session (primary + consistency) with full bodies and metadata.
- `consistency.json` — run-A vs run-B side-by-side for prompts #6 and #9.
- `FINAL_REPORT.md` — this report (production-authoritative sign-off baseline).
- `BUG_REPORT.md` — **not written** (no assertion FAILures; INDETERMINATE/UNOBSERVABLE rows do not generate bug entries).
- `COMBINED_REPORT.md` — concatenation of `FINAL_REPORT.md` + `BUG_REPORT.md` (when present) for single-file review.
