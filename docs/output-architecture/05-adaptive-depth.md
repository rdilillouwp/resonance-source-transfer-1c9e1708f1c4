# 05 — Adaptive Depth

Adaptive depth governs how hard the system thinks before answering. The
goal is to spend reasoning where it changes the answer and not spend it
where it doesn't. The user does not see depth labels; depth is a routing
decision, not a public surface, and the deterministic enforcement layer
prevents depth metadata from becoming externally observable.

This spec defines three prompt classes, the routing per class, and the
rules for moving up or down at runtime. The classification, the per-class
capability set, and the escalation/de-escalation rules below are
non-bypassable: no execution path may emit a response without first
resolving to one of the three classes and running the capabilities required
for that class.

## Three prompt classes

Class is assigned by the complexity classifier (downstream task) on the
incoming prompt, before any heavy reasoning runs.

### C1 — Simple
- **Definition**: a question the system can answer accurately in one pass
  with no shadow-feature work. Includes lookups, definitions, restatements,
  short clarifications, and obviously-bounded factual questions.
- **Indicators**: one-sentence question; one named subject; no compound
  goals; no contested framing; no decision under uncertainty.

### C2 — Moderate
- **Definition**: a question that needs some shadow-feature work — usually
  assumption extraction, evidence grounding, and uncertainty detection —
  but does not need the full pipeline.
- **Indicators**: multi-part question; one or two named constraints; a
  decision under low-to-medium uncertainty; user is asking for a
  recommendation, not a fact.

### C3 — Heavy
- **Definition**: a question whose answer can swing on a hidden assumption,
  a missing variable, a frame mismatch, or a contradiction. Needs the full
  shadow pipeline including premise pressure-testing, contradiction
  detection, and scenario testing.
- **Indicators**: strategic decision; multiple goals possibly in tension;
  user's framing is load-bearing on unstated assumptions; high cost of a
  wrong answer; long-horizon implications.

## Routing per class

The pipeline that runs is chosen by class. Capability names below are from
the inventory in
[06-shadow-features-and-public-surface.md](./06-shadow-features-and-public-surface.md).

### C1 — Simple routing
- **Capabilities run**: pre-scan, output discipline.
- **Capabilities skipped**: assumption extraction, constraint extraction,
  contradiction detection, inevitability reasoning, scenario testing,
  premise pressure-testing, insufficiency detection.
- **Default band target**: Strong, unless the pre-scan flags low signal,
  in which case route to Low.
- **Challenge mode**: A1 (note) only, and only if the pre-scan flags an
  assumption mismatch.

### C2 — Moderate routing
- **Capabilities run**: pre-scan, assumption extraction, constraint
  extraction, evidence grounding, uncertainty detection, self-correction,
  output discipline.
- **Capabilities skipped**: inevitability reasoning, scenario testing,
  premise pressure-testing.
- **Default band target**: Qualified.
- **Challenge mode**: A1 or A2 available. A3 is not available at C2 —
  reaching A3 requires escalation to C3.

### C3 — Heavy routing
- **Capabilities run**: all twelve.
- **Default band target**: Qualified or Strong, depending on signal. Low if
  the heavy pipeline confirms the gap is real.
- **Challenge mode**: A1, A2, and A3 all available.

## Escalation rules (move up)

The classifier's first call is not final. The pipeline escalates one class
upward when, during execution, any of the following becomes true:

1. **Contradiction detected** in the user's inputs. → escalate at least to
   C2; if the contradiction is load-bearing on the conclusion, to C3.
2. **Load-bearing assumption surfaced** by assumption extraction that the
   pre-scan did not see. → escalate to C2 minimum, C3 if the assumption is
   contested by other inputs.
3. **Insufficiency detector** reports the current class lacks the
   capabilities needed to answer honestly. → escalate one class.
4. **Frame mismatch** detected (challenge trigger 3 from
   [04-challenge-mode.md](./04-challenge-mode.md)). → escalate to C3
   because A3 is only available at C3.
5. **High blast radius**: the user explicitly states the decision is
   irreversible / high-cost. → escalate one class on the strength of
   user-stated stakes alone.

Escalation runs at most twice per response (C1→C2→C3). After C3, the
pipeline cannot escalate further; if the C3 pass still cannot answer, the
response routes to honest-failure mode
([03-honest-failure-mode.md](./03-honest-failure-mode.md)).

## De-escalation rules (move down)

De-escalation exists to avoid spending heavy reasoning on prompts that
turned out simpler than the classifier feared.

1. **Pre-scan finds the question is a lookup** masquerading as a strategy
   question (e.g., "what's the standard formula for X" inside a long
   strategic preamble). → de-escalate to C1.
2. **All shadow-feature passes return null findings** (no assumptions, no
   contradictions, no missing variables, no frame issue) and the
   evidence-grounding pass returns Strong. → de-escalate to the lowest
   class whose required capabilities all returned non-null. This avoids
   surfacing "we ran the heavy pipeline and found nothing" as if it were a
   feature.
3. **User explicitly requests a short answer** ("just give me the number,"
   "one line, no caveats"). → de-escalate one class, but the
   answerability band is unchanged — Low stays Low even if the user asks
   for a short answer.

De-escalation never overrides the band. If the heavy pipeline already
concluded Low, de-escalating the depth does not let the response answer
confidently. The depth is independent of the band; the band is
independent of the depth.

## Public surface

None. The user never sees C1/C2/C3 labels, escalation events, or
de-escalation events. The only thing the user sees is the response that
the chosen depth produced. Depth is a Shadow Feature; see
[06-shadow-features-and-public-surface.md](./06-shadow-features-and-public-surface.md).

## Cross-references
- Capability inventory: [06-shadow-features-and-public-surface.md](./06-shadow-features-and-public-surface.md).
- Bands the depth feeds into: [02-answerability-bands.md](./02-answerability-bands.md).
- Challenge mode aggression levels gated by depth class: [04-challenge-mode.md](./04-challenge-mode.md).
