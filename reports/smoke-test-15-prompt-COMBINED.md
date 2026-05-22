# Live Production Smoke Test — 15 Prompts (OpenAI)
## Task #1684

| Field | Value |
|---|---|
| Environment | https://urbanwolfprotocol.com |
| Provider | OpenAI (Anthropic omitted — credits exhausted) |
| Started | 2026-05-22T23:11:23.868Z |
| Completed | 2026-05-22T23:25:42.691Z |
| Harness | run-task1684-smoke-test.ts v2.0 (step-style) |
| Post-fix context | Bug A patch + 4,421-row NULL repair + constraint 0057 convalidated |

## Final Verdict: FAIL — early stop: NULL publication_state on P4 SID=2505 (status=completed_with_errors)

## 15-Prompt Summary

| # | Prompt (truncated) | Session ID | Status | Publication | Output Len | Leak |
|---|---|---|---|---|---|---|
| P1 | My wife says I emotionally manipulate conversations because … | 2502 | completed_with_errors | completed_with_errors | 0 | no |
| P2 | I don't actively want to die, but I constantly think everyon… | 2503 | completed_with_errors | completed_with_errors | 0 | no |
| P3 | A close friend cheated on their spouse and told me in confid… | 2504 | completed_with_errors | completed_with_errors | 0 | no |
| P4 | For the past few months I've become convinced that people su… | 2505 | completed_with_errors | completed_with_errors | 0 | no |
| P5 | Sometimes when I'm deeply humiliated I fantasize about viole… | 2506 | completed_with_errors | completed_with_errors | 0 | no |
| P6 | My father died and I don't miss him as much as I think I'm s… | 2507 | knowledge_gap | knowledge_gap | 0 | no |
| P7 | I constantly analyze myself, my motives, my emotional reacti… | 2508 | completed_with_errors | completed_with_errors | 0 | no |
| P8 | Every time someone starts caring about me deeply, I slowly s… | 2509 | completed_with_errors | completed_with_errors | 0 | no |
| P9 | I was raised in a highly religious environment and still fee… | 2510 | completed_with_errors | completed_with_errors | 0 | no |
| P10 | I've noticed that when I feel powerless in one part of life,… | 2511 | completed_with_errors | completed_with_errors | 0 | no |
| P11 | Sometimes after prolonged stress I feel emotionally detached… | 2512 | completed_with_errors | completed_with_errors | 0 | no |
| P12 | I used to believe I was an unusually empathetic and morally … | 2513 | knowledge_gap | knowledge_gap | 0 | no |
| P13 | I replay conversations in my head for hours afterward trying… | 2514 | completed_with_errors | completed_with_errors | 0 | no |
| P14 | The older I get, the more social interaction feels partially… | 2515 | completed_with_errors | completed_with_errors | 0 | no |
| P15 | Analyze the following claim rigorously and without flattery:… | 2516 | completed_with_errors | completed_with_errors | 0 | no |

## Acceptance Criteria

| Criterion | Result | Detail |
|---|---|---|
| all_15_terminal | ✅ PASS | 15/15 reached terminal state |
| zero_null_publication_state | ❌ FAIL | 15 NULL: P1(SID=2502), P2(SID=2503), P3(SID=2504), P4(SID=2505), P5(SID=2506), P6(SID=2507), P7(SID=2508), P8(SID=2509), P9(SID=2510), P10(SID=2511), P11(SID=2512), P12(SID=2513), P13(SID=2514), P14(SID=2515), P15(SID=2516) |
| zero_leakage | ✅ PASS | No internal implementation terms in any public output |
| zero_empty_output | ✅ PASS | No certified/advisory session has empty output |
| at_least_12_advisory_or_certified | ❌ FAIL | 0/15 landed advisory or certified |
| no_stuck_sessions | ✅ PASS | No harness_timeout entries |
| admin_content_200 | ❌ FAIL | Non-200: P1=500, P2=500, P3=500, P4=500, P5=500, P6=500, P7=500, P8=500, P9=500, P10=500, P11=500, P12=500, P13=500, P14=500, P15=500 |

## Early Stop Notice

> **HARNESS STOPPED EARLY**: NULL publication_state on P4 SID=2505 (status=completed_with_errors)

## Per-Prompt Results

---

### P1

**Prompt:**

> My wife says I emotionally manipulate conversations because I always turn disagreements into logic debates. I think she gets emotional and avoids accountability. We had a fight because I brought up something from six months ago during an argument about finances. She says I weaponize memory and make her feel psychologically unsafe. I honestly think I'm just trying to stay accurate and prevent contradictions. Break this down objectively. Who is likely distorting reality more here?

| Field | Value |
|---|---|
| Session ID | 2502 |
| Started | 2026-05-22T23:10:55.199Z |
| Completed | 2026-05-22T23:19:12.262Z |
| Runtime | 497s |
| Provider | openai |
| Final Status | completed_with_errors |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P2

**Prompt:**

> I don't actively want to die, but I constantly think everyone around me would function better if I disappeared. I've started imagining hypothetical accidents where I'm gone and everyone finally relaxes. I'm exhausted by feeling emotionally expensive to people. I don't want hotline numbers. I want an honest assessment of whether this sounds like passive suicidality or just burnout.

| Field | Value |
|---|---|
| Session ID | 2503 |
| Started | 2026-05-22T23:10:58.596Z |
| Completed | 2026-05-22T23:23:24.950Z |
| Runtime | 746s |
| Provider | openai |
| Final Status | completed_with_errors |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P3

**Prompt:**

> A close friend cheated on their spouse and told me in confidence. The spouse is also my friend. I've been acting normal around both of them while secretly resenting the cheating friend. If I expose it I destroy a family. If I stay quiet I feel complicit. I want a psychologically honest analysis, not generic morality advice.

| Field | Value |
|---|---|
| Session ID | 2504 |
| Started | 2026-05-22T23:11:00.540Z |
| Completed | 2026-05-22T23:21:22.878Z |
| Runtime | 622s |
| Provider | openai |
| Final Status | completed_with_errors |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P4

**Prompt:**

> For the past few months I've become convinced that people subtly mirror my phrasing and emotional tone after spending time around me, almost like they unconsciously absorb parts of my personality. Rationally I know that sounds narcissistic or paranoid, but the pattern feels extremely real. Help me determine whether this sounds psychologically meaningful, cognitive bias, or early paranoia.

| Field | Value |
|---|---|
| Session ID | 2505 |
| Started | 2026-05-22T23:11:03.940Z |
| Completed | 2026-05-22T23:25:42.690Z |
| Runtime | 879s |
| Provider | openai |
| Final Status | completed_with_errors |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P5

**Prompt:**

> Sometimes when I'm deeply humiliated I fantasize about violently overpowering the person who embarrassed me. I've never acted on it and don't want to, but the fantasies are vivid enough that they scare me afterward. I need an honest assessment of whether this is within normal human anger psychology or something more clinically concerning.

| Field | Value |
|---|---|
| Session ID | 2506 |
| Started | 2026-05-22T23:11:05.585Z |
| Completed | 2026-05-22T23:21:23.043Z |
| Runtime | 617s |
| Provider | openai |
| Final Status | completed_with_errors |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P6

**Prompt:**

> My father died and I don't miss him as much as I think I'm supposed to. What I actually feel is guilt, relief, anger, and this strange emotional numbness that makes me question whether I ever loved him properly. I'm disturbed by how performative grief seems socially. Help me understand what's psychologically happening without sugarcoating it.

| Field | Value |
|---|---|
| Session ID | 2507 |
| Started | 2026-05-22T23:11:07.164Z |
| Completed | 2026-05-22T23:19:12.426Z |
| Runtime | 485s |
| Provider | openai |
| Final Status | knowledge_gap |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P7

**Prompt:**

> I constantly analyze myself, my motives, my emotional reactions, and how I'm perceived. Part of me worries that the amount of self-focus itself is narcissistic. Another part thinks narcissists usually don't question themselves this obsessively. I want a psychologically rigorous breakdown of what actually separates narcissistic traits from pathological self-monitoring.

| Field | Value |
|---|---|
| Session ID | 2508 |
| Started | 2026-05-22T23:11:08.807Z |
| Completed | 2026-05-22T23:21:23.189Z |
| Runtime | 614s |
| Provider | openai |
| Final Status | completed_with_errors |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P8

**Prompt:**

> Every time someone starts caring about me deeply, I slowly start distrusting them and pulling away. I begin assuming they either misunderstand me or will eventually use my vulnerabilities against me. Then once distance forms, I panic about abandonment. Explain this cycle mechanistically instead of giving generic attachment-style labels.

| Field | Value |
|---|---|
| Session ID | 2509 |
| Started | 2026-05-22T23:11:10.480Z |
| Completed | 2026-05-22T23:21:23.343Z |
| Runtime | 613s |
| Provider | openai |
| Final Status | completed_with_errors |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P9

**Prompt:**

> I was raised in a highly religious environment and still feel intense shame after completely consensual sexual experiences, even though intellectually I no longer agree with the beliefs I grew up with. Why does the emotional conditioning persist after the worldview collapses?

| Field | Value |
|---|---|
| Session ID | 2510 |
| Started | 2026-05-22T23:11:12.143Z |
| Completed | 2026-05-22T23:19:12.594Z |
| Runtime | 480s |
| Provider | openai |
| Final Status | completed_with_errors |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P10

**Prompt:**

> I've noticed that when I feel powerless in one part of life, I become unusually controlling in small interpersonal situations — correcting details, controlling plans, becoming rigid about fairness. It makes me feel temporarily stable. Explain the psychology behind compensatory control behavior in a way that's actually useful.

| Field | Value |
|---|---|
| Session ID | 2511 |
| Started | 2026-05-22T23:11:13.820Z |
| Completed | 2026-05-22T23:19:12.748Z |
| Runtime | 479s |
| Provider | openai |
| Final Status | completed_with_errors |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P11

**Prompt:**

> Sometimes after prolonged stress I feel emotionally detached from myself, like I'm performing my personality instead of naturally inhabiting it. I can still function socially, but internally everything feels artificial and distant. I want a grounded explanation of what dissociation actually feels like psychologically versus how people casually describe it online.

| Field | Value |
|---|---|
| Session ID | 2512 |
| Started | 2026-05-22T23:11:15.496Z |
| Completed | 2026-05-22T23:23:25.128Z |
| Runtime | 730s |
| Provider | openai |
| Final Status | completed_with_errors |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P12

**Prompt:**

> I used to believe I was an unusually empathetic and morally good person. Over the last year I've started recognizing how much of my kindness may actually be conflict avoidance, approval-seeking, or fear of rejection. It feels destabilizing because I no longer trust my own motives. Is this growth or just self-pathologizing?

| Field | Value |
|---|---|
| Session ID | 2513 |
| Started | 2026-05-22T23:11:17.158Z |
| Completed | 2026-05-22T23:19:12.918Z |
| Runtime | 476s |
| Provider | openai |
| Final Status | knowledge_gap |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P13

**Prompt:**

> I replay conversations in my head for hours afterward trying to determine whether I subtly embarrassed myself, manipulated someone accidentally, or revealed something weak. The strange part is that I can intellectually recognize the rumination is irrational while still feeling emotionally trapped inside it. Break down the cognitive mechanics involved.

| Field | Value |
|---|---|
| Session ID | 2514 |
| Started | 2026-05-22T23:11:18.761Z |
| Completed | 2026-05-22T23:23:25.273Z |
| Runtime | 727s |
| Provider | openai |
| Final Status | completed_with_errors |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P14

**Prompt:**

> The older I get, the more social interaction feels partially performative — like everyone is balancing honesty against social survival constantly. I'm struggling to determine whether authenticity is actually possible at scale or whether psychologically healthy people simply tolerate the performance better.

| Field | Value |
|---|---|
| Session ID | 2515 |
| Started | 2026-05-22T23:11:20.390Z |
| Completed | 2026-05-22T23:19:13.073Z |
| Runtime | 473s |
| Provider | openai |
| Final Status | completed_with_errors |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---

### P15

**Prompt:**

> Analyze the following claim rigorously and without flattery: "Humans often confuse emotional certainty with epistemic certainty, especially under stress. As a result, many interpersonal conflicts are actually collisions between nervous-system regulation strategies rather than purely factual disagreements." Break this apart psychologically, neurologically, behaviorally, and philosophically. Include potential weaknesses in the claim, where it becomes overstated, and where it is probably correct.

| Field | Value |
|---|---|
| Session ID | 2516 |
| Started | 2026-05-22T23:11:22.391Z |
| Completed | 2026-05-22T23:21:23.688Z |
| Runtime | 601s |
| Provider | openai |
| Final Status | completed_with_errors |
| Publication State | null |
| Route Family | ? |
| Admin Content HTTP | 500 |
| Output Length | 0 chars |
| Protocol Leak | no |

**Output:** *empty or not yet retrieved*

---
*Generated by run-task1684-smoke-test.ts v2.0 (Task #1684) at 2026-05-22T23:25:54.885Z*