# RESONANCE Output Behavior Contract v1 — Index

This directory holds the seven specs that govern how RESONANCE talks to the
user. They are the source of truth for every downstream task in the output
architecture program (assessment layer, response generators, sanitizer chain,
UI). If a downstream behavior conflicts with these specs, these specs win and
the downstream behavior is the bug.

Status: **v1 — signed off by user (April 2026).** Two additions were incorporated
before sign-off: P8 Forward Motion Guarantee and challenge-mode default-on.
Dependent code tasks may proceed.

## Recommended read order

Read top to bottom on first pass. After that, jump by section ID.

1. **[01-behavior-contract.md](./01-behavior-contract.md)** — Eight core
   principles (P1–P8). P8 is the Forward Motion Guarantee: no response may
   leave the user stuck, including honest-failure responses. Everything else
   is downstream of these. Start here.
2. **[02-answerability-bands.md](./02-answerability-bands.md)** — The
   three-band model (Low / Qualified / Strong) that classifies every response.
   Each band fixes the system's behavior, the required output fields, and the
   tone.
3. **[03-honest-failure-mode.md](./03-honest-failure-mode.md)** — What the
   system says when signal is too low to answer. Public response shape, the
   internal `failure_mode` schema, and the anti-hallucination policy that keeps
   us out of the "make something up to look helpful" trap.
4. **[04-challenge-mode.md](./04-challenge-mode.md)** — Challenge mode is
   **default-on** for all non-trivial responses. Suppressed only when the
   prompt is simple/factual with no assumption surface, or when
   pressure-testing finds nothing to flag. Four output forms, three
   aggression levels, anti-contrarian safeguards.
5. **[05-adaptive-depth.md](./05-adaptive-depth.md)** — How the system picks
   how hard to think. Three prompt classes (Simple / Moderate / Heavy),
   routing per class, and the rules for escalating up or de-escalating down.
6. **[06-shadow-features-and-public-surface.md](./06-shadow-features-and-public-surface.md)**
   — Inventory of the twelve internal capabilities and the two-column map from
   internal capability to user-visible expression. Also the explicit list of
   what stays hidden.
7. **[07-evidence-and-confidence.md](./07-evidence-and-confidence.md)** —
   How claims get labeled. Three estimate classes (evidenced / inferred /
   scenario-based), three public confidence labels, banned perfection
   language, and the rule that every confidence label carries an explanation.

## How to cite this contract

Downstream specs and code comments should reference sections by file and
heading anchor, e.g. `output-architecture/02-answerability-bands.md#qualified`.
That keeps references stable when the docs are reordered.
