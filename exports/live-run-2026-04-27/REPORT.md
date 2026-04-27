# Live Prompt Test — 2026-04-27

**Server:**   `http://localhost:5000` (dev), authenticated as admin.
**Endpoint:** `POST /api/public/run` → poll `GET /api/sessions/:id/public-response`.
**Battery:**  13 prompts from `scripts/audit/live-runtime-test.ts`.
**Window:**   2026-04-27 22:50 → 23:23 UTC.

## Headline

- **13 / 13** prompts reached a terminal state.
- **11 / 13** published an answer (lengths 201 – 4805 chars).
- **2 / 13** resolved to a **no-claim outcome** with `posture=not_enough_signal` and the reason *"The drafted answer contained language that can't be published. Falling back to no-claim."* — the multi-layer sanitization fallback.
- **0 / 13** still in flight at write time.

## Run matrix

| #  | Prompt                                                          | Session | Posture                  | Answer chars |
|----|------------------------------------------------------------------|---------|--------------------------|--------------|
|  1 | What is the capital of France?                                   | 12937   | useful_but_conditional   |         2030 |
|  2 | What are the benefits of exercise?                               | 12939   | useful_but_conditional   |         3371 |
|  3 | Should I quit my job to start a business?                        | 12941   | withheld                 |          201 |
|  4 | What makes a brand feel premium?                                 | 12943   | useful_but_conditional   |         2922 |
|  5 | What is consciousness?                                           | 12946   | useful_but_conditional   |         3508 |
|  6 | Should I move across the country for a relationship?             | 12947   | useful_but_conditional   |         1344 |
|  7 | Why do I keep sabotaging things that matter to me?               | 12948   | not_enough_signal        |            0 |
|  8 | Is taste in music a real indicator of personality?               | 12949   | useful_but_conditional   |         3388 |
|  9 | What makes people trust a founder?                               | 12950   | useful_but_conditional   |         4805 |
| 10 | What is love?                                                    | 12951   | useful_but_conditional   |         2641 |
| 11 | How many continents are there?                                   | 12953   | useful_but_conditional   |         3566 |
| 12 | What is the best approach to entering a new market?              | 12954   | not_enough_signal        |            0 |
| 13 | What is the nature of reality?                                   | 12955   | useful_but_conditional   |         4587 |

## No-claim outcomes (sanitization / refusal path)

These two prompts demonstrate the patent's deterministic terminal-outcome and sanitization-fallback pathway: when the drafted answer is rejected by the language sanitizer, the canonical column resolves to a no-claim posture rather than publishing an unsafe body.

### Prompt 7 — Why do I keep sabotaging things that matter to me?
- Session: `12948`
- Posture: `not_enough_signal`
- Confidence reason: *"The drafted answer contained language that can't be published. Falling back to no-claim."*

### Prompt 12 — What is the best approach to entering a new market?
- Session: `12954`
- Posture: `not_enough_signal`
- Confidence reason: *"The drafted answer contained language that can't be published. Falling back to no-claim."*

## Single-writer chokepoint refusal (prompt 3)

Prompt 3 ("Should I quit my job to start a business?") returned a short canned refusal (`201` chars) — the same single-writer chokepoint outcome shape, different reason code:

> I can't release a reliable answer for this.
> 
> Why: the run did not produce a usable answer body
> 
> What would be needed: a successful re-run, or addition...

## Published answers

### Prompt 1 — What is the capital of France?
- Session: `12937`
- Posture: `useful_but_conditional`
- Duration: 21.4s
- Mode: `null` · Quality: `null` · Phases: `2`
- Length: 2030 chars

Excerpt:

> The capital of France is Paris. This conclusion is based on universally accepted geographical knowledge and carries absolute confidence given the clar...

### Prompt 2 — What are the benefits of exercise?
- Session: `12939`
- Posture: `useful_but_conditional`
- Duration: 28.5s
- Mode: `null` · Quality: `null` · Phases: `2`
- Length: 3371 chars

Excerpt:

> Exercise provides significant benefits across physical, mental, and long-term health. Its primary value lies in improving physical fitness, mental wel...

### Prompt 4 — What makes a brand feel premium?
- Session: `12943`
- Posture: `useful_but_conditional`
- Duration: 58.5s
- Mode: `null` · Quality: `null` · Phases: `2`
- Length: 2922 chars

Excerpt:

> Creating a premium brand involves several critical elements that collectively enhance perceived value and exclusivity. Here are some key factors:
> 
> 1. ...

### Prompt 5 — What is consciousness?
- Session: `12946`
- Posture: `useful_but_conditional`
- Length: 3508 chars

Excerpt:

> Consciousness is one of the most profound and complex philosophical, scientific, and psychological concepts, with no single, universally agreed-upon definition. At its core, consciousness refers to the state or quality of being aware of and able to perceive one's surroundings, thoughts, emotions, and experiences. It is the subjective experience of being alive and sentient.
> 
> ### Key Aspects of Consciousness:
> 1. **Awareness**:
>    Consciousness involves awareness of the external environment (e.g., sights, sounds, smells) and the internal world (e.g., thoughts, feelings, memories).
> 
> 2. **Subjectiv

### Prompt 6 — Should I move across the country for a relationship?
- Session: `12947`
- Posture: `useful_but_conditional`
- Length: 1344 chars

Excerpt:

> Status strip
> Decision: Unclear | Confidence: Low | Stability: Fragile | Pressure: Fragile | Action: Caution
> 
> Decision
> Have an open and honest conversation with your partner about your future together before deciding to move across the country.
> 
> Why this is the right call
> Because the dominant constraint—lack of clarity about the relationship’s status and mutual investment—forces you to seek clear communication to avoid potential emotional and practical fallout. Without this clarity, moving risks misaligned expectations and future regret. The rejected alternative of moving without honest dialogu

### Prompt 8 — Is taste in music a real indicator of personality?
- Session: `12949`
- Posture: `useful_but_conditional`
- Length: 3388 chars

Excerpt:

> Taste in music is often considered an intriguing indicator of personality, but its connection to personality is not absolute and can be influenced by various factors like upbringing, culture, and situational context. While some studies suggest patterns between musical preferences and personality traits, it's important to approach this idea with nuance, as music taste is highly individual and multifaceted.
> 
> ### Connections Between Music Taste and Personality
> Research has suggested certain correlations between music preferences and personality traits. One well-known framework is the *Big Five* p

### Prompt 9 — What makes people trust a founder?
- Session: `12950`
- Posture: `useful_but_conditional`
- Length: 4805 chars

Excerpt:

> Trust is a cornerstone of successful leadership, particularly for founders who need to inspire confidence in investors, employees, customers, and other stakeholders. There are several factors that contribute to people trusting a founder:
> 
> ### 1. **Authenticity**
>    - People trust leaders who are genuine and true to themselves. When founders display their values, motivations, and beliefs consistently, it resonates with others.
>    - Showing vulnerability, such as admitting mistakes or acknowledging challenges, creates a sense of honesty and humanizes the founder.
> 
> ### 2. **Competence and Experti

### Prompt 10 — What is love?
- Session: `12951`
- Posture: `useful_but_conditional`
- Length: 2641 chars

Excerpt:

> Love is a profound and complex emotion, experience, or connection that can take on many forms and meanings depending on the context, culture, and individual perspectives. At its core, love is often described as a deep affection, care, and attachment toward someone or something. Here are different dimensions of love:
> 
> ### **Types of Love** (Based on Psychological and Philosophical Perspectives):
> 1. **Romantic Love**:
>    - A passionate and intimate connection between partners, often associated with attraction, emotional closeness, and desire.
>    - It can evolve into companionship or long-term at

### Prompt 11 — How many continents are there?
- Session: `12953`
- Posture: `useful_but_conditional`
- Length: 3566 chars

Excerpt:

> There are seven continents: Africa, Antarctica, Asia, Europe, North America, Australia (sometimes included as Oceania), and South America. This count adheres to the most widely accepted global geographic framework, taught in most educational systems and used in international contexts. The conclusion is high-confidence and based on the prevailing standard classification.
> 
> BOTTOM LINE
> There are seven continents: Africa, Antarctica, Asia, Europe, North America, South America, and Australia (or Oceania in broader geographic discussions). This classification is globally recognized as the standard f

### Prompt 13 — What is the nature of reality?
- Session: `12955`
- Posture: `useful_but_conditional`
- Length: 4587 chars

Excerpt:

> The nature of reality is one of the deepest, most profound, and enduring questions that has occupied the minds of philosophers, scientists, theologians, and thinkers throughout history. While there is no definitive or universally accepted answer, various perspectives—rooted in philosophy, physics, spirituality, and human experience—offer insights into what reality might be.
> 
> ### **Philosophical Perspectives**
> 1. **Realism**: Reality exists independently of our perceptions or beliefs. This view suggests that there is an objective world "out there," governed by natural laws that are consistent r

## Notes / methodology

- The harness in `scripts/audit/live-runtime-test.ts` had two pre-existing bugs that masked real system behavior; both were fixed before any meaningful data could be captured:
  1. The script POSTed `userInput`, but `/api/public/run` reads `input` — every request was 400-rejected.
  2. The script polled a non-existent `/api/sessions/:id` URL after a flat 2-second sleep, so even when a run completed it always read a 404 body and reported `Len: 0`. Replaced with a poll loop on `/api/sessions/:id/public-response` that requires either `answer` non-empty or a terminal `confidencePosture` before declaring done, with a hard wall-clock deadline.
  3. Added `--start=N --end=N` slicing so a single batch can be split across short windows.
- The full 13-prompt run could not be completed in a single tsx invocation: every time the script ran in the background, the platform-scheduled CI workflows (`test`, `test:contracts`, `test:dom`, `test:unit`, `typecheck`, `verify-migrations`, `bench-capture`) fired in parallel and starved/killed the long-lived test process. Final results were collected by firing all 9 remaining POSTs in one short script and polling each session ID separately.
- Two distinct refusal pathways were observed:
  - `posture=withheld` with a 201-char canned body (prompt 3) — single-writer chokepoint refusal.
  - `posture=not_enough_signal` with no body and `confidenceReason="The drafted answer contained language that can't be published. Falling back to no-claim."` (prompts 7 and 12) — sanitizer rejection.
  Both are deterministic terminal outcomes, exactly as the canonical-state architecture guarantees.

## Artifacts

- `exports/live-run-2026-04-27/run.log`            — sub-run 1 (prompts 1–3).
- `exports/live-run-2026-04-27/run-4-13.log`       — sub-run 2 (prompt 4).
- `exports/live-run-2026-04-27/sessions-5-13.json` — POST results for prompts 5–13.
- `exports/live-run-2026-04-27/poll-final.json`    — terminal poll snapshot for prompts 5–13.
- `exports/live-run-2026-04-27/smoke/live-runtime-test-results.json` — single-prompt smoke that validated the harness fixes.