<!--
================================================================================
CANONICAL VOCABULARY — Output Behavior Contract v1 (locked)
================================================================================
Use these exact terms in every normative statement across the spec set. Do not
introduce synonyms that imply best-effort, advisory-by-default, post-hoc
filtering, or bypassable behavior. The purpose of locking this vocabulary is
to keep the spec set, the patent prose, and the implementation aligned on the
same architectural model: a non-bypassable output control architecture, not a
best-effort or post-hoc filter.

  authoritative release-state record
      The single canonical record of what the system has committed to publish
      for a given response. Every projection-layer surface reads release-state
      from this record; no surface re-derives release-state independently.

  single authorized persistence pathway (non-bypassable write gate)
      The only code path permitted to mutate the authoritative release-state
      record. Non-bypassable by any execution path — primary, recovery,
      administrative, or alternative-embodiment. Build-time and/or
      deployment-time uniqueness checks reject any second writer.

  single shared coercion site (non-bypassable read gate)
      The only function permitted to fold persisted state into the
      classification consumed by user-visible surfaces. Non-bypassable by any
      projection-layer surface (live view, polling status, structured-artifact
      surface, plain-text export, binary-document export, every added
      surface).

  deterministic enforcement layer
      The control gate that decides what may be released. It is a control
      gate, not a validator, not an advisor, not a post-hoc filter. It
      decides per a fixed precedence ladder; earlier rungs short-circuit
      later rungs.

  publication invariants
      The structural rules every externally observable output must satisfy.
      Enforced as system properties, not as procedural conventions.

  externally observable output
      Any byte that crosses a user-facing surface, in any release path. All
      such output flows through the deterministic enforcement layer and the
      single shared coercion site, and is sourced from the authoritative
      release-state record.

  non-bypassable by any execution path
      The architectural property that no code path can produce externally
      observable output, or mutate the authoritative release-state record,
      without traversing the named single pathway / single coercion site.

  prevention of internal scaffolding artifacts from becoming externally
  observable
      The structural guarantee that internal markers, diagnostic vocabulary,
      raw model framing tokens, and other generation-layer scaffolding cannot
      reach a user along any release path, cannot be persisted into the
      authoritative record's user-facing fields, and cannot be measured as
      substantive content by classification.

  projection-layer surface
      Any user-facing surface (live view, polling status, structured artifact,
      plain-text export, binary-document export, future surfaces). Surfaces
      derive their output exclusively from the authoritative release-state
      record through the single shared coercion site.

Forbidden in normative statements: "best-effort", "advisory" used as a
substitute for the canonical four-state classification value, "post-hoc
filter", "attempts to", "tries to", "where possible", "in some cases",
"typically" (when describing enforcement), "may be bypassed", "may be
skipped" (when describing enforcement). Reserve "may" / "can" for optional
schema fields and optional output blocks; never use them to soften an
enforcement obligation.
================================================================================
-->

# RESONANCE Output Behavior Contract v1 — Index

This directory holds the seven specs that govern how RESONANCE talks to the
user. They are the deterministic enforcement contract for every downstream
task in the output architecture program (assessment layer, response
generators, sanitizer chain, UI). The contract is non-bypassable: every
externally observable output is required, by construction, to satisfy the
publication invariants defined here. If a downstream behavior conflicts with
these specs, these specs win and the downstream behavior is the bug.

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
