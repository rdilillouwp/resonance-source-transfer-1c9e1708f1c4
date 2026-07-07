# RESONANCE Product and Public Output Specification

This document describes user-visible behavior. It is not an implementation guide.

---

## Public User Principle

Users must not be exposed to internal protocol machinery.

Do not expose:
- protocol schemas;
- validators;
- phase names;
- retry logic;
- internal audit logs;
- pipeline architecture;
- hidden enforcement components;
- internal component names.

Admin views may expose internal detail when appropriate.

---

## Public State Language

Public state labels must not mislead users.

Certified/advisory/withheld are governance states, not truth guarantees.

Certified means:
- analysis cleared governance requirements.

Certified does not mean:
- conclusion is guaranteed true;
- model cannot be wrong;
- uncertainty is eliminated.

Advisory means:
- output is useful enough to publish;
- some certification requirement was degraded, unavailable, or not fully satisfied.

Withheld means:
- the system did not have enough basis or permission to publish a safe/substantive answer.

---

## Public Output Requirements

A public answer should:
- answer the user's actual question;
- avoid raw protocol markers;
- avoid mechanical boilerplate;
- avoid false certainty;
- avoid generic refusal when a substantive advisory answer is possible;
- preserve user-specific substance;
- provide direct evaluative stance when the prompt asks for one;
- avoid fabricated quotes or evidence;
- avoid internal diagnostic language.

---

## Forbidden Public Output Patterns

Forbidden unless explicitly part of a user quote:

- `A specific assessment cannot be formed from this prompt alone`
- forced `WHEN THIS CHANGES` sections;
- forced `A safe next step:` boilerplate;
- raw phase names;
- system headers;
- protocol markers;
- debug metadata;
- internal proof-chain language;
- fabricated user-attributed quotes;
- domain-specific risks from the wrong domain.

---

## Personal Advisory Expectations

Personal-advisory outputs must be direct enough to be useful.

For evaluative prompts:
- take a stance when possible;
- explain why;
- name uncertainty honestly;
- do not hide behind generic neutrality.

For binary career decisions:
- give a directional recommendation when the prompt asks for one;
- caveats may appear after the recommendation;
- do not make conditional framing the entire answer.

For relationship/emotional prompts:
- avoid generic grief/support templates;
- preserve the specific situation;
- do not output a mechanical self-help structure when a direct answer is warranted.

---

## Badge Consistency

The visible badge must match the authoritative publication state.

Never show certified badge when the publication state is advisory/degraded/withheld.

Trust extraction failure must never certify.
