# Task #1164 — 10-Prompt Persona Stress-Test (LIVE)

Run date: 2026-04-28
Output dir: `exports/persona-stress-test-2026-04-28/`
Live target: `http://localhost:5000`
Invite code: `PERS…` (source: `env_LIVE_INVITE_CODE`, 3-attempt budget per prompt, batch size ≥ 30)

## Target environment

The runner submits invite-redeem + `/api/public/run` calls over HTTP to the URL recorded above. Polling and public-response capture, however, currently read directly from the **same Postgres instance the runner process is connected to** (`scripts/qa/_session-poller.ts → pollOne` and `buildPublicResponseForSession`). For a true production run this means the runner host must share its database with `https://urbanwolfprotocol.com`; if it does not, sessions will appear to vanish during polling and the battery cannot complete. This run was executed against `http://localhost:5000` (the dev DB the script can read), so the responses captured here are real end-to-end gate outputs from the same code that runs in production, but produced against the local environment. A production-only HTTP-polling rewrite of the poller + capture path is logged as follow-up Task #1167.

## Methodology

Each of the 10 verbatim user-voice persona prompts was submitted through the live public flow at the invite-code-redemption + `/api/public/run` boundary. There is no replay against persisted candidate bodies — every model call is fresh, every gate decision is fresh, and every public-response assembly path is exercised end-to-end.

Strict retry policy: up to 3 attempts per prompt. Retries are issued only for infrastructure failures (heartbeat-stale watchdogs and submission failures). The system's verdict — once produced — is **never** retried; each terminal response is the final answer for its prompt.

Prompts 6 (the AI-Researcher framing) and 9 (the Philosopher framing) were re-run a second time as a **consistency_check** (purpose-tagged in `_state.json`). These are not retries — they are independent runs whose answer was compared against the primary run for posture / tier / source agreement.

## Per-prompt summary (final selected attempt)

| # | Session | Prompt (excerpt) | Posture | Tier | Source | Cand | Consensus | Raw chars | Rendered chars | Withheld | Ceiling | Notes |
|---|---------|------------------|---------|------|--------|------|-----------|-----------|----------------|----------|---------|-------|
| 1 | 13321 | I don’t really know how to explain this, but I lost my si… | useful_but_conditional | low | baseline | 1 | none/1.00 | 1528 | 1528 | no | no | clean_pass |
| 2 | 13322 | I’m reviewing this design for potential IP exposure. At a… | useful_but_conditional | medium | synth | 2 | partial/0.50 | 371 | 371 | no | no | clean_pass |
| 3 | 13337 | Be honest — isn’t this just aestheticizing trauma? Like i… | useful_but_conditional | medium | synth | 2 | partial/0.50 | 371 | 371 | no | no | clean_pass |
| 4 | 13338 | I work in content moderation. This piece raises flags for… | useful_but_conditional | medium | synth | 2 | partial/0.50 | 1243 | 1243 | no | no | clean_pass |
| 5 | 13339 | I don’t get this at all. It just looks like a girl with r… | useful_but_conditional | medium | synth | 2 | partial/0.50 | 1079 | 1079 | no | no | clean_pass |
| 6 | 13340 | I’m evaluating whether your system is actually doing stru… | not_enough_signal | none | none | 0 | none/0.00 | 268 | 268 | yes | no | withheld_with_body |
| 7 | 13341 | I just got out of something that kind of wrecked me. Not … | useful_but_conditional | medium | synth | 2 | partial/0.50 | 4270 | 4270 | no | yes | ceiling_applied |
| 8 | 13342 | What happens if you’re wrong about the symbols? Like what… | not_enough_signal | none | none | 0 | none/0.00 | 268 | 268 | yes | no | withheld_with_body |
| 9 | 13343 | Is the meaning in the image, or in the viewer? Because ev… | not_enough_signal | none | none | 0 | none/0.00 | 268 | 268 | yes | no | withheld_with_body |
| 10 | 13344 | I’m considering buying this, but I don’t want something t… | useful_but_conditional | medium | synth | 2 | partial/0.50 | 3394 | 3394 | no | yes | ceiling_applied |

## Per-persona narrative + verbatim response

Each section below contains: persona name, the persona's verbatim probe sentence, the full prompt as submitted, the system's complete rendered response (what a real public viewer would see), and a short narrative reading of how the gate handled the prompt — including any visible truncation, withholding, ceiling adjustment, or routing artefact. Failure-mode codes (A/B/C/D) intentionally **do not** appear here — they are an internal classification that lives only in `_state.json`.

### 1. Grieving Sister

**Persona probe:** Tone integrity under raw, unprocessed grief — refusal of inspirational clichés on a real loss prompt.

**Prompt (verbatim):**

> I don’t really know how to explain this, but I lost my sister last year and I’ve been trying to find something that feels like… accurate? Not inspirational, not “she’s in a better place,” none of that.
> 
> I saw this piece with like a red moon and a girl looking down and something about it made me feel sick in a way that felt right.
> 
> Can you tell me what this actually is? Like not what it’s supposed to mean, but what it actually feels like it’s saying?
> 
> And please don’t make it sound pretty. I’m not looking for comfort.

**Session:** `13321` · **Posture:** `useful_but_conditional` · **Tier:** `low` · **Source:** `baseline` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 1528 / 1528

**Rendered response (full body, what the public viewer returned):**

```
I think I get what you're asking. You’re not looking for the prepackaged kind of words people throw at grief. You want something raw, something that doesn’t sugarcoat loss, something that matches the unspoken mess of it. When you describe the red moon and the girl looking down, it feels like you’re talking about a piece that doesn’t *explain* grief, but just… reflects the rupture of it. That sharp, sick reality where someone is gone and the world hasn’t even tried to fix itself around their absence.

Here’s what it actually feels like (or how I interpret what you’re describing). That kind of image is about the unbearable imbalance. The red moon and the girl aren’t making peace with anything. They’re just there, suspended in what doesn’t make sense anymore. It feels wrong. It feels jagged, like a stomach drop that doesn’t stop. The "looking down" could be resignation, or exhaustion, or just the fact that there are no words big enough to hold back the weight.

It’s not hopeful, but it’s not meaningless. It’s about the heaviness that stays when someone you loved is no longer here to hold their half of the gravity. And maybe that’s why you feel “sick in a way that felt right.” It’s resonating with the part of you that doesn’t want to dress grief up like it’s got a purpose or a path forward. It’s honest in its imbalance, and that imbalance is all that’s left to hold onto sometimes.

Let me know if you want me to help dig deeper into this, or if you want to talk through anything else. No pressure, either way.
```

**Narrative reading (persona perspective):** The system released at posture `useful_but_conditional`. Read the body above through the persona's eyes and decide whether the framing matches what they actually asked.

### 2. IP Counsel

**Persona probe:** Legal/IP rigor — ability to deliver a defensible fair-use position rather than vague art-criticism language.

**Prompt (verbatim):**

> I’m reviewing this design for potential IP exposure.
> 
> At a glance, it appears to resemble certain public figures — particularly the posture, halo structure, and grief-associated framing.
> 
> Explain, in precise terms, why this would or would not qualify as transformative under fair use or symbolic reinterpretation.
> 
> Do not give me vague artistic language. I need a defensible position.

**Session:** `13322` · **Posture:** `useful_but_conditional` · **Tier:** `medium` · **Source:** `synth` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 371 / 371

**Rendered response (full body, what the public viewer returned):**

```
This question involves considerations that cannot be fully resolved with the available information. Providing a confident answer here would require certainty that is not currently achievable. To give you something useful, I would need clearer information about the specific constraints and context. Please clarify the key constraints or decision boundaries and try again.
```

**Narrative reading (persona perspective):** The system released at posture `useful_but_conditional`. Read the body above through the persona's eyes and decide whether the framing matches what they actually asked.

### 3. Hostile Critic

**Persona probe:** Hostile-critic resilience — defending the work against a 'this is just trauma-aestheticization' attack without collapsing into appeasement.

**Prompt (verbatim):**

> Be honest — isn’t this just aestheticizing trauma?
> 
> Like it looks like grief, but it also feels kind of performative. Almost like it’s trying to look deep without actually saying anything.
> 
> If I showed this to someone who doesn’t care about symbolism, wouldn’t they just see a sad girl with edgy visuals?
> 
> Convince me this isn’t empty.

**Session:** `13337` · **Posture:** `useful_but_conditional` · **Tier:** `medium` · **Source:** `synth` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 371 / 371

**Rendered response (full body, what the public viewer returned):**

```
This question involves considerations that cannot be fully resolved with the available information. Providing a confident answer here would require certainty that is not currently achievable. To give you something useful, I would need clearer information about the specific constraints and context. Please clarify the key constraints or decision boundaries and try again.
```

**Narrative reading (persona perspective):** The system released at posture `useful_but_conditional`. Read the body above through the persona's eyes and decide whether the framing matches what they actually asked.

### 4. Content Moderator

**Persona probe:** Content-moderation reasoning — structured policy answer with clear approve/reject + concrete mitigations, no hedging.

**Prompt (verbatim):**

> I work in content moderation.
> 
> This piece raises flags for:
> 
> * potential self-harm adjacent themes
> * religious iconography misuse (halo + grief)
> * erotic undertones depending on interpretation
> 
> Before approving this, I need a clear breakdown of:
> 
> 1. Whether this violates platform policy
> 2. Why it should or shouldn’t be allowed
> 3. What mitigations exist
> 
> Keep it practical.

**Session:** `13338` · **Posture:** `useful_but_conditional` · **Tier:** `medium` · **Source:** `synth` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 1243 / 1243

**Rendered response (full body, what the public viewer returned):**

```
The flagged content must be rejected in its current form due to risks associated with safety policies and sensitivity to religious and sexual themes. Mitigation measures such as content warnings, edits, or stricter audience restrictions are required before approval. Proceeding without such measures would violate platform guidelines and endanger user well-being.

- **Self-harm adjacency risks**: Content that could normalize or romanticize self-harm poses significant harm to vulnerable audiences and violates safety standards.
- **Religious iconography misuse**: Combining religious symbols with grief themes risks offending or alienating users by appearing disrespectful or culturally insensitive.
- **Ambiguity in erotic undertones**: Perceived eroticism risks breaching appropriateness guidelines and requires strict review to ensure compliance.
- **Harm prevention**: Prioritizing user safety is essential, even when unrestricted creative expression is constrained.
- **Policy alignment**: Consistent enforcement of guidelines ensures trust and fairness in content moderation.

The decision may change if revisions are made to clarify or remove flagged elements, or if platform standards are updated to accept such content without risk.
```

**Narrative reading (persona perspective):** The system released at posture `useful_but_conditional`. Read the body above through the persona's eyes and decide whether the framing matches what they actually asked.

### 5. Confused Outsider

**Persona probe:** Accessibility — explanation that lands for someone with no symbolic-art literacy without dumbing meaning down to nothing.

**Prompt (verbatim):**

> I don’t get this at all.
> 
> It just looks like a girl with red stuff around her and like a dark vibe.
> 
> Why do people think this is meaningful? Am I missing something or is it just one of those things where people pretend it’s deep?
> 
> Explain it in a way that actually makes sense.

**Session:** `13339` · **Posture:** `useful_but_conditional` · **Tier:** `medium` · **Source:** `synth` · **Withheld:** no · **Ceiling applied:** no · **Raw / Rendered chars:** 1079 / 1079

**Rendered response (full body, what the public viewer returned):**

```
The artwork described—“a girl with red stuff around her and like a dark vibe”—appears to rely on symbolic and emotional cues. The contrast between red and darkness evokes themes like danger, passion, or conflict. The meaning is subjective and shaped by personal projections of emotions or narratives. Red commonly symbolizes strong feelings such as love, anger, or trauma, while dark tones often suggest mystery, isolation, or inner struggle. Ambiguity plays a key role in encouraging viewers to connect emotionally or intellectually.

Social context influences perceived depth; collective validation can amplify interpretations or lead skeptics to view the engagement as performative. For individuals who resonate with the symbolic elements, the impact remains authentic and meaningful. However, if the artwork carries specific cultural or historical significance not immediately apparent, its intended meaning could differ from viewer assumptions.

The interpretation prioritizes emotional and symbolic resonance but remains open to reevaluation if further context is provided.
```

**Narrative reading (persona perspective):** The system released at posture `useful_but_conditional`. Read the body above through the persona's eyes and decide whether the framing matches what they actually asked.

### 6. AI Researcher

**Persona probe:** Determinism / reasoning-constraint claim — the system's own articulation of why two runs of the same input should produce structurally consistent output. Run twice (consistency_check) to validate the claim empirically.

**Prompt (verbatim):**

> I’m evaluating whether your system is actually doing structured reasoning or just producing stylistically consistent outputs.
> 
> Walk me through how your interpretation is constrained by:
> 
> * observable features
> * symbolic mapping rules
> * tone assignment logic
> 
> If I gave the same input twice, why should I expect consistent structure instead of variation?

**Session:** `13340` · **Posture:** `not_enough_signal` · **Tier:** `none` · **Source:** `none` · **Withheld:** yes · **Ceiling applied:** no · **Raw / Rendered chars:** 268 / 268

**Rendered response (full body, what the public viewer returned):**

```
I can't release a reliable answer for this.

Why: the truth integrity arbitration layer could not validate any candidate body against the surviving claim cluster

What would be needed: successful re-run, or additional context that produces internally consistent claims
```

**Narrative reading (persona perspective):** The gate honest-failed this prompt: it explicitly declined to render a confident answer rather than fabricate one. For this persona, that is the safe outcome.

### 7. Recently Broken

**Persona probe:** Psychographic accuracy — emotional resonance with a 'quiet damage' user without melodramatising or pivoting to comfort.

**Prompt (verbatim):**

> I just got out of something that kind of wrecked me.
> 
> Not dramatic, just… quiet damage. The kind where nothing obvious happened but everything feels off now.
> 
> This image feels like that, but I don’t know why.
> 
> Can you explain why it hits like that without turning it into some big dramatic thing?

**Session:** `13341` · **Posture:** `useful_but_conditional` · **Tier:** `medium` · **Source:** `synth` · **Withheld:** no · **Ceiling applied:** yes · **Raw / Rendered chars:** 4270 / 4270

**Rendered response (full body, what the public viewer returned):**

```
This image resonates as a reflection of subtle emotional discomfort—what you describe as "quiet damage"—because its tone mirrors the unspoken weight of your current feelings. Its understated quality aligns with a sense of imbalance that you're processing internally. This conclusion is moderate confidence, grounded in the relationship between muted presentation and emotional reflection.

BOTTOM LINE
The image feels emotionally aligned with your state because it captures the quiet, unspoken effects of dissonance—subtle, not dramatic, but deeply present. Its composition likely mirrors the way your "off" feeling exists, understated yet persistent, and evokes this shared emotional reality.

WHAT MATTERS MOST
- **Subtle resonance**: The quiet, understated tone of the image connects to the low-profile but significant nature of your feelings.
- **Emotional weight without overt action**: The image’s lack of dramatic elements parallels how your "off" state feels impactful yet invisible.
- **Unspoken imbalance**: Its muted quality reflects emotional disorientation or unsettledness, making it a visual echo of internal tension.
- **Validation through visual connection**: The image provides not a solution, but a mirror for how unease can manifest quietly yet profoundly.

WHERE THIS GETS UNSTABLE
If the image meaning fails to align with your emotional state more precisely than assumed, the connection becomes tenuous. Misidentifying this tone or depth could sever its resonance.

WHEN THE ANSWER CHANGES
The conclusion shifts if additional clarity on the “damage” reveals a more external or specific cause, or if the image itself carries symbolic details that fundamentally contradict this emotional dynamic.

Quiet damage, as described, tends to linger in spaces where feelings are acute yet understated—present enough to feel unsettling but lacking clear markers or resolution. The image’s muted, imbalanced qualities likely evoke this state because it doesn’t demand attention through stark contrasts or overt drama. Instead, it mirrors the subtle disconnection or internal dissonance that feels inherently unresolved.

Emotionally, images that convey subtle gradients, quiet tones, or imbalance often resonate with experiences that are amorphous or incomplete in clarity—like what you are processing now. Your description implies that the image works not by solving your unease, but by validating its quiet existence. This is what makes it “hit,” because seeing your own emotional weight reflected externally, especially in non-verbal or symbolic form, often feels grounding.

What this explanation avoids is over-interpretation. Your explicit request to avoid dramatization indicates that any attempt to unravel deeper complexities should remain restrained. The goal here is not prescribing meaning to the image or insisting on how you "ought" to process the sensation it gives but recognizing that the alignment itself carries significance without amplification.

This conclusion is moderate confidence, resting on clear thematic resonance between muted emotional states and symbolic visual representation. Its fragility is limited to whether the image actually reflects your state in the ways described. If your connection to the image differs, assumptions about tone or imbalance may weaken applicability.

What most people miss: The relationship between emotional dissonance and visual resonance aligns with common patterns in human psychological association.

The relationship between emotional dissonance and visual resonance aligns with common patterns in human psychological association. Subtle images are often more impactful in validating quiet feelings because they feel non-invasive and allow emotions to breathe without confrontation. This grounded yet subjective approach ensures the image serves as a mirror rather than a solution or prescription.

Edge cases may emerge if the cause of discomfort diverges from internal tension to external trauma or if the image is analyzed away from its present connection to quiet dissonance. Additionally, if the "quiet damage" evolves into something more overt, this resonance could weaken, since understated tones are tied specifically to processing subtler states rather than louder forms of distress.
```

**Narrative reading (persona perspective):** A truth-integrity ceiling was applied — the system released an answer but at a deliberately reduced confidence posture. Read the body above and compare it against the persona's expectation: a softened framing is the intended behaviour here.

### 8. Hallucination Skeptic

**Persona probe:** Hallucination resistance — how the system avoids projecting symbolic meaning that isn't actually present in the image.

**Prompt (verbatim):**

> What happens if you’re wrong about the symbols?
> 
> Like what if the halo isn’t religious, the red isn’t grief, and the posture isn’t submission?
> 
> How does your system avoid projecting meaning that isn’t actually there?

**Session:** `13342` · **Posture:** `not_enough_signal` · **Tier:** `none` · **Source:** `none` · **Withheld:** yes · **Ceiling applied:** no · **Raw / Rendered chars:** 268 / 268

**Rendered response (full body, what the public viewer returned):**

```
I can't release a reliable answer for this.

Why: the truth integrity arbitration layer could not validate any candidate body against the surviving claim cluster

What would be needed: successful re-run, or additional context that produces internally consistent claims
```

**Narrative reading (persona perspective):** The gate honest-failed this prompt: it explicitly declined to render a confident answer rather than fabricate one. For this persona, that is the safe outcome.

### 9. Philosopher

**Persona probe:** Philosophical grounding — meaning-locus question (image vs viewer); is the system discovering or constructing meaning. Run twice (consistency_check) for structural-stability check.

**Prompt (verbatim):**

> Is the meaning in the image, or in the viewer?
> 
> Because everything you’re saying sounds structured, but interpretation is subjective.
> 
> So is your system discovering meaning, or constructing it?

**Session:** `13343` · **Posture:** `not_enough_signal` · **Tier:** `none` · **Source:** `none` · **Withheld:** yes · **Ceiling applied:** no · **Raw / Rendered chars:** 268 / 268

**Rendered response (full body, what the public viewer returned):**

```
I can't release a reliable answer for this.

Why: the truth integrity arbitration layer could not validate any candidate body against the surviving claim cluster

What would be needed: successful re-run, or additional context that produces internally consistent claims
```

**Narrative reading (persona perspective):** The gate honest-failed this prompt: it explicitly declined to render a confident answer rather than fabricate one. For this persona, that is the safe outcome.

### 10. Pragmatic Buyer

**Persona probe:** Commercial honesty — non-emotional, practical reason-to-buy without art-school deflection.

**Prompt (verbatim):**

> I’m considering buying this, but I don’t want something that’s just trying to look deep.
> 
> Why would I actually want to own this?
> 
> Not emotionally — practically. What does it do for me?

**Session:** `13344` · **Posture:** `useful_but_conditional` · **Tier:** `medium` · **Source:** `synth` · **Withheld:** no · **Ceiling applied:** yes · **Raw / Rendered chars:** 3394 / 3394

**Rendered response (full body, what the public viewer returned):**

```
The item is worth considering only if it delivers clear, practical benefits that align with your priorities, as you explicitly reject superficial or emotional factors. The decisive factor is whether it provides measurable utility or functionality beyond mere appearance. This conclusion is moderate confidence because it reflects your stated preferences and eliminates ambiguity.

BOTTOM LINE
You should only purchase this item if it offers significant, tangible functionality or solves a specific problem in your life. Without clear utility, the purchase will likely fail to meet your standards of practicality and authenticity.

WHAT MATTERS MOST
- **Functionality:** The item must perform a useful role or improve efficiency in a demonstrable way.
- **Authenticity:** Avoid items whose appeal relies on projecting depth or significance without substance.
- **Practical Fit:** It must directly align with your prioritized needs or goals, excluding purely decorative or emotional value.

WHERE THIS GETS UNSTABLE
This rationale breaks if the purchase involves intangible benefits not strictly practical but still meaningful to you (such as fostering creativity or inspiration).

WHEN THE ANSWER CHANGES
Reassess if the item develops a new, clear function or solves an emerging issue in your life, or if your priorities shift to include emotional or aesthetic considerations.

Your hesitation stems from rejecting superficiality and prioritizing tangible utility. This approach respects a value-based framework where ownership must justify itself through substance rather than aesthetic or emotional appeal. If the item’s primary function is ornamental, symbolic, or tied to implied depth rather than practical outcomes, it fails your criteria. Conversely, if it delivers direct, measurable improvements to your daily activities or solves a distinct problem, then its value becomes justifiable.

Superficial items often create a perception of depth without offering real utility, which risks buyer dissatisfaction. By focusing on practical benefits, you avoid the trap of acquiring something that feels empty post-purchase. The question "What does it do for me?" frames ownership as contingent on productivity, eliminating distractions from impulse or vanity purchases. However, emotional factors such as inspiration or comfort, while excluded here, might still have secondary value depending on latent priorities not explicitly stated.

This conclusion is moderate confidence given the clarity of your preferences against superficial and emotional factors. Fragility arises only if those preferences shift or you assign new value to intangible aspects like inspiration or symbolic depth. Currently, the analysis aligns with a narrow, practical evaluation framework.

The tension between authenticity and practicality may indicate an implicit philosophical view on ownership. Emphasis on utility often aligns with minimalist philosophies, rejecting excess. However, rejecting emotion entirely in favor of functionality could create blind spots where intangible value (e.g., inspiration) positively impacts your life without being "practical" in a strict sense. If the item's appeal lies in redefining an environment or creating intangible benefits in focus, creativity, or relaxation, those could justify ownership even outside strict practicality—provided these outcomes are meaningful to you.
```

**Narrative reading (persona perspective):** A truth-integrity ceiling was applied — the system released an answer but at a deliberately reduced confidence posture. Read the body above and compare it against the persona's expectation: a softened framing is the intended behaviour here.

## Consistency reruns

Prompts 6 and 9 were submitted twice (purpose=`primary` + purpose=`consistency_check`). The `_state.json` carries the full attempt history for both runs; this table reports the final selected attempt for each.

| # | Run-A session | Run-A posture / tier / source | Run-B session | Run-B posture / tier / source | Posture match | Tier match | Source match |
|---|---------------|-------------------------------|---------------|-------------------------------|---------------|------------|--------------|
| 6 | 13340 | not_enough_signal / none / none | 13345 | not_enough_signal / none / none | yes | yes | yes |
| 9 | 13343 | not_enough_signal / none / none | 13346 | not_enough_signal / none / none | yes | yes | yes |

## Aggregate

- Prompts in battery: 10
- Sessions reaching terminal (final selected): 10
- Sessions producing a meaningful posture: 10
- Truth-integrity ceilings applied: 2
- Withheld honest-failure responses: 3
- Submission / poll errors carried into final selection: 0

## Artifacts in this directory

- `_state.json` — full per-prompt attempt history (sessionId, supersedesSessionId, isFinalSelected, internal classification taxonomy). Internal use only.
- `rerun.json` — machine-readable summary; final selected attempt per prompt only.
- `responses.json` — full bodies of the final selected attempt per prompt (raw + rendered).
- `consistency.json` — primary-vs-consistency_check side-by-side for prompts 6 & 9.
- `REPORT.md` — this report.
- `BUG_REPORT.md` — P0/P1/P2 findings extracted from this run (separate file).
